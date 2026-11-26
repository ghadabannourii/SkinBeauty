from __future__ import annotations

from typing import Literal

from pydantic import Field

from ..services.safety_service import Language
from .common import CamelModel, Citation


class CreateConversationRequest(CamelModel):
    title: str | None = Field(default=None, max_length=120)
    language: Language | None = None


class ArchiveConversationRequest(CamelModel):
    archived: bool


class MessageDto(CamelModel):
    id: str
    role: str
    content: str
    language: str
    created_at: str
    citations: list[Citation] = Field(default_factory=list)
    tool_calls: list[dict] = Field(default_factory=list)


class ConversationDto(CamelModel):
    id: str
    title: str
    language: str
    created_at: str
    updated_at: str
    archived_at: str | None = None
    message_count: int = 0
    messages: list[MessageDto] | None = None


class PageLinks(CamelModel):
    self: str
    next: str | None = None
    prev: str | None = None


class ConversationPage(CamelModel):
    items: list[ConversationDto]
    page: int
    page_size: int
    total_items: int
    total_pages: int
    links: PageLinks
