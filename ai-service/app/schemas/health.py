from __future__ import annotations

from pydantic import Field

from .common import CamelModel


class OllamaHealthDto(CamelModel):
    available: bool
    models: list[str] = Field(default_factory=list)
    reason: str | None = None


class ChromaHealthDto(CamelModel):
    available: bool
    collection: str
    chunks: int = 0
    reason: str | None = None


class HealthResponse(CamelModel):
    status: str  # UP | DEGRADED
    ollama: OllamaHealthDto
    chroma: ChromaHealthDto
    degraded: bool
    version: str
    dev_mode: bool = False
