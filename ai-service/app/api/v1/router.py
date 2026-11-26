"""Routes /api/v1/ai/** — contrat décrit dans docs/architecture/API_CONTRACTS.md."""

from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, File, Form, Query, Request, Response, UploadFile, status
from fastapi.responses import PlainTextResponse
from pydantic import ValidationError

from ...core.config import Settings, get_settings
from ...core.errors import AIError
from ...core.middleware import get_metrics
from ...core.rate_limit import limit_chat, limit_vision
from ...core.security import AuthContext, get_auth_context, require_roles
from ...repositories.conversation_store import ConversationNotFoundError, OwnershipDeniedError
from ...repositories.vector_store import VectorStore
from ...schemas.analysis import ExplainRequest, ExplanationResponse
from ...schemas.chat import ChatRequest, ChatResponse
from ...schemas.conversation import (
    ArchiveConversationRequest,
    ConversationDto,
    ConversationPage,
    CreateConversationRequest,
    MessageDto,
    PageLinks,
)
from ...schemas.health import ChromaHealthDto, HealthResponse, OllamaHealthDto
from ...schemas.knowledge import IngestResponse, KnowledgeMetadata
from ...schemas.vision import VisionAnalysisResponse
from ...services.chat_service import ChatService, ExplanationService
from ...services.ingestion_service import IngestionService
from ...services.ollama_client import OllamaClient
from ...services.safety_service import Language
from ...services.storage_service import StorageService
from ...services.vision_service import ImageInput, MAX_IMAGE_BYTES, MAX_IMAGES, VisionService
from ...workers.jobs import get_ingest_job_store
from .deps import (
    get_chat_service,
    get_conversations,
    get_explanation_service,
    get_ingestion,
    get_ollama,
    get_storage,
    get_store,
    get_vision,
)

logger = logging.getLogger("ai.api")

router = APIRouter(prefix="/api/v1/ai", tags=["ai"])


def _store_error(exc: Exception) -> AIError:
    if isinstance(exc, OwnershipDeniedError):
        return AIError(403, "OWNERSHIP_DENIED", "Accès refusé à cette ressource.")
    return AIError(404, "NOT_FOUND", "Conversation introuvable.")


async def _read_upload_bounded(
    upload: UploadFile,
    limit: int,
    *,
    status_code: int,
    detail: str,
) -> bytes:
    """Lit au plus ``limit + 1`` octets pour refuser un fichier trop gros.

    ``UploadFile.size`` est vérifié en premier quand le serveur le fournit ;
    sinon la lecture bornée évite de matérialiser un corps arbitrairement grand
    avant la validation métier. Le surplus d'un octet suffit à détecter un
    dépassement sans consommer tout le flux.
    """
    declared_size = getattr(upload, "size", None)
    if declared_size is not None and declared_size > limit:
        raise AIError(status_code, "VALIDATION_ERROR", detail)
    data = await upload.read(limit + 1)
    if len(data) > limit:
        raise AIError(status_code, "VALIDATION_ERROR", detail)
    return data


def _conversation_dto(conversation, include_messages: bool = False) -> ConversationDto:
    messages = None
    if include_messages:
        messages = [MessageDto.model_validate(message, from_attributes=True) for message in conversation.messages]
    return ConversationDto(
        id=conversation.id,
        title=conversation.title,
        language=conversation.language,
        created_at=conversation.created_at,
        updated_at=conversation.updated_at,
        archived_at=conversation.archived_at,
        # Le store persistant connaît le nombre sans charger tous les messages
        # des listes ; l'ancien calcul reste le repli des autres implémentations.
        message_count=(
            conversation.message_count
            if conversation.message_count is not None
            else len(conversation.messages)
        ),
        messages=messages,
    )


@router.get("/health", response_model=HealthResponse)
async def health(
    strict: bool = Query(False, description="503 si une dépendance est indisponible"),
    settings: Settings = Depends(get_settings),
    llm: OllamaClient = Depends(get_ollama),
    store: VectorStore = Depends(get_store),
) -> HealthResponse:
    """Health distinct de la disponibilité Ollama : ne bloque jamais le démarrage."""
    ollama_data = await llm.health()
    ollama = OllamaHealthDto(**ollama_data)
    if settings.CHROMA_ENABLED:
        chroma = ChromaHealthDto(available=True, collection=settings.CHROMA_COLLECTION, chunks=store.count())
    else:
        chroma = ChromaHealthDto(
            available=False,
            collection="in-memory",
            chunks=store.count(),
            reason="ChromaDB désactivé : stockage vectoriel mémoire, non persistant.",
        )
    degraded = not ollama.available
    if strict and degraded:
        raise AIError(503, "SERVICE_UNAVAILABLE", "Mode dégradé : Ollama indisponible.", retryable=True)
    return HealthResponse(
        status="DEGRADED" if degraded else "UP",
        ollama=ollama,
        chroma=chroma,
        degraded=degraded,
        version=settings.AI_VERSION,
        dev_mode=settings.dev_mode,
    )


