"""Évaluation RAG sur un petit jeu doré : Precision@K, Recall@K, MRR,
taux sourcé (proxy) et taux de refus hors corpus.

Les valeurs cibles de l'audit sont PROVISOIRES : ce jeu de 8 cas ne permet pas
de les valider. Le mode par défaut utilise des embeddings lexicaux
déterministes (smoke-test hors ligne), PAS un modèle sémantique.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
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
from app.repositories.vector_store import get_vector_store
from app.schemas.knowledge import KnowledgeMetadata
from app.services.ingestion_service import IngestionService
from app.services.ollama_client import DeterministicEmbedder
from app.services.retrieval_service import RetrievalService

DEFAULT_DATASET = Path(__file__).resolve().parent.parent / "knowledge_base" / "golden_dataset.json"
DEFAULT_SAMPLE = Path(__file__).resolve().parent.parent / "knowledge_base" / "skin_knowledge_sample.md"
DEFAULT_RULES = Path(__file__).resolve().parent.parent / "knowledge_base" / "ingredient_rules_sample.md"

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
    return "\n".join(
        [
            "=== Évaluation RAG SkinBeauty (smoke-test) ===",
            f"cas={report.cases} (avec source={report.answer_cases}, hors corpus={report.refusal_cases}) K={report.k}",
            f"Precision@{report.k} = {report.precision_at_k:.3f}",
            f"Recall@{report.k}    = {report.recall_at_k:.3f}",
            f"MRR                = {report.mrr:.3f}",
            f"Taux sourcé (proxy) = {report.sourced_rate:.3f}",
            f"Taux de refus hors corpus = {report.refusal_rate:.3f}",
            "Cibles PROVISOIRES de l'audit (P@5>=0.80, R@5>=0.75, MRR>=0.70, refus>=0.90) : NON VALIDÉES par ce jeu réduit.",
            "Le taux sourcé est un proxy : au moins un chunk pertinent récupéré ; la validation réelle des citations est dans CitationService.",
        ]
    )


async def run(k: int, dataset_path: Path) -> EvaluationReport:
    settings = Settings(OLLAMA_ENABLED=False, AI_AUTH_ENABLED=False)
    # Embeddings lexicaux explicites : aucun téléchargement, aucun appel réseau.
    embedder = DeterministicEmbedder()
    store = get_vector_store(settings)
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
    ]
    for path, metadata in samples:
        await service.ingest(path.read_bytes(), path.name, metadata)

    retrieval = RetrievalService(settings, store, embedder)

    async def retriever(question: str) -> list[RetrievedChunk]:
        result = await retrieval.retrieve(question, top_k=k, threshold=0.05)
        return result.chunks

    report = await evaluate(retriever, load_dataset(dataset_path), k=k)
    print(format_report(report))
    return report


def main() -> None:
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--k", type=int, default=5)
    cli.add_argument("--dataset", type=Path, default=DEFAULT_DATASET)
    args = cli.parse_args()
    asyncio.run(run(args.k, args.dataset))


if __name__ == "__main__":
    main()
