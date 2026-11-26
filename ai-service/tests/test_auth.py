"""Authentification JWT : échec fermé, sub dérivé du token, rôles."""

from __future__ import annotations

import json
import time

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa

from app.core.config import Settings
from app.core.security import configure_jwks_fetcher


def envelope(response):
    body = response.json()
    assert set({"detail", "code", "request_id"}).issubset(body)
    return body


async def test_missing_authorization_header(make_client, auth_settings):
    client = make_client(auth_settings)
    response = await client.get("/api/v1/ai/conversations")
    assert response.status_code == 401
    assert envelope(response)["code"] == "UNAUTHENTICATED"


async def test_malformed_token_rejected(make_client, auth_settings):
    client = make_client(auth_settings, headers={"Authorization": "Bearer not-a-jwt"})
    response = await client.get("/api/v1/ai/conversations")
    assert response.status_code == 401
    assert envelope(response)["code"] == "UNAUTHENTICATED"


async def test_malformed_token_rejected_with_jwks(make_client):
    """En production la clé vient du JWKS : un token court doit rester un 401."""
    jwks_settings = Settings(
        _env_file=None,
        OLLAMA_ENABLED=False,
        AI_AUTH_ENABLED=True,
        AI_ENVIRONMENT="test",
        AI_JWT_ALGORITHM="RS256",
        AI_JWKS_URL="http://jwks.test/certs",
        AI_JWT_ISSUER="http://keycloak:8099/realms/SkinBeautyRealm",
    )
    configure_jwks_fetcher(lambda url: {"keys": []})
    client = make_client(jwks_settings, headers={"Authorization": "Bearer not-a-jwt"})
    response = await client.get("/api/v1/ai/conversations")
    assert response.status_code == 401
    assert envelope(response)["code"] == "UNAUTHENTICATED"


async def test_expired_token_rejected(make_client, auth_settings, token_factory):
    token = token_factory(expires_in=-10)
    client = make_client(auth_settings, headers={"Authorization": f"Bearer {token}"})
    response = await client.get("/api/v1/ai/conversations")
    assert response.status_code == 401


async def test_wrong_issuer_rejected(make_client, auth_settings, token_factory):
    token = token_factory(iss="http://evil.example/realm")
    client = make_client(auth_settings, headers={"Authorization": f"Bearer {token}"})
    response = await client.get("/api/v1/ai/conversations")
    assert response.status_code == 401


@pytest.mark.parametrize(
    "issuer",
    [
        "http://keycloak:8099/realms/SkinBeautyRealm",
        "http://localhost:8099/realms/SkinBeautyRealm",
    ],
)
async def test_both_keycloak_issuers_accepted(
    make_client, auth_settings, token_factory, issuer
):
    """Le token navigateur et le token interne désignent le même realm."""
    settings = auth_settings.model_copy(
        update={
            "AI_JWT_ISSUER": (
                "http://keycloak:8099/realms/SkinBeautyRealm,"
                "http://localhost:8099/realms/SkinBeautyRealm"
            )
        }
    )
    token = token_factory(iss=issuer)
    client = make_client(settings, headers={"Authorization": f"Bearer {token}"})
    response = await client.get("/api/v1/ai/conversations")
    assert response.status_code == 200


async def test_unknown_issuer_rejected_even_with_allowlist(
    make_client, auth_settings, token_factory
):
    settings = auth_settings.model_copy(
        update={
            "AI_JWT_ISSUER": (
                "http://keycloak:8099/realms/SkinBeautyRealm,"
                "http://localhost:8099/realms/SkinBeautyRealm"
            )
        }
    )
    token = token_factory(iss="http://evil.example/realms/SkinBeautyRealm")
    client = make_client(settings, headers={"Authorization": f"Bearer {token}"})
    response = await client.get("/api/v1/ai/conversations")
    assert response.status_code == 401
    assert envelope(response)["code"] == "UNAUTHENTICATED"


