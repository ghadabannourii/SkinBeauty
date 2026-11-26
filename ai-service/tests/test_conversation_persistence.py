"""Persistance réelle des conversations (SQLite) et contrôle d'ownership."""

from __future__ import annotations

import sqlite3

from app.core.security import AuthContext
from app.repositories.conversation_store import (
    OwnershipDeniedError,
    get_conversation_store,
    reset_conversation_store,
)


def alice():
    return AuthContext(sub="sub-alice", roles=frozenset({"user"}))


def bob():
    return AuthContext(sub="sub-bob", roles=frozenset({"user"}))


async def test_conversations_survive_a_store_restart(tmp_path):
    db_path = str(tmp_path / "conversations.sqlite3")
    reset_conversation_store(db_path)

    store = get_conversation_store()
    conversation = store.create("sub-alice", "Persistance", "fr")
    store.add_message(
        "sub-alice",
        conversation.id,
        "user",
        "Question sensible",
        "fr",
    )
    store.add_message(
        "sub-alice",
        conversation.id,
        "assistant",
        "Réponse sourcée",
        "fr",
        [{"source_id": "doc-1", "title": "Fiche", "chunk_id": "c1", "score": 0.9, "extrait": " extrait "}],
        [{"name": "outil", "decision": "ALLOWED"}],
    )

    # Simulation d'un redémarrage process : nouvelle connexion sur le même fichier.
    reset_conversation_store(db_path)
    restarted = get_conversation_store()
    restored = restarted.get("sub-alice", conversation.id)

    assert restored.title == "Persistance"
    assert restored.message_count == 2
    assert [message.role for message in restored.messages] == ["user", "assistant"]
    assert restored.messages[1].citations[0]["source_id"] == "doc-1"
    assert restored.messages[1].tool_calls[0]["decision"] == "ALLOWED"
    assert [message.role for message in restarted.recent_messages("sub-alice", conversation.id)] == [
        "user",
        "assistant",
    ]
    assert restarted.count_for("sub-alice") == 1
    assert restarted.count_for("sub-bob") == 0


async def test_ownership_and_archive_survive_a_store_restart(tmp_path):
    db_path = str(tmp_path / "conversations.sqlite3")
    reset_conversation_store(db_path)

    store = get_conversation_store()
    private = store.create("sub-alice", "Titre privé Alice", "fr")
    store.archive("sub-alice", private.id, True)

    reset_conversation_store(db_path)
    restarted = get_conversation_store()

    active, total = restarted.list("sub-alice")
    archived, archived_total = restarted.list("sub-alice", archived=True)
    assert total == 0 and active == []
    assert archived_total == 1
    assert archived[0].title == "Titre privé Alice"
    assert archived[0].archived_at is not None
    assert restarted.list("sub-bob")[1] == 0

    try:
        restarted.get("sub-bob", private.id)
    except OwnershipDeniedError:
        pass
    else:
        raise AssertionError("Un autre sub ne doit pas lire la conversation")

    restored = restarted.archive("sub-alice", private.id, False)
    assert restored.archived_at is None
    assert restarted.list("sub-alice")[1] == 1


async def test_delete_removes_messages_in_cascade(tmp_path):
    db_path = str(tmp_path / "conversations.sqlite3")
    reset_conversation_store(db_path)

    store = get_conversation_store()
    conversation = store.create("sub-alice", "À supprimer", "fr")
    store.add_message("sub-alice", conversation.id, "user", "Secret", "fr")
    store.delete("sub-alice", conversation.id)

    with sqlite3.connect(db_path) as raw:
        assert raw.execute("SELECT COUNT(*) FROM conversations").fetchone()[0] == 0
        assert raw.execute("SELECT COUNT(*) FROM messages").fetchone()[0] == 0


async def test_archive_endpoint_persists_and_checks_ownership(make_client, settings, tmp_path):
    reset_conversation_store(str(tmp_path / "conversations.sqlite3"))
    client_a = make_client(settings, auth=alice())
    created = await client_a.post(
        "/api/v1/ai/conversations", json={"title": "Archivable", "language": "fr"}
    )
    assert created.status_code == 201
    conversation_id = created.json()["id"]

    client_b = make_client(settings, auth=bob())
    denied = await client_b.patch(
        f"/api/v1/ai/conversations/{conversation_id}/archive", json={"archived": True}
    )
    assert denied.status_code == 403
    assert denied.json()["code"] == "OWNERSHIP_DENIED"

    archived = await client_a.patch(
        f"/api/v1/ai/conversations/{conversation_id}/archive", json={"archived": True}
    )
    assert archived.status_code == 200
    assert archived.json()["archivedAt"] is not None

    active = await client_a.get("/api/v1/ai/conversations")
    archived_list = await client_a.get("/api/v1/ai/conversations?archived=true")
    assert active.json()["totalItems"] == 0
    assert archived_list.json()["items"][0]["id"] == conversation_id


async def test_factory_honours_env_path(monkeypatch, tmp_path):
    db_path = tmp_path / "from-env.sqlite3"
    monkeypatch.setenv("AI_CONVERSATIONS_DB", str(db_path))
    reset_conversation_store()

    store = get_conversation_store()
    assert store.db_path == str(db_path)
    assert db_path.exists()
