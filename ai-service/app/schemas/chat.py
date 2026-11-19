from __future__ import annotations

from typing import Literal

from pydantic import Field

from ..services.safety_service import Language
from .common import CamelModel, Citation


class ChatRequest(CamelModel):
    conversation_id: str | None = None
    message: str = Field(min_length=1, max_length=4_000)
    language: Language | None = None
    tools: list[str] = Field(default_factory=list, max_length=10)


class ToolCallDecision(CamelModel):
    name: str
    decision: Literal["ALLOWED", "DENIED"]
    reason: str = ""
    result_summary: str = ""


class ChatResponse(CamelModel):
    conversation_id: str
    message_id: str
    answer: str
    language: Language
    status: Literal["ANSWER", "REFUSAL", "REFERRAL", "INSUFFICIENT_EVIDENCE"]
    citations: list[Citation] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)
    model_version: str
    degraded: bool = False
    tool_calls: list[ToolCallDecision] = Field(default_factory=list)
    dev_mode: bool = False
    safety_reasons: list[str] = Field(default_factory=list)
