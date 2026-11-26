"""Limitation par `sub` : 429, fenêtre glissante, isolation et configuration."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.core.config import Settings
from app.core.errors import AIError
from app.core.middleware import get_metrics
from app.core.rate_limit import SlidingWindowLimiter, get_rate_limiter
from app.core.security import AuthContext

from tests.test_vision import make_png

QUESTION = "Le rétinol peut irriter les peaux sensibles."


def limited_settings(**overrides) -> Settings:
    """Quotas bas + aucun réseau : chaque requête suit le même chemin qu'en prod."""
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


async def test_chat_third_request_is_rate_limited_without_echoing_prompt(make_client):
    client = make_client(limited_settings())

    for _ in range(2):
        assert (await client.post("/api/v1/ai/chat", json={"message": QUESTION})).status_code == 200

    limited = await client.post("/api/v1/ai/chat", json={"message": QUESTION})
    assert limited.status_code == 429
    body = limited.json()
    assert body["code"] == "RATE_LIMITED"
    assert body["retryable"] is True
    assert body["details"][0]["field"] == "retry_after"
    assert body["details"][0]["reason"].isdigit()
    assert QUESTION not in limited.text


async def test_quota_is_isolated_per_sub_and_never_logged_in_metrics(make_client):
    settings = limited_settings(AI_RATE_LIMIT_CHAT_PER_MINUTE=1)
    alice = make_client(settings, auth=AuthContext(sub="sub-alice"))
    bob = make_client(settings, auth=AuthContext(sub="sub-bob"))

    assert (await alice.post("/api/v1/ai/chat", json={"message": QUESTION})).status_code == 200
    assert (await bob.post("/api/v1/ai/chat", json={"message": QUESTION})).status_code == 200
    assert (await alice.post("/api/v1/ai/chat", json={"message": QUESTION})).status_code == 429
    assert (await bob.post("/api/v1/ai/chat", json={"message": QUESTION})).status_code == 429

    rendered = get_metrics().render()
    assert "sub-alice" not in rendered
    assert "sub-bob" not in rendered


async def test_vision_quota_is_independent_from_chat_quota(make_client):
    client = make_client(limited_settings())
    for _ in range(2):
        assert (await client.post("/api/v1/ai/chat", json={"message": QUESTION})).status_code == 200
    assert (await client.post("/api/v1/ai/chat", json={"message": QUESTION})).status_code == 429

    def post_vision():
        files = [("files", ("photo.png", make_png(10, 10), "image/png"))]
        return client.post("/api/v1/ai/vision/analyze", files=files, data={"imageConsent": "true", "language": "fr"})

    for _ in range(2):
        assert (await post_vision()).status_code == 200
    limited = await post_vision()
    assert limited.status_code == 429
    assert limited.json()["code"] == "RATE_LIMITED"
    assert "photo.png" not in limited.text


def test_sliding_window_expires_old_events(monkeypatch):
    clock = [0.0]
    monkeypatch.setattr("app.core.rate_limit.time.monotonic", lambda: clock[0])
    limiter = SlidingWindowLimiter()

    limiter.check("chat", "sub", 1, 10)
    with pytest.raises(AIError) as excinfo:
        limiter.check("chat", "sub", 1, 10)
    assert excinfo.value.status_code == 429

    clock[0] = 10.0  # fenêtre écoulée : la requête est de nouveau acceptée
    limiter.check("chat", "sub", 1, 10)


def test_zero_limit_disables_the_check():
    limiter = SlidingWindowLimiter()
    for _ in range(5):
        limiter.check("chat", "sub-dev", 0, 60)
    assert get_rate_limiter() is not None


@pytest.mark.parametrize(
    "field,value",
    [
        ("AI_RATE_LIMIT_CHAT_PER_MINUTE", -1),
        ("AI_RATE_LIMIT_VISION_PER_MINUTE", -1),
        ("AI_RATE_LIMIT_WINDOW_SECONDS", 0),
    ],
)
def test_invalid_rate_configuration_rejected(field, value):
    with pytest.raises(ValidationError):
        Settings(_env_file=None, **{field: value})


def test_disabled_rate_limit_forbidden_in_production():
    with pytest.raises(ValidationError, match="limitation"):
        Settings(_env_file=None, AI_ENVIRONMENT="production", AI_RATE_LIMIT_CHAT_PER_MINUTE=0)
