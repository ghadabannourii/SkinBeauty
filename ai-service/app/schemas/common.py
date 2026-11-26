"""Socle des schémas et objets transverses."""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel


class CamelModel(BaseModel):
    """DTO camelCase côté HTTP, noms snake_case dans le code Python.

    extra='forbid' garantit qu'un ``userId`` envoyé par un client est rejeté :
    l'ownership est toujours dérivée du sub du JWT.
    """

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        extra="forbid",
    )


class Citation(BaseModel):
    """Citation validée : uniquement un chunk réellement récupéré."""

    model_config = ConfigDict(extra="forbid")

    source_id: str
    title: str
    chunk_id: str
    score: float
    extrait: str


class FieldError(BaseModel):
    field: str
    reason: str
