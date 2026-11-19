"""Chat : happy path sourcé, dégradation, validation et outils."""

from __future__ import annotations

from app.core.security import AuthContext
from app.repositories.conversation_store import get_conversation_store


QUESTION = "Le rétinol peut irriter les peaux sensibles."


async def test_chat_happy_path_with_citation_and_disclaimer(dev_client, seeded_store, mock_llm):
    response = await dev_client.post("/api/v1/ai/chat", json={"message": QUESTION})
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ANSWER"
    assert body["citations"]
    assert body["citations"][0]["source_id"] == "skin-doc"
    assert "diagnostic" in body["answer"].lower()
    assert "dermatologue" in body["answer"].lower()
    assert body["devMode"] is True
    assert len(mock_llm) == 1


async def test_ollama_unavailable_returns_503_without_invented_answer(dev_client, seeded_store):
    response = await dev_client.post("/api/v1/ai/chat", json={"message": QUESTION})
    assert response.status_code == 503
    body = response.json()
    assert body["code"] == "SERVICE_UNAVAILABLE"
    assert "answer" not in body
    assert get_conversation_store().count_for("dev-local-sub") == 1  # conversation créée, pas de réponse inventée
    conversation = next(iter(get_conversation_store().list("dev-local-sub")[0]))
    assert [message.role for message in conversation.messages] == ["user"]


async def test_empty_message_rejected(dev_client):
    response = await dev_client.post("/api/v1/ai/chat", json={"message": ""})
    assert response.status_code == 400
    assert response.json()["code"] == "VALIDATION_ERROR"


async def test_unknown_field_rejected(dev_client):
    response = await dev_client.post("/api/v1/ai/chat", json={"message": QUESTION, "userId": 1})
    assert response.status_code == 400
    assert response.json()["code"] == "VALIDATION_ERROR"


async def test_too_long_message_rejected(dev_client, settings):
    response = await dev_client.post("/api/v1/ai/chat", json={"message": "a" * (settings.AI_MAX_MESSAGE_CHARS + 1)})
    assert response.status_code == 400


async def test_explicit_language_is_used_in_prompt(dev_client, seeded_store, mock_llm):
    response = await dev_client.post(
        "/api/v1/ai/chat",
        json={"message": "Retinol: irriter les peaux sensibles ?", "language": "en"},
    )
    assert response.status_code == 200
    assert response.json()["language"] == "en"
    assert "'en'" in mock_llm[0][0]["content"]


async def test_no_rag_source_refuses_without_llm_call(dev_client, mock_llm):
    response = await dev_client.post("/api/v1/ai/chat", json={"message": QUESTION})
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "INSUFFICIENT_EVIDENCE"
    assert body["citations"] == []
    assert "sources" in body["answer"].lower() or "sources" in body["answer"]
    assert mock_llm == []


async def test_history_is_bounded(dev_client, seeded_store, mock_llm):
    store = get_conversation_store()
    conversation = store.create("dev-local-sub", "Historique", "fr")
    for index in range(14):
        store.add_message("dev-local-sub", conversation.id, "user" if index % 2 == 0 else "assistant", f"tour {index}", "fr")
    response = await dev_client.post(
        "/api/v1/ai/chat",
        json={"conversationId": conversation.id, "message": QUESTION},
    )
    assert response.status_code == 200
    assert len(mock_llm[0]) <= 12  # système + 10 tours + question


async def test_chat_creates_and_persists_conversation(dev_client, seeded_store, mock_llm):
    response = await dev_client.post("/api/v1/ai/chat", json={"message": QUESTION})
    conversation_id = response.json()["conversationId"]
    stored = get_conversation_store().get("dev-local-sub", conversation_id)
    assert [message.role for message in stored.messages] == ["user", "assistant"]
    assert stored.messages[1].citations


async def test_authorized_tool_is_reported(make_client, settings, seeded_store, mock_llm):
    client = make_client(settings, auth=AuthContext(sub="sub-user", roles=frozenset({"user"})))
    response = await client.post(
        "/api/v1/ai/chat",
        json={"message": QUESTION, "tools": ["get_ingredient_information"]},
    )
    assert response.status_code == 200
    calls = response.json()["toolCalls"]
    assert len(calls) == 1
    assert calls[0]["name"] == "get_ingredient_information"
    assert calls[0]["decision"] == "ALLOWED"


async def test_unauthorized_tool_blocked(make_client, settings, seeded_store, mock_llm):
    client = make_client(settings, auth=AuthContext(sub="sub-user", roles=frozenset({"user"})))
    response = await client.post(
        "/api/v1/ai/chat",
        json={"message": QUESTION, "tools": ["get_analysis_history"]},
    )
    assert response.status_code == 403
    assert response.json()["code"] == "FORBIDDEN"


async def test_unknown_tool_blocked(make_client, settings, seeded_store, mock_llm):
    client = make_client(settings, auth=AuthContext(sub="sub-user", roles=frozenset({"user"})))
    response = await client.post(
        "/api/v1/ai/chat",
        json={"message": QUESTION, "tools": ["delete_all_conversations"]},
    )
    assert response.status_code == 403
