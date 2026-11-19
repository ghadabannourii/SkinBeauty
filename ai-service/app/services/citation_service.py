"""Validation des citations anti-hallucination.

Une citation n'est émise que si le chunk a réellement été récupéré et si la
phrase qu'elle accompagne est lexicalement soutenue par ce chunk. Les marqueurs
fabriqués par le modèle (ex. [source_inexistante]) entraînent le retrait de la
phrase. Aucune citation n'est créée à partir du seul texte généré.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from ..models.documents import RetrievedChunk
from ..schemas.common import Citation
from .ingestion_service import split_sentences

_MARKER = re.compile(r"\[([^\[\]]{1,80})\]")
_STOPWORDS = {
    "le", "la", "les", "de", "des", "du", "un", "une", "et", "ou", "est", "sont", "en",
    "dans", "pour", "avec", "sur", "que", "qui", "ce", "cette", "il", "elle", "the",
    "of", "and", "is", "are", "to", "in", "for", "with", "a", "an", "this", "that",
    "هذا", "هذه", "في", "من", "على", "عن", "مع", "أو", "و",
}


def _tokens(text: str) -> set[str]:
    return {
        token
        for token in re.findall(r"\w+", text.casefold(), flags=re.UNICODE)
        if len(token) > 2 and token not in _STOPWORDS
    }


def support_score(sentence: str, chunk_text: str) -> float:
    """Part des mots de la phrase retrouvés dans le chunk (containment)."""
    sentence_tokens = _tokens(sentence)
    if not sentence_tokens:
        return 0.0
    chunk_tokens = _tokens(chunk_text)
    return len(sentence_tokens & chunk_tokens) / len(sentence_tokens)


def excerpt(text: str, max_chars: int = 240) -> str:
    normalized = " ".join(text.split())
    return normalized if len(normalized) <= max_chars else normalized[: max_chars - 1] + "…"


@dataclass
class CitationResult:
    text: str
    citations: list[Citation] = field(default_factory=list)
    supported: bool = False
    dropped_sentences: int = 0


class CitationService:
    """Filtre les phrases non soutenues et ne cite que des chunks récupérés."""

    def __init__(self, min_support: float = 0.5) -> None:
        self.min_support = min_support

    def validate(self, answer: str, retrieved: list[RetrievedChunk]) -> CitationResult:
        if not answer.strip() or not retrieved:
            return CitationResult(text="", supported=False)

        valid_ids = {chunk.chunk_id for chunk in retrieved} | {chunk.source_id for chunk in retrieved}
        kept: list[str] = []
        used: dict[str, RetrievedChunk] = {}
        dropped = 0

        for sentence in split_sentences(answer):
            markers = _MARKER.findall(sentence)
            if any(marker not in valid_ids for marker in markers):
                dropped += 1
                continue
            best = max(retrieved, key=lambda item: support_score(sentence, item.chunk.text))
            if support_score(sentence, best.chunk.text) < self.min_support:
                dropped += 1
                continue
            kept.append(sentence)
            used[best.chunk_id] = best

        citations = [
            Citation(
                source_id=item.source_id,
                title=item.chunk.title,
                chunk_id=item.chunk_id,
                score=round(item.score, 4),
                extrait=excerpt(item.chunk.text),
            )
            for item in sorted(used.values(), key=lambda value: -value.score)
        ]
        return CitationResult(text=" ".join(kept).strip(), citations=citations, supported=bool(kept), dropped_sentences=dropped)
