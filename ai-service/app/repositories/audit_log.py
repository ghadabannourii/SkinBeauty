"""Journal d'audit des décisions (outils, refus) SANS PII.

On n'enregistre jamais sub, token, prompt, image ni argument libre : seulement
un empreinte courte de sub pour corréler, le nom de l'outil, la décision et un
résumé structurel des arguments/résultats.
"""

from __future__ import annotations

import hashlib
import threading
from dataclasses import dataclass

from ..models.documents import utc_now


@dataclass(frozen=True)
class AuditEvent:
    request_id: str
    event_type: str
    action: str
    decision: str
    sub_fingerprint: str = ""
    argument_keys: tuple[str, ...] = ()
    result_summary: str = ""
    timestamp: str = ""


def fingerprint(sub: str) -> str:
    return hashlib.sha256(sub.encode("utf-8")).hexdigest()[:12]


class InMemoryAuditLog:
    def __init__(self) -> None:
        self._events: list[AuditEvent] = []
        self._lock = threading.RLock()

    def record(
        self,
        *,
        request_id: str,
        event_type: str,
        action: str,
        decision: str,
        sub: str = "",
        argument_keys: tuple[str, ...] = (),
        result_summary: str = "",
    ) -> AuditEvent:
        event = AuditEvent(
            request_id=request_id,
            event_type=event_type,
            action=action,
            decision=decision,
            sub_fingerprint=fingerprint(sub) if sub else "",
            argument_keys=tuple(sorted(argument_keys)),
            result_summary=result_summary[:120],
            timestamp=utc_now(),
        )
        with self._lock:
            self._events.append(event)
        return event

    def list(self) -> list[AuditEvent]:
        with self._lock:
            return list(self._events)

    def clear(self) -> None:
        with self._lock:
            self._events.clear()


_audit_log = InMemoryAuditLog()


def get_audit_log() -> InMemoryAuditLog:
    return _audit_log
