from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from .common import CamelModel

SourceType = Literal["pdf", "txt", "md"]


class KnowledgeMetadata(BaseModel):
    """Métadonnées obligatoires : source non auditée = refus d'ingestion."""

    model_config = ConfigDict(extra="forbid")

    source_id: str = Field(min_length=1, max_length=120)
    title: str = Field(min_length=1, max_length=200)
    source_type: SourceType
    path_or_url: str = Field(min_length=1, max_length=500)
    version: str = Field(min_length=1, max_length=40)
    language: Literal["fr", "en", "ar"]
    section: str = Field(default="général", max_length=120)
    license: str = Field(min_length=1, max_length=120)
    validated_by: str = Field(min_length=1, max_length=120)


class IngestResponse(CamelModel):
    job_id: str
    status: Literal["COMPLETED", "DUPLICATE"]
    source_id: str
    chunks_indexed: int
    content_hash: str
    message: str
    dev_mode: bool = False


class ChunkPreview(BaseModel):
    model_config = ConfigDict(extra="forbid")

    chunk_id: str
    source_id: str
    title: str
    score: float
    extrait: str
