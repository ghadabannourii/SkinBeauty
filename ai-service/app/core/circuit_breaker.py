"""Circuit breaker simple, sans dépendance externe."""


from __future__ import annotations

import time
from dataclasses import dataclass, field


class CircuitOpenError(Exception):
    """Le circuit est ouvert : on ne tente même pas l'appel réseau."""


@dataclass
class CircuitBreaker:
    """Ouvre après N échecs consécutifs, se referme après un délai."""

    threshold: int = 3
    cooldown_seconds: float = 30.0
    failures: int = field(default=0, init=False)
    opened_at: float | None = field(default=None, init=False)

    def allow(self) -> bool:
        if self.opened_at is None:
            return True
        if time.monotonic() - self.opened_at >= self.cooldown_seconds:
            self.reset()
            return True
        return False

    def check(self) -> None:
        if not self.allow():
            raise CircuitOpenError("circuit ouvert")

    def record_success(self) -> None:
        self.reset()

    def record_failure(self) -> None:
        self.failures += 1
        if self.failures >= self.threshold and self.opened_at is None:
            self.opened_at = time.monotonic()

    def reset(self) -> None:
        self.failures = 0
        self.opened_at = None

    @property
    def is_open(self) -> bool:
        return self.opened_at is not None and not self.allow()
