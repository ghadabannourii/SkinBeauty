"""Types de domaine pour le pipeline RAG (aucune donnée personnelle)."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


@dataclass
class DocumentChunk:
    """Chunk indexable avec métadonnées d'audit obligatoires."""

    chunk_id: str
    source_id: str
    text: str
    metadata: dict[str, Any]
    embedding: list[float] | None = None
    index: int = 0

    @property
    def title(self) -> str:
        return str(self.metadata.get("title", self.source_id))


@dataclass
class RetrievedChunk:
    """Chunk réellement récupéré, avec similarité calculée."""

    chunk: DocumentChunk
    score: float

    @property
    def chunk_id(self) -> str:
        return self.chunk.chunk_id

    @property
    def source_id(self) -> str:
        return self.chunk.source_id


@dataclass
class RetrievalResult:
    chunks: list[RetrievedChunk] = field(default_factory=list)
    insufficient: bool = True
    reason: str = "Aucune source pertinente récupérée."


@dataclass
class ConflictFact:
    """Fait déterministe issu du moteur de règles de routine-ms (lecture seule)."""

    ingredient_a: str
    ingredient_b: str
    severity: str  # low | medium | high
    recommendation: str


@dataclass
class AnalysisSnapshot:
    """Faits fournis par l'appelant (source de vérité externe), jamais devinés."""

    skin_type: str | None = None
    skin_score: int | None = None
    conflicts: list[ConflictFact] = field(default_factory=list)
    rule_version: str = "inconnue"
