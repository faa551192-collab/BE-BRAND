"""Learning-material (video) endpoints (Phase 12) — /api/v1/learning-materials.

VIDEO UPLOAD FLAG (owner decision, Dec 13, 2026): direct upload is
disabled by default (env VIDEO_UPLOAD_ENABLED, see app/config.py).
POST /upload returns 403 ``video_upload_disabled`` while the flag is
off — before any file bytes are spooled or transcoded. Nothing is
deleted: already-uploaded lessons keep listing, minting signed watch
URLs and streaming exactly as before, and new lessons are added as
Google Drive / YouTube links (POST /link, validated in
app/video_links.py). Set VIDEO_UPLOAD_ENABLED=true to re-enable.

A video is never served from a direct file path. Teachers/owners upload
a file (multipart); at upload the video is transcoded with ffmpeg to
burn ``BE BRAND | <org-slug>`` into the pixels (Phase 17 Step 6,
D-05) and only the watermarked MP4 is stored under backend/storage/;
the only way to watch is a signed, expiring watch URL (GET .../watch)
that the /stream endpoint validates. See app/signed_urls.py,
app/video_watermark.py and docs/PHASE17_STEP6_WATERMARK.md for the
protection model and its limits.

Route order matters: /learning-materials/upload is registered before
/learning-materials/{material_id}, so "upload" is never parsed as an id.
"""

import uuid

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile
from pydantic import BaseModel, ConfigDict
from sqlalchemy.ext.asyncio import AsyncSession

from app import core as core_service
from app.auth import get_current_user, rate_limit_dependency
from app.config import settings
from app.db import get_session
from app.errors import ApiError
from app.models import User
from app.video_links import VideoLinkError, embed_info, validate_video_link

router = APIRouter(prefix="/learning-materials", tags=["learning-materials"])


def require_video_upload_enabled() -> None:
    """Feature-flag gate for POST /upload (default OFF).

    Reads the live settings object so flipping the env var + restart
    (or monkeypatching in tests) is the only switch. Existing
    uploaded videos are NOT gated anywhere: list/get/watch/stream
    never call this.
    """
    if not settings.video_upload_enabled:
        raise ApiError(
            403,
            "video_upload_disabled",
            "رفع الفيديو متوقف حاليًا. "
            "ضيف الدرس برابط Google Drive أو YouTube بدل الرفع. "
            "(Video upload is disabled; add the lesson as a "
            "Google Drive or YouTube link instead.)",
        )


def _with_embed_info(material: dict) -> dict:
    """Add external_url / embed_provider / canonical embed_url to a
    core material dict (link lessons only; uploads get Nones and
    keep playing via the signed watch URL)."""
    info = embed_info(material.get("source_type"), material.get("source_url"))
    material = dict(material)
    material["external_url"] = info["external_url"]
    material["embed_provider"] = info["embed_provider"]
    if info["embed_url"] is not None:
        material["embed_url"] = info["embed_url"]
    return material


class MaterialOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    organization_id: uuid.UUID
    group_id: uuid.UUID | None
    group_name: str | None
    title: str
    # Phase 20C: three sources. Link materials have no file:
    # mime_type / file_size_bytes are NULL for them.
    source_type: str = "upload"
    source_url: str | None = None
    # Link lessons: the teacher's external_url, its provider
    # ("youtube"/"drive") and the canonical in-app embed URL.
    # Uploads: all three are None (signed watch URL instead).
    external_url: str | None = None
    embed_provider: str | None = None
    embed_url: str | None = None
    mime_type: str | None
    file_size_bytes: int | None
    duration_seconds: int | None
    created_by: uuid.UUID
    created_at: object
    updated_at: object


class MaterialLinkCreate(BaseModel):
    group_id: uuid.UUID | None = None
    title: str
    # Either the legacy pair (source_type + source_url) or just
    # external_url, in which case the provider is inferred from the
    # validated link. If both URLs are sent they must agree.
    source_type: str | None = None
    source_url: str | None = None
    external_url: str | None = None


class WatchSegmentIn(BaseModel):
    start: float
    end: float
    playback_rate: float = 1.0


class WatchSegmentsIn(BaseModel):
    segments: list[WatchSegmentIn]


class WatchProgressOut(BaseModel):
    material_id: uuid.UUID
    student_id: uuid.UUID
    student_name: str | None
    duration_seconds: int | None
    watched_seconds: float
    watch_pct: float | None
    segments_count: int
    high_speed: bool


class MaterialsPage(BaseModel):
    items: list[MaterialOut]
    total: int
    page: int
    per_page: int


class WatchUrlOut(BaseModel):
    watch_url: str
    expires_in_seconds: int
    mime_type: str
    title: str


