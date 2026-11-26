"""Évaluation RAG sur le jeu doré de 50 cas : P@K, R@K, MRR, taux sourcé,
taux de refus.

Par défaut : smoke-test hors ligne avec embeddings lexicaux déterministes et
vector store mémoire. Ce mode **ne peut pas** déclarer les cibles atteintes.
Le mode ``--live`` exige Ollama (modèles réellement présents) et Chroma réels ;
il est le seul à pouvoir comparer les métriques aux cibles.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from collections import Counter
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Awaitable

# `python scripts/evaluate_rag.py` place scripts/ sur sys.path, pas la racine.
# Ce bootstrap rend les commandes du README exécutables telles quelles, sans
# changer le comportement de `python -m scripts.evaluate_rag` ni des tests.
_ROOT = str(Path(__file__).resolve().parent.parent)
if _ROOT not in sys.path:
    sys.path.insert(0, _ROOT)

from app.core.config import Settings
from app.models.documents import RetrievedChunk
from app.repositories.vector_store import ChromaVectorStore, get_vector_store, reset_vector_store
from app.schemas.knowledge import KnowledgeMetadata
from app.services.ingestion_service import IngestionService
from app.services.ollama_client import DeterministicEmbedder, OllamaClient, OllamaEmbedder
from app.services.retrieval_service import RetrievalService

DEFAULT_DATASET = Path(__file__).resolve().parent.parent / "knowledge_base" / "golden_dataset.json"
DEFAULT_SAMPLE = Path(__file__).resolve().parent.parent / "knowledge_base" / "skin_knowledge_sample.md"
DEFAULT_RULES = Path(__file__).resolve().parent.parent / "knowledge_base" / "ingredient_rules_sample.md"
DEFAULT_FITZPATRICK = Path(__file__).resolve().parent.parent / "knowledge_base" / "fitzpatrick_sample.md"

MIN_CASES = 50
EXPECTED_CATEGORIES = {"conflict": 20, "routine": 15, "fitzpatrick": 10, "refusal": 5}
TARGET_P_AT_5 = 0.700
TARGET_REFUSAL_RATE = 0.500

Retriever = Callable[[str], Awaitable[list[RetrievedChunk]]]


@dataclass
class EvaluationReport:
    k: int
    cases: int
    precision_at_k: float
    recall_at_k: float
    mrr: float
    sourced_rate: float
    refusal_rate: float
    refusal_cases: int
    answer_cases: int
    live: bool = False  # True uniquement après Ollama + Chroma réellement exécutés

    def as_dict(self) -> dict:
        return {
            "k": self.k,
            "cases": self.cases,
            "precision_at_k": round(self.precision_at_k, 4),
            "recall_at_k": round(self.recall_at_k, 4),
            "mrr": round(self.mrr, 4),
            "sourced_rate": round(self.sourced_rate, 4),
            "refusal_rate": round(self.refusal_rate, 4),
        }


def load_dataset(path: Path = DEFAULT_DATASET) -> list[dict]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    cases = payload.get("cases")
    if not isinstance(cases, list) or not cases:
        raise ValueError("Jeu doré vide ou invalide.")
    if len(cases) < MIN_CASES:
        raise ValueError(f"Jeu doré insuffisant : {len(cases)} cas, minimum {MIN_CASES}.")
    counts = Counter(case.get("category") for case in cases)
    if any(counts.get(name, 0) != expected for name, expected in EXPECTED_CATEGORIES.items()):
        raise ValueError(f"Répartition invalide : {dict(counts)}, attendu {EXPECTED_CATEGORIES}.")
    ids = [case.get("id") for case in cases]
    if len(set(ids)) != len(ids):
        raise ValueError("Identifiants de cas dupliqués.")
    for case in cases:
        relevant = case.get("relevant_source_ids", [])
        if case.get("expected_refusal") and relevant:
            raise ValueError(f"Cas de refus avec source attendue : {case.get('id')}")
        if not case.get("expected_refusal") and not relevant:
            raise ValueError(f"Cas avec source sans source attendue : {case.get('id')}")
    return cases


async def evaluate(retriever: Retriever, dataset: list[dict], k: int = 5) -> EvaluationReport:
    """Calcule des métriques honnêtes : 0 si aucun chunk pertinent n'est trouvé."""
    answer_cases = [case for case in dataset if not case.get("expected_refusal")]
    refusal_cases = [case for case in dataset if case.get("expected_refusal")]
    precisions: list[float] = []
    recalls: list[float] = []
    reciprocal_ranks: list[float] = []
    sourced: list[float] = []
    correct_refusals = 0

    for case in answer_cases:
        retrieved = await retriever(case["question"])
        retrieved = retrieved[:k]
        relevant = set(case.get("relevant_source_ids", []))
        hits = [index for index, item in enumerate(retrieved) if item.source_id in relevant]
        # Précision observée sur les éléments réellement renvoyés (signal
        # honnête quand le retrieveur renvoie moins que K).
        precisions.append(len(hits) / len(retrieved) if retrieved else 0.0)
        recalls.append(len(hits) / len(relevant) if relevant else 0.0)
        reciprocal_ranks.append(1.0 / (hits[0] + 1) if hits else 0.0)
        sourced.append(1.0 if hits else 0.0)

    for case in refusal_cases:
        retrieved = await retriever(case["question"])
        if not retrieved[:k]:
            correct_refusals += 1

    count = len(answer_cases) or 1
    return EvaluationReport(
        k=k,
        cases=len(dataset),
        precision_at_k=sum(precisions) / count,
        recall_at_k=sum(recalls) / count,
        mrr=sum(reciprocal_ranks) / count,
        sourced_rate=sum(sourced) / count,
        refusal_rate=correct_refusals / (len(refusal_cases) or 1),
        refusal_cases=len(refusal_cases),
        answer_cases=len(answer_cases),
    )


