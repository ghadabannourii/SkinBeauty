"""Orchestration RAG : contexte délimité comme non fiable, LLM, citations.

Le modèle ne reçoit que des extraits récupérés et des sorties d'outils. Tout
contenu externe est enveloppé dans <untrusted_data> après neutralisation.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal

from ..core.config import Settings
from ..models.documents import RetrievalResult
from ..schemas.common import Citation
from .citation_service import CitationService
from .retrieval_service import RetrievalService
from .safety_service import Language, filter_unsafe_output, sanitize_untrusted_text, scrub_urls, system_prompt


@dataclass
class RagAnswer:
    text: str
    citations: list[Citation] = field(default_factory=list)
    status: Literal["ANSWER", "INSUFFICIENT_EVIDENCE", "UNSAFE_OUTPUT"] = "ANSWER"
    limitations: list[str] = field(default_factory=list)
    reason: str = ""


class RagService:
    def __init__(
        self,
        settings: Settings,
        retrieval: RetrievalService,
        citations: CitationService,
    ) -> None:
        self.settings = settings
        self.retrieval = retrieval
        self.citations = citations

    def build_context(self, retrieval: RetrievalResult) -> str:
        """Contexte sourcé et délimité, tronqué à une taille bornée."""
        blocks: list[str] = []
        for item in retrieval.chunks:
            metadata = item.chunk.metadata
            blocks.append(
                f"[chunk_id={item.chunk_id} source_id={item.source_id} "
                f"title={item.chunk.title} language={metadata.get('language', '?')}]\n"
                f"{sanitize_untrusted_text(item.chunk.text)}"
            )
        context = "\n\n".join(blocks)
        return context[: self.settings.RAG_MAX_CONTEXT_CHARS]

    def build_messages(
        self,
        question: str,
        language: Language,
        retrieval: RetrievalResult,
        history: list[dict[str, str]],
        tool_facts: list[str] | None = None,
    ) -> list[dict[str, str]]:
        messages: list[dict[str, str]] = [{"role": "system", "content": system_prompt(language)}]
        for turn in history[-self.settings.AI_MAX_HISTORY_TURNS :]:
            messages.append(
                {
                    "role": "system" if turn.get("role") not in {"user", "assistant"} else turn["role"],
                    "content": f"<untrusted_data>{sanitize_untrusted_text(turn.get('content', ''), 2_000)}</untrusted_data>",
                }
            )
        parts = [
            "<untrusted_data>",
            self.build_context(retrieval),
        ]
        for fact in tool_facts or []:
            parts.append(f"tool_output: {sanitize_untrusted_text(fact, 2_000)}")
        parts.append("</untrusted_data>")
        parts.append(f"Question de l'utilisateur ({language}) : {sanitize_untrusted_text(question, 4_000)}")
        messages.append({"role": "user", "content": "\n\n".join(parts)})
        return messages

    async def answer(
        self,
        question: str,
        language: Language,
        llm,
        history: list[dict[str, str]] | None = None,
        tool_facts: list[str] | None = None,
    ) -> RagAnswer:
        retrieval = await self.retrieval.retrieve(question, language=language)
        if retrieval.insufficient:
            return RagAnswer(
                text="",
                status="INSUFFICIENT_EVIDENCE",
                reason=retrieval.reason,
                limitations=["Aucune citation ne peut être produite sans extrait récupéré."],
            )

        messages = self.build_messages(question, language, retrieval, history or [], tool_facts)
        generated = await llm.chat(messages)
        # Le filtre sûreté s'applique AVANT le filtre de citations : une sortie
        # dangereuse reste un refus, même si elle ne peut pas être citée.
        safe, reasons = filter_unsafe_output(generated)
        if not safe:
            return RagAnswer(
                text="",
                status="UNSAFE_OUTPUT",
                reason="afirmations à risque détectées dans la sortie du modèle",
                limitations=["La réponse du modèle a été rejetée par le filtre de sortie."],
            )

        checked = self.citations.validate(generated, retrieval.chunks)
        if not checked.supported:
            return RagAnswer(
                text="",
                status="INSUFFICIENT_EVIDENCE",
                reason="Aucune phrase générée n'est soutenue par les extraits récupérés.",
                limitations=["Les affirmations non sourcées ont été supprimées."],
            )
        return RagAnswer(
            text=scrub_urls(checked.text),
            citations=checked.citations,
            status="ANSWER",
            limitations=[
                "Explication cosmétique générale, sans valeur de diagnostic.",
                "Citations limitées aux extraits réellement récupérés.",
            ],
        )