@router.get("/ready", response_model=HealthResponse)
async def readiness(
    settings: Settings = Depends(get_settings),
    llm: OllamaClient = Depends(get_ollama),
    store: VectorStore = Depends(get_store),
) -> HealthResponse:
    """Readiness Kubernetes : 503 dès qu'une dépendance requise manque.

    `/health` reste informatif (200 même en DEGRADED) ; `/ready` est le point
    de décision pour l'orchestrateur et les sondes de déploiement.
    """
    return await health(strict=True, settings=settings, llm=llm, store=store)


@router.get("/metrics", response_class=PlainTextResponse)
async def metrics() -> str:
    """Métriques agrégées : aucun sub, prompt, image ou donnée de santé."""
    return get_metrics().render()


@router.post("/chat", response_model=ChatResponse, dependencies=[Depends(limit_chat)])
async def chat(
    payload: ChatRequest,
    request: Request,
    ctx: AuthContext = Depends(get_auth_context),
    service: ChatService = Depends(get_chat_service),
) -> ChatResponse:
    request_id = getattr(request.state, "request_id", "unknown")
    try:
        response = await service.chat(ctx=ctx, request=payload, request_id=request_id)
    except (ConversationNotFoundError, OwnershipDeniedError) as exc:
        raise _store_error(exc) from None
    get_metrics().chat[response.status] += 1
    return response


@router.get("/conversations", response_model=ConversationPage)
async def list_conversations(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100, alias="pageSize"),
    archived: bool = Query(False),
    ctx: AuthContext = Depends(get_auth_context),
    store=Depends(get_conversations),
) -> ConversationPage:
    items, total = store.list(ctx.sub, page=page, page_size=page_size, archived=archived)
    total_pages = (total + page_size - 1) // page_size
    base = f"/api/v1/ai/conversations?pageSize={page_size}&archived={str(archived).lower()}"
    return ConversationPage(
        items=[_conversation_dto(item) for item in items],
        page=page,
        page_size=page_size,
        total_items=total,
        total_pages=total_pages,
        links=PageLinks(
            self=f"{base}&page={page}",
            next=f"{base}&page={page + 1}" if page < total_pages else None,
            prev=f"{base}&page={page - 1}" if page > 1 else None,
        ),
    )


@router.post("/conversations", response_model=ConversationDto, status_code=status.HTTP_201_CREATED)
async def create_conversation(
    payload: CreateConversationRequest,
    ctx: AuthContext = Depends(get_auth_context),
    store=Depends(get_conversations),
) -> ConversationDto:
    title = payload.title or {"fr": "Nouvelle conversation", "en": "New conversation", "ar": "محادثة جديدة"}.get(
        payload.language or "fr", "Conversation"
    )
    conversation = store.create(ctx.sub, title, payload.language or "fr")
    return _conversation_dto(conversation)


@router.get("/conversations/{conversation_id}", response_model=ConversationDto)
async def get_conversation(
    conversation_id: str,
    ctx: AuthContext = Depends(get_auth_context),
    store=Depends(get_conversations),
) -> ConversationDto:
    try:
        conversation = store.get(ctx.sub, conversation_id)
    except (ConversationNotFoundError, OwnershipDeniedError) as exc:
        raise _store_error(exc) from None
    return _conversation_dto(conversation, include_messages=True)


@router.patch("/conversations/{conversation_id}/archive", response_model=ConversationDto)
async def archive_conversation(
    conversation_id: str,
    payload: ArchiveConversationRequest,
    ctx: AuthContext = Depends(get_auth_context),
    store=Depends(get_conversations),
) -> ConversationDto:
    """Archive / désarchive une conversation appartenant au `sub` authentifié."""
    try:
        conversation = store.archive(ctx.sub, conversation_id, payload.archived)
    except (ConversationNotFoundError, OwnershipDeniedError) as exc:
        raise _store_error(exc) from None
    return _conversation_dto(conversation)


