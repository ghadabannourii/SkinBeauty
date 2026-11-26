"""Limitation de requêtes par identité authentifiée (`sub`).

Fenêtre glissante en mémoire, sans étiquette PII dans les métriques : la clé
reste locale au processus et n'est jamais journalisée. Une limite <= 0
désactive le contrôle (utile uniquement en développement maîtrisé).
"""

from __future__ import annotations

import threading
import time
from collections import defaultdict, deque
from typing import Callable

from fastapi import Depends

from .config import Settings, get_settings
from .errors import AIError
from .security import AuthContext, get_auth_context


class SlidingWindowLimiter:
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
                raise AIError(
                    429,
                    "RATE_LIMITED",
                    f"Limite {bucket} atteinte : {limit} requête(s) par {int(window_seconds)}s.",
                    retryable=True,
                    details=[{"field": "retry_after", "reason": str(retry_after)}],
                )
            events.append(now)

    def reset(self) -> None:
        with self._lock:
            self._events.clear()


_limiter = SlidingWindowLimiter()


def get_rate_limiter() -> SlidingWindowLimiter:
    return _limiter


def reset_rate_limiter() -> None:
    """Isolation des tests : aucun compteur ne fuite d'un cas à l'autre."""
    _limiter.reset()


def make_rate_limiter(bucket: str, limit_for: Callable[[Settings], int]):
    async def checker(
        ctx: AuthContext = Depends(get_auth_context),
        settings: Settings = Depends(get_settings),
        limiter: SlidingWindowLimiter = Depends(get_rate_limiter),
    ) -> None:
        limiter.check(bucket, ctx.sub, limit_for(settings), settings.AI_RATE_LIMIT_WINDOW_SECONDS)

    return checker


limit_chat = make_rate_limiter("chat", lambda settings: settings.AI_RATE_LIMIT_CHAT_PER_MINUTE)
limit_vision = make_rate_limiter("vision", lambda settings: settings.AI_RATE_LIMIT_VISION_PER_MINUTE)
