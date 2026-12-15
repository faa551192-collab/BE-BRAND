"""Phase 23A smart-features endpoints (plan §22). Base /api/v1/smart.
organization_id is a selector; membership verified in app/smart.py."""

import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, File, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app import discovery as discovery_service
from app import smart as svc
from app.auth import get_current_user
from app.db import get_session
from app.models import User

router = APIRouter(prefix="/smart", tags=["smart"])


class PushSubscribeRequest(BaseModel):
    endpoint: str
    p256dh: str
    auth: str


class DelegationRequest(BaseModel):
    group_id: uuid.UUID
    substitute_user_id: uuid.UUID
    starts_at: datetime
    ends_at: datetime


class SupportRequest(BaseModel):
    subject: str
    message: str


@router.get("/calendar")
async def calendar(year: int = Query(...), month: int = Query(...),
                   organization_id: uuid.UUID = Query(...),
                   user: User = Depends(get_current_user),
                   session: AsyncSession = Depends(get_session)):
    return await svc.calendar_events(session, user=user, organization_id=organization_id,
                                     year=year, month=month)


@router.get("/activity")
async def activity(organization_id: uuid.UUID = Query(...),
                   limit: int = Query(20, ge=1, le=50),
                   user: User = Depends(get_current_user),
                   session: AsyncSession = Depends(get_session)):
    """Mono identity: readable recent activity (payments, attendance
    sessions, exam/homework grading) for the home timeline. Staff
    only; payment amounts are owner-only (None for supervision);
    a teacher sees only their own groups/students."""
    return await discovery_service.activity_feed(
        session, user=user, organization_id=organization_id, limit=limit)


@router.get("/today")
async def today(organization_id: uuid.UUID = Query(...),
                user: User = Depends(get_current_user),
                session: AsyncSession = Depends(get_session)):
    return await svc.today_digest(session, user=user, organization_id=organization_id)


@router.get("/push/status")
async def push_status(organization_id: uuid.UUID = Query(...),
                      user: User = Depends(get_current_user),
                      session: AsyncSession = Depends(get_session)):
    return await svc.push_status(session, user=user, organization_id=organization_id)


@router.post("/push/subscribe", status_code=201)
async def push_subscribe(payload: PushSubscribeRequest,
                         organization_id: uuid.UUID = Query(...),
                         user: User = Depends(get_current_user),
                         session: AsyncSession = Depends(get_session)):
    return await svc.push_subscribe(session, user=user, organization_id=organization_id,
                                    endpoint=payload.endpoint, p256dh=payload.p256dh,
                                    auth=payload.auth)


@router.delete("/push/subscribe")
async def push_unsubscribe(endpoint: str = Query(...),
                           organization_id: uuid.UUID = Query(...),
                           user: User = Depends(get_current_user),
                           session: AsyncSession = Depends(get_session)):
    return await svc.push_unsubscribe(session, user=user, organization_id=organization_id,
                                      endpoint=endpoint)


@router.post("/delegations", status_code=201)
async def create_delegation(payload: DelegationRequest,
                            organization_id: uuid.UUID = Query(...),
                            user: User = Depends(get_current_user),
                            session: AsyncSession = Depends(get_session)):
    return await svc.create_delegation(
        session, user=user, organization_id=organization_id, group_id=payload.group_id,
        substitute_user_id=payload.substitute_user_id,
        starts_at=payload.starts_at, ends_at=payload.ends_at)


@router.get("/delegations")
async def list_delegations(organization_id: uuid.UUID = Query(...),
                           page: int = Query(1, ge=1, le=10000),
                           per_page: int = Query(20, ge=1, le=50),
                           user: User = Depends(get_current_user),
                           session: AsyncSession = Depends(get_session)):
    return await svc.list_delegations(session, user=user, organization_id=organization_id,
                                      page=page, per_page=per_page)


@router.delete("/delegations/{delegation_id}")
async def revoke_delegation(delegation_id: uuid.UUID,
                            organization_id: uuid.UUID = Query(...),
                            user: User = Depends(get_current_user),
                            session: AsyncSession = Depends(get_session)):
    return await svc.revoke_delegation(session, user=user, organization_id=organization_id,
                                       delegation_id=delegation_id)


@router.post("/voice-feedback", status_code=201)
async def create_voice(organization_id: uuid.UUID = Query(...),
                       homework_submission_id: uuid.UUID | None = Query(None),
                       speaking_submission_id: uuid.UUID | None = Query(None),
                       file: UploadFile = File(...),
                       user: User = Depends(get_current_user),
                       session: AsyncSession = Depends(get_session)):
    audio = await file.read(svc.VOICE_MAX_BYTES + 1)
    return await svc.create_voice_feedback(
        session, user=user, organization_id=organization_id,
        homework_submission_id=homework_submission_id,
        speaking_submission_id=speaking_submission_id,
        mime_type=file.content_type or "", audio=audio)


@router.get("/voice-feedback")
async def list_voice(organization_id: uuid.UUID = Query(...),
                     homework_submission_id: uuid.UUID | None = Query(None),
                     speaking_submission_id: uuid.UUID | None = Query(None),
                     page: int = Query(1, ge=1, le=10000),
                     per_page: int = Query(20, ge=1, le=50),
                     user: User = Depends(get_current_user),
                     session: AsyncSession = Depends(get_session)):
    return await svc.list_voice_feedback(
        session, user=user, organization_id=organization_id,
        homework_submission_id=homework_submission_id,
        speaking_submission_id=speaking_submission_id,
        page=page, per_page=per_page)


@router.get("/voice-feedback/{voice_id}/audio")
async def voice_audio(voice_id: uuid.UUID,
                      organization_id: uuid.UUID = Query(...),
                      user: User = Depends(get_current_user),
                      session: AsyncSession = Depends(get_session)):
    row = await svc.get_voice_audio(session, user=user, organization_id=organization_id,
                                    voice_id=voice_id)
    return Response(content=row.audio, media_type=row.mime_type,
                    headers={"Cache-Control": "private, no-store",
                             "X-Content-Type-Options": "nosniff"})


@router.post("/support", status_code=201)
async def create_support(payload: SupportRequest,
                         organization_id: uuid.UUID = Query(...),
                         user: User = Depends(get_current_user),
                         session: AsyncSession = Depends(get_session)):
    return await svc.create_support_ticket(session, user=user, organization_id=organization_id,
                                           subject=payload.subject, message=payload.message)


@router.get("/support")
async def my_support(organization_id: uuid.UUID = Query(...),
                     page: int = Query(1, ge=1, le=10000),
                     per_page: int = Query(20, ge=1, le=50),
                     user: User = Depends(get_current_user),
                     session: AsyncSession = Depends(get_session)):
    return await svc.list_my_support_tickets(session, user=user, organization_id=organization_id,
                                             page=page, per_page=per_page)
