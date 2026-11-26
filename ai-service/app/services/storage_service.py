"""Stockage privé d'images sur un endpoint S3/MinIO — optionnel et sans dépendance pip.

Les URL signées utilisent AWS Signature V4 (HMAC-SHA256 sur une requête
canonicalisée, `X-Amz-Expires=3600`). Seul le client HTTP de la stdlib est
utilisé. Aucun secret, nom d'objet ni URL signée n'est journalisé.

Le service reste ``QUALITY_ONLY`` : stocker une image ne produit aucun score,
diagnostic, âge de peau ni historique d'analyse. Sans configuration complète,
aucune image n'est envoyée.
"""

from __future__ import annotations

import hashlib
import hmac
import re
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import TYPE_CHECKING
from urllib.error import URLError
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import Request, urlopen

from ..core.errors import AIError

if TYPE_CHECKING:  # évite un cycle d'import avec le service vision
    from .vision_service import ImageInput

REGION = "us-east-1"
SERVICE = "s3"
SIGNED_EXPIRY_SECONDS = 3600  # 1 heure, exigence contractuelle
_UNSIGNED_PAYLOAD = "UNSIGNED-PAYLOAD"


@dataclass(frozen=True)
class SignedUpload:
    object_key: str
    url: str
    expires_at: str  # ISO-8601 UTC


def _sign(key: bytes, message: str) -> bytes:
    return hmac.new(key, message.encode("utf-8"), hashlib.sha256).digest()


def signing_key(secret_key: str, date_stamp: str, region: str = REGION) -> bytes:
    """Chaîne HMAC-SHA256 AWS4 : date → région → service → aws4_request."""
    key = _sign(("AWS4" + secret_key).encode("utf-8"), date_stamp)
    key = _sign(key, region)
    key = _sign(key, SERVICE)
    return _sign(key, "aws4_request")


def canonical_query(params: dict[str, str]) -> str:
    """Query canonicalisée : clés triées, `%20`, `-_.~` non échappés."""
    return urlencode(sorted(params.items()), quote_via=quote, safe="-_.~")


def presign_put_url(
    *,
    endpoint: str,
    bucket: str,
    access_key: str,
    secret_key: str,
    object_key: str,
    now: datetime | None = None,
    expires: int = SIGNED_EXPIRY_SECONDS,
) -> SignedUpload:
    """Construit une URL PUT signée SigV4, valable une heure par défaut."""
    if not all((endpoint, bucket, access_key, secret_key, object_key)):
        raise ValueError("Configuration de stockage incomplète")
    if expires < 1:
        raise ValueError("L'expiration doit être positive")
    parsed = urlsplit(endpoint)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ValueError("AI_STORAGE_ENDPOINT doit être une URL http(s)")

    moment = now or datetime.now(timezone.utc)
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    moment = moment.astimezone(timezone.utc)
    amz_date = moment.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = moment.strftime("%Y%m%d")

    prefix = parsed.path.rstrip("/")
    key_path = object_key.lstrip("/")
    canonical_uri = quote(f"{prefix}/{bucket}/{key_path}", safe="/-_.~")
    host = parsed.netloc
    scope = f"{date_stamp}/{REGION}/{SERVICE}/aws4_request"
    params = {
        "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
        "X-Amz-Credential": f"{access_key}/{scope}",
        "X-Amz-Date": amz_date,
        "X-Amz-Expires": str(expires),
        "X-Amz-SignedHeaders": "host",
    }
    query = canonical_query(params)
    canonical_headers = f"host:{host}\n"
    signed_headers = "host"
    canonical_request = "\n".join(
        ["PUT", canonical_uri, query, canonical_headers, signed_headers, _UNSIGNED_PAYLOAD]
    )
    string_to_sign = "\n".join(
        [
            "AWS4-HMAC-SHA256",
            amz_date,
            scope,
            hashlib.sha256(canonical_request.encode("utf-8")).hexdigest(),
        ]
    )
    signature = hmac.new(signing_key(secret_key, date_stamp), string_to_sign.encode("utf-8"), hashlib.sha256).hexdigest()
    url = f"{parsed.scheme}://{host}{canonical_uri}?{query}&X-Amz-Signature={signature}"
    expiry = (moment + timedelta(seconds=expires)).isoformat().replace("+00:00", "Z")
    return SignedUpload(object_key=object_key, url=url, expires_at=expiry)


class StorageService:
    """Dépose les images dans un bucket privé quand la configuration est complète."""

    def __init__(self, settings) -> None:
        self.settings = settings

    @property
    def configured(self) -> bool:
        return bool(
            self.settings.AI_STORAGE_ENABLED
            and self.settings.AI_STORAGE_ENDPOINT
            and self.settings.AI_STORAGE_BUCKET
            and self.settings.AI_STORAGE_ACCESS_KEY
            and self.settings.AI_STORAGE_SECRET_KEY
        )

    @staticmethod
    def object_key(analysis_id: str, index: int, data: bytes) -> str:
        """Clé non PII : identifiant assaini, date, index et empreinte du contenu."""
        safe_id = re.sub(r"[^A-Za-z0-9_-]", "", analysis_id)[:64] or uuid.uuid4().hex
        extension = "png" if data.startswith(b"\x89PNG\r\n\x1a\n") else "jpg"
        digest = hashlib.sha256(data).hexdigest()[:16]
        date = datetime.now(timezone.utc).strftime("%Y/%m/%d")
        return f"ai-vision/{date}/{safe_id}/{index}-{digest}.{extension}"

    def presign(self, object_key: str) -> SignedUpload:
        if not self.configured:
            raise ValueError("Stockage privé non configuré")
        return presign_put_url(
            endpoint=self.settings.AI_STORAGE_ENDPOINT,
            bucket=self.settings.AI_STORAGE_BUCKET,
            access_key=self.settings.AI_STORAGE_ACCESS_KEY,
            secret_key=self.settings.AI_STORAGE_SECRET_KEY,
            object_key=object_key,
        )

    def upload_bytes(self, image: "ImageInput", *, analysis_id: str, index: int) -> SignedUpload:
        """PUT direct de l'image vers l'URL signée (stdlib uniquement)."""
        signed = self.presign(self.object_key(analysis_id, index, image.data))
        content_type = "image/png" if image.data.startswith(b"\x89PNG\r\n\x1a\n") else "image/jpeg"
        request = Request(
            signed.url,
            data=image.data,
            method="PUT",
            headers={"Content-Type": content_type, "x-amz-content-sha256": _UNSIGNED_PAYLOAD},
        )
        try:
            with urlopen(request, timeout=5) as response:  # noqa: S310 - URL configurée localement
                if int(getattr(response, "status", 200)) >= 300:
                    raise OSError("réponse de stockage non satisfaisante")
        except (OSError, URLError, ValueError) as exc:
            # Échec fermé : contrairement au limiteur, aucune image n'est
            # silencieusement acceptée comme « stockée ».
            raise AIError(
                503,
                "SERVICE_UNAVAILABLE",
                "Stockage privé des images indisponible.",
                retryable=True,
            ) from exc
        return signed

    def store_images(self, images: list["ImageInput"], *, analysis_id: str) -> list[SignedUpload]:
        """Aucune opération quand le stockage n'est pas entièrement configuré."""
        if not self.configured:
            return []
        return [self.upload_bytes(image, analysis_id=analysis_id, index=index) for index, image in enumerate(images)]
