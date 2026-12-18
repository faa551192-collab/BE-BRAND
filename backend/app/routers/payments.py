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

from fastapi import APIRouter, Depends, Header, Query, Request
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app import core as core_service
from app.auth import get_current_user
from app.config import settings
from app.db import get_session
from app.errors import ApiError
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
    idempotency_key: str | None = Header(
        None, alias="Idempotency-Key"
    ),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    # Owner decision Dec 13: payments are ONLY Vodafone Cash +
    # InstaPay. Card/Paymob checkout is dormant — 503 before any
    # gateway call. Authorization runs FIRST (same scope as
    # reading the fee; supervision is status-only) so a stranger
    # still gets 403/404, never a hint about the rail state.
    if not settings.card_payments_enabled:
        fee_out = await core_service.get_fee(
            session, user=user, organization_id=organization_id,
            fee_id=fee_id,
        )
        if fee_out.get("balance") is None:
            raise ApiError(
                403,
                "forbidden",
                "You do not have permission to access financial data.",
            )
        raise ApiError(
            503,
            "card_payments_disabled",
            "Card payments are disabled — pay by Vodafone Cash "
            "or InstaPay.",
        )
    return await core_service.create_online_checkout(
        session,
        user=user,
        organization_id=organization_id,
        fee_id=fee_id,
        idempotency_key=idempotency_key,
    )


@webhook_router.post("/webhooks/paymob")
async def paymob_webhook(request: Request):
    # Dec 13 audit: bound the public webhook body (a real Paymob
    # transaction callback is a few KB); never parse unbounded JSON
    # from an unauthenticated caller.
    from app.errors import ApiError

    body = await request.body()
    if len(body) > 64 * 1024:
        raise ApiError(
            413, "payload_too_large", "Webhook payload too large."
        )
    import json

    try:
        payload = json.loads(body) if body else {}
    except ValueError as exc:
        raise ApiError(
            422, "validation_error", "Webhook payload must be JSON."
        ) from exc
    # Paymob sends the HMAC as a query parameter (?hmac=<hex>),
    # not in the JSON body — reading it from the body would reject
    # every real Paymob webhook (Phase 17 Step 4 fix).
    signature = request.query_params.get("hmac")
    async with job_session(None) as session:
        return await core_service.handle_paymob_webhook(
            session, payload, signature=signature
        )


# --- Vodafone Cash (owner decision Dec 12, 2026) ---------------------------
# Manual-confirmation rail to the owner's own number; see
# app/vodafone_cash.py. Pending claim != paid; only the owner
# confirms. Supervision sees claim status, never amounts.

from datetime import date, datetime  # noqa: E402

from fastapi import File, Form, Response, UploadFile  # noqa: E402

from app import vodafone_cash as vc_service  # noqa: E402

claims_router = APIRouter(prefix="/finance", tags=["payments"])
org_vc_router = APIRouter(prefix="/organizations", tags=["payments"])


class VodafoneCashSettingsOut(BaseModel):
    configured: bool
    # Owner only; None for supervision / when not configured.
    vodafone_cash_number: str | None


class VodafoneCashSettingsIn(BaseModel):
    vodafone_cash_number: str | None = None


class PaymentClaimOut(BaseModel):
    id: uuid.UUID
    organization_id: uuid.UUID
    fee_id: uuid.UUID
    student_id: uuid.UUID
    student_name: str | None
    # vodafone_cash | instapay (Dec 13 manual rails).
    method: str = "vodafone_cash"
    # None for supervision (Dec 12 payment privacy).
    amount_piasters: int | None
    transaction_reference: str | None
    has_screenshot: bool
    status: str
    rejection_reason: str | None
    payment_id: uuid.UUID | None
    created_at: datetime
    reviewed_at: datetime | None
    # Confirm response extras.
    fee_status: str | None = None
    fee_balance_piasters: int | None = None


class PaymentMethodOut(BaseModel):
    method: str
    configured: bool
    # Owner / student / parent only; None for supervision.
    destination: str | None
    link: str | None
    steps: list[str]


