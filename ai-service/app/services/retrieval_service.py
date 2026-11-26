"""Retrieval seuillé : top-K, dédup par source, refus si contexte insuffisant."""

from __future__ import annotations

from ..core.config import Settings
from ..core.middleware import get_metrics
from ..models.documents import RetrievalResult
from ..repositories.vector_store import VectorStore
from .ollama_client import EmbeddingProvider


class RetrievalService:
    def __init__(self, settings: Settings, store: VectorStore, embedder: EmbeddingProvider) -> None:
        self.settings = settings
        self.store = store
        self.embedder = embedder

    async def retrieve(
        self,
        question: str,
        top_k: int | None = None,
        threshold: float | None = None,
        language: str | None = None,
    ) -> RetrievalResult:
        k = top_k if top_k is not None else self.settings.RAG_TOP_K
        minimum = threshold if threshold is not None else self.settings.RAG_MIN_SIMILARITY
        if self.store.count() == 0:
            get_metrics().rag_refusals += 1
            return RetrievalResult(insufficient=True, reason="Aucun document indexé.")

        query_vector = (await self.embedder.embed([question]))[0]
        # On sur-récupère pour pouvoir dédupliquer par source puis re-tronquer.
        candidates = self.store.query(query_vector, top_k=max(k * 4, k))
        selected: list = []
        seen_sources: set[str] = set()
        for candidate in candidates:
            if candidate.score < minimum:
                continue
            if candidate.source_id in seen_sources:
                continue
            seen_sources.add(candidate.source_id)
            selected.append(candidate)
            if len(selected) >= k:
                break

        if not selected:
            get_metrics().rag_refusals += 1
            return RetrievalResult(
                insufficient=True, reason="Aucun extrait au-dessus du seuil de similarité."
            )
        return RetrievalResult(chunks=selected, insufficient=False)