@router.post("/upload", response_model=MaterialOut, status_code=201)
async def upload_material(
    user: User = Depends(get_current_user),
    _flag: None = Depends(require_video_upload_enabled),
    file: UploadFile = File(...),
    title: str = Form(...),
    group_id: uuid.UUID | None = Form(None),
    organization_id: uuid.UUID = Query(...),
    session: AsyncSession = Depends(get_session),
    _rate: None = Depends(rate_limit_dependency("upload_material")),
):
    # Flag gate first (403 video_upload_disabled while uploads are
    # off), then authorize BEFORE consuming the body, then spool to disk in
    # chunks: a 500 MB upload must never sit in RAM (the hosted
    # instance has ~0.5 GB), and an unauthorized caller must not be
    # able to make the server receive it at all.
    await core_service.authorize_material_upload(
        session, user=user, organization_id=organization_id,
        group_id=group_id,
    )
    import tempfile
    from pathlib import Path

    # delete=False: the path is handed to the transcoder after close.
    tmp = tempfile.NamedTemporaryFile(  # noqa: SIM115
        prefix="bebrand-video-", delete=False
    )
    tmp_path = Path(tmp.name)
    try:
        total = 0
        while True:
            chunk = await file.read(1024 * 1024)
            if not chunk:
                break
            total += len(chunk)
            if total > settings.video_max_upload_bytes:
                raise ApiError(
                    422,
                    "validation_error",
                    "File is too large (max 500 MB).",
                )
            tmp.write(chunk)
        tmp.close()
        return _with_embed_info(
            await core_service.upload_material(
                session,
                user=user,
                organization_id=organization_id,
                group_id=group_id,
                title=title,
                filename=file.filename or "video",
                mime_type=file.content_type or "application/octet-stream",
                source_path=tmp_path,
            )
        )
    finally:
        tmp.close()
        tmp_path.unlink(missing_ok=True)


@router.post("/link", response_model=MaterialOut, status_code=201)
async def create_material_link(
    payload: MaterialLinkCreate,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
    _rate: None = Depends(rate_limit_dependency("upload_material")),
):
    """Phase 20C: add a lesson from a Google Drive or YouTube link
    (sources 2 and 3) — the active path while direct upload is
    flag-disabled. The external_url is strictly validated
    (app/video_links.py: https, exact youtube/drive host, real
    video/file id, source_type must match the provider) and the
    in-app embed URL is derived server-side. HONEST LIMIT: a
    YouTube/Drive embed cannot fully block click-through to the
    provider, and screenshots/screen recording cannot be fully
    blocked on the web; the Drive sharing setting is the teacher's
    responsibility."""
    urls = {
        (u or "").strip()
        for u in (payload.external_url, payload.source_url)
        if (u or "").strip()
    }
    if len(urls) != 1:
        raise ApiError(
            422,
            "validation_error",
            "ابعت رابط الدرس (external_url) مرة واحدة بس.",
        )
    if payload.source_type not in (None, "drive", "youtube"):
        raise ApiError(
            422,
            "validation_error",
            "source_type لازم يكون 'drive' أو 'youtube'.",
        )
    try:
        link = validate_video_link(urls.pop(), payload.source_type)
    except VideoLinkError as exc:
        raise ApiError(422, "validation_error", str(exc)) from exc
    return _with_embed_info(
        await core_service.create_material_link(
            session,
            user=user,
            organization_id=organization_id,
            group_id=payload.group_id,
            title=payload.title,
            source_type=link.provider,
            source_url=link.external_url,
        )
    )


@router.get("", response_model=MaterialsPage)
async def list_materials(
    organization_id: uuid.UUID = Query(...),
    group_id: uuid.UUID | None = Query(None),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    items, total = await core_service.list_materials(
        session,
        user=user,
        organization_id=organization_id,
        group_id=group_id,
        page=page,
        per_page=per_page,
    )
    return MaterialsPage(
        items=[_with_embed_info(item) for item in items],
        total=total,
        page=page,
        per_page=per_page,
    )


@router.get("/{material_id}", response_model=MaterialOut)
async def get_material(
    material_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return _with_embed_info(
        await core_service.get_material(
            session,
            user=user,
            organization_id=organization_id,
            material_id=material_id,
        )
    )


@router.post(
    "/{material_id}/watch-segments",
    response_model=WatchProgressOut,
)
async def report_watch_segments(
    material_id: uuid.UUID,
    payload: WatchSegmentsIn,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Phase 20C: report actually-played intervals for the caller's
    own student record. STUDENT only. Watch % is computed
    server-side from the union of segments — skips never count,
    playback above 1.5x is flagged high speed. Works for uploaded
    and Drive/YouTube link lessons alike; for links the duration is
    unknown so watch_pct stays null and watched_seconds is the real
    number. HONEST LIMIT: segments are client-reported — the server
    validates ranges/rates and computes the union, but a modified
    client can fabricate segments."""
    return await core_service.report_watch_segments(
        session,
        user=user,
        organization_id=organization_id,
        material_id=material_id,
        segments=[s.model_dump() for s in payload.segments],
    )


@router.get("/{material_id}/watch-progress", response_model=WatchProgressOut)
async def get_watch_progress(
    material_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    student_id: uuid.UUID | None = Query(None),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Phase 20C: one student's watch progress on one lesson.
    Students see only their own; parents only a linked child's;
    staff see any student (pass student_id)."""
    return await core_service.get_watch_progress(
        session,
        user=user,
        organization_id=organization_id,
        material_id=material_id,
        student_id=student_id,
    )


@router.get("/{material_id}/watch", response_model=WatchUrlOut)
async def watch_material(
    material_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await core_service.material_watch_url(
        session,
        user=user,
        organization_id=organization_id,
        material_id=material_id,
    )


class MaterialUpdateRequest(BaseModel):
    title: str | None = None
    group_id: uuid.UUID | None = None
    external_url: str | None = None


@router.patch("/{material_id}", response_model=MaterialOut)
async def update_material(
    material_id: uuid.UUID,
    payload: MaterialUpdateRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Phase 3.5 Batch C: edit a lesson (title/group/link)."""
    return _with_embed_info(
        await core_service.update_material(
            session, user=user, organization_id=organization_id,
            material_id=material_id,
            fields=payload.model_dump(include=payload.model_fields_set),
        )
    )


@router.delete("/{material_id}")
async def delete_material(
    material_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    await core_service.delete_material(
        session,
        user=user,
        organization_id=organization_id,
        material_id=material_id,
    )
    return {"status": "ok"}
