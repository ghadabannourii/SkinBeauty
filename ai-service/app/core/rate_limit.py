"""Limitation de requêtes par identité authentifiée (`sub`).

Deux stores, un même contrat ``check(bucket, sub, limit, window_seconds)`` :

* mémoire : fenêtre glissante locale par processus (comportement historique) ;
* Redis : quand ``AI_REDIS_URL`` est définie, fenêtre glissante atomique dans un
  sorted set partagé entre réplicas (script Lua, ``PEXPIRE`` = TTL de fenêtre).

La clé Redis ne contient jamais le `sub` en clair : seul son SHA-256 est
utilisé, comme pour les métriques qui restent sans étiquette PII. Le driver
`redis` est importé paresseusement : les tests et le mode local tournent sans
aucune dépendance pip supplémentaire.

**Fail-open explicite, limité au limiteur** : si Redis est indisponible
(import, connexion, ``ping`` ou ``eval`` en échec), la requête est autorisée et
un avertissement sans `sub` est journalisé. Ce repli ne s'applique à aucune
autre dépendance (auth, LLM, stockage).
"""

from __future__ import annotations

import hashlib
import logging
import threading
import time
import uuid
from collections import defaultdict, deque
from typing import Any, Callable

from fastapi import Depends

from .config import Settings, get_settings
from .errors import AIError
from .security import AuthContext, get_auth_context

logger = logging.getLogger("ai.rate_limit")

_REDIS_KEY_PREFIX = "ai:ratelimit:v1"

# ZSET atomique : une seule décision par requête, valable sur tous les réplicas.
# ARGV : maintenant (ms), fenêtre (ms), quota, membre unique de la requête.
_LUA_SLIDING_WINDOW = """
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]
redis.call('ZREMRANGEBYSCORE', key, 0, now - window)
if redis.call('ZCARD', key) >= limit then
    local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
    local retry = math.ceil((tonumber(oldest[2]) + window - now) / 1000)
    if retry < 1 then retry = 1 end
    return {0, retry}
end
redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window)
return {1, 0}
"""


def _rate_limit_error(bucket: str, limit: int, window_seconds: float, retry_after: int) -> AIError:
    """Une seule enveloppe 429 pour les deux stores (contrat inchangé)."""
    return AIError(
        429,
        "RATE_LIMITED",
        f"Limite {bucket} atteinte : {limit} requête(s) par {int(window_seconds)}s.",
        retryable=True,
        details=[{"field": "retry_after", "reason": str(retry_after)}],
    )


def redis_key(bucket: str, sub: str) -> str:
    """Clé partagée, sans `sub` brut (aucune PII visible dans Redis)."""
    digest = hashlib.sha256(sub.encode("utf-8")).hexdigest()
    return f"{_REDIS_KEY_PREFIX}:{bucket}:{digest}"


class SlidingWindowLimiter:
    """Limiteur mémoire historique (repli et mode sans Redis)."""

    def __init__(self) -> None:
        self._events: dict[tuple[str, str], deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, bucket: str, sub: str, limit: int, window_seconds: float) -> None:
        if limit <= 0:
            return
        now = time.monotonic()
        key = (bucket, sub)
        with self._lock:
            events = self._events[key]
            while events and now - events[0] >= window_seconds:
                events.popleft()
            if len(events) >= limit:
                retry_after = max(1, int(window_seconds - (now - events[0])) + 1)
                raise _rate_limit_error(bucket, limit, window_seconds, retry_after)
            events.append(now)

    def reset(self) -> None:
        with self._lock:
            self._events.clear()


class RedisSlidingWindowLimiter:
    """Limiteur Redis partagé ; accepte n'importe quel client compatible redis-py."""

    def __init__(self, client: Any) -> None:
        self._client = client

    def check(self, bucket: str, sub: str, limit: int, window_seconds: float) -> None:
        if limit <= 0:
            return
        now_ms = int(time.time() * 1000)  # horloge wall-clock partagée entre réplicas
        window_ms = max(1, int(window_seconds * 1000))
        try:
            result = self._client.eval(
                _LUA_SLIDING_WINDOW,
                1,
                redis_key(bucket, sub),
                now_ms,
                window_ms,
                limit,
                uuid.uuid4().hex,
            )
            allowed, retry_after = int(result[0]), int(result[1])
        except Exception as exc:  # fail-open LIMITÉ au limiteur
            logger.warning("redis_rate_limiter_fail_open bucket=%s type=%s", bucket, type(exc).__name__)
            return
        if not allowed:
            raise _rate_limit_error(bucket, limit, window_seconds, max(1, retry_after))

    def reset(self) -> None:
        """Aucun état local ; la purge est une opération d'exploitation Redis."""
        return None


RateLimiter = SlidingWindowLimiter | RedisSlidingWindowLimiter

_limiter = SlidingWindowLimiter()
_redis_clients: dict[tuple[str, int], Any] = {}


def _create_redis_client(settings: Settings) -> Any:
    """Import paresseux + connexion pingsée ; jamais appelé sans URL."""
    import redis  # type: ignore[import-not-found]

    identity = (settings.AI_REDIS_URL, settings.AI_REDIS_DB)
    client = _redis_clients.get(identity)
    if client is None:
        client = redis.from_url(
            settings.AI_REDIS_URL,
            db=settings.AI_REDIS_DB,
            decode_responses=True,
            socket_connect_timeout=1.0,
            socket_timeout=1.0,
        )
        client.ping()
        _redis_clients[identity] = client
    return client


def get_rate_limiter(settings: Settings | None = Depends(get_settings)) -> RateLimiter:
    """Redis si configuré, mémoire sinon ; repli mémoire si Redis indisponible."""
    # Appel direct depuis les tests (sans injection FastAPI) : le défaut est
    # alors un objet Depends, pas des Settings.
    active = settings if isinstance(settings, Settings) else get_settings()
    if not active.AI_REDIS_URL:
        return _limiter
    try:
        client = _create_redis_client(active)
    except Exception as exc:  # fail-open LIMITÉ au limiteur
        logger.warning("redis_rate_limiter_unavailable fail_open=1 type=%s", type(exc).__name__)
        return _limiter
    return RedisSlidingWindowLimiter(client)


def reset_rate_limiter() -> None:
    """Isolation des tests : aucun compteur ni client ne fuite d'un cas à l'autre."""
    _limiter.reset()
    _redis_clients.clear()


def make_rate_limiter(bucket: str, limit_for: Callable[[Settings], int]):
    async def checker(
        ctx: AuthContext = Depends(get_auth_context),
        settings: Settings = Depends(get_settings),
        limiter: RateLimiter = Depends(get_rate_limiter),
    ) -> None:
        limiter.check(bucket, ctx.sub, limit_for(settings), settings.AI_RATE_LIMIT_WINDOW_SECONDS)

    return checker


limit_chat = make_rate_limiter("chat", lambda settings: settings.AI_RATE_LIMIT_CHAT_PER_MINUTE)
limit_vision = make_rate_limiter("vision", lambda settings: settings.AI_RATE_LIMIT_VISION_PER_MINUTE)
