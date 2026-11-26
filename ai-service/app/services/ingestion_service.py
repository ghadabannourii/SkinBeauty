"""Ingestion RAG : whitelist, limite de taille, sha256, métadonnées, chunking.

Aucun document n'est accepté sans licence et sans validateur identifié.
Le chunking approxime les tokens sans tokenizer externe et ne coupe jamais
au milieu d'une phrase (les phrases longues sont découpées sur des virgules).
"""

from __future__ import annotations

import hashlib
import re
import unicodedata
from dataclasses import dataclass, field

from ..core.config import Settings
from ..core.errors import AIError
from ..models.documents import DocumentChunk, utc_now
from ..repositories.vector_store import VectorStore
from ..schemas.knowledge import KnowledgeMetadata
from .ollama_client import EmbeddingProvider

SUPPORTED_SOURCE_TYPES = {"pdf", "txt", "md"}
_EXTENSION_TO_TYPE = {".pdf": "pdf", ".txt": "txt", ".md": "md"}


@dataclass
class IngestionResult:
    content_hash: str
    chunk_count: int
    chunks: list[DocumentChunk] = field(default_factory=list)
    deduplicated: bool = False


def compute_sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def source_type_from_filename(filename: str) -> str | None:
    lowered = filename.lower()
    for extension, source_type in _EXTENSION_TO_TYPE.items():
        if lowered.endswith(extension):
            return source_type
    return None


def normalize_text(raw: str) -> str:
    """Normalisation Unicode et retrait des en-têtes/pieds de page simples."""
    text = unicodedata.normalize("NFC", raw).replace("\ufeff", "").replace("\r\n", "\n")
    kept: list[str] = []
    for line in text.splitlines():
        stripped = line.strip()
        if re.match(r"^(?:page\s+\d+\s*(?:/|sur|of)\s*\d+|©|copyright|confidentiel(?:le)?)\b", stripped, re.I):
            continue
        kept.append(stripped)
    text = "\n".join(kept)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def extract_text(data: bytes, source_type: str) -> str:
    """Extraction de texte. PDF = dépendance optionnelle pypdf, jamais inventée."""
    if source_type in {"txt", "md"}:
        return data.decode("utf-8", errors="replace")
    try:
        from pypdf import PdfReader  # type: ignore[import-not-found]
    except ImportError as exc:
        raise AIError(
            422,
            "INGESTION_UNAVAILABLE",
            "Extraction PDF indisponible : installez pypdf ou fournissez un .txt/.md.",
        ) from exc
    from io import BytesIO

    try:
        reader = PdfReader(BytesIO(data))
        return "\n".join(page.extract_text() or "" for page in reader.pages)
    except Exception as exc:
        raise AIError(422, "VALIDATION_ERROR", "Fichier PDF illisible ou corrompu.") from exc


def split_sentences(text: str) -> list[str]:
    """Découpe en phrases en conservant la ponctuation finale."""
    flattened = re.sub(r"\s+", " ", text).strip()
    if not flattened:
        return []
    return [part.strip() for part in re.findall(r"[^.!?]+[.!?]+(?=['\")\]]+)?|[^.!?]+$", flattened) if part.strip()]


def approx_tokens(text: str) -> int:
    """Approximation déterministe (~1 token / mot ou signe)."""
    return len(re.findall(r"\w+|[^\w\s]", text, flags=re.UNICODE))


def split_sections(text: str) -> list[str]:
    """Découpage par titre Markdown / intitulé de section, puis paragraphes."""
    lines = text.splitlines()
    sections: list[str] = []
    current: list[str] = []
    for line in lines:
        is_heading = bool(re.match(r"^\s{0,3}#{1,6}\s+\S", line)) or bool(
            re.match(r"^\s*(?:section|chapitre)\s+\d+", line, re.I)
        )
        if is_heading and current:
            sections.append("\n".join(current).strip())
            current = [line]
        else:
            current.append(line)
    if current:
        sections.append("\n".join(current).strip())

    expanded: list[str] = []
    for section in sections:
        paragraphs = [p.strip() for p in re.split(r"\n\s*\n", section) if p.strip()]
        expanded.extend(paragraphs or [section])
    return [section for section in expanded if section]


def _split_long_sentence(sentence: str, target: int) -> list[str]:
    """Coupe uniquement sur des frontières de proposition, jamais dans un mot."""
    if approx_tokens(sentence) <= target:
        return [sentence]
    parts = [part.strip() for part in re.split(r"(?<=[;:])\s+", sentence) if part.strip()]
    if len(parts) == 1:
        parts = [part.strip() for part in re.split(r"(?<=,)\s+", sentence) if part.strip()]
    return parts or [sentence]


