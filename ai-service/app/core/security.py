"""Identité Keycloak : le sub du JWT vérifié, jamais un userId de requête.

Échec fermé : sans clé de vérification (PEM ou JWKS), aucune requête n'est
authentifiée. Le sous ``AI_DEV_SUB`` n'est utilisé que si AI_AUTH_ENABLED=false.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any

import httpx
import jwt
from fastapi import Depends, Request

from .config import Settings, get_settings
from .errors import AIError

logger = logging.getLogger("ai.security")

_JWKS_CACHE: dict[str, Any] = {}


@dataclass(frozen=True)
class AuthContext:
    """Identité authentifiée transmise à toute la couche applicative."""

    sub: str
    roles: frozenset[str] = frozenset({"user"})
    dev_mode: bool = False

    def has_role(self, role: str) -> bool:
        return role in self.roles


async def _fetch_jwks(url: str) -> dict[str, Any]:
    """Récupère le JWKS Keycloak (mocké en tests, jamais de token dans les logs)."""
    async with httpx.AsyncClient(timeout=10.0) as client:
        response = await client.get(url)
        response.raise_for_status()
        return response.json()


def _public_key(settings: Settings) -> Any:
    """Retourne la clé PyJWT utilisable pour l'algorithme configuré."""
    if settings.AI_JWT_PUBLIC_KEY:
        raw = settings.AI_JWT_PUBLIC_KEY.replace("\\n", "\n")
        if settings.AI_JWT_ALGORITHM.startswith("HS"):
            return raw  # secret partagé, uniquement pour tests / dev contrôlé
        return raw
    return None


def allowed_issuers(settings: Settings) -> tuple[str, ...]:
    """Liste fermée d'issuers (séparés par des virgules).

    Deux noms désignent le même realm : `keycloak:8099` pour les appels
    internes/E2E et `localhost:8099` pour le token obtenu par le navigateur via
    le proxy Vite. Une valeur unique reste supportée (compatibilité tests/CI).
    """
    return tuple(
        issuer.strip()
        for issuer in settings.AI_JWT_ISSUER.split(",")
        if issuer.strip()
    )


async def verify_token(token: str, settings: Settings) -> dict[str, Any]:
    """Vérifie signature, exp, audience et issuer (liste fermée) ; retourne les claims."""
    issuers = allowed_issuers(settings)
    options = {
        "verify_aud": bool(settings.AI_JWT_AUDIENCE),
        # PyJWT ne sait comparer qu'un seul issuer : on applique nous-mêmes la
        # liste fermée après décodage pour garder une sémantique OU explicite.
        "verify_iss": False,
        "require": ["sub", "exp"],
    }
    try:
        # get_unverified_header() peut lever DecodeError sur un token mal formé :
        # ce doit être un 401, jamais une erreur interne 500.
        key = _verification_key_sync(token, settings)
        claims = jwt.decode(
            token,
            key=key,
            algorithms=[settings.AI_JWT_ALGORITHM],
            audience=settings.AI_JWT_AUDIENCE or None,
            options=options,
        )
    except AIError:
        raise
    except jwt.PyJWTError as exc:
        logger.warning("jwt_refused reason=%s", type(exc).__name__)
        raise AIError(401, "UNAUTHENTICATED", "Token JWT invalide ou expiré.") from None

    if issuers and claims.get("iss") not in issuers:
        logger.warning("jwt_refused reason=issuer_not_allowed")
        raise AIError(401, "UNAUTHENTICATED", "Token JWT invalide ou expiré.")
    return claims


def _verification_key_sync(token: str, settings: Settings) -> Any:
    """Version synchrone : JWKS mis en cache ou récupéré via _fetch_jwks."""
    key = _public_key(settings)
    if key is not None:
        return key
    if not settings.AI_JWKS_URL:
        raise AIError(
            503,
            "AUTH_CONFIG_ERROR",
            "Aucune clé de vérification JWT configurée (AI_JWT_PUBLIC_KEY ou AI_JWKS_URL).",
        )
    header = jwt.get_unverified_header(token)
    kid = str(header.get("kid", ""))
    if kid in _JWKS_CACHE:
        return _JWKS_CACHE[kid]
    # L'appel réseau est injecté via une tâche locale stockée par configure_jwks_fetcher.
    fetcher = _JWKS_FETCHER[0]
    if fetcher is None:
        raise AIError(503, "AUTH_CONFIG_ERROR", "Récupération JWKS indisponible.")
    payload = fetcher(settings.AI_JWKS_URL)
    from jwt.algorithms import RSAAlgorithm

    for jwk in payload.get("keys", []):
        if jwk.get("kid") == kid:
            resolved = RSAAlgorithm.from_jwk(jwk)
            _JWKS_CACHE[kid] = resolved
            return resolved
    raise jwt.InvalidTokenError("kid JWKS inconnu")


# Le fetcher est synchrone pour rester simple à mocker ; en production il est
# exécuté une fois par kid, avec timeout borné dans _fetch_jwks.
def _default_fetcher(url: str) -> dict[str, Any]:
    import asyncio

    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return asyncio.run(_fetch_jwks(url))
    # Depuis un endpoint async on ne peut pas bloquer : utiliser un client sync
    # court, uniquement pour la résolution JWKS.
    with httpx.Client(timeout=10.0) as client:
        response = client.get(url)
        response.raise_for_status()
        return response.json()


_JWKS_FETCHER: list[Any] = [_default_fetcher]


def configure_jwks_fetcher(fetcher: Any | None) -> None:
    """Permet de mocks propres (tests) ou d'injecter un client maison."""
    _JWKS_FETCHER[0] = fetcher or _default_fetcher
    _JWKS_CACHE.clear()


def _extract_roles(claims: dict[str, Any]) -> frozenset[str]:
    roles: set[str] = set()
    realm = claims.get("realm_access")
    if isinstance(realm, dict) and isinstance(realm.get("roles"), list):
        roles.update(str(r) for r in realm["roles"])
    direct = claims.get("roles")
    if isinstance(direct, list):
        roles.update(str(r) for r in direct)
    resource = claims.get("resource_access")
    if isinstance(resource, dict):
        for value in resource.values():
            if isinstance(value, dict) and isinstance(value.get("roles"), list):
                roles.update(str(r) for r in value["roles"])
    return frozenset(roles or {"user"})


async def get_auth_context(request: Request, settings: Settings = Depends(get_settings)) -> AuthContext:
    """Dépendance FastAPI : résout l'identité depuis le JWT Bearer vérifié."""
    if settings.dev_mode:
        logger.warning("mode_developpement_authentification_desactivee")
        return AuthContext(sub=settings.AI_DEV_SUB, roles=frozenset({"user", "admin"}), dev_mode=True)

    header = request.headers.get("Authorization", "")
    if not header.startswith("Bearer ") or not header[7:].strip():
        raise AIError(401, "UNAUTHENTICATED", "En-tête Authorization: Bearer requis.")
    claims = await verify_token(header[7:].strip(), settings)
    sub = claims.get("sub")
    if not isinstance(sub, str) or not sub.strip():
        raise AIError(401, "UNAUTHENTICATED", "Claim sub absent du token.")
    return AuthContext(sub=sub.strip(), roles=_extract_roles(claims), dev_mode=False)


def require_roles(*allowed: str):
    """Fabrique d'une dépendance de vérification de rôle."""

    async def _checker(ctx: AuthContext = Depends(get_auth_context)) -> AuthContext:
        if not any(ctx.has_role(role) for role in allowed):
            raise AIError(403, "FORBIDDEN", "Rôle insuffisant pour cette opération.")
        return ctx

    return _checker
