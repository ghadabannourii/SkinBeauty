"""Vision : qualité uniquement, aucun diagnostic fabriqué."""

from __future__ import annotations

import struct
import zlib

import pytest

import app.services.vision_service as vision_module


def make_png(width: int = 300, height: int = 300) -> bytes:
    """PNG valide généré en mémoire (aucune bibliothèque d'image requise)."""
    raw = b"".join(b"\x00" + bytes([128, 128, 128]) * width for _ in range(height))

    def packet(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + packet(b"IHDR", ihdr) + packet(b"IDAT", zlib.compress(raw)) + packet(b"IEND", b"")


def post_vision(client, files=None, **data):
    payload = {"imageConsent": "true", "language": "fr"}
    payload.update(data)
    return client.post("/api/v1/ai/vision/analyze", files=files or [("files", ("photo.png", make_png(), "image/png"))], data=payload)


async def test_valid_image_returns_quality_only(dev_client):
    response = await post_vision(dev_client)
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "QUALITY_ONLY"
    assert body["detectedFeatures"] == []
    assert body["confidence"] is None
    assert body["modelVersion"] == "none"
    assert body["imageQuality"]["checks"]


async def test_question_is_received_but_never_interpreted_or_echoed(dev_client):
    marker = "QUESTION_SENSIBLE_12345"
    response = await post_vision(dev_client, question=f"  {marker}  ")
    assert response.status_code == 200
    body = response.json()
    assert body["questionReceived"] is True
    assert body["questionStatus"] == "NOT_INTERPRETED"
    assert "Question reçue mais non interprétée" in body["explanation"]
    assert "Question reçue mais non interprétée" in " ".join(body["limitations"])
    assert marker not in response.text
    assert body["status"] == "QUALITY_ONLY"


async def test_missing_or_blank_question_is_not_marked_received(dev_client):
    without = (await post_vision(dev_client)).json()
    blank = (await post_vision(dev_client, question="   \n\t")).json()
    for body in (without, blank):
        assert body["questionReceived"] is False
        assert body["questionStatus"] == "NOT_INTERPRETED"
        assert "non interprétée" not in body["explanation"]


async def test_oversized_question_rejected_without_echo(dev_client):
    oversized = "x" * 501
    response = await post_vision(dev_client, question=oversized)
    assert response.status_code == 422
    assert response.json()["code"] == "VALIDATION_ERROR"
    assert oversized not in response.text


async def test_arabic_question_notice_is_language_aware(dev_client):
    response = await post_vision(dev_client, language="ar", question="هل هذه أزمة؟")
    assert response.status_code == 200
    body = response.json()
    assert body["questionReceived"] is True
    assert "لم تتم تفسيره" in body["explanation"]
    assert "هل هذه أزمة؟" not in response.text


async def test_no_diagnosis_fields_or_claims(dev_client):
    response = await post_vision(dev_client)
    body = response.json()
    forbidden = {"diagnosis", "pathology", "skinAge", "score", "detectedConditions"}
    assert forbidden.isdisjoint(body)
    text = response.text.lower()
    assert "acné" not in text
    assert "psoriasis" not in text
    assert "vous avez" not in text
    assert "analyse d'image indisponible" in text


async def test_corrupted_image_rejected(dev_client):
    response = await post_vision(
        dev_client, files=[("files", ("photo.png", b"\x89PNG\r\n\x1a\ntruncated", "image/png"))]
    )
    assert response.status_code == 422
    assert response.json()["code"] == "VALIDATION_ERROR"


async def test_oversized_image_rejected(dev_client):
    huge = make_png(10, 10) + b"x" * 5_000_000
    response = await post_vision(dev_client, files=[("files", ("photo.png", huge, "image/png"))])
    assert response.status_code == 422


async def test_unsupported_format_rejected(dev_client):
    response = await post_vision(dev_client, files=[("files", ("photo.gif", b"GIF89a....", "image/gif"))])
    assert response.status_code == 415
    assert response.json()["code"] == "UNSUPPORTED_MEDIA_TYPE"


async def test_consent_required(dev_client):
    response = await post_vision(dev_client, imageConsent="false")
    assert response.status_code == 403
    assert response.json()["code"] == "CONSENT_REQUIRED"


async def test_too_many_images_rejected(dev_client):
    files = [("files", (f"p{index}.png", make_png(10, 10), "image/png")) for index in range(6)]
    response = await post_vision(dev_client, files=files)
    assert response.status_code == 400


async def test_exif_rotation_warning(monkeypatch, dev_client):
    monkeypatch.setattr(vision_module, "_jpeg_info", lambda data: (300, 300, 6))
    jpeg = b"\xff\xd8\xff\xe0\x00\x04JFIF\xff\xd9"
    response = await post_vision(dev_client, files=[("files", ("photo.jpg", jpeg, "image/jpeg"))])
    assert response.status_code == 200
    warnings = " ".join(response.json()["imageQuality"]["warnings"])
    assert "EXIF" in warnings


async def test_opencv_absent_fallback_marks_checks_unmeasured(monkeypatch, dev_client):
    monkeypatch.setattr(vision_module, "cv2", None)
    response = await post_vision(dev_client)
    body = response.json()
    checks = {item["name"]: item for item in body["imageQuality"]["checks"]}
    assert checks["sharpness"]["passed"] is None
    assert checks["luminance"]["passed"] is None
    assert body["status"] == "QUALITY_ONLY"


async def test_arabic_explanation_says_analysis_unavailable(dev_client):
    response = await post_vision(dev_client, language="ar")
    assert response.status_code == 200
    assert "تحليل الصورة غير متاح" in response.json()["explanation"]


async def test_vision_response_marks_dev_mode(dev_client):
    response = await post_vision(dev_client)
    assert response.json()["devMode"] is True


def test_image_format_detection_raises_for_unknown_bytes():
    with pytest.raises(Exception):
        vision_module._image_format(b"not an image")