async def test_valid_token_allows_chat(make_client, auth_settings, token_factory, seeded_store, mock_llm):
    token = token_factory(sub="sub-alice", roles=["user"])
    client = make_client(auth_settings, headers={"Authorization": f"Bearer {token}"})
    response = await client.post(
        "/api/v1/ai/chat",
        json={"message": "Le rétinol peut irriter les peaux sensibles."},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["devMode"] is False
    assert body["language"] == "fr"


async def test_no_verification_key_fails_closed(make_client, auth_settings, token_factory):
    settings = auth_settings.model_copy(update={"AI_JWT_PUBLIC_KEY": "", "AI_JWKS_URL": ""})
    token = token_factory()
    client = make_client(settings, headers={"Authorization": f"Bearer {token}"})
    response = await client.get("/api/v1/ai/conversations")
    assert response.status_code == 503
    assert envelope(response)["code"] == "AUTH_CONFIG_ERROR"


async def test_user_cannot_ingest_knowledge(make_client, auth_settings, token_factory):
    token = token_factory(roles=["user"])
    client = make_client(auth_settings, headers={"Authorization": f"Bearer {token}"})
    response = await client.post(
        "/api/v1/ai/knowledge/ingest",
        data={
            "source_id": "doc-1",
            "title": "Doc",
            "source_type": "txt",
            "path_or_url": "unit://doc",
            "version": "1.0",
            "language": "fr",
            "license": "interne",
            "validated_by": "unittest",
        },
        files={"file": ("doc.txt", b"Contenu de demonstration.", "text/plain")},
    )
    assert response.status_code == 403
    assert envelope(response)["code"] == "FORBIDDEN"


async def test_admin_can_ingest_and_response_marks_real_auth(make_client, auth_settings, token_factory):
    token = token_factory(roles=["admin"])
    client = make_client(auth_settings, headers={"Authorization": f"Bearer {token}"})
    response = await client.post(
        "/api/v1/ai/knowledge/ingest",
        data={
            "source_id": "doc-1",
            "title": "Doc",
            "source_type": "txt",
            "path_or_url": "unit://doc",
            "version": "1.0",
            "language": "fr",
            "license": "interne",
            "validated_by": "unittest",
        },
        files={"file": ("doc.txt", b"Contenu de demonstration.", "text/plain")},
    )
    assert response.status_code == 202
    assert response.json()["devMode"] is False


async def test_jwks_verification_without_network(make_client, auth_settings):
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public_jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(private_key.public_key()))
    public_jwk["kid"] = "test-kid"
    configure_jwks_fetcher(lambda url: {"keys": [public_jwk]})

    settings = auth_settings.model_copy(
        update={
            "AI_JWT_ALGORITHM": "RS256",
            "AI_JWT_PUBLIC_KEY": "",
            "AI_JWKS_URL": "http://jwks.invalid/certs",
        }
    )
    claims = {
        "sub": "sub-jwks",
        "exp": int(time.time()) + 600,
        "iss": settings.AI_JWT_ISSUER,
        "aud": settings.AI_JWT_AUDIENCE,
        "realm_access": {"roles": ["user"]},
    }
    token = jwt.encode(claims, private_key, algorithm="RS256", headers={"kid": "test-kid"})
    client = make_client(settings, headers={"Authorization": f"Bearer {token}"})
    response = await client.get("/api/v1/ai/conversations")
    assert response.status_code == 200
    assert response.json()["totalItems"] == 0


async def test_dev_mode_uses_dev_sub_and_marks_response(dev_client):
    response = await dev_client.post("/api/v1/ai/conversations", json={"title": "Test"})
    assert response.status_code == 201
    conversations = await dev_client.get("/api/v1/ai/conversations")
    assert conversations.json()["totalItems"] == 1
    health = await dev_client.get("/api/v1/ai/health")
    assert health.json()["devMode"] is True