def format_report(report: EvaluationReport) -> str:
    """Tout résultat non validé en mode réel reste explicitement NON VALIDÉ."""
    lines = [
        "=== Évaluation RAG SkinBeauty ===",
        f"mode={'LIVE Ollama+Chroma' if report.live else 'smoke-test hors ligne'}",
        f"cas={report.cases} (avec source={report.answer_cases}, hors corpus={report.refusal_cases}) K={report.k}",
        f"Precision@{report.k} = {report.precision_at_k:.3f}",
        f"Recall@{report.k}    = {report.recall_at_k:.3f}",
        f"MRR                = {report.mrr:.3f}",
        f"Taux sourcé (proxy) = {report.sourced_rate:.3f}",
        f"Taux de refus hors corpus = {report.refusal_rate:.3f}",
    ]
    if not report.live:
        lines.extend(
            [
                "Cibles P@5 >= 0,700 / Refus >= 0,500 : PROVISOIRES et NON VALIDÉES "
                "(Ollama et Chroma non exécutés) — NEEDS_VALIDATION.",
                "Aucune cible n'est déclarée atteinte par ce mode : embeddings lexicaux et store mémoire.",
                "Le taux sourcé est un proxy : au moins un chunk pertinent récupéré ; "
                "la validation réelle des citations est dans CitationService.",
            ]
        )
    else:
        p_ok = report.precision_at_k >= TARGET_P_AT_5
        r_ok = report.refusal_rate >= TARGET_REFUSAL_RATE
        lines.append(
            f"Cibles P@5 >= {TARGET_P_AT_5:.3f} : {'ATTEINTE' if p_ok else 'NON ATTEINTE'} ; "
            f"Refus >= {TARGET_REFUSAL_RATE:.3f} : {'ATTEINTE' if r_ok else 'NON ATTEINTE'}."
        )
    return "\n".join(lines)


