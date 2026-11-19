"""Enveloppe d'erreur uniforme : detail / code / request_id.

Aucun corps d'erreur ne contient de prompt, de token ou de donnée de santé.
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger("ai.errors")


class AIError(Exception):
    """Erreur applicative contrôlée, convertie en enveloppe JSON."""

    def __init__(
        self,
        status_code: int,
        code: str,
        detail: str,
        *,
        retryable: bool = False,
        details: list[dict[str, str]] | None = None,
    ) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.code = code
        self.detail = detail
        self.retryable = retryable
        self.details = details or []


class OllamaUnavailableError(AIError):
    """Ollama absent / timeout : aucune réponse invention n'est produite."""

    def __init__(self, detail: str = "Le moteur de langage local est indisponible.") -> None:
        super().__init__(503, "SERVICE_UNAVAILABLE", detail, retryable=True)


class InsufficientEvidenceError(AIError):
    """RAG : pas de source au-dessus du seuil, ou fait d'entrée absent."""

    def __init__(self, detail: str = "Contexte source insuffisant pour répondre.") -> None:
        super().__init__(422, "INSUFFICIENT_EVIDENCE", detail)


class UpstreamDataError(AIError):
    """Les données déterministes source de vérité ne sont pas disponibles."""

    def __init__(self, detail: str = "Données source indisponibles.") -> None:
        super().__init__(422, "UPSTREAM_DATA_UNAVAILABLE", detail, retryable=True)


class ForbiddenToolError(AIError):
    """Outil non autorisé pour le rôle courant."""

    def __init__(self, detail: str = "Outil non autorisé pour ce rôle.") -> None:
        super().__init__(403, "FORBIDDEN", detail)


def envelope(
    request: Request,
    *,
    status_code: int,
    code: str,
    detail: str,
    details: list[dict[str, str]] | None = None,
    retryable: bool = False,
) -> dict:
    """Construit l'enveloppe commune (clés exactes demandées)."""
    request_id = getattr(request.state, "request_id", "unknown")
    return {
        "detail": detail,
        "code": code,
        "request_id": request_id,
        "details": details or [],
        "path": request.url.path,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "retryable": retryable,
    }


def _http_status_code(status_code: int) -> str:
    return {
        400: "VALIDATION_ERROR",
        401: "UNAUTHENTICATED",
        403: "FORBIDDEN",
        404: "NOT_FOUND",
        405: "METHOD_NOT_ALLOWED",
        409: "CONFLICT",
        415: "UNSUPPORTED_MEDIA_TYPE",
        422: "INSUFFICIENT_EVIDENCE",
        429: "RATE_LIMITED",
        500: "INTERNAL_ERROR",
        502: "UPSTREAM_ERROR",
        503: "SERVICE_UNAVAILABLE",
        504: "UPSTREAM_TIMEOUT",
    }.get(status_code, "ERROR")


def register_exception_handlers(app: FastAPI) -> None:
    """Installe les gestionnaires d'erreurs sur l'application."""

    @app.exception_handler(AIError)
    async def _ai_error(request: Request, exc: AIError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content=envelope(
                request,
                status_code=exc.status_code,
                code=exc.code,
                detail=exc.detail,
                details=exc.details,
                retryable=exc.retryable,
            ),
        )

    @app.exception_handler(RequestValidationError)
    async def _validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
        # 400 selon le contrat /api/v1 (et non le 422 par défaut de FastAPI).
        details: list[dict[str, str]] = []
        for err in exc.errors():
            location = ".".join(str(p) for p in err.get("loc", []) if p != "body")
            details.append({"field": location or "body", "reason": str(err.get("msg", "invalid"))})
        return JSONResponse(
            status_code=400,
            content=envelope(
                request,
                status_code=400,
                code="VALIDATION_ERROR",
                detail="Requête invalide.",
                details=details,
            ),
        )

    @app.exception_handler(StarletteHTTPException)
    async def _http_error(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = _http_status_code(exc.status_code)
        detail = str(exc.detail) if isinstance(exc.detail, str) else "Erreur HTTP."
        return JSONResponse(
            status_code=exc.status_code,
            content=envelope(request, status_code=exc.status_code, code=code, detail=detail),
            headers=getattr(exc, "headers", None),
        )

    @app.exception_handler(Exception)
    async def _unexpected(request: Request, exc: Exception) -> JSONResponse:
        # Log sans message brut : une exception peut contenir du contenu santé.
        logger.error("erreur_interne request_id=%s type=%s", getattr(request.state, "request_id", "unknown"), type(exc).__name__)
        return JSONResponse(
            status_code=500,
            content=envelope(
                request, status_code=500, code="INTERNAL_ERROR", detail="Erreur interne du service."
            ),
        )
