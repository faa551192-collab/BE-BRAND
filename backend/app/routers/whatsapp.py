"""Per-organization WhatsApp connection endpoints (owner decision).

Base path /api/v1/organizations/{organization_id}/whatsapp.
OWNER/ADMIN of that organization only (enforced in
app/whatsapp_config.py via require_org_role; cross-org and
non-manager callers get the generic 403).

WhatsApp sends from EACH TEACHER/org's own number — there is no
platform sender. The org's Meta access token is accepted on
connect, stored Fernet-encrypted, and NEVER returned: responses
carry only ``has_access_token``. Status is honest
(disconnected/pending/connected/error); ``connected`` only after
test-status verifies the number with Meta.
"""

import uuid

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app import whatsapp_config as wa_service
from app.auth import get_current_user
from app.db import get_session
from app.models import User

router = APIRouter(
    prefix="/organizations/{organization_id}/whatsapp",
    tags=["whatsapp"],
)


class ManualConnectRequest(BaseModel):
    phone_number_id: str = Field(min_length=1, max_length=64)
    waba_id: str | None = Field(default=None, max_length=64)
    display_number: str | None = Field(default=None, max_length=32)
    # Write-only: stored encrypted, never echoed back.
    access_token: str = Field(min_length=1, max_length=4096)


class EmbeddedSignupRequest(BaseModel):
    # Short-lived code from Meta Embedded Signup (teacher's own
    # WABA). Exchanged server-side; never stored or logged.
    code: str = Field(min_length=1, max_length=4096)
    waba_id: str = Field(min_length=1, max_length=64)
    phone_number_id: str = Field(min_length=1, max_length=64)
    display_number: str | None = Field(default=None, max_length=32)


@router.get("")
async def get_whatsapp_config(
    organization_id: uuid.UUID,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """This org's WhatsApp state: status, display number, per-WABA
    template status, Embedded Signup availability. No token."""
    return await wa_service.view_config(
        session, user=user, organization_id=organization_id
    )


@router.get("/templates")
async def get_whatsapp_templates(
    organization_id: uuid.UUID,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Catalog templates with THIS org's WABA approval status
    (unknown until test-status reads it from Meta)."""
    view = await wa_service.view_config(
        session, user=user, organization_id=organization_id
    )
    return {
        "organization_id": str(organization_id),
        "status": view["status"],
        "templates": view["templates"],
        "templates_checked_at": view["templates_checked_at"],
    }


@router.post("/connect/manual")
async def connect_whatsapp_manual(
    organization_id: uuid.UUID,
    payload: ManualConnectRequest,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Connect the org's own number by pasting Meta ids + token.
    Lands as ``pending`` until test-status verifies with Meta."""
    return await wa_service.connect_manual(
        session,
        user=user,
        organization_id=organization_id,
        phone_number_id=payload.phone_number_id,
        waba_id=payload.waba_id,
        display_number=payload.display_number,
        access_token=payload.access_token,
    )


@router.post("/connect/embedded-signup")
async def connect_whatsapp_embedded_signup(
    organization_id: uuid.UUID,
    payload: EmbeddedSignupRequest,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Embedded Signup ready endpoint: exchange the teacher's Meta
    signup code for a token to their own WABA. Honest 501 when the
    platform Meta app credentials are not configured yet."""
    return await wa_service.connect_embedded_signup(
        session,
        user=user,
        organization_id=organization_id,
        code=payload.code,
        waba_id=payload.waba_id,
        phone_number_id=payload.phone_number_id,
        display_number=payload.display_number,
    )


@router.post("/test-status")
async def test_whatsapp_status(
    organization_id: uuid.UUID,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Verify the stored connection with Meta (read-only) and
    refresh per-WABA template status. Disconnected stays
    disconnected; a Meta refusal lands as ``error`` with the
    reason — never fake-connected."""
    return await wa_service.test_status(
        session, user=user, organization_id=organization_id
    )


@router.post("/disconnect")
async def disconnect_whatsapp(
    organization_id: uuid.UUID,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Wipe the org's WhatsApp credentials. Sending stops until
    the org reconnects; the manual wa.me fallback remains."""
    return await wa_service.disconnect(
        session, user=user, organization_id=organization_id
    )
