"""Corrélation, journalisation et métriques sans PII."""

from __future__ import annotations

import logging
import time
import uuid
from collections import defaultdict

from fastapi import FastAPI, Request

logger = logging.getLogger("ai.http")


class SafeMetrics:
    """Compteurs en mémoire. Aucune étiquette ne contient sub, prompt ou image."""

    def __init__(self) -> None:
        self.requests: dict[tuple[str, int], int] = defaultdict(int)
        self.chat: dict[str, int] = defaultdict(int)
        self.ollama: dict[str, int] = defaultdict(int)
        self.rag_refusals: int = 0
        self.tool_denied: int = 0
        self.vision_requests: int = 0

    def render(self) -> str:
        """Format Prometheus minimal, sans donnée personnelle."""
        lines = ["# ai-service metrics (no PII)", "# TYPE ai_requests_total counter"]
        for (route, status), value in sorted(self.requests.items()):
            lines.append(f'ai_requests_total{{route="{route}",status="{status}"}} {value}')
        lines.append("# TYPE ai_chat_total counter")
        for status, value in sorted(self.chat.items()):
            lines.append(f'ai_chat_total{{status="{status}"}} {value}')
        lines.append("# TYPE ai_ollama_calls_total counter")
        for outcome, value in sorted(self.ollama.items()):
            lines.append(f'ai_ollama_calls_total{{outcome="{outcome}"}} {value}')
        lines.extend(
            [
                "# TYPE ai_rag_refusals_total counter",
                f"ai_rag_refusals_total {self.rag_refusals}",
                "# TYPE ai_tool_denied_total counter",
                f"ai_tool_denied_total {self.tool_denied}",
                "# TYPE ai_vision_requests_total counter",
                f"ai_vision_requests_total {self.vision_requests}",
            ]
        )
        return "\n".join(lines) + "\n"

    def reset(self) -> None:
        self.requests.clear()
        self.chat.clear()
        self.ollama.clear()
        self.rag_refusals = 0
        self.tool_denied = 0
        self.vision_requests = 0


_metrics = SafeMetrics()


def get_metrics() -> SafeMetrics:
    return _metrics


def install_middleware(app: FastAPI) -> None:
    """Ajoute request_id et journalise seulement méthode/chemin/statut/durée."""

    @app.middleware("http")
    async def request_context(request: Request, call_next):  # type: ignore[no-untyped-def]
        incoming = request.headers.get("X-Correlation-Id", "").strip()
        request_id = incoming[:128] if incoming else str(uuid.uuid4())
        request.state.request_id = request_id
        started = time.perf_counter()
        response = await call_next(request)
        elapsed_ms = round((time.perf_counter() - started) * 1000, 1)
        route = request.scope.get("route")
        route_path = getattr(route, "path", "unmatched")
        get_metrics().requests[(route_path, response.status_code)] += 1
        response.headers["X-Request-Id"] = request_id
        logger.info(
            "request request_id=%s method=%s route=%s status=%s duration_ms=%s",
            request_id,
            request.method,
            route_path,
            response.status_code,
            elapsed_ms,
        )
        return response