class VodafoneCashPayViewOut(BaseModel):
    fee_id: uuid.UUID
    student_id: uuid.UUID
    status: str
    due_date: date | None
    configured: bool
    vodafone_cash_number: str | None
    # Additive InstaPay fields (Dec 13).
    instapay_configured: bool = False
    instapay_handle: str | None = None
    instapay_link: str | None = None
    amount_due_piasters: int | None
    steps: list[str]
    methods: list[PaymentMethodOut] = []
    pending_claim: PaymentClaimOut | None


class FeePaymentMethodsOut(BaseModel):
    fee_id: uuid.UUID
    student_id: uuid.UUID
    status: str
    due_date: date | None
    # None for supervision.
    amount_due_piasters: int | None
    methods: list[PaymentMethodOut]
    pending_claim: PaymentClaimOut | None


class PaymentMethodSettingsOut(BaseModel):
    method: str
    configured: bool
    # Owner only; None for supervision / when not configured.
    destination: str | None
    link: str | None


class PaymentMethodsSettingsOut(BaseModel):
    vodafone_cash: PaymentMethodSettingsOut
    instapay: PaymentMethodSettingsOut
    vodafone_cash_configured: bool
    instapay_configured: bool
    # Flat conveniences (owner only; None for supervision).
    vodafone_cash_number: str | None
    instapay_handle: str | None
    instapay_link: str | None


class PaymentMethodsSettingsIn(BaseModel):
    # Absent = leave as-is; explicit null = clear that rail.
    vodafone_cash_number: str | None = None
    instapay_handle: str | None = None
    instapay_link: str | None = None


class RejectClaimIn(BaseModel):
    reason: str


