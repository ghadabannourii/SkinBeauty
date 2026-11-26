"""Fixtures partagées : settings de test, client ASGI, LLM mocké, corpus minimal."""

from __future__ import annotations

import time
from typing import Any
from uuid import uuid4

import httpx
import jwt
import pytest
from fastapi import Request

from app.core.config import Settings
from app.core.middleware import get_metrics
from app.core.rate_limit import reset_rate_limiter
from app.core.security import AuthContext, configure_jwks_fetcher, get_auth_context
from app.main import app
from app.repositories.audit_log import get_audit_log
from app.repositories.conversation_store import reset_conversation_store
from app.repositories.vector_store import get_vector_store, reset_vector_store
from app.schemas.knowledge import KnowledgeMetadata
from app.services.ingestion_service import IngestionService
from app.services.ollama_client import DeterministicEmbedder, OllamaClient, reset_ollama_client
from app.tools.registry import reset_tool_registry
from app.workers.jobs import get_ingest_job_store


@pytest.fixture(autouse=True)
def reset_state():
    """Isolation stricte entre tests : aucun état applicatif résiduel."""
    app.dependency_overrides.clear()
    reset_vector_store()
    # Persistance réelle en production, isolation totale en tests : chaque cas
    # repart d'une base SQLite vierge (aucune écriture dans le dépôt).
    reset_conversation_store(":memory:")
    reset_ollama_client()
    reset_tool_registry()
    reset_rate_limiter()
    get_metrics().reset()
    get_audit_log().clear()
    get_ingest_job_store().clear()
    configure_jwks_fetcher(None)
    yield
    app.dependency_overrides.clear()


@pytest.fixture
def settings() -> Settings:
    """Mode dev (auth désactivée) + Ollama désactivé : aucun réseau."""
    return Settings(
        _env_file=None,
        OLLAMA_ENABLED=False,
        AI_AUTH_ENABLED=False,
        AI_ENVIRONMENT="test",
    )


@pytest.fixture
def auth_settings() -> Settings:
    """JWT HS256 de test : jamais utilisé en production (voir README)."""
    return Settings(
        _env_file=None,
        OLLAMA_ENABLED=False,
        AI_AUTH_ENABLED=True,
        AI_ENVIRONMENT="test",
        AI_JWT_ALGORITHM="HS256",
        AI_JWT_PUBLIC_KEY="unittest-secret-not-a-production-key",
        AI_JWT_ISSUER="http://keycloak:8099/realms/SkinBeautyRealm",
        AI_JWT_AUDIENCE="skinbeauty-frontend",
    )


@pytest.fixture
def make_client():
    """Fabrique de clients ASGI ; aucun serveur réel."""

    clients: list[httpx.AsyncClient] = []
    test_auths: dict[str, AuthContext] = {}

    def factory(
        test_settings: Settings,
        *,
        auth: AuthContext | None = None,
        headers: dict[str, str] | None = None,
    ) -> httpx.AsyncClient:
        from app.core.config import get_settings

        app.dependency_overrides[get_settings] = lambda: test_settings
        final_headers = dict(headers or {})
        if auth is not None:
            # Chaque client porte son propre jeton de test : l'override lit
            # l'en-tête de la requête, ce qui isole réellement les sub entre
            # deux clients créés dans le même test (cas IDOR).
            token = f"test-auth-{uuid4()}"
            test_auths[token] = auth
            final_headers["X-Test-Auth"] = token

            def resolve_test_auth(request: Request) -> AuthContext:
                return test_auths[request.headers["X-Test-Auth"]]

            app.dependency_overrides[get_auth_context] = resolve_test_auth
        client = httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
            headers=final_headers,
        )
        clients.append(client)
        return client

    yield factory
    test_auths.clear()
    app.dependency_overrides.clear()


@pytest.fixture
def dev_client(make_client, settings):
    """Client en mode dev (sub unique, devMode=true)."""
    return make_client(settings)


@pytest.fixture
def token_factory(auth_settings):
    def make(
        sub: str = "sub-alice",
        roles: list[str] | None = None,
        *,
        expires_in: int = 600,
        **overrides: Any,
    ) -> str:
        now = int(time.time())
        claims: dict[str, Any] = {
            "sub": sub,
            "exp": now + expires_in,
            "iat": now,
            "iss": auth_settings.AI_JWT_ISSUER,
            "aud": auth_settings.AI_JWT_AUDIENCE,
            "realm_access": {"roles": roles if roles is not None else ["user"]},
        }
        claims.update(overrides)
        return jwt.encode(claims, auth_settings.AI_JWT_PUBLIC_KEY, algorithm="HS256")

    return make


@pytest.fixture
def mock_llm(monkeypatch):
    """Remplace TOUT appel Ollama par une réponse déterministe."""
    calls: list[list[dict[str, str]]] = []

    async def fake_chat(self, messages, temperature=None):
        calls.append(messages)
        return "Le rétinol peut irriter les peaux sensibles. [skin-doc]"

    async def fake_health(self):
        return {"available": True, "models": [self.settings.OLLAMA_CHAT_MODEL, self.settings.OLLAMA_EMBEDDING_MODEL]}

    monkeypatch.setattr(OllamaClient, "chat", fake_chat)
    monkeypatch.setattr(OllamaClient, "health", fake_health)
    return calls


@pytest.fixture
async def seeded_store(settings):
    """Corpus minimal pour que le RAG récupère réellement un chunk."""
    store = get_vector_store(settings)
    service = IngestionService(settings, store, DeterministicEmbedder())
    metadata = KnowledgeMetadata(
        source_id="skin-doc",
        title="Fiche rétinol",
        source_type="txt",
        path_or_url="unit-test://fiche",
        version="1.0",
        language="fr",
        license="test-interne",
        validated_by="unittest",
    )
    text = (
        b"Le retinol peut irriter les peaux sensibles. "
        b"Le moteur de regles determine les conflits d'ingredients."
    )
    result = await service.ingest(text, "fiche.txt", metadata)
    assert result.chunk_count == 1
    return store
