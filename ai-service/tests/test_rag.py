"""RAG : chunking, métadonnées, dédup, retrieval seuillé, citations."""

from __future__ import annotations

import sys

import pytest
from pydantic import ValidationError

from app.core.errors import AIError
from app.models.documents import DocumentChunk, RetrievedChunk
from app.repositories.vector_store import (
    ChromaVectorStore,
    InMemoryVectorStore,
    VectorStoreUnavailableError,
    cosine_similarity,
)
from app.schemas.knowledge import KnowledgeMetadata
from app.services.citation_service import CitationService
from app.services.ingestion_service import (
    build_metadata,
    chunk_text,
    compute_sha256,
    normalize_text,
    source_type_from_filename,
    split_sentences,
)
from app.services.retrieval_service import RetrievalService


class FixedEmbedder:
    def __init__(self, vector):
        self.vector = vector

    async def embed(self, texts):
        return [list(self.vector) for _ in texts]


def metadata(source_id="src-1"):
    return KnowledgeMetadata(
        source_id=source_id,
        title="Titre source",
        source_type="txt",
        path_or_url="unit://src",
        version="1.0",
        language="fr",
        section="section A",
        license="test-interne",
        validated_by="unittest",
    )


def chunk(chunk_id, source_id, text, embedding):
    return DocumentChunk(
        chunk_id=chunk_id,
        source_id=source_id,
        text=text,
        metadata=build_metadata(metadata(source_id), "abc123", "section A"),
        embedding=embedding,
    )


def test_sha256_is_deterministic():
    assert compute_sha256(b"abc") == compute_sha256(b"abc")
    assert compute_sha256(b"abc") != compute_sha256(b"abd")


def test_source_type_whitelist():
    assert source_type_from_filename("doc.MD") == "md"
    assert source_type_from_filename("virus.exe") is None
    assert source_type_from_filename("sans_extension") is None


def test_normalize_text_removes_page_markers():
    text = "Page 1 of 2\nContenu utile.\n\n\n\nFin."
    result = normalize_text(text)
    assert "Page 1 of 2" not in result
    assert "Contenu utile." in result
    assert "\n\n\n" not in result


def test_split_sentences_keeps_punctuation():
    sentences = split_sentences("Première phrase. Deuxième phrase ! Troisième ?")
    assert sentences == ["Première phrase.", "Deuxième phrase !", "Troisième ?"]


def test_chunking_respects_target_and_overlap():
    sentences = " ".join(f"Phrase numero {index} sur la glycérine." for index in range(1, 31))
    chunks = chunk_text(sentences, target_tokens=40, overlap_tokens=10)
    assert len(chunks) > 1
    assert all(chunk.strip().endswith(".") for chunk in chunks)
    # Le chevauchement réapparaît au début du chunk suivant.
    assert chunks[1].startswith(chunks[0].split(".")[-2].strip())


def test_chunking_never_cuts_mid_sentence():
    text = " ".join(f"Le rétinol a un effet numero {index}." for index in range(20))
    chunks = chunk_text(text, target_tokens=25, overlap_tokens=5)
    original = split_sentences(text)
    joined = " ".join(chunks)
    assert all(sentence in joined for sentence in original)


def test_chunking_empty_text():
    assert chunk_text("   ") == []


def test_chunking_long_sentence_is_not_broken_mid_word():
    long_sentence = " ".join(["glycerine"] * 60) + "."
    chunks = chunk_text(long_sentence, target_tokens=20, overlap_tokens=5)
    assert chunks == [long_sentence]


def test_metadata_contains_all_mandatory_fields():
    result = build_metadata(metadata(), "hash", "section A")
    expected = {
        "source_id", "title", "source_type", "path_or_url", "version", "language",
        "section", "license", "ingested_at", "content_hash", "validated_by",
    }
    assert expected.issubset(result)
    assert result["content_hash"] == "hash"
    assert result["validated_by"] == "unittest"


def test_metadata_requires_license_and_validator():
    with pytest.raises(ValidationError):
        KnowledgeMetadata(
            source_id="s", title="t", source_type="txt", path_or_url="p", version="1", language="fr"
        )


def test_cosine_similarity():
    assert cosine_similarity([1, 0], [1, 0]) == pytest.approx(1.0)
    assert cosine_similarity([1, 0], [0, 1]) == pytest.approx(0.0)
    assert cosine_similarity([], [1]) == 0.0


async def test_ingestion_deduplicates_by_sha256(settings):
    from app.services.ingestion_service import IngestionService

    service = IngestionService(settings, InMemoryVectorStore(), FixedEmbedder([1.0, 0.0]))
    data = b"Contenu de demonstration pour le RAG."
    first = await service.ingest(data, "doc.txt", metadata())
    second = await service.ingest(data, "doc.txt", metadata())
    assert first.chunk_count >= 1
    assert second.deduplicated is True
    assert service.store.count() == first.chunk_count


async def test_ingestion_rejects_unsupported_extension(settings):
    from app.services.ingestion_service import IngestionService

    service = IngestionService(settings, InMemoryVectorStore(), FixedEmbedder([1.0, 0.0]))
    with pytest.raises(AIError) as exc:
        await service.ingest(b"data", "evil.exe", metadata())
    assert exc.value.status_code == 415


async def test_ingestion_rejects_extension_metadata_mismatch(settings):
    from app.services.ingestion_service import IngestionService

    wrong = metadata().model_copy(update={"source_type": "pdf"})
    service = IngestionService(settings, InMemoryVectorStore(), FixedEmbedder([1.0, 0.0]))
    with pytest.raises(AIError) as exc:
        await service.ingest(b"data", "doc.txt", wrong)
    assert exc.value.status_code == 415


