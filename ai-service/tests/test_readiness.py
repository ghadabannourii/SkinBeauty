"""`/ready` distingue la disponibilité réelle du simple `/health` informatif."""

from __future__ import annotations


async def test_ready_returns_200_when_required_dependency_is_available(dev_client, mock_llm):
    response = await dev_client.get("/api/v1/ai/ready")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "UP"
    assert body["degraded"] is False


async def test_ready_returns_503_when_ollama_is_unavailable(dev_client):
    response = await dev_client.get("/api/v1/ai/ready")

    assert response.status_code == 503
    body = response.json()
    assert body["code"] == "SERVICE_UNAVAILABLE"
    assert body["retryable"] is True
