"""Mémoire conversationnelle : ownership et isolation stricte (IDOR)."""

from __future__ import annotations

from app.core.security import AuthContext


def alice():
    return AuthContext(sub="sub-alice", roles=frozenset({"user"}))


def bob():
    return AuthContext(sub="sub-bob", roles=frozenset({"user"}))


async def create_conversation(client, title="Ma conversation"):
    response = await client.post("/api/v1/ai/conversations", json={"title": title, "language": "fr"})
    assert response.status_code == 201
    return response.json()["id"]


async def test_create_conversation_derives_owner_from_sub(make_client, settings):
    client = make_client(settings, auth=alice())
    response = await client.post("/api/v1/ai/conversations", json={"title": "A", "language": "fr"})
    assert response.status_code == 201
    body = response.json()
    assert body["title"] == "A"
    assert body["messageCount"] == 0
    assert "owner" not in body and "userId" not in body


async def test_userid_in_create_body_is_rejected(make_client, settings):
    client = make_client(settings, auth=alice())
    response = await client.post(
        "/api/v1/ai/conversations",
        json={"title": "A", "userId": 1},
    )
    assert response.status_code == 400
    assert response.json()["code"] == "VALIDATION_ERROR"


async def test_list_only_own_conversations(make_client, settings):
    client_a = make_client(settings, auth=alice())
    id_a = await create_conversation(client_a, "Conversation Alice")
    client_b = make_client(settings, auth=bob())
    await create_conversation(client_b, "Conversation Bob")

    list_a = await client_a.get("/api/v1/ai/conversations")
    list_b = await client_b.get("/api/v1/ai/conversations")
    assert [item["id"] for item in list_a.json()["items"]] == [id_a]
    assert [item["title"] for item in list_b.json()["items"]] == ["Conversation Bob"]


async def test_get_own_conversation_includes_messages(make_client, settings):
    client = make_client(settings, auth=alice())
    conversation_id = await create_conversation(client)
    response = await client.get(f"/api/v1/ai/conversations/{conversation_id}")
    assert response.status_code == 200
    body = response.json()
    assert body["messages"] == []
    assert body["messageCount"] == 0


async def test_idor_get_denied_without_leaking_content(make_client, settings):
    client_a = make_client(settings, auth=alice())
    conversation_id = await create_conversation(client_a, "Titre confidentiel Alice")
    client_b = make_client(settings, auth=bob())
    response = await client_b.get(f"/api/v1/ai/conversations/{conversation_id}")
    assert response.status_code == 403
    body = response.json()
    assert body["code"] == "OWNERSHIP_DENIED"
    assert "confidentiel" not in response.text


async def test_idor_delete_denied_and_owner_keeps_conversation(make_client, settings):
    client_a = make_client(settings, auth=alice())
    conversation_id = await create_conversation(client_a)
    client_b = make_client(settings, auth=bob())
    denied = await client_b.delete(f"/api/v1/ai/conversations/{conversation_id}")
    assert denied.status_code == 403
    still_there = await client_a.get(f"/api/v1/ai/conversations/{conversation_id}")
    assert still_there.status_code == 200


async def test_delete_own_conversation(make_client, settings):
    client = make_client(settings, auth=alice())
    conversation_id = await create_conversation(client)
    deleted = await client.delete(f"/api/v1/ai/conversations/{conversation_id}")
    assert deleted.status_code == 204
    missing = await client.get(f"/api/v1/ai/conversations/{conversation_id}")
    assert missing.status_code == 404
    assert missing.json()["code"] == "NOT_FOUND"


async def test_pagination_envelope(make_client, settings):
    client = make_client(settings, auth=alice())
    for index in range(3):
        await create_conversation(client, f"Conv {index}")
    response = await client.get("/api/v1/ai/conversations?page=1&pageSize=2")
    body = response.json()
    assert body["totalItems"] == 3
    assert body["totalPages"] == 2
    assert len(body["items"]) == 2
    assert body["links"]["next"] is not None
    assert body["links"]["prev"] is None


async def test_chat_with_another_sub_conversation_id_denied(make_client, settings, seeded_store, mock_llm):
    client_a = make_client(settings, auth=alice())
    conversation_id = await create_conversation(client_a)
    client_b = make_client(settings, auth=bob())
    response = await client_b.post(
        "/api/v1/ai/chat",
        json={"conversationId": conversation_id, "message": "Question inoffensive"},
    )
    assert response.status_code == 403
    assert response.json()["code"] == "OWNERSHIP_DENIED"


async def test_chat_with_unknown_conversation_id(make_client, settings, seeded_store, mock_llm):
    client = make_client(settings, auth=alice())
    response = await client.post(
        "/api/v1/ai/chat",
        json={"conversationId": "inconnu", "message": "Question inoffensive"},
    )
    assert response.status_code == 404
