from __future__ import annotations

from typing import Literal

from pydantic import Field

from .common import CamelModel


class QualityCheck(CamelModel):
    name: str
    passed: bool | None  # None = vérification non disponible (OpenCV absent)
    detail: str


class ImageQuality(CamelModel):
    status: Literal["ACCEPTED", "REJECTED", "PARTIAL"]
    checks: list[QualityCheck] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)


class VisionAnalysisResponse(CamelModel):
    """Contrat vision : aucun score, aucune pathologie, aucun âge de peau."""

    analysis_id: str
    status: Literal["QUALITY_ONLY"]
    image_quality: ImageQuality
    detected_features: list = Field(default_factory=list)
    confidence: None = None
    model_version: str = "none"
    limitations: list[str] = Field(default_factory=list)
    explanation: str
    recommendations: list[str] = Field(default_factory=list)
    # La question est reçue pour la UX, jamais interprétée comme une image.
    question_received: bool = False
    question_status: Literal["NOT_INTERPRETED"] = "NOT_INTERPRETED"
    created_at: str
    dev_mode: bool = False
