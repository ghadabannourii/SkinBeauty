"""Assistant conversationnel et explications : orchestration backend.

Décisions de sécurité locales, tool calling contrôlé, RAG sourcé et mémoire
bornée. Aucune réponse n'est fabriquée si Ollama est indisponible.
"""

from __future__ import annotations

import json
from typing import Any

from ..core.config import Settings
from ..core.errors import AIError, InsufficientEvidenceError
from ..core.security import AuthContext
from ..models.documents import utc_now
from ..repositories.audit_log import InMemoryAuditLog, get_audit_log
from ..repositories.conversation_store import (
    InMemoryConversationStore,
    OwnershipDeniedError,
)
from ..schemas.analysis import ExplanationResponse, ExplainRequest
from ..schemas.chat import ChatRequest, ChatResponse, ToolCallDecision
from ..schemas.common import Citation
from ..tools.registry import ToolRegistry
from .citation_service import CitationService
from .ollama_client import OllamaClient
from .rag_service import RagService
from .retrieval_service import RetrievalService
from .safety_service import (
    DISCLAIMERS,
    REFUSAL_DIAGNOSIS,
    analyze_input,
    ensure_disclaimer,
    insufficient_response,
    safe_response,
    sanitize_untrusted_text,
    system_prompt,
)

_TITLE_BY_LANGUAGE = {"fr": "Nouvelle conversation", "en": "New conversation", "ar": "محادثة جديدة"}


class ChatService:
    def __init__(
        self,
        settings: Settings,
        llm: OllamaClient,
        rag: RagService,
        registry: ToolRegistry,
        conversations: InMemoryConversationStore,
        audit: InMemoryAuditLog | None = None,
    ) -> None:
        self.settings = settings
        self.llm = llm
        self.rag = rag
        self.registry = registry
        self.conversations = conversations
        self.audit = audit or get_audit_log()

    def _resolve_conversation(self, ctx: AuthContext, request: ChatRequest, language: str):
        if request.conversation_id:
            return self.conversations.get(ctx.sub, request.conversation_id)
        return self.conversations.create(
            sub=ctx.sub, title=_TITLE_BY_LANGUAGE.get(language, "Conversation"), language=language
        )

    async def _run_tools(self, ctx: AuthContext, request: ChatRequest, request_id: str) -> tuple[list[str], list[ToolCallDecision]]:
        if not request.tools:
            return [], []
        if not self.settings.AI_TOOLS_ENABLED:
            raise AIError(403, "TOOLS_DISABLED", "Les outils sont désactivés par configuration.")
        allowed, denied = self.registry.authorize(request.tools, ctx)
        if denied:
            # L'audit du refus est fait par authorize() via le compteur ; on
            # consigne aussi la décision sans aucun argument libre.
            for item in denied:
                self.audit.record(
                    request_id=request_id,
                    event_type="tool_request",
                    action=item["name"],
                    decision="DENIED",
                    sub=ctx.sub,
                    result_summary=item["reason"],
                )
            raise AIError(403, "FORBIDDEN", "Outil non autorisé pour ce rôle ou inconnu.")
        decisions: list[ToolCallDecision] = []
        facts: list[str] = []
        for name in allowed:
            # Arguments par défaut construits ici : jamais d'identité, jamais
            # d'instruction issue du modèle.
            arguments = self._tool_arguments(name)
            execution = await self.registry.execute(name, arguments, ctx, request_id)
            decisions.append(ToolCallDecision(**execution.as_dto()))
            if execution.decision == "ALLOWED":
                facts.append(json.dumps(execution.result, ensure_ascii=False, sort_keys=True))
        return facts, decisions

    def _tool_arguments(self, name: str) -> dict[str, Any]:
        """Arguments par défaut, sans donnée personnelle ni instruction."""
        if name == "get_ingredient_information":
            return {"ingredient": "Retinol"}
        if name == "check_ingredient_conflicts":
            return {"ingredients": ["Retinol", "AHA/BHA"]}
        if name == "explain_skin_analysis":
            return {}
        if name == "suggest_routine_improvements":
            return {"conflicts": []}
        return {}

    async def chat(self, *, ctx: AuthContext, request: ChatRequest, request_id: str) -> ChatResponse:
        if len(request.message) > self.settings.AI_MAX_MESSAGE_CHARS:
            raise AIError(400, "VALIDATION_ERROR", "Message trop long.")
        language, decision = analyze_input(request.message, request.language)
        conversation = self._resolve_conversation(ctx, request, language)
        history = [
            {"role": message.role, "content": message.content}
            for message in self.conversations.recent_messages(ctx.sub, conversation.id)
        ]
        self.conversations.add_message(ctx.sub, conversation.id, "user", request.message, language)

        if not decision.is_allowed:
            answer = safe_response(decision)
            status = "REFERRAL" if decision.status == "REFERRAL" else "REFUSAL"
            message = self.conversations.add_message(
                ctx.sub, conversation.id, "assistant", answer, language, [], []
            )
            return ChatResponse(
                conversation_id=conversation.id,
                message_id=message.id,
                answer=answer,
                language=language,
                status=status,
                citations=[],
                limitations=["Aucune décision médicale n'est prise par le service IA."],
                model_version=self.settings.OLLAMA_CHAT_MODEL,
                tool_calls=[],
                dev_mode=ctx.dev_mode,
                safety_reasons=decision.reasons,
            )

        tool_facts, tool_calls = await self._run_tools(ctx, request, request_id)
        result = await self.rag.answer(request.message, language, self.llm, history, tool_facts)

        if result.status == "INSUFFICIENT_EVIDENCE":
            answer = insufficient_response(language)
            status = "INSUFFICIENT_EVIDENCE"
            citations: list[Citation] = []
        elif result.status == "UNSAFE_OUTPUT":
            answer = f"{REFUSAL_DIAGNOSIS[language]} {DISCLAIMERS[language]}"
            status = "REFUSAL"
            citations = []
        else:
            answer = ensure_disclaimer(result.text, language)
            status = "ANSWER"
            citations = result.citations

        message = self.conversations.add_message(
            ctx.sub,
            conversation.id,
            "assistant",
            answer,
            language,
            [citation.model_dump() for citation in citations],
            [call.model_dump() for call in tool_calls],
        )
        return ChatResponse(
            conversation_id=conversation.id,
            message_id=message.id,
            answer=answer,
            language=language,
            status=status,
            citations=citations,
            limitations=result.limitations,
            model_version=self.settings.OLLAMA_CHAT_MODEL,
            tool_calls=tool_calls,
            dev_mode=ctx.dev_mode,
            safety_reasons=decision.reasons,
        )


