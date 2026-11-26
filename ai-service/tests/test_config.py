"""Configuration : valeurs sûres par défaut et validation au démarrage."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.core.config import Settings, get_settings, reload_settings


def test_default_ollama_values():
    settings = Settings(_env_file=None)
    assert settings.OLLAMA_BASE_URL == "http://ollama:11434"
    assert settings.OLLAMA_CHAT_MODEL == "llama3.1:8b"
    assert settings.OLLAMA_EMBEDDING_MODEL == "nomic-embed-text"
    assert settings.OLLAMA_TIMEOUT_SECONDS == 45.0
    assert settings.OLLAMA_MAX_RETRIES == 2
    assert settings.OLLAMA_TEMPERATURE == 0.2
    assert settings.OLLAMA_ENABLED is True


def test_default_rag_values():
    settings = Settings(_env_file=None)
    assert settings.RAG_TOP_K == 5
    assert settings.RAG_MIN_SIMILARITY == 0.35
    assert settings.RAG_CHUNK_TOKENS == 800
    assert settings.RAG_CHUNK_OVERLAP == 120
    assert settings.CHROMA_ENABLED is False


def test_no_secret_hardcoded_by_default():
    settings = Settings(_env_file=None)
    assert settings.AI_JWT_PUBLIC_KEY == ""
    assert settings.AI_JWKS_URL == ""
    assert settings.AI_AUTH_ENABLED is True
    assert settings.AI_DEV_SUB == "dev-local-sub"


def test_environment_overrides(monkeypatch):
    monkeypatch.setenv("OLLAMA_BASE_URL", "http://ollama.local:11434/")
    monkeypatch.setenv("RAG_TOP_K", "3")
    settings = Settings(_env_file=None)
    assert settings.OLLAMA_BASE_URL == "http://ollama.local:11434"
    assert settings.RAG_TOP_K == 3


@pytest.mark.parametrize("field,value", [
    ("OLLAMA_TIMEOUT_SECONDS", 0),
    ("OLLAMA_MAX_RETRIES", 0),
    ("RAG_TOP_K", 0),
    ("OLLAMA_TEMPERATURE", 1.5),
    ("RAG_CHUNK_OVERLAP", 900),
])
def test_invalid_numeric_values_rejected(field, value):
    with pytest.raises(ValidationError):
        Settings(_env_file=None, **{field: value})


def test_auth_cannot_be_disabled_in_production():
    with pytest.raises(ValidationError, match="production"):
        Settings(_env_file=None, AI_AUTH_ENABLED=False, AI_ENVIRONMENT="production")


def test_invalid_ollama_url_rejected():
    with pytest.raises(ValidationError, match="http"):
        Settings(_env_file=None, OLLAMA_BASE_URL="ollama:11434")


def test_reload_settings_cache():
    first = get_settings()
    second = reload_settings()
    assert second is get_settings()
    assert first is not second
