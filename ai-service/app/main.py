"""Point d'entrée FastAPI du service IA SkinBeauty / DeepSkyn."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI

from .api.v1.router import router as v1_router
from .core.config import get_settings
from .core.errors import register_exception_handlers
from .core.middleware import install_middleware
from .repositories.conversation_store import get_conversation_store
from .repositories.vector_store import get_vector_store

logger = logging.getLogger("ai.main")


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    # Aucun appel bloquant à Ollama au démarrage : health est à la demande.
    # Le store conversationnel est ouvert ici : un chemin non inscriptible
    # (volume root-only, par exemple) fait échouer le démarrage au lieu de
    # transformer la première requête en 500.
    get_vector_store(settings)
    get_conversation_store()
    logger.info(
        "ai_service_demarre version=%s auth=%s ollama=%s chroma=%s",
        settings.AI_VERSION,
        "enabled" if settings.AI_AUTH_ENABLED else "DEV_DISABLED",
        "enabled" if settings.OLLAMA_ENABLED else "disabled",
        "enabled" if settings.CHROMA_ENABLED else "memory",
    )
    yield
    logger.info("ai_service_arrete")


def create_app() -> FastAPI:
    app = FastAPI(
        title="SkinBeauty AI Service",
        description="Assistant explicatif FR/EN/AR, RAG sourcé et contrôle qualité image (sans diagnostic).",
        version=get_settings().AI_VERSION,
        lifespan=lifespan,
    )
    install_middleware(app)
    register_exception_handlers(app)
    app.include_router(v1_router)
    return app


app = create_app()
