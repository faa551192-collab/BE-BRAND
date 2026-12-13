"""Teacher Hub endpoints (Phase 18) — the teacher-page upgrade.

Base path /api/v1/teacher (authenticated, org-scoped via the required
`?organization_id=` selector, as everywhere else). The invite
redemption flow is public: GET/POST /api/v1/invites/{token} live on
`public_router` with no auth — the token is a random secret, and
redemption is one-shot (a replayed token is a 410).
"""

import uuid
from datetime import date

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app import teacher as teacher_service
from app.auth import get_current_user
from app.db import get_session
from app.models import User

router = APIRouter(prefix="/teacher", tags=["teacher"])
public_router = APIRouter(prefix="/invites", tags=["invites"])


# --- schemas ---------------------------------------------------------------

class NoteCreateRequest(BaseModel):
    note: str


class NoteUpdateRequest(BaseModel):
    note: str


class InviteCreateRequest(BaseModel):
    group_id: uuid.UUID
    student_id: uuid.UUID | None = None


class RedeemRequest(BaseModel):
    full_name: str
    phone: str | None = None
    parent_phone: str | None = None
    # Launch blocker: guardian consent is REQUIRED to redeem
    # (validated in the service after the token check, so a bad
    # token stays a generic 404 instead of a validation leak).
    guardian_name: str | None = None
    guardian_phone: str | None = None
    relationship: str | None = None
    consent_version: str | None = None
    consent_accepted: bool = False
    whatsapp_opt_in: bool = False


class DuplicateGroupRequest(BaseModel):
    name: str | None = None


class DuplicateExamRequest(BaseModel):
    title: str | None = None
    exam_date: date | None = None


# --- hub & student file ------------------------------------------------------

@router.get("/hub")
async def teacher_hub(
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """The whole TeacherHome payload in one call (Phase 18)."""
    return await teacher_service.get_hub(
        session, user=user, organization_id=organization_id
    )


@router.get("/students/{student_id}/file")
async def student_file(
    student_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    attendance_limit: int = Query(30, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """The full student file in one click (Phase 18, plan §5).
    Phase 21B: `attendance_limit` raises the cap on the recent
    attendance list (default 30) — the parent home asks for 200 so
    it shows the full history from day one."""
    return await teacher_service.get_student_file(
        session,
        user=user,
        organization_id=organization_id,
        student_id=student_id,
        attendance_limit=attendance_limit,
    )


# --- teacher notes -----------------------------------------------------------

@router.post("/students/{student_id}/notes", status_code=201)
async def create_note(
    student_id: uuid.UUID,
    payload: NoteCreateRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await teacher_service.create_note(
        session,
        user=user,
        organization_id=organization_id,
        student_id=student_id,
        note=payload.note,
    )


@router.get("/students/{student_id}/notes")
async def list_notes(
    student_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await teacher_service.list_notes(
        session,
        user=user,
        organization_id=organization_id,
        student_id=student_id,
        page=page,
        per_page=per_page,
    )


@router.patch("/notes/{note_id}")
async def update_note(
    note_id: uuid.UUID,
    payload: NoteUpdateRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await teacher_service.update_note(
        session,
        user=user,
        organization_id=organization_id,
        note_id=note_id,
        note=payload.note,
    )


@router.delete("/notes/{note_id}")
async def delete_note(
    note_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    await teacher_service.delete_note(
        session,
        user=user,
        organization_id=organization_id,
        note_id=note_id,
    )
    return {"status": "ok"}


# --- invite links --------------------------------------------------------------

@router.post("/invites", status_code=201)
async def create_invite(
    payload: InviteCreateRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await teacher_service.create_invite(
        session,
        user=user,
        organization_id=organization_id,
        group_id=payload.group_id,
        student_id=payload.student_id,
    )


@router.get("/invites")
async def list_invites(
    organization_id: uuid.UUID = Query(...),
    student_id: uuid.UUID | None = Query(None),
    group_id: uuid.UUID | None = Query(None),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await teacher_service.list_invites(
        session,
        user=user,
        organization_id=organization_id,
        student_id=student_id,
        group_id=group_id,
        page=page,
        per_page=per_page,
    )


@router.post("/invites/{invite_id}/revoke")
async def revoke_invite(
    invite_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await teacher_service.revoke_invite(
        session,
        user=user,
        organization_id=organization_id,
        invite_id=invite_id,
    )


# --- duplicate group / exam ----------------------------------------------------

@router.post("/groups/{group_id}/duplicate", status_code=201)
async def duplicate_group(
    group_id: uuid.UUID,
    payload: DuplicateGroupRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await teacher_service.duplicate_group(
        session,
        user=user,
        organization_id=organization_id,
        group_id=group_id,
        name=payload.name,
    )


@router.post("/exams/{exam_id}/duplicate", status_code=201)
async def duplicate_exam(
    exam_id: uuid.UUID,
    payload: DuplicateExamRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await teacher_service.duplicate_exam(
        session,
        user=user,
        organization_id=organization_id,
        exam_id=exam_id,
        title=payload.title,
        exam_date=payload.exam_date,
    )


# --- printable sheet -------------------------------------------------------------

@router.get("/groups/{group_id}/print-sheet")
async def print_sheet(
    group_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await teacher_service.get_print_sheet(
        session,
        user=user,
        organization_id=organization_id,
        group_id=group_id,
    )


# --- public invite redemption (no auth) ----------------------------------------

@public_router.get("/{token}")
async def public_invite(
    token: str,
    session: AsyncSession = Depends(get_session),
):
    """What the invite link shows before registration (no auth)."""
    return await teacher_service.get_public_invite(
        session, token=token
    )


@public_router.post("/{token}/redeem", status_code=201)
async def redeem_invite(
    token: str,
    payload: RedeemRequest,
    session: AsyncSession = Depends(get_session),
):
    """The student registers their data and joins the group (no auth;
    one-shot — a replayed token is a 410)."""
    return await teacher_service.redeem_invite(
        session,
        token=token,
        full_name=payload.full_name,
        phone=payload.phone,
        parent_phone=payload.parent_phone,
        guardian_name=payload.guardian_name,
        guardian_phone=payload.guardian_phone,
        relationship=payload.relationship,
        consent_version=payload.consent_version,
        consent_accepted=payload.consent_accepted,
        whatsapp_opt_in=payload.whatsapp_opt_in,
    )
