"""Les téléversements sont bornés AVANT toute lecture intégrale."""

from __future__ import annotations

import pytest

from app.api.v1.router import analyze_vision, ingest_knowledge
from app.core.config import Settings
from app.core.errors import AIError
from app.core.security import AuthContext
from app.services.vision_service import MAX_IMAGE_BYTES, MAX_IMAGES


class RecordingUpload:
    """UploadFile minimal : enregistre exactement les lectures demandées."""

    def __init__(self, *, declared_size: int | None, content_size: int, filename: str) -> None:
        self.filename = filename
        self.size = declared_size
        self._content_size = content_size
        self.read_sizes: list[int] = []

    async def read(self, size: int = -1) -> bytes:
        self.read_sizes.append(size)
        if size < 0:
            size = self._content_size
        return b"x" * min(size, self._content_size)


class StubVision:
    def __init__(self) -> None:
        self.called = False
        self.images: list = []

    async def analyze(self, images, **kwargs):
        self.called = True
        self.images = images
        return {"status": "QUALITY_ONLY"}


class StubIngestion:
    def __init__(self) -> None:
        self.called = False

    async def ingest(self, data: bytes, filename: str, metadata):
        self.called = True
        return SimpleResult()


class SimpleResult:
    deduplicated = False
    chunk_count = 1
    content_hash = "hash-de-test"


ADMIN = AuthContext(sub="admin-sub", roles=frozenset({"admin", "user"}))
USER = AuthContext(sub="user-sub", roles=frozenset({"user"}))


async def test_vision_rejects_six_uploads_before_reading_any_byte():
    files = [
        RecordingUpload(declared_size=1, content_size=1, filename=f"p{index}.png")
        for index in range(MAX_IMAGES + 1)
    ]
    service = StubVision()

    with pytest.raises(AIError) as excinfo:
        await analyze_vision(
            files=files,
            image_consent=True,
            language="fr",
            analysis_id=None,
            question=None,
            ctx=USER,
            service=service,
        )

    assert excinfo.value.status_code == 400
    assert excinfo.value.code == "VALIDATION_ERROR"
    assert all(upload.read_sizes == [] for upload in files)
    assert service.called is False


async def test_vision_reads_at_most_one_byte_over_the_limit():
    upload = RecordingUpload(
        declared_size=None,
        content_size=MAX_IMAGE_BYTES * 2,
        filename="gros.png",
    )
    service = StubVision()

    with pytest.raises(AIError) as excinfo:
        await analyze_vision(
            files=[upload],
            image_consent=True,
            language="fr",
            analysis_id=None,
            question=None,
            ctx=USER,
            service=service,
        )

    assert excinfo.value.status_code == 422
    assert upload.read_sizes == [MAX_IMAGE_BYTES + 1]
    assert service.called is False


async def test_vision_uses_declared_size_without_reading():
    upload = RecordingUpload(
        declared_size=MAX_IMAGE_BYTES + 1,
        content_size=MAX_IMAGE_BYTES + 1,
        filename="gros.png",
    )

    with pytest.raises(AIError):
        await analyze_vision(
            files=[upload],
            image_consent=True,
            language="fr",
            analysis_id=None,
            question=None,
            ctx=USER,
            service=StubVision(),
        )

    assert upload.read_sizes == []


async def test_ingest_reads_at_most_one_byte_over_configured_limit():
    limit = 2_000
    upload = RecordingUpload(
        declared_size=None,
        content_size=limit * 10,
        filename="gros.txt",
    )
    service = StubIngestion()
    settings = Settings(_env_file=None, RAG_MAX_SOURCE_BYTES=limit)

    with pytest.raises(AIError) as excinfo:
        await ingest_knowledge(
            file=upload,
            source_id="src-test",
            title="Document",
            source_type="txt",
            path_or_url="gros.txt",
            version="1",
            language="fr",
            license="MIT",
            validated_by="qa",
            section="général",
            ctx=ADMIN,
            service=service,
            settings=settings,
        )

    assert excinfo.value.status_code == 400
    assert upload.read_sizes == [limit + 1]
    assert service.called is False
