"""Online payment endpoints (Phase F) — /api/v1/fees/{id}/checkout-online
and the public Paymob webhook /api/v1/payments/webhooks/paymob.

- POST /fees/{fee_id}/checkout-online: an authenticated user starts
  an online checkout for one fee's REMAINING balance. Scope is the
  same as reading the fee (OWNER/ADMIN any fee; STUDENT own;
  PARENT a child's fee). Returns the payment URL the customer pays
  at. Manual payments (cash/transfer) are unchanged.
- POST /payments/webhooks/paymob: PUBLIC (no auth — Paymob cannot
  sign in). The callback is trusted ONLY after its HMAC signature
  verifies (see ``app.payment_gateways``); an unverified webhook is
  a 401 and changes nothing. Paymob sends the signature as the
  ``hmac`` QUERY PARAMETER (``?hmac=<hex>``, per Paymob's official
  docs) — NOT in the JSON body; the handler falls back to a body
  "hmac" key only for backwards compatibility. The handler runs in
  a platform-context session (the webhook carries no organization
  selector) and finds the intent by the gateway order id.
- There is deliberately NO redirect/callback endpoint that marks a
  fee paid from a frontend claim: Paymob's own docs warn never to
  update order status from the client redirect, because the
  customer may never complete it. Only the verified server-to-server
  webhook (plus a server-to-server re-check with Paymob) records
  money.
"""

import uuid

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app import core as core_service
from app.auth import get_current_user
from app.db import get_session
from app.jobs import job_session
from app.models import User

router = APIRouter(prefix="/fees", tags=["payments"])
webhook_router = APIRouter(prefix="/payments", tags=["payments"])


class CheckoutOut(BaseModel):
    payment_intent_id: uuid.UUID
    fee_id: uuid.UUID
    amount: int
    currency: str
    gateway: str
    payment_url: str
    gateway_order_id: str


@router.post("/{fee_id}/checkout-online", response_model=CheckoutOut)
async def checkout_online(
    fee_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await core_service.create_online_checkout(
        session,
        user=user,
        organization_id=organization_id,
        fee_id=fee_id,
    )


@webhook_router.post("/webhooks/paymob")
async def paymob_webhook(request: Request):
    payload = await request.json()
    # Paymob sends the HMAC as a query parameter (?hmac=<hex>),
    # not in the JSON body — reading it from the body would reject
    # every real Paymob webhook (Phase 17 Step 4 fix).
    signature = request.query_params.get("hmac")
    async with job_session(None) as session:
        return await core_service.handle_paymob_webhook(
            session, payload, signature=signature
        )
