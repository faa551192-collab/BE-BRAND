"""Learning-material (video) endpoints (Phase 12) — /api/v1/learning-materials.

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
from app.db import get_session
from app.models import User

router = APIRouter(prefix="/learning-materials", tags=["learning-materials"])


class MaterialOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    organization_id: uuid.UUID
    group_id: uuid.UUID | None
    group_name: str | None
    title: str
    mime_type: str
    file_size_bytes: int
    duration_seconds: int | None
    created_by: uuid.UUID
    created_at: object
    updated_at: object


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
    file: UploadFile = File(...),
    title: str = Form(...),
    group_id: uuid.UUID | None = Form(None),
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
    _rate: None = Depends(rate_limit_dependency("upload_material")),
):
    data = await file.read()
    return await core_service.upload_material(
        session,
        user=user,
        organization_id=organization_id,
        group_id=group_id,
        title=title,
        filename=file.filename or "video",
        mime_type=file.content_type or "application/octet-stream",
        data=data,
    )


@router.get("", response_model=MaterialsPage)
async def list_materials(
    organization_id: uuid.UUID = Query(...),
    group_id: uuid.UUID | None = Query(None),
    page: int = Query(1, ge=1),
    per_page: int = Query(20, ge=1, le=100),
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
    return MaterialsPage(items=items, total=total, page=page, per_page=per_page)


@router.get("/{material_id}", response_model=MaterialOut)
async def get_material(
    material_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await core_service.get_material(
        session,
        user=user,
        organization_id=organization_id,
        material_id=material_id,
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
