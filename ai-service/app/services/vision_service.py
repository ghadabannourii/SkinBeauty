"""Vision — contrôle de qualité d'image uniquement, AUCUN diagnostic.

Tant qu'aucun modèle n'a été audité (licences, biais, sous-groupes Fitzpatrick),
le service renvoie status=QUALITY_ONLY, detectedFeatures=[], confidence=null.
OpenCV est optionnel : un repli pure Python valide l'en-tête, les dimensions,
la corruption et l'orientation EXIF ; la netteté/luminosité sont alors marquées
« non disponibles » plutôt que devinées.
"""

from __future__ import annotations

import re
import struct
import uuid
from dataclasses import dataclass

from ..core.config import Settings
from ..core.errors import AIError
from ..core.middleware import get_metrics
from ..models.documents import utc_now
from ..schemas.vision import ImageQuality, QualityCheck, VisionAnalysisResponse
from .safety_service import ANALYSIS_UNAVAILABLE, QUESTION_NOT_INTERPRETED, Language

try:  # OpenCV reste optionnel
    import cv2  # type: ignore[import-not-found]
except ImportError:  # pragma: no cover - dépend de l'environnement
    cv2 = None  # type: ignore[assignment]

MAX_IMAGE_BYTES = 5_000_000
MAX_IMAGES = 5
MAX_QUESTION_CHARS = 500
MIN_DIMENSION = 256
BLUR_VARIANCE_THRESHOLD = 100.0
MIN_LUMINANCE = 40.0
MAX_LUMINANCE = 220.0

LICENSE_BIAS_NOTE = (
    "Aucun modèle de vision n'est déployé : aucune fiche versionnée nom/version/checksum, "
    "licence du modèle et du jeu de données, provenance/consentement, distribution Fitzpatrick I–VI, "
    "métriques par sous-groupe ni audit de biais n'a été validée. Toute inférence(pathologie, score "
    "de peau, âge de peau) est donc refusée."
)


@dataclass(frozen=True)
class ImageInput:
    data: bytes
    filename: str  # utilisé uniquement pour l'extension, jamais journalisé/renvoyé


def _image_format(data: bytes) -> str:
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    raise AIError(415, "UNSUPPORTED_MEDIA_TYPE", "Format d'image non autorisé (PNG/JPEG uniquement).")


def _normalize_question(question: str | None) -> str | None:
    """Borne la question sans la conserver, l'échoer ou l'interpréter."""
    if question is None:
        return None
    cleaned = " ".join(question.strip().split())
    if not cleaned:
        return None
    if len(cleaned) > MAX_QUESTION_CHARS:
        raise AIError(
            422,
            "VALIDATION_ERROR",
            f"Question trop longue ({MAX_QUESTION_CHARS} caractères maximum).",
        )
    return cleaned


def _png_info(data: bytes) -> tuple[int, int, bool]:
    position = 8
    width = height = 0
    ended = False
    while position + 8 <= len(data):
        length = int.from_bytes(data[position : position + 4], "big")
        kind = data[position + 4 : position + 8]
        if length > len(data) - position - 12:
            break
        chunk = data[position + 8 : position + 8 + length]
        if kind == b"IHDR" and len(chunk) >= 8:
            width, height = struct.unpack(">II", chunk[:8])
        if kind == b"IEND":
            ended = True
            break
        position += length + 12
    if not width or not height or not ended:
        raise AIError(422, "VALIDATION_ERROR", "Image PNG corrompue ou tronquée.")
    return width, height, ended


def _exif_orientation(app1: bytes) -> int | None:
    """Lit le tag EXIF 0x0112 (orientation) sans dépendance externe."""
    if not app1.startswith(b"Exif\x00\x00") or len(app1) < 14:
        return None
    tiff = app1[6:]
    endian = "<" if tiff[:2] == b"II" else (">" if tiff[:2] == b"MM" else None)
    if endian is None:
        return None
    try:
        magic, offset = struct.unpack(endian + "HI", tiff[2:8])
    except struct.error:
        return None
    if magic != 42 or offset + 2 > len(tiff):
        return None
    count = struct.unpack(endian + "H", tiff[offset : offset + 2])[0]
    for index in range(count):
        entry = offset + 2 + index * 12
        if entry + 12 > len(tiff):
            break
        tag, field_type = struct.unpack(endian + "HH", tiff[entry : entry + 4])
        if tag == 0x0112 and field_type == 3:
            return struct.unpack(endian + "H", tiff[entry + 8 : entry + 10])[0]
    return None


def _jpeg_info(data: bytes) -> tuple[int, int, int | None]:
    if data[:2] != b"\xff\xd8" or b"\xff\xd9" not in data[-4:]:
        raise AIError(422, "VALIDATION_ERROR", "Image JPEG corrompue ou tronquée.")
    position = 2
    width = height = 0
    orientation: int | None = None
    while position + 4 <= len(data):
        if data[position] != 0xFF:
            position += 1
            continue
        marker = data[position + 1]
        if marker in {0xD8, 0x01} or 0xD0 <= marker <= 0xD7:
            position += 2
            continue
        if marker == 0xD9:
            break
        length = int.from_bytes(data[position + 2 : position + 4], "big")
        if length < 2 or position + 2 + length > len(data):
            break
        segment = data[position + 4 : position + 2 + length]
        if marker == 0xE1:
            orientation = _exif_orientation(segment) or orientation
        if marker in {0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF} and len(segment) >= 5:
            height, width = struct.unpack(">HH", segment[1:5])
        if marker == 0xDA:
            break
        position += length + 2
    if not width or not height:
        raise AIError(422, "VALIDATION_ERROR", "Dimensions JPEG introuvables.")
    return width, height, orientation