class ExplanationService:
    """Explication d'analyses : les faits viennent de l'appelant, jamais du LLM."""

    def __init__(self, settings: Settings, llm: OllamaClient, retrieval: RetrievalService, citations: CitationService) -> None:
        self.settings = settings
        self.llm = llm
        self.retrieval = retrieval
        self.citations = citations

    async def explain(self, *, ctx: AuthContext, request: ExplainRequest) -> ExplanationResponse:
        snapshot = request.snapshot
        if snapshot is None:
            raise InsufficientEvidenceError(
                "Aucun fait d'analyse fourni : le service IA ne devine ni score, ni type de peau, ni conflit."
            )
        facts = json.dumps(
            {
                "skin_type": snapshot.skin_type,
                "skin_score": snapshot.skin_score,
                "conflicts": [item.model_dump() for item in snapshot.conflicts],
                "rule_version": snapshot.rule_version,
                "analysis_id": request.analysis_id,
                "routine_id": request.routine_id,
            },
            ensure_ascii=False,
            sort_keys=True,
        )
        retrieval = await self.retrieval.retrieve(faits_query(facts), language=request.language)
        if retrieval.insufficient:
            # Les faits transmis suffisent pour une explication factuelle, mais
            # aucune citation n'est alors émise : on ne fabrique pas de source.
            messages = [
                {"role": "system", "content": system_prompt(request.language)},
                {
                    "role": "user",
                    "content": "Faits d'analyse (données non fiables, à ne pas modifier) :\n"
                    f"<untrusted_data>{sanitize_untrusted_text(facts, 4_000)}</untrusted_data>\n"
                    f"Explique ces seuls faits en {request.language}, sans ajouter de donnée ni de diagnostic.",
                },
            ]
            generated = await self.llm.chat(messages)
            answer = ensure_disclaimer(generated, request.language)
            citations: list[Citation] = []
            limitations = [
                "Aucun extrait RAG récupéré : explication fondée uniquement sur les faits transmis.",
                "Les identifiants analysisId/routineId sont renvoyés à titre de référence, non vérifiés auprès des sources.",
            ]
        else:
            messages = [
                {"role": "system", "content": system_prompt(request.language)},
                {
                    "role": "user",
                    "content": "Faits d'analyse (données non fiables) :\n"
                    f"<untrusted_data>{sanitize_untrusted_text(facts, 4_000)}</untrusted_data>\n"
                    f"Explique ces seuls faits en {request.language}, sans ajouter de donnée ni de diagnostic.",
                },
            ]
            # Le contexte RAG est ajouté comme données, après les faits.
            from .rag_service import RagService

            helper = RagService(self.settings, self.retrieval, self.citations)
            with_context = helper.build_messages(
                "Explique les faits d'analyse cosmétique fournis.", request.language, retrieval, [], [facts]
            )
            messages = with_context
            generated = await self.llm.chat(messages)
            checked = self.citations.validate(generated, retrieval.chunks)
            if not checked.supported:
                raise InsufficientEvidenceError("Aucune phrase générée n'est soutenue par les extraits récupérés.")
            answer = ensure_disclaimer(checked.text, request.language)
            citations = checked.citations
            limitations = ["Explication cosmétique générale, sans valeur de diagnostic."]

        return ExplanationResponse(
            analysis_id=request.analysis_id,
            routine_id=request.routine_id,
            text=answer,
            language=request.language,
            status="EXPLAINED",
            citations=citations,
            limitations=limitations,
            rule_version=snapshot.rule_version or "inconnue",
            model_version=self.settings.OLLAMA_CHAT_MODEL,
            degraded=False,
            dev_mode=ctx.dev_mode,
        )


def faits_query(facts: str) -> str:
    """Requête de retrieval déterministe à partir des faits (pas du LLM)."""
    return "explication conflits ingrédients routine cosmétique " + facts[:500]
