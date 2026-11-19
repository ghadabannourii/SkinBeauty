"""Client Ollama httpx : timeout, retries bornés, circuit breaker, health.

Aucun téléchargement de modèle à la requête (jamais /api/pull). Les prompts ne
sont jamais journalisés ; seuls le statut et le modèle sont tracés.
"""

from __future__ import annotations

import asyncio
import logging
import re
from typing import Any, Protocol

import httpx

from ..core.circuit_breaker import CircuitBreaker, CircuitOpenError
from ..core.config import Settings
from ..core.errors import AIError, OllamaUnavailableError
from ..core.middleware import get_metrics

logger = logging.getLogger("ai.ollama")


class OllamaProtocolError(AIError):
    def __init__(self, detail: str = "Réponse inattendue du moteur local.") -> None:
        super().__init__(502, "UPSTREAM_ERROR", detail, retryable=True)


class OllamaClient:
    """Accès aux endpoints /api/chat, /api/embeddings et /api/tags."""

    def __init__(self, settings: Settings, client: httpx.AsyncClient | None = None) -> None:
        self.settings = settings
        self._injected_client = client
        self._breaker = CircuitBreaker(
            threshold=settings.AI_CIRCUIT_BREAKER_THRESHOLD,
            cooldown_seconds=settings.AI_CIRCUIT_BREAKER_COOLDOWN_SECONDS,
        )

    async def _request(self, method: str, path: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
        if not self.settings.OLLAMA_ENABLED:
            raise OllamaUnavailableError("Ollama est désactivé (OLLAMA_ENABLED=false).")
        try:
            self._breaker.check()
        except CircuitOpenError:
            raise OllamaUnavailableError("Circuit Ollama ouvert ; nouvelle tentative ultérieure.") from None

        url = f"{self.settings.OLLAMA_BASE_URL}{path}"
        last_error: Exception | None = None
        for attempt in range(self.settings.OLLAMA_MAX_RETRIES + 1):
            try:
                if self._injected_client is not None:
                    response = await self._injected_client.request(method, url, json=payload)
                else:
                    async with httpx.AsyncClient(timeout=self.settings.OLLAMA_TIMEOUT_SECONDS) as client:
                        response = await client.request(method, url, json=payload)
                if 500 <= response.status_code:
                    raise httpx.HTTPStatusError("upstream 5xx", request=response.request, response=response)
                response.raise_for_status()
                data = response.json()
                if not isinstance(data, dict):
                    raise OllamaProtocolError()
                self._breaker.record_success()
                get_metrics().ollama["success"] += 1
                return data
            except (httpx.TimeoutException, httpx.TransportError, httpx.HTTPStatusError) as exc:
                last_error = exc
                self._breaker.record_failure()
                get_metrics().ollama["failure"] += 1
                logger.warning("ollama_appel_echoue model=%s attempt=%s type=%s", self.settings.OLLAMA_CHAT_MODEL, attempt + 1, type(exc).__name__)
                if attempt < self.settings.OLLAMA_MAX_RETRIES:
                    await asyncio.sleep(0.02 * (2**attempt))  # backoff borné
            except (ValueError, OllamaProtocolError) as exc:
                last_error = exc
                self._breaker.record_failure()
                get_metrics().ollama["failure"] += 1
                break
        raise OllamaUnavailableError(f"Ollama indisponible après tentative(s) : {type(last_error).__name__ if last_error else 'inconnu'}.")

    async def health(self) -> dict[str, Any]:
        """Health NON bloquant : ne lève jamais, renvoie un état structuré."""
        if not self.settings.OLLAMA_ENABLED:
            return {"available": False, "models": [], "reason": "disabled"}
        try:
            data = await self._request("GET", "/api/tags")
            models = sorted(
                {str(item.get("name", "")) for item in data.get("models", []) if isinstance(item, dict) and item.get("name")}
            )
            return {"available": True, "models": models}
        except (AIError, Exception) as exc:  #health doit toujours répondre
            logger.warning("ollama_health_indisponible type=%s", type(exc).__name__)
            return {"available": False, "models": [], "reason": "unavailable"}

    async def chat(self, messages: list[dict[str, str]], temperature: float | None = None) -> str:
        """Génère une réponse ; ne fabrique rien si la réponse est vide."""
        payload = {
            "model": self.settings.OLLAMA_CHAT_MODEL,
            "messages": messages,
            "stream": False,
            "options": {"temperature": self.settings.OLLAMA_TEMPERATURE if temperature is None else temperature},
            "keep_alive": self.settings.OLLAMA_KEEP_ALIVE,
        }
        data = await self._request("POST", "/api/chat", payload)
        content = (data.get("message") or {}).get("content")
        if not isinstance(content, str) or not content.strip():
            raise OllamaProtocolError("Réponse LLM vide : aucune réponse n'est inventée.")
        return content

    async def embed(self, texts: list[str]) -> list[list[float]]:
        """Embeddings via le modèle configuré (un prompt par appel Ollama)."""
        vectors: list[list[float]] = []
        for text in texts:
            data = await self._request(
                "POST",
                "/api/embeddings",
                {"model": self.settings.OLLAMA_EMBEDDING_MODEL, "prompt": text},
            )
            vector = data.get("embedding")
            if not isinstance(vector, list) or not vector:
                raise OllamaProtocolError("Embedding invalide.")
            vectors.append([float(value) for value in vector])
        return vectors


class EmbeddingProvider(Protocol):
    async def embed(self, texts: list[str]) -> list[list[float]]: ...


class OllamaEmbedder:
    """Embeddings sémantiques via Ollama (modèle versionné dans la collection)."""

    def __init__(self, client: OllamaClient) -> None:
        self.client = client

    async def embed(self, texts: list[str]) -> list[list[float]]:
        return await self.client.embed(texts)


class DeterministicEmbedder:
    """Repli lexical (hashing) — PAS un modèle neuronal.

    Permet de tester et de démontrer le pipeline hors ligne. Les similarités
    obtenues sont lexicales et doivent être recalibrées avec Ollama en prod.
    """

    def __init__(self, dimensions: int = 256) -> None:
        self.dimensions = dimensions

    async def embed(self, texts: list[str]) -> list[list[float]]:
        return [self._one(text) for text in texts]

    def _one(self, text: str) -> list[float]:
        vector = [0.0] * self.dimensions
        for token in re.findall(r"\w+", text.lower(), flags=re.UNICODE):
            bucket = hash_token(token) % self.dimensions
            vector[bucket] += 1.0
        norm = sum(value * value for value in vector) ** 0.5
        if norm:
            vector = [value / norm for value in vector]
        return vector


def hash_token(token: str) -> int:
    """Hash stable entre processus (contrairement à hash() de Python)."""
    import hashlib

    return int.from_bytes(hashlib.sha256(token.encode("utf-8")).digest()[:8], "big")


def get_embedder(settings: Settings, client: OllamaClient) -> EmbeddingProvider:
    if settings.OLLAMA_ENABLED:
        return OllamaEmbedder(client)
    return DeterministicEmbedder()


_ollama_client: OllamaClient | None = None


def get_ollama_client(settings: Settings) -> OllamaClient:
    global _ollama_client
    if _ollama_client is None or _ollama_client.settings is not settings:
        _ollama_client = OllamaClient(settings)
    return _ollama_client


def reset_ollama_client() -> None:
    global _ollama_client
    _ollama_client = None
