"""Configuration centralisée (Pydantic v2 BaseSettings).

Toutes les variables d'environnement sont listées dans .env.example.
Aucun secret n'est codé en dur : les clés de vérification JWT sont vides par
défaut et le service échoue fermé si l'authentification est activée sans clé.
"""

from __future__ import annotations

from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Valeur partagée avec le repository conversationnel (singleton sans settings
# injectés). Les tests peuvent imposer `AI_CONVERSATIONS_DB=:memory:`.
DEFAULT_CONVERSATIONS_DB = "./data/conversations.sqlite3"


class Settings(BaseSettings):
    """Paramètres de l'AI service. Les noms de champs sont les noms d'env."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # --- Ollama ---------------------------------------------------------
    OLLAMA_BASE_URL: str = "http://ollama:11434"
    OLLAMA_CHAT_MODEL: str = "llama3.1:8b"
    OLLAMA_EMBEDDING_MODEL: str = "nomic-embed-text"
    OLLAMA_TIMEOUT_SECONDS: float = 45.0
    OLLAMA_MAX_RETRIES: int = 2
    OLLAMA_TEMPERATURE: float = 0.2
    OLLAMA_ENABLED: bool = True
    OLLAMA_KEEP_ALIVE: str = "5m"

    # --- ChromaDB / RAG -------------------------------------------------
    CHROMA_PERSIST_DIR: str = "./.chroma"
    CHROMA_COLLECTION: str = "skin_knowledge_v1"
    CHROMA_ENABLED: bool = False  # stockage mémoire par défaut (tests/CI)
    RAG_TOP_K: int = 5
    RAG_MIN_SIMILARITY: float = 0.35
    RAG_CHUNK_TOKENS: int = 800
    RAG_CHUNK_OVERLAP: int = 120
    RAG_MAX_SOURCE_BYTES: int = 2_000_000
    RAG_MAX_CONTEXT_CHARS: int = 12_000

    # --- Authentification / identité ------------------------------------
    AI_AUTH_ENABLED: bool = True
    AI_JWT_PUBLIC_KEY: str = ""  # PEM (ou secret pour HS256 en test uniquement)
    AI_JWKS_URL: str = ""
    AI_JWT_ALGORITHM: str = "RS256"
    AI_JWT_ISSUER: str = ""
    AI_JWT_AUDIENCE: str = ""
    AI_DEV_SUB: str = "dev-local-sub"  # UNIQUEMENT si AI_AUTH_ENABLED=false
    AI_ENVIRONMENT: Literal["dev", "test", "staging", "production"] = "dev"

    # --- Limites opérationnelles ----------------------------------------
    # Persistance conversationnelle : SQLite stdlib, aucun driver supplémentaire.
    # `AI_CONVERSATIONS_DB=:memory:` reste disponible pour les tests isolés.
    AI_CONVERSATIONS_DB: str = DEFAULT_CONVERSATIONS_DB

    # Limitation par `sub` (0 = désactivé, uniquement hors production).
    # Valeurs hautes par défaut : les suites de tests ne dépendent pas d'un
    # quota arbitraire ; la production doit les réduire par environnement.
    AI_RATE_LIMIT_CHAT_PER_MINUTE: int = 60
    AI_RATE_LIMIT_VISION_PER_MINUTE: int = 20
    AI_RATE_LIMIT_WINDOW_SECONDS: float = 60.0
    # Redis optionnel : vide = limiteur mémoire local par processus.
    # Le driver `redis` est importé paresseusement : aucune dépendance pip
    # supplémentaire n'est requise pour les tests ni pour le mode local.
    AI_REDIS_URL: str = ""
    AI_REDIS_DB: int = 0

    AI_MAX_MESSAGE_CHARS: int = 4_000
    AI_MAX_HISTORY_TURNS: int = 10
    AI_TOOLS_ENABLED: bool = True
    AI_CIRCUIT_BREAKER_THRESHOLD: int = 3
    AI_CIRCUIT_BREAKER_COOLDOWN_SECONDS: float = 30.0
    AI_VERSION: str = "0.1.0-foundations"

    # --- Stockage privé des images (optionnel, hors du contrat vision) ----
    # Config incomplète = aucun stockage ; le comportement QUALITY_ONLY reste
    # identique. Aucun secret n'est codé en dur (voir .env.example).
    AI_STORAGE_ENABLED: bool = False
    AI_STORAGE_ENDPOINT: str = ""
    AI_STORAGE_BUCKET: str = ""
    AI_STORAGE_ACCESS_KEY: str = ""
    AI_STORAGE_SECRET_KEY: str = ""

    @field_validator("OLLAMA_BASE_URL")
    @classmethod
    def _check_url(cls, value: str) -> str:
        if not value.startswith(("http://", "https://")):
            raise ValueError("OLLAMA_BASE_URL doit être une URL http(s)")
        return value.rstrip("/")

    @field_validator("AI_REDIS_URL")
    @classmethod
    def _check_redis_url(cls, value: str) -> str:
        if value and not value.startswith(("redis://", "rediss://")):
            raise ValueError("AI_REDIS_URL doit être une URL redis:// ou rediss://")
        return value

    @field_validator("AI_STORAGE_ENDPOINT")
    @classmethod
    def _check_storage_endpoint(cls, value: str) -> str:
        if value and not value.startswith(("http://", "https://")):
            raise ValueError("AI_STORAGE_ENDPOINT doit être une URL http(s)")
        return value.rstrip("/") if value else value

    @field_validator("AI_REDIS_DB")
    @classmethod
    def _redis_db(cls, value: int) -> int:
        if not 0 <= value <= 15:
            raise ValueError("AI_REDIS_DB doit être dans [0, 15]")
        return value

    @field_validator("OLLAMA_TIMEOUT_SECONDS", "AI_CIRCUIT_BREAKER_COOLDOWN_SECONDS")
    @classmethod
    def _positive_float(cls, value: float) -> float:
        if value <= 0:
            raise ValueError("la valeur doit être strictement positive")
        return value

    @field_validator("OLLAMA_MAX_RETRIES", "AI_CIRCUIT_BREAKER_THRESHOLD", "RAG_TOP_K", "RAG_CHUNK_TOKENS")
    @classmethod
    def _positive_int(cls, value: int) -> int:
        if value < 1:
            raise ValueError("la valeur doit être >= 1")
        return value

    @field_validator("OLLAMA_TEMPERATURE")
    @classmethod
    def _temperature(cls, value: float) -> float:
        if not 0.0 <= value <= 1.0:
            raise ValueError("OLLAMA_TEMPERATURE doit être dans [0, 1]")
        return value

    @field_validator("RAG_MIN_SIMILARITY")
    @classmethod
    def _similarity(cls, value: float) -> float:
        if not -1.0 <= value <= 1.0:
            raise ValueError("RAG_MIN_SIMILARITY doit être dans [-1, 1]")
        return value

    @field_validator("RAG_CHUNK_OVERLAP")
    @classmethod
    def _overlap(cls, value: int) -> int:
        if value < 0:
            raise ValueError("RAG_CHUNK_OVERLAP doit être >= 0")
        return value

    @field_validator("AI_MAX_MESSAGE_CHARS", "AI_MAX_HISTORY_TURNS", "RAG_MAX_SOURCE_BYTES", "RAG_MAX_CONTEXT_CHARS")
    @classmethod
    def _positive_limits(cls, value: int) -> int:
        if value < 1:
            raise ValueError("la limite doit être >= 1")
        return value

    @field_validator("AI_RATE_LIMIT_CHAT_PER_MINUTE", "AI_RATE_LIMIT_VISION_PER_MINUTE")
    @classmethod
    def _non_negative_rate(cls, value: int) -> int:
        if value < 0:
            raise ValueError("un quota ne peut pas être négatif")
        return value

    @field_validator("AI_RATE_LIMIT_WINDOW_SECONDS")
    @classmethod
    def _positive_window(cls, value: float) -> float:
        if value <= 0:
            raise ValueError("la fenêtre de limitation doit être strictement positive")
        return value

    @model_validator(mode="after")
    def _coherence(self) -> "Settings":
        if self.RAG_CHUNK_OVERLAP >= self.RAG_CHUNK_TOKENS:
            raise ValueError("RAG_CHUNK_OVERLAP doit être inférieur à RAG_CHUNK_TOKENS")
        if not self.AI_AUTH_ENABLED and self.AI_ENVIRONMENT == "production":
            raise ValueError("AI_AUTH_ENABLED=false est interdit en production")
        if self.AI_ENVIRONMENT == "production" and (
            self.AI_RATE_LIMIT_CHAT_PER_MINUTE == 0 or self.AI_RATE_LIMIT_VISION_PER_MINUTE == 0
        ):
            raise ValueError("désactiver la limitation de requêtes est interdit en production")
        if not self.AI_DEV_SUB.strip():
            raise ValueError("AI_DEV_SUB ne peut pas être vide")
        return self

    @property
    def dev_mode(self) -> bool:
        """Vrai uniquement quand l'authentification est désactivée (dev/CI)."""
        return not self.AI_AUTH_ENABLED


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Settings process-wide ; remplacez le cache dans les tests si besoin."""
    return Settings()


def reload_settings() -> Settings:
    """Recharge la configuration (utile en tests, jamais en production)."""
    get_settings.cache_clear()
    return get_settings()