@org_vc_router.get(
    "/{organization_id}/vodafone-cash",
    response_model=VodafoneCashSettingsOut,
)
async def get_vodafone_cash_settings(
    organization_id: uuid.UUID,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await vc_service.get_vodafone_cash_settings(
        session, user=user, organization_id=organization_id
    )


@org_vc_router.patch(
    "/{organization_id}/vodafone-cash",
    response_model=VodafoneCashSettingsOut,
)
async def set_vodafone_cash_number(
    organization_id: uuid.UUID,
    payload: VodafoneCashSettingsIn,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """OWNER only: set/clear his Vodafone Cash number."""
    return await vc_service.set_vodafone_cash_number(
        session,
        user=user,
        organization_id=organization_id,
        number=payload.vodafone_cash_number,
    )


@router.get("/{fee_id}/vodafone-cash", response_model=VodafoneCashPayViewOut)
async def vodafone_cash_pay_view(
    fee_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """«ادفع فودافون كاش»: number, amount due, steps, pending state."""
    return await vc_service.vodafone_cash_pay_view(
        session, user=user, organization_id=organization_id, fee_id=fee_id
    )


@router.post(
    "/{fee_id}/vodafone-cash-claims",
    response_model=PaymentClaimOut,
    status_code=201,
)
async def submit_vodafone_cash_claim(
    fee_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    transaction_reference: str = Form(...),
    amount_piasters: int | None = Form(None),
    screenshot: UploadFile | None = File(None),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Student/parent submits the transfer reference (+ optional
    screenshot). The claim is pending_confirmation — NOT paid."""
    shot = None
    if screenshot is not None and screenshot.filename:
        data = await screenshot.read(2 * 1024 * 1024 + 1)
        shot = (data, (screenshot.content_type or "").lower())
    return await vc_service.submit_claim(
        session,
        user=user,
        organization_id=organization_id,
        fee_id=fee_id,
        transaction_reference=transaction_reference,
        amount_piasters=amount_piasters,
        screenshot=shot,
    )


@org_vc_router.get(
    "/{organization_id}/payment-methods",
    response_model=PaymentMethodsSettingsOut,
)
async def get_payment_methods_settings(
    organization_id: uuid.UUID,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Both rails' settings. Owner sees destinations;
    supervision only configured flags + nulls."""
    return await vc_service.get_payment_methods_settings(
        session, user=user, organization_id=organization_id
    )


@org_vc_router.patch(
    "/{organization_id}/payment-methods",
    response_model=PaymentMethodsSettingsOut,
)
async def set_payment_methods_settings(
    organization_id: uuid.UUID,
    payload: PaymentMethodsSettingsIn,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """OWNER only: set/clear his Vodafone Cash number and/or
    InstaPay handle/link. Absent field = unchanged."""
    provided = payload.model_fields_set
    return await vc_service.set_payment_methods_settings(
        session,
        user=user,
        organization_id=organization_id,
        vodafone_cash_number=(
            payload.vodafone_cash_number
            if "vodafone_cash_number" in provided
            else vc_service.UNSET
        ),
        instapay_handle=(
            payload.instapay_handle
            if "instapay_handle" in provided
            else vc_service.UNSET
        ),
        instapay_link=(
            payload.instapay_link
            if "instapay_link" in provided
            else vc_service.UNSET
        ),
    )


@router.get(
    "/{fee_id}/payment-methods",
    response_model=FeePaymentMethodsOut,
)
async def fee_payment_methods(
    fee_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """«ادفع»: Vodafone Cash + InstaPay destinations/steps for
    one fee (nulls for supervision)."""
    return await vc_service.payment_methods_pay_view(
        session, user=user, organization_id=organization_id,
        fee_id=fee_id,
    )


@router.post(
    "/{fee_id}/payment-claims",
    response_model=PaymentClaimOut,
    status_code=201,
)
async def submit_payment_claim(
    fee_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    method: str = Form("vodafone_cash"),
    transaction_reference: str = Form(...),
    amount_piasters: int | None = Form(None),
    screenshot: UploadFile | None = File(None),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Student/parent submits a Vodafone Cash or InstaPay
    transfer reference (+ optional screenshot). The claim is
    pending_confirmation — NOT paid."""
    shot = None
    if screenshot is not None and screenshot.filename:
        data = await screenshot.read(2 * 1024 * 1024 + 1)
        shot = (data, (screenshot.content_type or "").lower())
    return await vc_service.submit_claim(
        session,
        user=user,
        organization_id=organization_id,
        fee_id=fee_id,
        transaction_reference=transaction_reference,
        amount_piasters=amount_piasters,
        screenshot=shot,
        method=method,
    )


@claims_router.get(
    "/payment-claims", response_model=list[PaymentClaimOut]
)
async def list_payment_claims(
    organization_id: uuid.UUID = Query(...),
    status: str | None = Query(None),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await vc_service.list_claims(
        session, user=user, organization_id=organization_id, status=status,
        page=page, per_page=per_page,
    )


@claims_router.post(
    "/payment-claims/{claim_id}/confirm", response_model=PaymentClaimOut
)
async def confirm_payment_claim(
    claim_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """OWNER only: money arrived — fee becomes paid/partial."""
    return await vc_service.confirm_claim(
        session, user=user, organization_id=organization_id,
        claim_id=claim_id,
    )


@claims_router.post(
    "/payment-claims/{claim_id}/reject", response_model=PaymentClaimOut
)
async def reject_payment_claim(
    claim_id: uuid.UUID,
    payload: RejectClaimIn,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """OWNER only: reject with a reason; fee stays unpaid."""
    return await vc_service.reject_claim(
        session, user=user, organization_id=organization_id,
        claim_id=claim_id, reason=payload.reason,
    )


@claims_router.get("/payment-claims/{claim_id}/screenshot")
async def payment_claim_screenshot(
    claim_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    data, media_type = await vc_service.claim_screenshot(
        session, user=user, organization_id=organization_id,
        claim_id=claim_id,
    )
    return Response(
        content=data, media_type=media_type,
        headers={"X-Content-Type-Options": "nosniff"},
    )
