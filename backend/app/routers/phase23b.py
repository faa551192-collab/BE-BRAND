"""Phase 23B endpoints (§23 items 5-7, 9; Worker B).

- POST /students/contacts/preview — validate/dedupe contact rows,
  creates nothing (preview-before-import).
- POST /students/contacts/import — create the ready rows.
- POST/GET /scheduled-messages, POST /scheduled-messages/{id}/cancel,
  POST /scheduled-messages/{id}/mark-sent. HONEST LIMIT: no
  automatic WhatsApp send (needs WhatsApp Business, step 7) — at
  due time the teacher gets an in-app notification + ready wa.me
  link and sends manually; mark-sent records that tap.
- GET /exams/{id}/cheating-flags — flags only, never auto-punish.
- GET /org-export.xlsx — one-tap full org Excel export,
  OWNER/ADMIN only.

Organization is selected with ?organization_id= (selector, never
authority) exactly like every other router.
"""

import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app import phase23b as smart
from app.auth import get_current_user
from app.db import get_session
from app.models import User

router = APIRouter(tags=["phase23b"])


class ContactRow(BaseModel):
    full_name: str = ""
    grade_level: str | None = None
    phone: str | None = None
    parent_phone: str | None = None
    code: str | None = None
    notes: str | None = None


class ContactsPreviewRequest(BaseModel):
    rows: list[ContactRow]
    default_grade_level: str | None = None


class ContactsImportRequest(ContactsPreviewRequest):
    group_id: uuid.UUID | None = None


@router.post("/students/contacts/preview")
async def preview_contacts(
    payload: ContactsPreviewRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await smart.preview_contact_import(
        session,
        user=user,
        organization_id=organization_id,
        rows=[r.model_dump() for r in payload.rows],
        default_grade_level=payload.default_grade_level,
    )


@router.post("/students/contacts/import", status_code=201)
async def import_contacts(
    payload: ContactsImportRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await smart.import_contacts(
        session,
        user=user,
        organization_id=organization_id,
        rows=[r.model_dump() for r in payload.rows],
        default_grade_level=payload.default_grade_level,
        group_id=payload.group_id,
    )


class ScheduledMessageCreateRequest(BaseModel):
    title: str
    body: str
    send_at: datetime
    group_id: uuid.UUID | None = None
    student_id: uuid.UUID | None = None
    recipient_phone: str | None = None


class ScheduledMessageOut(BaseModel):
    id: uuid.UUID
    organization_id: uuid.UUID
    created_by: uuid.UUID
    group_id: uuid.UUID | None
    student_id: uuid.UUID | None
    recipient_phone: str | None
    title: str
    body: str
    send_at: datetime
    status: str
    surfaced_at: datetime | None
    sent_at: datetime | None
    wa_link: str | None
    created_at: datetime
    updated_at: datetime


@router.post(
    "/scheduled-messages", response_model=ScheduledMessageOut, status_code=201
)
async def create_scheduled_message(
    payload: ScheduledMessageCreateRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    row = await smart.create_scheduled_message(
        session,
        user=user,
        organization_id=organization_id,
        title=payload.title,
        body=payload.body,
        send_at=payload.send_at,
        group_id=payload.group_id,
        student_id=payload.student_id,
        recipient_phone=payload.recipient_phone,
    )
    return ScheduledMessageOut(**row)


@router.get("/scheduled-messages", response_model=list[ScheduledMessageOut])
async def list_scheduled_messages(
    organization_id: uuid.UUID = Query(...),
    status: str | None = Query(None),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    rows = await smart.list_scheduled_messages(
        session, user=user, organization_id=organization_id, status=status,
        page=page, per_page=per_page,
    )
    return [ScheduledMessageOut(**r) for r in rows]


class ScheduledMessageUpdateRequest(BaseModel):
    title: str | None = None
    body: str | None = None
    send_at: datetime | None = None
    group_id: uuid.UUID | None = None
    recipient_phone: str | None = None


@router.patch(
    "/scheduled-messages/{message_id}",
    response_model=ScheduledMessageOut,
)
async def update_scheduled_message(
    message_id: uuid.UUID,
    payload: ScheduledMessageUpdateRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Phase 3.5 Batch C: edit a scheduled message before due."""
    row = await smart.update_scheduled_message(
        session, user=user, organization_id=organization_id,
        message_id=message_id,
        fields=payload.model_dump(include=payload.model_fields_set),
    )
    return ScheduledMessageOut(**row)


@router.post(
    "/scheduled-messages/{message_id}/cancel",
    response_model=ScheduledMessageOut,
)
async def cancel_scheduled_message(
    message_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    row = await smart.cancel_scheduled_message(
        session, user=user, organization_id=organization_id, message_id=message_id
    )
    return ScheduledMessageOut(**row)


@router.post(
    "/scheduled-messages/{message_id}/mark-sent",
    response_model=ScheduledMessageOut,
)
async def mark_scheduled_message_sent(
    message_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    row = await smart.mark_scheduled_message_sent(
        session, user=user, organization_id=organization_id, message_id=message_id
    )
    return ScheduledMessageOut(**row)


@router.get("/exams/{exam_id}/cheating-flags")
async def cheating_flags(
    exam_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await smart.cheating_flags(
        session, user=user, organization_id=organization_id, exam_id=exam_id
    )


@router.get("/org-export.xlsx")
async def org_export(
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    data, filename = await smart.export_org_excel(
        session, user=user, organization_id=organization_id
    )
    return Response(
        content=data,
        media_type=(
            "application/vnd.openxmlformats-officedocument."
            "spreadsheetml.sheet"
        ),
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "private, no-store",
        },
    )