def chunk_text(text: str, target_tokens: int = 800, overlap_tokens: int = 120) -> list[str]:
    """Découpe en chunks ~cibles avec chevauchement par phrases entières."""
    output: list[str] = []
    for section in split_sections(text):
        sentences: list[str] = []
        for sentence in split_sentences(section):
            sentences.extend(_split_long_sentence(sentence, target_tokens))
        if not sentences:
            continue
        current: list[str] = []
        current_tokens = 0
        current_is_overlap = False
        for sentence in sentences:
            size = approx_tokens(sentence)
            if size > target_tokens:
                # Phrase indivisible : on la conserve entière plutôt que de la
                # tronquer ; le dépassement est documenté dans les limitations.
                if current:
                    output.append(" ".join(current))
                    current, current_tokens = [], 0
                output.append(sentence)
                continue
            if current and current_tokens + size > target_tokens:
                output.append(" ".join(current))
                if current_is_overlap:
                    # Le chevauchement empêcherait de placer la phrase suivante :
                    # on l'abandonne plutôt que de boucler sur le même chunk.
                    current, current_tokens = [], 0
                else:
                    overlap: list[str] = []
                    overlap_size = 0
                    for previous in reversed(current):
                        previous_size = approx_tokens(previous)
                        if overlap_size + previous_size > overlap_tokens:
                            break
                        overlap.insert(0, previous)
                        overlap_size += previous_size
                    current, current_tokens = overlap, overlap_size
                current_is_overlap = bool(current)
            current.append(sentence)
            current_tokens += size
            current_is_overlap = False
        if current:
            output.append(" ".join(current))
    return [chunk for chunk in output if chunk.strip()]


def build_metadata(metadata: KnowledgeMetadata, content_hash: str, section: str) -> dict:
    """Métadonnées obligatoires de chaque chunk (audit RAG)."""
    return {
        "source_id": metadata.source_id,
        "title": metadata.title,
        "source_type": metadata.source_type,
        "path_or_url": metadata.path_or_url,
        "version": metadata.version,
        "language": metadata.language,
        "section": section or metadata.section,
        "license": metadata.license,
        "ingested_at": utc_now(),
        "content_hash": content_hash,
        "validated_by": metadata.validated_by,
    }


class IngestionService:
    """Orchestre l'ingestion et l'indexation dans le vector store."""

    def __init__(self, settings: Settings, store: VectorStore, embedder: EmbeddingProvider) -> None:
        self.settings = settings
        self.store = store
        self.embedder = embedder

    async def ingest(self, data: bytes, filename: str, metadata: KnowledgeMetadata) -> IngestionResult:
        if len(data) > self.settings.RAG_MAX_SOURCE_BYTES:
            raise AIError(400, "VALIDATION_ERROR", "Fichier source trop volumineux.")
        if not data:
            raise AIError(400, "VALIDATION_ERROR", "Fichier source vide.")

        detected_type = source_type_from_filename(filename)
        if detected_type not in SUPPORTED_SOURCE_TYPES:
            raise AIError(415, "UNSUPPORTED_MEDIA_TYPE", "Type de source non autorisé (pdf/txt/md uniquement).")
        if detected_type != metadata.source_type:
            raise AIError(415, "UNSUPPORTED_MEDIA_TYPE", "source_type ne correspond pas à l'extension du fichier.")

        content_hash = compute_sha256(data)
        if self.store.has_content_hash(content_hash):
            return IngestionResult(content_hash=content_hash, chunk_count=0, deduplicated=True)

        raw = extract_text(data, metadata.source_type)
        text = normalize_text(raw)
        if not text:
            raise AIError(422, "VALIDATION_ERROR", "Aucun texte extractible de la source.")
        chunks = chunk_text(text, self.settings.RAG_CHUNK_TOKENS, self.settings.RAG_CHUNK_OVERLAP)
        if not chunks:
            raise AIError(422, "VALIDATION_ERROR", "Aucun chunk produit.")

        embeddings = await self.embedder.embed(chunks)
        if len(embeddings) != len(chunks):
            raise AIError(502, "UPSTREAM_ERROR", "Nombre d'embeddings incohérent.")

        documents = [
            DocumentChunk(
                chunk_id=f"{metadata.source_id}:{content_hash[:10]}:{index}",
                source_id=metadata.source_id,
                text=chunk,
                metadata=build_metadata(metadata, content_hash, f"chunk-{index + 1}"),
                embedding=embedding,
                index=index,
            )
            for index, (chunk, embedding) in enumerate(zip(chunks, embeddings))
        ]
        self.store.add(documents)
        return IngestionResult(content_hash=content_hash, chunk_count=len(documents), chunks=documents)
