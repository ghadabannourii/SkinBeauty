"""Mémoire conversationnelle persistée par sub, avec isolation stricte (anti-IDOR).

Le stockage estSQLite (bibliothèque standard, aucun driver à installer).
Le schéma appliqué correspond à `docs/audit/AI_AUDIT.md` §3.8 :
`conversations(id, owner_sub, ...)` et `messages(id, conversation_id, ...)`,
indexé par `owner_sub`. Chaque lecture/écriture est filtrée par le `sub` du JWT
vérifié ; une ressource d'un autre sub répond 403 sans révéler son contenu.

L'implémentation mémoire est conservée pour les consommateurs historiques et
les tests unitaires qui n'ont pas besoin de persistance. Le singleton utilisé
par l'API est `get_conversation_store()`, configurable par `AI_CONVERSATIONS_DB`.
"""

from __future__ import annotations

import json
import os
import sqlite3
import threading
import uuid
from dataclasses import dataclass, field
from pathlib import Path

from ..core.config import DEFAULT_CONVERSATIONS_DB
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
    """Nombre de messages, renseigné par le store persistant pour les listes.

    `None` signifie « non connu » : dans ce cas les appels historiques
    recalculent à partir de `messages` (aucun changement de contrat API).
    """
    message_count: int | None = None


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
            conversation = self._owned(sub, conversation_id)
            conversation.message_count = len(conversation.messages)
            return conversation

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
            page_items = items[start : start + page_size]
            for item in page_items:
                item.message_count = len(item.messages)
            return page_items, len(items)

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
            conversation.message_count = len(conversation.messages)
            return message

    def recent_messages(self, sub: str, conversation_id: str, limit: int | None = None) -> list[StoredMessage]:
        with self._lock:
            conversation = self._owned(sub, conversation_id)
            count = min(limit or self._max_history_turns, self._max_history_turns)
            return list(conversation.messages[-count:])

    def archive(self, sub: str, conversation_id: str, archived: bool) -> StoredConversation:
        with self._lock:
            conversation = self._owned(sub, conversation_id)
            conversation.archived_at = utc_now() if archived else None
            conversation.updated_at = utc_now()
            return conversation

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


