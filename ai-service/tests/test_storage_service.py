"""Stockage privé optionnel : URL signées SigV4, secrets factices, contrat vision intact."""

from __future__ import annotations

import hashlib
import hmac
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qsl, quote, urlencode, urlsplit

import pytest

from app.core.config import Settings
from app.services import storage_service
from app.services.storage_service import REGION, StorageService, presign_put_url

from tests.test_vision import make_png

SECRET = "fake-secret-only-in-memory"
ACCESS = "fake-access-only-in-memory"


def storage_settings(**overrides) -> Settings:
    values = {
        "AI_STORAGE_ENABLED": True,
        "AI_STORAGE_ENDPOINT": "http://minio:9000",
        "AI_STORAGE_BUCKET": "private-images",
        "AI_STORAGE_ACCESS_KEY": ACCESS,
        "AI_STORAGE_SECRET_KEY": SECRET,
    }
    values.update(overrides)
    return Settings(
        _env_file=None,
        OLLAMA_ENABLED=False,
        AI_AUTH_ENABLED=False,
        AI_ENVIRONMENT="test",
        **values,
    )


def signature_from_url(url: str, secret: str) -> str:
    """Recalcul indépendant de la signature à partir de la requête canonicalisée."""
    parsed = urlsplit(url)
    params = dict(parse_qsl(parsed.query, keep_blank_values=True))
    signature = params.pop("X-Amz-Signature")
    credential = params["X-Amz-Credential"]
    access_key, date_stamp, region, service, terminal = credential.split("/")
    assert (region, service, terminal) == (REGION, "s3", "aws4_request")
    assert access_key == ACCESS
    query = urlencode(sorted(params.items()), quote_via=quote, safe="-_.~")
    canonical_request = "\n".join(
        ["PUT", parsed.path, query, f"host:{parsed.netloc}\n", "host", "UNSIGNED-PAYLOAD"]
    )
    date = params["X-Amz-Date"]
    string_to_sign = "\n".join(
        ["AWS4-HMAC-SHA256", date, f"{date_stamp}/{region}/{service}/aws4_request", hashlib.sha256(canonical_request.encode()).hexdigest()]
    )

    def sign(key: bytes, message: str) -> bytes:
        return hmac.new(key, message.encode(), hashlib.sha256).digest()

    key = sign(("AWS4" + secret).encode(), date_stamp)
    for part in (region, service, terminal):
        key = sign(key, part)
    return hmac.new(key, string_to_sign.encode(), hashlib.sha256).hexdigest()


def test_presigned_url_uses_hmac_sha256_and_one_hour_expiry():
    now = datetime(2026, 11, 26, 12, 0, tzinfo=timezone.utc)
    signed = presign_put_url(
        endpoint="http://minio:9000",
        bucket="private-images",
        access_key=ACCESS,
        secret_key=SECRET,
        object_key="ai-vision/2026/11/26/a-1/0-abc.png",
        now=now,
    )
    parsed = urlsplit(signed.url)
    params = dict(parse_qsl(parsed.query))
    assert parsed.path == "/private-images/ai-vision/2026/11/26/a-1/0-abc.png"
    assert params["X-Amz-Expires"] == "3600"
    assert params["X-Amz-SignedHeaders"] == "host"
    assert signed.expires_at == (now + timedelta(hours=1)).isoformat().replace("+00:00", "Z")
    assert params["X-Amz-Signature"] == signature_from_url(signed.url, SECRET)


def test_signature_changes_with_secret_and_object():
    common = {
        "endpoint": "http://minio:9000",
        "bucket": "private-images",
        "access_key": ACCESS,
        "now": datetime(2026, 11, 26, 12, 0, tzinfo=timezone.utc),
    }
    first = presign_put_url(secret_key=SECRET, object_key="a/one.png", **common)
    other_secret = presign_put_url(secret_key="another-fake-secret", object_key="a/one.png", **common)
    other_key = presign_put_url(secret_key=SECRET, object_key="a/two.png", **common)
    assert first.url != other_secret.url
    assert first.url != other_key.url


class FakeResponse:
    status = 200

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


def install_fake_urlopen(monkeypatch):
    requests: list = []

    def fake_urlopen(request, timeout):
        requests.append(request)
        return FakeResponse()

    monkeypatch.setattr(storage_service, "urlopen", fake_urlopen)
    return requests


def assert_vision_contract_unchanged(body: dict) -> None:
    assert body["status"] == "QUALITY_ONLY"
    assert body["detectedFeatures"] == []
    assert body["confidence"] is None
    assert body["modelVersion"] == "none"
    assert body["recommendations"] == []
    assert body["questionStatus"] == "NOT_INTERPRETED"


async def test_disabled_storage_stores_nothing_and_keeps_contract(make_client, monkeypatch):
    requests = install_fake_urlopen(monkeypatch)
    client = make_client(storage_settings(AI_STORAGE_ENABLED=False))
    response = await client.post(
        "/api/v1/ai/vision/analyze",
        files=[("files", ("photo.png", make_png(), "image/png"))],
        data={"imageConsent": "true", "language": "fr"},
    )
    assert response.status_code == 200
    assert_vision_contract_unchanged(response.json())
    assert requests == []
    assert SECRET not in response.text


async def test_incomplete_storage_configuration_is_a_noop(make_client, monkeypatch):
    requests = install_fake_urlopen(monkeypatch)
    client = make_client(storage_settings(AI_STORAGE_SECRET_KEY=""))
    response = await client.post(
        "/api/v1/ai/vision/analyze",
        files=[("files", ("photo.png", make_png(), "image/png"))],
        data={"imageConsent": "true", "language": "fr"},
    )
    assert response.status_code == 200
    assert_vision_contract_unchanged(response.json())
    assert requests == []


async def test_enabled_storage_uploads_privately_without_changing_response(make_client, monkeypatch):
    requests = install_fake_urlopen(monkeypatch)
    client = make_client(storage_settings())
    response = await client.post(
        "/api/v1/ai/vision/analyze",
        files=[("files", ("photo.png", make_png(), "image/png"))],
        data={"imageConsent": "true", "language": "fr", "analysisId": "analysis-42", "question": "sensible"},
    )
    assert response.status_code == 200
    assert_vision_contract_unchanged(response.json())
    assert len(requests) == 1
    assert requests[0].get_method() == "PUT"
    assert "/private-images/ai-vision/" in requests[0].full_url
    assert "X-Amz-Signature=" in requests[0].full_url
    assert requests[0].data == make_png(300, 300)
    assert SECRET not in response.text
    assert ACCESS not in response.text


async def test_storage_failure_does_not_pretend_the_image_was_stored(make_client, monkeypatch):
    def failing_urlopen(request, timeout):
        raise OSError("minio indisponible")

    monkeypatch.setattr(storage_service, "urlopen", failing_urlopen)
    client = make_client(storage_settings())
    response = await client.post(
        "/api/v1/ai/vision/analyze",
        files=[("files", ("photo.png", make_png(), "image/png"))],
        data={"imageConsent": "true", "language": "fr"},
    )
    assert response.status_code == 503
    assert response.json()["code"] == "SERVICE_UNAVAILABLE"


def test_storage_service_is_inert_when_not_configured():
    service = StorageService(storage_settings(AI_STORAGE_ENABLED=False))
    assert service.configured is False
    assert service.store_images([], analysis_id="a") == []
    with pytest.raises(ValueError):
        service.presign("a/one.png")