def image_dimensions(image: ImageInput) -> tuple[int, int, int | None]:
    image_format = _image_format(image.data)
    if image_format == "png":
        width, height, _ = _png_info(image.data)
        return width, height, None
    return _jpeg_info(image.data)


def _open_cv_metrics(data: bytes) -> tuple[float | None, float | None, bool]:
    """(variance Laplacian, luminance moyenne, décodage réussi)."""
    if cv2 is None:  # repli : on ne prétend pas mesurer ce qu'on ne peut pas mesurer
        return None, None, False
    try:
        import numpy as np  # dépendance de OpenCV

        array = cv2.imdecode(np.frombuffer(data, dtype=np.uint8), cv2.IMREAD_GRAYSCALE)
        if array is None:
            return None, None, False
        blur = float(cv2.Laplacian(array, cv2.CV_64F).var())
        luminance = float(array.mean())
        return blur, luminance, True
    except Exception:
        return None, None, False


class VisionService:
    """Analyse de qualité bornée, sans modèle d'inférence."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def _check_one(self, image: ImageInput) -> tuple[list[QualityCheck], list[str]]:
        checks: list[QualityCheck] = []
        warnings: list[str] = []
        if len(image.data) > MAX_IMAGE_BYTES:
            raise AIError(422, "VALIDATION_ERROR", "Image trop volumineuse (5 Mo maximum).")

        width, height, orientation = image_dimensions(image)
        checks.append(
            QualityCheck(name="format", passed=True, detail="PNG/JPEG reconnu, en-tête et fin de fichier valides.")
        )
        if orientation and orientation in {5, 6, 7, 8}:
            warnings.append("Orientation EXIF avec rotation détectée : recadrer avant toute utilisation.")
        checks.append(
            QualityCheck(
                name="orientation_exif",
                passed=orientation not in {5, 6, 7, 8},
                detail="Orientation EXIF normale." if orientation not in {5, 6, 7, 8} else "Rotation EXIF détectée.",
            )
        )
        size_ok = width >= MIN_DIMENSION and height >= MIN_DIMENSION
        checks.append(
            QualityCheck(
                name="dimensions",
                passed=size_ok,
                detail=f"Dimensions {width}x{height} ; minimum {MIN_DIMENSION}x{MIN_DIMENSION}.",
            )
        )
        if not size_ok:
            warnings.append("Résolution insuffisante.")

        blur, luminance, decoded = _open_cv_metrics(image.data)
        if not decoded:
            checks.append(QualityCheck(name="sharpness", passed=None, detail="OpenCV absent : netteté non mesurée."))
            checks.append(QualityCheck(name="luminance", passed=None, detail="OpenCV absent : luminosité non mesurée."))
            warnings.append("Contrôles de netteté/luminosité indisponibles en mode repli.")
        else:
            checks.append(
                QualityCheck(
                    name="sharpness",
                    passed=blur is not None and blur >= BLUR_VARIANCE_THRESHOLD,
                    detail=f"Variance Laplacian: {round(blur, 1)} (seuil {BLUR_VARIANCE_THRESHOLD}).",
                )
            )
            checks.append(
                QualityCheck(
                    name="luminance",
                    passed=luminance is not None and MIN_LUMINANCE <= luminance <= MAX_LUMINANCE,
                    detail=f"Luminance moyenne: {round(luminance, 1)}.",
                )
            )
            if blur is not None and blur < BLUR_VARIANCE_THRESHOLD:
                warnings.append("Image probablement floue.")
            if luminance is not None and not (MIN_LUMINANCE <= luminance <= MAX_LUMINANCE):
                warnings.append("Exposition trop faible ou trop forte.")
        return checks, warnings

    async def analyze(
        self,
        images: list[ImageInput],
        *,
        consent: bool,
        language: Language,
        dev_mode: bool = False,
        analysis_id: str | None = None,
        question: str | None = None,
    ) -> VisionAnalysisResponse:
        get_metrics().vision_requests += 1
        if not consent:
            raise AIError(403, "CONSENT_REQUIRED", "Consentement image explicite requis.")
        if not 1 <= len(images) <= MAX_IMAGES:
            raise AIError(400, "VALIDATION_ERROR", f"Fournir entre 1 et {MAX_IMAGES} images.")
        normalized_question = _normalize_question(question)

        all_checks: list[QualityCheck] = []
        all_warnings: list[str] = []
        for image in images:
            checks, warnings = self._check_one(image)
            all_checks.extend(checks)
            all_warnings.extend(warnings)
        # Pas de doublon de messages entre images.
        all_warnings = list(dict.fromkeys(all_warnings))

        failed = any(check.passed is False for check in all_checks)
        unavailable = any(check.passed is None for check in all_checks)
        quality_status = "REJECTED" if failed else ("PARTIAL" if unavailable else "ACCEPTED")
        unavailable_message = ANALYSIS_UNAVAILABLE[language]
        explanation = unavailable_message
        if normalized_question is not None:
            explanation = f"{explanation} {QUESTION_NOT_INTERPRETED[language]}"
        limitations = [
            unavailable_message,
            LICENSE_BIAS_NOTE,
            "Aucune donnée de santé n'est stockée ni journalisée.",
        ]
        if normalized_question is not None:
            limitations.append(QUESTION_NOT_INTERPRETED[language])

        return VisionAnalysisResponse(
            analysis_id=analysis_id or str(uuid.uuid4()),
            status="QUALITY_ONLY",
            image_quality=ImageQuality(status=quality_status, checks=all_checks, warnings=all_warnings),
            detected_features=[],
            confidence=None,
            model_version="none",
            limitations=limitations,
            explanation=explanation,
            recommendations=[],
            question_received=normalized_question is not None,
            question_status="NOT_INTERPRETED",
            created_at=utc_now(),
            dev_mode=dev_mode,
        )