async def test_ingestion_rejects_oversize_file(settings):
    from app.services.ingestion_service import IngestionService

    limited = settings.model_copy(update={"RAG_MAX_SOURCE_BYTES": 10})
    service = IngestionService(limited, InMemoryVectorStore(), FixedEmbedder([1.0, 0.0]))
    with pytest.raises(AIError) as exc:
        await service.ingest(b"x" * 20, "doc.txt", metadata())
    assert exc.value.status_code == 400


async def test_ingest_endpoint_returns_202_and_chunks(dev_client, mock_llm):
    response = await dev_client.post(
        "/api/v1/ai/knowledge/ingest",
        data={
            "source_id": "endpoint-doc",
            "title": "Doc endpoint",
            "source_type": "txt",
            "path_or_url": "unit://endpoint",
            "version": "1.0",
            "language": "fr",
            "license": "test",
            "validated_by": "unittest",
        },
        files={"file": ("doc.txt", b"Le retinol peut irriter les peaux sensibles.", "text/plain")},
    )
    assert response.status_code == 202
    body = response.json()
    assert body["status"] == "COMPLETED"
    assert body["chunksIndexed"] >= 1
    assert body["devMode"] is True


async def test_ingest_endpoint_rejects_unvalidated_source(dev_client):
    response = await dev_client.post(
        "/api/v1/ai/knowledge/ingest",
        data={"source_id": "x", "title": "x", "source_type": "txt", "path_or_url": "p", "version": "1", "language": "fr"},
        files={"file": ("doc.txt", b"contenu", "text/plain")},
    )
    assert response.status_code == 400
    assert response.json()["code"] == "VALIDATION_ERROR"


async def test_retrieval_filters_below_threshold(settings):
    store = InMemoryVectorStore()
    store.add([chunk("c1", "s1", " pertinent ", [1.0, 0.0]), chunk("c2", "s2", " non ", [0.0, 1.0])])
    service = RetrievalService(settings, store, FixedEmbedder([1.0, 0.0]))
    result = await service.retrieve("question", threshold=0.8, top_k=2)
    assert result.insufficient is False
    assert [item.chunk_id for item in result.chunks] == ["c1"]


async def test_retrieval_top_k_limit(settings):
    store = InMemoryVectorStore()
    store.add(
        [chunk(f"c{index}", f"s{index}", "texte", [1.0, index / 10.0]) for index in range(5)]
    )
    service = RetrievalService(settings, store, FixedEmbedder([1.0, 0.0]))
    result = await service.retrieve("question", threshold=0.0, top_k=2)
    assert len(result.chunks) <= 2


async def test_retrieval_deduplicates_by_source_id(settings):
    store = InMemoryVectorStore()
    store.add(
        [
            chunk("c1", "same-source", "premier", [1.0, 0.0]),
            chunk("c2", "same-source", "deuxième", [0.99, 0.01]),
            chunk("c3", "other", "autre", [0.5, 0.5]),
        ]
    )
    service = RetrievalService(settings, store, FixedEmbedder([1.0, 0.0]))
    result = await service.retrieve("question", threshold=0.0, top_k=5)
    assert len({item.source_id for item in result.chunks}) == len(result.chunks)


async def test_retrieval_insufficient_when_store_empty(settings):
    service = RetrievalService(settings, InMemoryVectorStore(), FixedEmbedder([1.0, 0.0]))
    result = await service.retrieve("question")
    assert result.insufficient is True
    assert result.chunks == []


async def test_retrieval_insufficient_when_all_scores_low(settings):
    store = InMemoryVectorStore()
    store.add([chunk("c1", "s1", "hors sujet", [0.0, 1.0])])
    service = RetrievalService(settings, store, FixedEmbedder([1.0, 0.0]))
    result = await service.retrieve("question", threshold=0.95)
    assert result.insufficient is True
    assert "seuil" in result.reason


def _retrieved(text="Le rétinol peut irriter les peaux sensibles."):
    doc = chunk("c1", "s1", text, [1.0, 0.0])
    return [RetrievedChunk(chunk=doc, score=0.9)]


def test_citation_keeps_supported_sentence():
    result = CitationService().validate("Le rétinol peut irriter les peaux sensibles.", _retrieved())
    assert result.supported is True
    assert len(result.citations) == 1
    assert result.citations[0].chunk_id == "c1"
    assert result.citations[0].source_id == "s1"


def test_citation_drops_fabricated_marker():
    result = CitationService().validate(
        "Le rétinol peut irriter les peaux sensibles. [source_fabriquee]", _retrieved()
    )
    assert "source_fabriquee" not in result.text
    assert all(citation.source_id != "source_fabriquee" for citation in result.citations)
    assert result.supported is True  # la phrase soutenue est conservée


def test_citation_drops_unsupported_sentence():
    result = CitationService().validate(
        "Le rétinol peut irriter les peaux sensibles. Le prix de l'abonnement est 99 euros.", _retrieved()
    )
    assert "99 euros" not in result.text
    assert result.dropped_sentences == 1


def test_citation_without_retrieved_chunks_refuses():
    result = CitationService().validate("Une affirmation quelconque.", [])
    assert result.supported is False
    assert result.citations == []


def test_citation_excerpt_is_truncated():
    long_text = "Le rétinol peut irriter les peaux sensibles. " + " ".join(["rétinol"] * 200)
    result = CitationService().validate("Le rétinol peut irriter les peaux sensibles.", _retrieved(long_text))
    assert len(result.citations[0].extrait) <= 241


def test_chroma_adapter_fails_gracefully_when_optional_package_absent(monkeypatch):
    monkeypatch.setitem(sys.modules, "chromadb", None)
    with pytest.raises(VectorStoreUnavailableError):
        ChromaVectorStore("./.chroma", "test")
