"""Health, corrélation et métriques sans PII."""

from __future__ import annotations

from app.core.middleware import get_metrics


async def test_health_ok_with_mocked_ollama(dev_client, mock_llm):
    response = await dev_client.get("/api/v1/ai/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "UP"
    assert body["degraded"] is False
    assert body["ollama"]["available"] is True
    assert body["version"]
    assert body["devMode"] is True
    assert body["chroma"]["collection"] == "in-memory"


async def test_health_degraded_when_ollama_disabled(dev_client):
    response = await dev_client.get("/api/v1/ai/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "DEGRADED"
    assert body["degraded"] is True
    assert body["ollama"]["available"] is False
    assert body["ollama"]["reason"] == "disabled"


async def test_strict_health_returns_503_when_degraded(dev_client):
    response = await dev_client.get("/api/v1/ai/health?strict=true")
    assert response.status_code == 503
    assert response.json()["code"] == "SERVICE_UNAVAILABLE"


async def test_health_does_not_require_auth(make_client, auth_settings, mock_llm):
    client = make_client(auth_settings)
    response = await client.get("/api/v1/ai/health")
    assert response.status_code == 200
    assert response.json()["devMode"] is False


async def test_metrics_endpoint_is_plain_text(dev_client):
    response = await dev_client.get("/api/v1/ai/metrics")
    assert response.status_code == 200
    assert "text/plain" in response.headers["content-type"]
    assert "ai_requests_total" in response.text


async def test_metrics_contain_no_pii(dev_client, seeded_store, mock_llm):
    email = "alice.secret@deepskyn.tn"
    await dev_client.post(
        "/api/v1/ai/chat",
        json={"message": f"Le rétinol peut irriter les peaux sensibles. {email}"},
    )
    metrics = get_metrics().render()
    assert email not in metrics
    assert "sub-alice" not in metrics
    assert "retinol" not in metrics.lower()
    assert "ai_chat_total" in metrics


async def test_correlation_id_is_propagated(dev_client):
    response = await dev_client.get("/api/v1/ai/health", headers={"X-Correlation-Id": "corr-123"})
    assert response.headers["X-Request-Id"] == "corr-123"


async def test_request_id_generated_when_absent(dev_client):
    response = await dev_client.get("/api/v1/ai/health")
    assert response.headers["X-Request-Id"]
    assert response.headers["X-Request-Id"] != "unknown"