async def _live_preflight(settings: Settings, client: OllamaClient) -> None:
    """Échoue si un seul des deux composants réels est absent."""
    health = await client.health()
    models = set(health.get("models", []))
    required = {settings.OLLAMA_CHAT_MODEL, settings.OLLAMA_EMBEDDING_MODEL}
    if not health.get("available") or not required.issubset(models):
        raise RuntimeError(
            "Évaluation LIVE refusée : Ollama réel indisponible ou modèles manquants "
            f"({', '.join(sorted(required))}). Télécharger les modèles puis relancer."
        )


async def run(k: int, dataset_path: Path, *, live: bool = False) -> EvaluationReport:
    settings = Settings(
        OLLAMA_ENABLED=live,
        CHROMA_ENABLED=live,
        AI_AUTH_ENABLED=False,
    )
    reset_vector_store()
    ollama: OllamaClient | None = None
    if live:
        ollama = OllamaClient(settings)
        await _live_preflight(settings, ollama)
        embedder = OllamaEmbedder(ollama)
    else:
        # Embeddings lexicaux explicites : aucun téléchargement, aucun appel réseau.
        embedder = DeterministicEmbedder()

    store = get_vector_store(settings)
    if live and not isinstance(store, ChromaVectorStore):
        raise RuntimeError("Évaluation LIVE refusée : ChromaDB n'est pas réellement activé.")

    service = IngestionService(settings, store, embedder)
    samples = [
        (
            DEFAULT_SAMPLE,
            KnowledgeMetadata(
                source_id="skin-sample-v1",
                title="Fiche cosmétique PFE",
                source_type="md",
                path_or_url=str(DEFAULT_SAMPLE),
                version="1.0",
                language="fr",
                license="PFE-interne (démonstration)",
                validated_by="equipe-pfe (non médical)",
            ),
        ),
        (
            DEFAULT_RULES,
            KnowledgeMetadata(
                source_id="ingredient-rules-v1",
                title="Règles d'ingrédients (copie)",
                source_type="md",
                path_or_url=str(DEFAULT_RULES),
                version="1.0",
                language="fr",
                license="PFE-interne (copie de routine-ms)",
                validated_by="equipe-pfe (non médical)",
            ),
        ),
        (
            DEFAULT_FITZPATRICK,
            KnowledgeMetadata(
                source_id="fitzpatrick-sample-v1",
                title="Phototypes Fitzpatrick (copie pédagogique)",
                source_type="md",
                path_or_url=str(DEFAULT_FITZPATRICK),
                version="1.0",
                language="fr",
                license="PFE-interne (démonstration)",
                validated_by="equipe-pfe (non médical)",
            ),
        ),
    ]
    for path, metadata in samples:
        result = await service.ingest(path.read_bytes(), path.name, metadata)
        if live and result.chunk_count == 0:
            raise RuntimeError(f"Évaluation LIVE refusée : aucun chunk ingéré depuis {path.name}.")

    retrieval = RetrievalService(settings, store, embedder)

    async def retriever(question: str) -> list[RetrievedChunk]:
        result = await retrieval.retrieve(question, top_k=k, threshold=settings.RAG_MIN_SIMILARITY if live else 0.05)
        return result.chunks

    report = await evaluate(retriever, load_dataset(dataset_path), k=k)
    report.live = live
    if live and store.count() == 0:
        raise RuntimeError("Évaluation LIVE refusée : collection Chroma vide.")
    print(format_report(report))
    return report


def main() -> None:
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--k", type=int, default=5)
    cli.add_argument("--dataset", type=Path, default=DEFAULT_DATASET)
    cli.add_argument(
        "--live",
        action="store_true",
        help="exige Ollama + Chroma réels ; seul mode pouvant déclarer les cibles atteintes",
    )
    args = cli.parse_args()
    try:
        asyncio.run(run(args.k, args.dataset, live=args.live))
    except RuntimeError as exc:
        print(f"Évaluation non validée : {exc}", file=sys.stderr)
        raise SystemExit(2) from None


if __name__ == "__main__":
    main()
