"""Notification preference endpoints (Phase E) —
/api/v1/me/notification-preferences.

A parent (or student) opts in or out of WhatsApp messages for their
own account in one organization. Opt-in (موافقة مسبقة) is per user
per organization; the default — no row — is opted OUT, so nothing is
ever sent without an explicit opt-in. The caller can only touch their
own preference: the user id always comes from the token, never from
the request body.
"""

import uuid

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app import core as core_service
from app.auth import get_current_user
from app.db import get_session
from app.models import User

router = APIRouter(prefix="/me", tags=["me"])


class PreferenceIn(BaseModel):
    organization_id: uuid.UUID
    channel: str = "whatsapp"
    opted_in: bool


class PreferenceOut(BaseModel):
    organization_id: uuid.UUID
    channel: str
    opted_in: bool


@router.get("/notification-preferences", response_model=PreferenceOut)
async def get_my_notification_preference(
    organization_id: uuid.UUID = Query(...),
    channel: str = Query("whatsapp"),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await core_service.get_notification_preference(
        session,
        user=user,
        organization_id=organization_id,
        channel=channel,
    )


@router.put("/notification-preferences", response_model=PreferenceOut)
async def set_my_notification_preference(
    payload: PreferenceIn,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await core_service.set_notification_preference(
        session,
        user=user,
        organization_id=payload.organization_id,
        channel=payload.channel,
        opted_in=payload.opted_in,
    )
