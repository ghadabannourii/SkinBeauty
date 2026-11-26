"""Câblage des dépendances FastAPI (singletons applicatifs)."""

from __future__ import annotations

from fastapi import Depends

from ...core.config import Settings, get_settings
from ...core.security import AuthContext, get_auth_context
from ...repositories.conversation_store import ConversationStore, get_conversation_store
from ...repositories.vector_store import VectorStore, get_vector_store
from ...services.chat_service import ChatService, ExplanationService
from ...services.citation_service import CitationService
from ...services.ingestion_service import IngestionService
from ...services.ollama_client import EmbeddingProvider, OllamaClient, get_embedder, get_ollama_client
from ...services.rag_service import RagService
from ...services.retrieval_service import RetrievalService
from ...services.storage_service import StorageService
from ...services.vision_service import VisionService
from ...tools.registry import ToolRegistry, get_tool_registry


def get_ollama(settings: Settings = Depends(get_settings)) -> OllamaClient:
    return get_ollama_client(settings)


def get_embedding_provider(settings: Settings = Depends(get_settings), llm: OllamaClient = Depends(get_ollama)) -> EmbeddingProvider:
    return get_embedder(settings, llm)


def get_store(settings: Settings = Depends(get_settings)) -> VectorStore:
    return get_vector_store(settings)


def get_retrieval(
    settings: Settings = Depends(get_settings),
    store: VectorStore = Depends(get_store),
    embedder: EmbeddingProvider = Depends(get_embedding_provider),
) -> RetrievalService:
    return RetrievalService(settings, store, embedder)


def get_citation_service() -> CitationService:
    return CitationService()


def get_rag(
    settings: Settings = Depends(get_settings),
    retrieval: RetrievalService = Depends(get_retrieval),
    citations: CitationService = Depends(get_citation_service),
) -> RagService:
    return RagService(settings, retrieval, citations)


def get_registry() -> ToolRegistry:
    return get_tool_registry()


def get_conversations(settings: Settings = Depends(get_settings)) -> ConversationStore:
    store = get_conversation_store()
    # Borne configurable au premier usage (store partagé).
    store._max_history_turns = settings.AI_MAX_HISTORY_TURNS
    return store


def get_chat_service(
    settings: Settings = Depends(get_settings),
    llm: OllamaClient = Depends(get_ollama),
    rag: RagService = Depends(get_rag),
    registry: ToolRegistry = Depends(get_registry),
    conversations: ConversationStore = Depends(get_conversations),
) -> ChatService:
    return ChatService(settings, llm, rag, registry, conversations)


def get_ingestion(
    settings: Settings = Depends(get_settings),
    store: VectorStore = Depends(get_store),
    embedder: EmbeddingProvider = Depends(get_embedding_provider),
) -> IngestionService:
    return IngestionService(settings, store, embedder)


def get_explanation_service(
    settings: Settings = Depends(get_settings),
    llm: OllamaClient = Depends(get_ollama),
    retrieval: RetrievalService = Depends(get_retrieval),
    citations: CitationService = Depends(get_citation_service),
) -> ExplanationService:
    return ExplanationService(settings, llm, retrieval, citations)


def get_vision(settings: Settings = Depends(get_settings)) -> VisionService:
    return VisionService(settings)


def get_storage(settings: Settings = Depends(get_settings)) -> StorageService:
    return StorageService(settings)


__all__ = ["AuthContext", "get_auth_context"]