@router.delete("/conversations/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_conversation(
    conversation_id: str,
    ctx: AuthContext = Depends(get_auth_context),
    store=Depends(get_conversations),
) -> Response:
    try:
        store.delete(ctx.sub, conversation_id)
    except (ConversationNotFoundError, OwnershipDeniedError) as exc:
        raise _store_error(exc) from None
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/knowledge/ingest", response_model=IngestResponse, status_code=status.HTTP_202_ACCEPTED)
async def ingest_knowledge(
    file: UploadFile = File(...),
    source_id: str = Form(...),
    title: str = Form(...),
    source_type: str = Form(...),
    path_or_url: str = Form(...),
    version: str = Form(...),
    language: str = Form(...),
    license: str = Form(...),
    validated_by: str = Form(...),
    section: str = Form("général"),
    ctx: AuthContext = Depends(require_roles("admin")),
    service: IngestionService = Depends(get_ingestion),
    settings: Settings = Depends(get_settings),
) -> IngestResponse:
    """Ingestion synchrone mais contrat 202 + jobId (pas de file distribuée)."""
    try:
        metadata = KnowledgeMetadata(
            source_id=source_id,
            title=title,
            source_type=source_type,  # type: ignore[arg-type]
            path_or_url=path_or_url,
            version=version,
            language=language,  # type: ignore[arg-type]
            section=section,
            license=license,
            validated_by=validated_by,
        )
    except ValidationError:
        raise AIError(400, "VALIDATION_ERROR", "Métadonnées de source invalides ou incomplètes.") from None
    data = await _read_upload_bounded(
        file,
        settings.RAG_MAX_SOURCE_BYTES,
        status_code=400,
        detail="Fichier source trop volumineux.",
    )
    jobs = get_ingest_job_store()
    job = jobs.start(source_id)
    result = await service.ingest(data, file.filename or "", metadata)
    job = jobs.finish(
        job.job_id,
        status="DUPLICATE" if result.deduplicated else "COMPLETED",
        chunks_indexed=result.chunk_count,
        message="empreinte sha256 déjà indexée" if result.deduplicated else "indexation terminée",
    )
    return IngestResponse(
        job_id=job.job_id,
        status=job.status,  # type: ignore[arg-type]
        source_id=source_id,
        chunks_indexed=result.chunk_count,
        content_hash=result.content_hash,
        message=job.message,
        dev_mode=ctx.dev_mode,
    )


@router.post("/analysis/explain", response_model=ExplanationResponse)
async def explain_analysis(
    payload: ExplainRequest,
    ctx: AuthContext = Depends(get_auth_context),
    service: ExplanationService = Depends(get_explanation_service),
) -> ExplanationResponse:
    # Les identifiants sont des références : aucune donnée n'est allée chercher
    # ailleurs sans adaptateur configuré (aucune invention de score).
    return await service.explain(ctx=ctx, request=payload)


@router.post("/vision/analyze", response_model=VisionAnalysisResponse, dependencies=[Depends(limit_vision)])
async def analyze_vision(
    files: list[UploadFile] = File(...),
    image_consent: bool = Form(False, alias="imageConsent"),
    language: Language = Form("fr"),
    analysis_id: str | None = Form(None, alias="analysisId"),
    question: str | None = Form(None),
    ctx: AuthContext = Depends(get_auth_context),
    service: VisionService = Depends(get_vision),
    storage: StorageService | None = Depends(get_storage),
    settings: Settings | None = Depends(get_settings),
) -> VisionAnalysisResponse:
    # Le nombre est vérifié avant toute lecture : 6 fichiers ne doivent pas
    # être mis en mémoire avant d'être rejetés.
    if not 1 <= len(files) <= MAX_IMAGES:
        raise AIError(400, "VALIDATION_ERROR", f"Fournir entre 1 et {MAX_IMAGES} images.")

    images: list[ImageInput] = []
    total_bytes = 0
    for file in files:
        data = await _read_upload_bounded(
            file,
            MAX_IMAGE_BYTES,
            status_code=422,
            detail="Image trop volumineuse (5 Mo maximum).",
        )
        total_bytes += len(data)
        if total_bytes > MAX_IMAGE_BYTES * MAX_IMAGES:
            raise AIError(400, "VALIDATION_ERROR", "Volume total d'images trop volumineux.")
        images.append(ImageInput(data=data, filename=file.filename or ""))

    response = await service.analyze(
        images,
        consent=image_consent,
        language=language,
        dev_mode=ctx.dev_mode,
        analysis_id=analysis_id,
        question=question,
    )
    # Stockage privé optionnel : uniquement si toutes les variables sont
    # présentes. Aucun changement de contrat, aucune URL signée rendue, aucun
    # historique d'analyse fabriqué.
    if isinstance(settings, Settings) and isinstance(storage, StorageService):
        if settings.AI_STORAGE_ENABLED and storage.configured:
            storage.store_images(images, analysis_id=response.analysis_id)
    return response
