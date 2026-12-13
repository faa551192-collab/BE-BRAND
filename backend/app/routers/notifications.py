"""Notification endpoints (Phase 13) — API_SPECIFICATION.md §2
(Notifications) and docs/PHASE13_NOTIFICATIONS_REPORTS.md.

In-app notifications only: rows are created server-side by domain
events (grade posted, exam created, absence, fee due, payment
received/reversed) — there is NO public POST endpoint, so a client
can never spoof a notification for someone else. A caller reads only
their own rows in their own organization.

- GET /notifications?unread_only=&page=: own notifications, newest first.
- GET /notifications/unread-count: how many of the caller's are unread.
- PATCH /notifications/{id}/read: mark one of the caller's own read.
- POST /notifications/read-all: mark all of the caller's unread read.
"""

import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict
from sqlalchemy.ext.asyncio import AsyncSession

from app import core as core_service
from app.auth import get_current_user
from app.db import get_session
from app.models import User

router = APIRouter(prefix="/notifications", tags=["notifications"])


class NotificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    organization_id: uuid.UUID
    user_id: uuid.UUID
    type: str
    title: str
    body: str
    entity_type: str | None
    entity_id: uuid.UUID | None
    is_read: bool
    read_at: datetime | None
    created_at: datetime
    updated_at: datetime


class NotificationPage(BaseModel):
    items: list[NotificationOut]
    total: int
    page: int
    per_page: int


class UnreadCountOut(BaseModel):
    unread_count: int


class ReadAllOut(BaseModel):
    marked_read: int


@router.get("", response_model=NotificationPage)
async def list_notifications(
    organization_id: uuid.UUID = Query(...),
    unread_only: bool = Query(False),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    items, total = await core_service.list_notifications(
        session,
        user=user,
        organization_id=organization_id,
        unread_only=unread_only,
        page=page,
        per_page=per_page,
    )
    return NotificationPage(
        items=[NotificationOut(**item) for item in items],
        total=total,
        page=page,
        per_page=per_page,
    )


@router.get("/unread-count", response_model=UnreadCountOut)
async def unread_count(
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    count = await core_service.unread_notifications_count(
        session, user=user, organization_id=organization_id
    )
    return UnreadCountOut(unread_count=count)


@router.patch("/{notification_id}/read", response_model=NotificationOut)
async def mark_read(
    notification_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    row = await core_service.mark_notification_read(
        session,
        user=user,
        organization_id=organization_id,
        notification_id=notification_id,
    )
    return NotificationOut(**row)


@router.post("/read-all", response_model=ReadAllOut)
async def mark_all_read(
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    marked = await core_service.mark_all_notifications_read(
        session, user=user, organization_id=organization_id
    )
    return ReadAllOut(marked_read=marked)
