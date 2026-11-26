from __future__ import annotations

from typing import Literal

from pydantic import Field

from ..services.safety_service import Language
from .common import CamelModel, Citation


class ConflictFactDto(CamelModel):
    ingredient_a: str = Field(min_length=1, max_length=80)
    ingredient_b: str = Field(min_length=1, max_length=80)
    severity: Literal["low", "medium", "high"]
    recommendation: str = Field(min_length=1, max_length=300)


class AnalysisSnapshotDto(CamelModel):
    """Faits transmis par la source de vérité (profil-ms / routine-ms)."""

    skin_type: Literal["I", "II", "III", "IV", "V", "VI"] | None = None
    skin_score: int | None = Field(default=None, ge=0, le=100)
    conflicts: list[ConflictFactDto] = Field(default_factory=list, max_length=30)
    rule_version: str | None = Field(default=None, max_length=60)


class ExplainRequest(CamelModel):
    analysis_id: str | None = Field(default=None, max_length=120)
    routine_id: str | None = Field(default=None, max_length=120)
    language: Language
    snapshot: AnalysisSnapshotDto | None = None


class ExplanationResponse(CamelModel):
    analysis_id: str | None
    routine_id: str | None
    text: str
    language: Language
    status: Literal["EXPLAINED", "INSUFFICIENT_EVIDENCE"]
    citations: list[Citation] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)
    rule_version: str
    model_version: str
    degraded: bool = False
    dev_mode: bool = False
