"""Limiteur Redis optionnel : clé partagée, TTL, 429 inchangé, fail-open limité."""

from __future__ import annotations

import math
from collections import defaultdict

import pytest

from app.core import rate_limit
from app.core.config import Settings
from app.core.errors import AIError
from app.core.rate_limit import (
    RedisSlidingWindowLimiter,
    SlidingWindowLimiter,
    get_rate_limiter,
    redis_key,
)
from tests.test_vision import make_png

QUESTION = "Le rétinol peut irriter les peaux sensibles."


class FakeRedis:
    """Client redis-py minimal : exécute la sémantique du script Lua en mémoire."""

    def __init__(self) -> None:
        self.store: dict[str, list[tuple[int, str]]] = defaultdict(list)
        self.ttls: dict[str, int] = {}
        self.keys_seen: list[str] = []
        self.calls = 0

    def eval(self, script, numkeys, key, now_ms, window_ms, limit, member):
        assert "ZREMRANGEBYSCORE" in script and "PEXPIRE" in script
        self.calls += 1
        self.keys_seen.append(key)
        entries = self.store[key]
        entries[:] = [(score, value) for score, value in entries if score > now_ms - window_ms]
        if len(entries) >= limit:
            oldest = min(score for score, _ in entries)
            retry = max(1, math.ceil((oldest + window_ms - now_ms) / 1000))
            return [0, retry]
        entries.append((now_ms, member))
        self.ttls[key] = window_ms  # traduction de PEXPIRE
        return [1, 0]


class BrokenRedis:
    def eval(self, *args, **kwargs):
        raise ConnectionError("redis indisponible")


def limited_settings(**overrides) -> Settings:
    values = {
        "AI_RATE_LIMIT_CHAT_PER_MINUTE": 2,
        "AI_RATE_LIMIT_VISION_PER_MINUTE": 2,
        "AI_RATE_LIMIT_WINDOW_SECONDS": 60,
    }
    values.update(overrides)
    return Settings(
        _env_file=None,
        OLLAMA_ENABLED=False,
        AI_AUTH_ENABLED=False,
        AI_ENVIRONMENT="test",
        **values,
    )


def test_redis_key_is_shared_and_never_contains_raw_sub():
    key = redis_key("chat", "sub-alice")
    assert key.startswith("ai:ratelimit:v1:chat:")
    assert "sub-alice" not in key
    assert key == redis_key("chat", "sub-alice")
    assert key != redis_key("vision", "sub-alice")


def test_shared_key_ttl_and_unchanged_429():
    fake = FakeRedis()
    first = RedisSlidingWindowLimiter(fake)
    second = RedisSlidingWindowLimiter(fake)  # autre réplica / processus

    first.check("chat", "sub-alice", 2, 60)
    first.check("chat", "sub-alice", 2, 60)
    assert fake.ttls[redis_key("chat", "sub-alice")] == 60_000
    assert second.check("vision", "sub-alice", 2, 60) is None  # bucket indépendant

    with pytest.raises(AIError) as excinfo:
        second.check("chat", "sub-alice", 2, 60)
    error = excinfo.value
    assert error.status_code == 429
    assert error.code == "RATE_LIMITED"
    assert error.retryable is True
    assert error.details[0]["field"] == "retry_after"
    assert error.details[0]["reason"].isdigit()
    assert "sub-alice" not in " ".join(fake.keys_seen)


async def test_endpoint_uses_redis_and_keeps_429_envelope(make_client, monkeypatch):
    fake = FakeRedis()
    monkeypatch.setattr(rate_limit, "_create_redis_client", lambda settings: fake)
    client = make_client(limited_settings(AI_REDIS_URL="redis://fake"))

    for _ in range(2):
        assert (await client.post("/api/v1/ai/chat", json={"message": QUESTION})).status_code == 200
    limited = await client.post("/api/v1/ai/chat", json={"message": QUESTION})
    assert limited.status_code == 429
    assert limited.json()["code"] == "RATE_LIMITED"
    assert limited.json()["details"][0]["field"] == "retry_after"
    assert QUESTION not in limited.text
    assert fake.calls == 3


def test_without_url_the_memory_limiter_is_used(monkeypatch):
    calls: list[object] = []
    monkeypatch.setattr(rate_limit, "_create_redis_client", lambda settings: calls.append(settings))

    limiter = get_rate_limiter(limited_settings())
    assert isinstance(limiter, SlidingWindowLimiter)
    assert calls == []
    limiter.check("chat", "sub-local", 1, 60)
    with pytest.raises(AIError) as excinfo:
        limiter.check("chat", "sub-local", 1, 60)
    assert excinfo.value.status_code == 429


def test_redis_connection_error_falls_back_to_memory(monkeypatch):
    def unavailable(settings):
        raise ConnectionError("pas de redis")

    monkeypatch.setattr(rate_limit, "_create_redis_client", unavailable)
    limiter = get_rate_limiter(limited_settings(AI_REDIS_URL="redis://down"))
    assert isinstance(limiter, SlidingWindowLimiter)
    limiter.check("chat", "sub-x", 1, 60)
    with pytest.raises(AIError) as excinfo:
        limiter.check("chat", "sub-x", 1, 60)
    assert excinfo.value.code == "RATE_LIMITED"


def test_eval_failure_is_fail_open_only_for_the_limiter():
    limiter = RedisSlidingWindowLimiter(BrokenRedis())
    for _ in range(5):
        limiter.check("chat", "sub-x", 1, 60)  # aucune exception : requête autorisée


async def test_eval_failure_never_breaks_the_endpoint(make_client, monkeypatch):
    monkeypatch.setattr(rate_limit, "_create_redis_client", lambda settings: BrokenRedis())
    client = make_client(limited_settings(AI_REDIS_URL="redis://down", AI_RATE_LIMIT_CHAT_PER_MINUTE=1))

    for _ in range(2):
        response = await client.post("/api/v1/ai/chat", json={"message": QUESTION})
        assert response.status_code == 200


async def test_vision_upload_still_flows_through_redis_limiter(make_client, monkeypatch):
    fake = FakeRedis()
    monkeypatch.setattr(rate_limit, "_create_redis_client", lambda settings: fake)
    client = make_client(limited_settings(AI_REDIS_URL="redis://fake", AI_RATE_LIMIT_VISION_PER_MINUTE=1))

    def post_vision():
        files = [("files", ("photo.png", make_png(10, 10), "image/png"))]
        return client.post("/api/v1/ai/vision/analyze", files=files, data={"imageConsent": "true", "language": "fr"})

    assert (await post_vision()).status_code == 200
    limited = await post_vision()
    assert limited.status_code == 429
    assert limited.json()["code"] == "RATE_LIMITED"
