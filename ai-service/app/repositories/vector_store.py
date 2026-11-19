"""Abstraction vector store : mémoire par défaut, ChromaDBoptionnel.

ChromaDB n'est PAS une dépendance obligatoire : l'import est protégé et le
service démarre en mode dégradé (mémoire) si le paquet est absent.
"""

from __future__ import annotations

import math
from abc import ABC, abstractmethod
from typing import Any

from ..core.config import Settings
from ..models.documents import DocumentChunk, RetrievedChunk


class VectorStoreUnavailableError(RuntimeError):
    """ChromaDB demandé mais indisponible (paquet absent ou erreur d'index)."""


def cosine_similarity(left: list[float], right: list[float]) -> float:
    """Similarité cosinus pure Python (pas de dépendance numpy)."""
    if not left or not right or len(left) != len(right):
        return 0.0
    dot = sum(a * b for a, b in zip(left, right))
    norm_left = math.sqrt(sum(a * a for a in left))
    norm_right = math.sqrt(sum(b * b for b in right))
    if norm_left == 0.0 or norm_right == 0.0:
        return 0.0
    return dot / (norm_left * norm_right)


class VectorStore(ABC):
    @abstractmethod
    def add(self, chunks: list[DocumentChunk]) -> None: ...

    @abstractmethod
    def query(self, embedding: list[float], top_k: int) -> list[RetrievedChunk]: ...

    @abstractmethod
    def has_content_hash(self, content_hash: str) -> bool: ...

    @abstractmethod
    def count(self) -> int: ...

    @abstractmethod
    def clear(self) -> None: ...


class InMemoryVectorStore(VectorStore):
    """Stockage vectoriel en mémoire, utilisé par défaut et dans les tests."""

    def __init__(self) -> None:
        self._chunks: dict[str, DocumentChunk] = {}

    def add(self, chunks: list[DocumentChunk]) -> None:
        for chunk in chunks:
            self._chunks[chunk.chunk_id] = chunk

    def query(self, embedding: list[float], top_k: int) -> list[RetrievedChunk]:
        scored: list[RetrievedChunk] = []
        for chunk in self._chunks.values():
            if chunk.embedding is None:
                continue
            scored.append(RetrievedChunk(chunk=chunk, score=cosine_similarity(embedding, chunk.embedding)))
        scored.sort(key=lambda item: (-item.score, item.chunk.chunk_id))
        return scored[: max(0, top_k)]

    def has_content_hash(self, content_hash: str) -> bool:
        return any(str(chunk.metadata.get("content_hash")) == content_hash for chunk in self._chunks.values())

    def count(self) -> int:
        return len(self._chunks)

    def clear(self) -> None:
        self._chunks.clear()

    def all_chunks(self) -> list[DocumentChunk]:
        return list(self._chunks.values())


class ChromaVectorStore(VectorStore):
    """Adapter ChromaDBoptionnel (pip install chromadb)."""

    def __init__(self, persist_dir: str, collection_name: str) -> None:
        try:
            import chromadb  # type: ignore[import-not-found]
        except ImportError as exc:  # pragma: no cover - dépend de l'environnement
            raise VectorStoreUnavailableError(
                "ChromaDB n'est pas installé (pip install chromadb) ou utiliser CHROMA_ENABLED=false."
            ) from exc
        try:
            self._client = chromadb.PersistentClient(path=persist_dir)
            self._collection = self._client.get_or_create_collection(name=collection_name)
        except Exception as exc:  # pragma: no cover - dépend de l'environnement
            raise VectorStoreUnavailableError("ChromaDB indisponible.") from exc

    def add(self, chunks: list[DocumentChunk]) -> None:
        if not chunks:
            return
        try:
            self._collection.upsert(
                ids=[c.chunk_id for c in chunks],
                documents=[c.text for c in chunks],
                embeddings=[c.embedding or [] for c in chunks],
                metadatas=[dict(c.metadata) for c in chunks],
            )
        except Exception as exc:
            raise VectorStoreUnavailableError("Échec upsert ChromaDB.") from exc

    def query(self, embedding: list[float], top_k: int) -> list[RetrievedChunk]:
        if top_k <= 0:
            return []
        try:
            result = self._collection.query(
                query_embeddings=[embedding], n_results=top_k, include=["documents", "metadatas", "distances"]
            )
        except Exception as exc:
            raise VectorStoreUnavailableError("Échec requête ChromaDB.") from exc
        ids = (result.get("ids") or [[]])[0]
        documents = (result.get("documents") or [[]])[0]
        metadatas = (result.get("metadatas") or [[]])[0]
        distances = (result.get("distances") or [[]])[0]
        output: list[RetrievedChunk] = []
        for index, chunk_id in enumerate(ids):
            metadata = metadatas[index] if index < len(metadatas) else {}
            text = documents[index] if index < len(documents) else ""
            distance = distances[index] if index < len(distances) else 1.0
            chunk = DocumentChunk(
                chunk_id=str(chunk_id),
                source_id=str(metadata.get("source_id", chunk_id)),
                text=str(text),
                metadata=dict(metadata),
                embedding=list(embedding),
            )
            output.append(RetrievedChunk(chunk=chunk, score=1.0 - float(distance)))
        return output

    def has_content_hash(self, content_hash: str) -> bool:
        try:
            found = self._collection.get(where={"content_hash": content_hash}, limit=1)
        except Exception as exc:
            raise VectorStoreUnavailableError("Échec dédup ChromaDB.") from exc
        return bool(found.get("ids"))

    def count(self) -> int:
        try:
            return int(self._collection.count())
        except Exception as exc:
            raise VectorStoreUnavailableError("Échec comptage ChromaDB.") from exc

    def clear(self) -> None:
        try:
            self._collection.delete(where={})
        except Exception as exc:
            raise VectorStoreUnavailableError("Échec purge ChromaDB.") from exc


_vector_store: VectorStore | None = None


def create_vector_store(settings: Settings) -> VectorStore:
    """Fabrique le store selon la configuration, avec repli mémoire."""
    global _vector_store
    if settings.CHROMA_ENABLED:
        _vector_store = ChromaVectorStore(settings.CHROMA_PERSIST_DIR, settings.CHROMA_COLLECTION)
    else:
        _vector_store = InMemoryVectorStore()
    return _vector_store


def get_vector_store(settings: Settings | None = None) -> VectorStore:
    global _vector_store
    if _vector_store is None:
        if settings is not None:
            _vector_store = create_vector_store(settings)
        else:
            _vector_store = InMemoryVectorStore()
    return _vector_store


def reset_vector_store() -> None:
    global _vector_store
    _vector_store = None