class SqliteConversationStore:
    """Store persistant SQLite : même interface que `InMemoryConversationStore`.

    Une seule connexion par instance, protégée par un RLock (FastAPI async et
    tests ASGI peuvent appeler depuis plusieurs threads). `foreign_keys=ON`
    garantit la suppression en cascade des messages. Aucun `sub`, prompt ni
    contenu de conversation n'est journalisé.
    """

    def __init__(self, db_path: str, max_history_turns: int = 10) -> None:
        self.db_path = db_path
        self._max_history_turns = max_history_turns
        self._lock = threading.RLock()
        if db_path != ":memory:" and not db_path.startswith("file:"):
            Path(db_path).parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        with self._lock:
            self._conn.execute("PRAGMA foreign_keys = ON")
            if db_path != ":memory:":
                self._conn.execute("PRAGMA journal_mode = WAL")
            self._init_schema()

    def _init_schema(self) -> None:
        self._conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS conversations (
                id TEXT PRIMARY KEY,
                owner_sub TEXT NOT NULL,
                title TEXT NOT NULL,
                language TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                archived_at TEXT
            );
            CREATE INDEX IF NOT EXISTS idx_conversations_owner_updated
                ON conversations(owner_sub, updated_at DESC);
            CREATE TABLE IF NOT EXISTS messages (
                seq INTEGER PRIMARY KEY AUTOINCREMENT,
                id TEXT NOT NULL UNIQUE,
                conversation_id TEXT NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                language TEXT NOT NULL,
                citations_json TEXT NOT NULL DEFAULT '[]',
                tool_calls_json TEXT NOT NULL DEFAULT '[]',
                created_at TEXT NOT NULL,
                FOREIGN KEY(conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
            );
            CREATE INDEX IF NOT EXISTS idx_messages_conversation_seq
                ON messages(conversation_id, seq);
            """
        )
        self._conn.commit()

    # ── Conversion lignes ↔ dataclasses (contrat API inchangé) ──────────────

    @staticmethod
    def _message(row: sqlite3.Row) -> StoredMessage:
        return StoredMessage(
            id=row["id"],
            role=row["role"],
            content=row["content"],
            language=row["language"],
            citations=json.loads(row["citations_json"] or "[]"),
            tool_calls=json.loads(row["tool_calls_json"] or "[]"),
            created_at=row["created_at"],
        )

    @staticmethod
    def _conversation(
        row: sqlite3.Row, messages: list[StoredMessage] | None = None, count: int | None = None
    ) -> StoredConversation:
        return StoredConversation(
            id=row["id"],
            owner_sub=row["owner_sub"],
            title=row["title"],
            language=row["language"],
            created_at=row["created_at"],
            updated_at=row["updated_at"],
            archived_at=row["archived_at"],
            messages=messages or [],
            message_count=count if count is not None else len(messages or []),
        )

    @staticmethod
    def _decode(raw: object) -> list[dict]:
        """Accepte une liste de dicts (chat_service) ou une chaîne JSON (DB)."""
        if isinstance(raw, str):
            value = json.loads(raw or "[]")
            return value if isinstance(value, list) else []
        if isinstance(raw, list):
            return [item for item in raw if isinstance(item, dict)]
        return []

    def _owned_row(self, sub: str, conversation_id: str) -> sqlite3.Row:
        row = self._conn.execute(
            "SELECT * FROM conversations WHERE id = ?", (conversation_id,)
        ).fetchone()
        if row is None:
            raise ConversationNotFoundError("Conversation introuvable.")
        if row["owner_sub"] != sub:
            # Aucun titre, message ou date n'est renvoyé à un autre sub.
            raise OwnershipDeniedError("Accès refusé à cette conversation.")
        return row

    def _rows_to_conversations(self, rows: list[sqlite3.Row]) -> list[StoredConversation]:
        result: list[StoredConversation] = []
        for row in rows:
            # Hydratation complète : les consommateurs historiques lisent
            # `conversation.messages` après `list()` (contrat inchangé).
            messages = self._messages_for(row["id"])
            result.append(self._conversation(row, messages=messages))
        return result

    # ── Interface publique ──────────────────────────────────────────────────

    def create(self, sub: str, title: str, language: str) -> StoredConversation:
        now = utc_now()
        conversation = StoredConversation(
            id=str(uuid.uuid4()),
            owner_sub=sub,
            title=title[:120],
            language=language,
            created_at=now,
            updated_at=now,
            message_count=0,
        )
        with self._lock:
            self._conn.execute(
                """INSERT INTO conversations
                   (id, owner_sub, title, language, created_at, updated_at, archived_at)
                   VALUES (?, ?, ?, ?, ?, ?, NULL)""",
                (
                    conversation.id,
                    sub,
                    conversation.title,
                    language,
                    now,
                    now,
                ),
            )
            self._conn.commit()
        return conversation

    def get(self, sub: str, conversation_id: str) -> StoredConversation:
        with self._lock:
            row = self._owned_row(sub, conversation_id)
            messages = self._messages_for(row["id"])
            return self._conversation(row, messages=messages)

    def _messages_for(self, conversation_id: str, limit: int | None = None) -> list[StoredMessage]:
        query = "SELECT * FROM messages WHERE conversation_id = ? ORDER BY seq"
        params: tuple[object, ...] = (conversation_id,)
        if limit is not None:
            query += " DESC LIMIT ?"
            params = (conversation_id, limit)
        rows = self._conn.execute(query, params).fetchall()
        messages = [self._message(row) for row in rows]
        return list(reversed(messages)) if limit is not None else messages

    def list(
        self, sub: str, page: int = 1, page_size: int = 20, archived: bool = False
    ) -> tuple[list[StoredConversation], int]:
        with self._lock:
            total = self._conn.execute(
                """SELECT COUNT(*) AS n FROM conversations
                   WHERE owner_sub = ? AND (archived_at IS NOT NULL) = ?""",
                (sub, 1 if archived else 0),
            ).fetchone()["n"]
            rows = self._conn.execute(
                """SELECT * FROM conversations
                   WHERE owner_sub = ? AND (archived_at IS NOT NULL) = ?
                   ORDER BY updated_at DESC
                   LIMIT ? OFFSET ?""",
                (sub, 1 if archived else 0, page_size, (page - 1) * page_size),
            ).fetchall()
            return self._rows_to_conversations(rows), total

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
        now = utc_now()
        message = StoredMessage(
            id=str(uuid.uuid4()),
            role=role,
            content=content,
            language=language,
            citations=self._decode(citations or []),
            tool_calls=self._decode(tool_calls or []),
            created_at=now,
        )
        with self._lock:
            self._owned_row(sub, conversation_id)
            self._conn.execute(
                """INSERT INTO messages
                   (id, conversation_id, role, content, language,
                    citations_json, tool_calls_json, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    message.id,
                    conversation_id,
                    role,
                    content,
                    language,
                    json.dumps(message.citations, ensure_ascii=False),
                    json.dumps(message.tool_calls, ensure_ascii=False),
                    now,
                ),
            )
            self._conn.execute(
                "UPDATE conversations SET updated_at = ? WHERE id = ?", (now, conversation_id)
            )
            self._conn.commit()
        return message

    def recent_messages(self, sub: str, conversation_id: str, limit: int | None = None) -> list[StoredMessage]:
        with self._lock:
            self._owned_row(sub, conversation_id)
            count = min(limit or self._max_history_turns, self._max_history_turns)
            return self._messages_for(conversation_id, limit=count)

    def archive(self, sub: str, conversation_id: str, archived: bool) -> StoredConversation:
        with self._lock:
            row = self._owned_row(sub, conversation_id)
            now = utc_now()
            self._conn.execute(
                "UPDATE conversations SET archived_at = ?, updated_at = ? WHERE id = ?",
                (now if archived else None, now, conversation_id),
            )
            self._conn.commit()
            return self.get(sub, conversation_id)

    def delete(self, sub: str, conversation_id: str) -> None:
        with self._lock:
            self._owned_row(sub, conversation_id)
            self._conn.execute("DELETE FROM conversations WHERE id = ?", (conversation_id,))
            self._conn.commit()

    def count_for(self, sub: str) -> int:
        with self._lock:
            return self._conn.execute(
                "SELECT COUNT(*) AS n FROM conversations WHERE owner_sub = ?", (sub,)
            ).fetchone()["n"]

    def clear(self) -> None:
        with self._lock:
            self._conn.execute("DELETE FROM messages")
            self._conn.execute("DELETE FROM conversations")
            self._conn.commit()

    def close(self) -> None:
        with self._lock:
            self._conn.close()


