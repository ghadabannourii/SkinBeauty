"""Ingestion CLI d'un document whitelisté dans le vector store.

Usage :
  python scripts/ingest_documents.py --file knowledge_base/skin_knowledge_sample.md \
      --source-id skin-sample-v1 --title "Fiche cosmétique PFE" --version 1.0 \
      --language fr --license "PFE-interne" --validated-by "equipe-pfe"
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path

# `python scripts/ingest_documents.py` place scripts/ sur sys.path, pas la racine.
# Ce bootstrap rend les commandes du README exécutables telles quelles, sans
# changer le comportement de `python -m scripts.ingest_documents` ni des tests.
_ROOT = str(Path(__file__).resolve().parent.parent)
if _ROOT not in sys.path:
    sys.path.insert(0, _ROOT)

from app.core.config import get_settings
from app.repositories.vector_store import get_vector_store
from app.schemas.knowledge import KnowledgeMetadata
from app.services.ingestion_service import IngestionService, source_type_from_filename
from app.services.ollama_client import OllamaClient, get_embedder


def parser() -> argparse.ArgumentParser:
    cli = argparse.ArgumentParser(description="Ingestion RAG SkinBeauty (sources auditées uniquement)")
    cli.add_argument("--file", required=True)
    cli.add_argument("--source-id", required=True)
    cli.add_argument("--title", required=True)
    cli.add_argument("--version", required=True)
    cli.add_argument("--language", choices=["fr", "en", "ar"], required=True)
    cli.add_argument("--license", required=True, help="Licence/provenance de la source (obligatoire)")
    cli.add_argument("--validated-by", required=True, help="Validateur identifié (obligatoire)")
    cli.add_argument("--section", default="général")
    cli.add_argument("--path-or-url", default="")
    return cli


async def run(args: argparse.Namespace) -> int:
    settings = get_settings()
    path = Path(args.file)
    data = path.read_bytes()
    source_type = source_type_from_filename(path.name)
    if source_type is None:
        print("Type de source refusé : seuls .pdf, .txt et .md sont autorisés.")
        return 2
    metadata = KnowledgeMetadata(
        source_id=args.source_id,
        title=args.title,
        source_type=source_type,  # type: ignore[arg-type]
        path_or_url=args.path_or_url or str(path),
        version=args.version,
        language=args.language,
        section=args.section,
        license=args.license,
        validated_by=args.validated_by,
    )
    embedder = get_embedder(settings, OllamaClient(settings))
    service = IngestionService(settings, get_vector_store(settings), embedder)
    result = await service.ingest(data, path.name, metadata)
    print(f"source_id={metadata.source_id} hash={result.content_hash[:12]} chunks={result.chunk_count} dedup={result.deduplicated}")
    if not settings.CHROMA_ENABLED:
        print("ATTENTION : stockage mémoire uniquement ; relancer l'ingestion après redémarrage et activer ChromaDB en production.")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(run(parser().parse_args())))
