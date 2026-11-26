"""Mémoire conversationnelle par sub, avec isolation stricte (anti-IDOR).

IMPORTANT : l'implémentation fournie est EN MÉMOIRE et convient aux tests / à
une démo mono-process. La production doit brancher une table persistante
(conversations, messages) indexée par user_sub — voir README, limitations.
"""

from __future__ import annotations

import threading
import uuid
from dataclasses import dataclass, field

from ..models.documents import utc_now


class ConversationNotFoundError(LookupError):
    pass


class OwnershipDeniedError(PermissionError):
    pass


@dataclass
class StoredMessage:
    id: str
    role: str  # user | assistant
    content: str
    language: str
    citations: list[dict] = field(default_factory=list)
    tool_calls: list[dict] = field(default_factory=list)
    created_at: str = field(default_factory=utc_now)


@dataclass
class StoredConversation:
    id: str
    owner_sub: str
    title: str
    language: str
    created_at: str = field(default_factory=utc_now)
    updated_at: str = field(default_factory=utc_now)
    archived_at: str | None = None
    messages: list[StoredMessage] = field(default_factory=list)


class InMemoryConversationStore:
    """Store process-local. Toute lecture/écriture est filtrée par sub."""

    def __init__(self, max_history_turns: int = 10) -> None:
        self._items: dict[str, StoredConversation] = {}
        self._max_history_turns = max_history_turns
        self._lock = threading.RLock()

    def create(self, sub: str, title: str, language: str) -> StoredConversation:
        conversation = StoredConversation(
            id=str(uuid.uuid4()), owner_sub=sub, title=title[:120], language=language
        )
        with self._lock:
            self._items[conversation.id] = conversation
        return conversation

    def _owned(self, sub: str, conversation_id: str) -> StoredConversation:
        conversation = self._items.get(conversation_id)
        if conversation is None:
            raise ConversationNotFoundError("Conversation introuvable.")
        # Un sub ne doit même pas apprendre l'existence d'une conversation
        # appartenant à un autre sub : on répond 403 sans contenu.
        if conversation.owner_sub != sub:
            raise OwnershipDeniedError("Accès refusé à cette conversation.")
        return conversation

    def get(self, sub: str, conversation_id: str) -> StoredConversation:
        with self._lock:
            return self._owned(sub, conversation_id)

    def list(
        self, sub: str, page: int = 1, page_size: int = 20, archived: bool = False
    ) -> tuple[list[StoredConversation], int]:
        with self._lock:
            items = [
                c
                for c in self._items.values()
                if c.owner_sub == sub and ((c.archived_at is not None) == archived)
            ]
            items.sort(key=lambda c: c.updated_at, reverse=True)
            start = (page - 1) * page_size
            return items[start : start + page_size], len(items)

    def add_message(
        self,
        sub: str,
        conversation_id: str,
        role: str,
        content: str,
        language: str,
        citations: list[dict] | None = None,
        tool_calls: list[dict] | None = None,
    ) -> StoredMessage:
        with self._lock:
            conversation = self._owned(sub, conversation_id)
            message = StoredMessage(
                id=str(uuid.uuid4()),
                role=role,
                content=content,
                language=language,
                citations=citations or [],
                tool_calls=tool_calls or [],
            )
            conversation.messages.append(message)
            conversation.updated_at = utc_now()
            return message

    def recent_messages(self, sub: str, conversation_id: str, limit: int | None = None) -> list[StoredMessage]:
        with self._lock:
            conversation = self._owned(sub, conversation_id)
            count = min(limit or self._max_history_turns, self._max_history_turns)
            return list(conversation.messages[-count:])

    def delete(self, sub: str, conversation_id: str) -> None:
        with self._lock:
            self._owned(sub, conversation_id)
            del self._items[conversation_id]

    def count_for(self, sub: str) -> int:
        with self._lock:
            return sum(1 for c in self._items.values() if c.owner_sub == sub)

    def clear(self) -> None:
        with self._lock:
            self._items.clear()


_conversation_store: InMemoryConversationStore | None = None


def get_conversation_store() -> InMemoryConversationStore:
    global _conversation_store
    if _conversation_store is None:
        _conversation_store = InMemoryConversationStore()
    return _conversation_store


def reset_conversation_store() -> None:
    global _conversation_store
    _conversation_store = None