# Les deux implémentations respectent la même interface publique.
ConversationStore = InMemoryConversationStore | SqliteConversationStore


# ── Singleton applicatif ───────────────────────────────────────────────────

_conversation_store: SqliteConversationStore | None = None
_default_db_path: str | None = None


def get_conversation_store(db_path: str | None = None) -> SqliteConversationStore:
    """Retourne le store partagé par l'API et les tests.

    `db_path` est utilisé au premier appel (ou après `reset`). En production,
    la valeur vient de `AI_CONVERSATIONS_DB` ; les tests imposent `:memory:`
    afin de garantir l'isolation entre cas.
    """
    global _conversation_store, _default_db_path
    if db_path is not None:
        _default_db_path = db_path
    if _conversation_store is None:
        path = _default_db_path or os.getenv("AI_CONVERSATIONS_DB") or DEFAULT_CONVERSATIONS_DB
        turns = int(os.getenv("AI_MAX_HISTORY_TURNS", "10"))
        _conversation_store = SqliteConversationStore(path, max_history_turns=turns)
    return _conversation_store


def reset_conversation_store(db_path: str | None = None) -> None:
    """Ferme le store courant et prépare un nouvel état (utilisé en tests)."""
    global _conversation_store, _default_db_path
    if _conversation_store is not None:
        _conversation_store.close()
    _conversation_store = None
    _default_db_path = db_path
