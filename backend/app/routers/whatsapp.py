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

import json
import uuid

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app import whatsapp_config as wa_service
from app import whatsapp_webhook as wa_webhook
from app.auth import get_current_user
from app.db import get_session
from app.errors import ApiError
from app.jobs import job_session
from app.models import User

router = APIRouter(
    prefix="/organizations/{organization_id}/whatsapp",
    tags=["whatsapp"],
)
# Public Meta callback (no auth — Meta cannot sign in; trust comes
# from the verify-token handshake + X-Hub-Signature-256 only).
webhook_router = APIRouter(prefix="/whatsapp", tags=["whatsapp"])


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


@router.get("/addon")
async def get_whatsapp_addon(
    organization_id: uuid.UUID,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Manual wa.me is included free; this is the OPTIONAL paid
    automation add-on state for this org (active / pending
    confirmation / expired / inactive + configured price)."""
    return await wa_service.view_addon(
        session, user=user, organization_id=organization_id
    )


@router.post("/addon/purchase", status_code=201)
async def purchase_whatsapp_addon(
    organization_id: uuid.UUID,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Buy/renew automation: creates (or reuses) the open add-on
    invoice at the platform-configured price. Pay it by Vodafone
    Cash / InstaPay claim on the subscription-invoices endpoints;
    automation activates ONLY after a platform admin confirms."""
    return await wa_service.purchase_addon(
        session, user=user, organization_id=organization_id
    )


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


@webhook_router.get("/webhook")
async def whatsapp_webhook_verify(
    hub_mode: str | None = Query(None, alias="hub.mode"),
    hub_verify_token: str | None = Query(None, alias="hub.verify_token"),
    hub_challenge: str | None = Query(None, alias="hub.challenge"),
):
    """Meta's one-time webhook verification handshake. Echoes the
    challenge only when the verify token matches
    META_WEBHOOK_VERIFY_TOKEN; otherwise 403 and nothing is set up."""
    challenge = wa_webhook.verify_handshake(
        hub_mode, hub_verify_token, hub_challenge
    )
    if challenge is None:
        raise ApiError(
            403, "forbidden", "WhatsApp webhook verification failed."
        )
    return Response(content=challenge, media_type="text/plain")


@webhook_router.post("/webhook")
async def whatsapp_webhook_callback(request: Request):
    """Meta delivery/template status callbacks. Unsigned or
    wrongly-signed callbacks are a 401 and change nothing; a valid
    callback is applied idempotently (app/whatsapp_webhook.py) and
    acknowledged fast so Meta does not retry."""
    body = await request.body()
    if len(body) > 256 * 1024:
        raise ApiError(413, "payload_too_large", "Webhook payload too large.")
    if not wa_webhook.webhook_configured():
        raise ApiError(
            503, "webhook_not_configured",
            "WhatsApp webhook is not configured on the platform yet "
            "(META_APP_SECRET / META_WEBHOOK_VERIFY_TOKEN missing).",
        )
    if not wa_webhook.verify_signature(
        body, request.headers.get("x-hub-signature-256")
    ):
        raise ApiError(401, "unauthorized", "Invalid webhook signature.")
    try:
        payload = json.loads(body) if body else {}
    except ValueError as exc:
        raise ApiError(
            422, "validation_error", "Webhook payload must be JSON."
        ) from exc
    events = wa_webhook.parse_events(payload)
    if events:
        async with job_session(None) as session:
            await wa_webhook.apply_events(session, events)
    return {"status": "ok", "events": len(events)}
