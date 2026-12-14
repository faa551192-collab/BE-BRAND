"""Subscription & platform endpoints (Phase 14) —
docs/API_SPECIFICATION.md §2 (Subscriptions & platform) and §3,
docs/RBAC_MATRIX.md rule 5.

Base paths:
- /api/v1/platform/* — SUPER_ADMIN only (platform administration:
  plans, subscriptions, platform stats). A non-SUPER_ADMIN gets a
  generic 403 whether the resource exists or not.
- /api/v1/organizations/{id}/subscription — the org's own OWNER/ADMIN.

No live payment-gateway call is made in this phase: billing is
manual by default and Stripe ids are stored for a future test-mode
wiring (see DECISION_LOG D-010).
"""

import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict, StrictInt
from sqlalchemy.ext.asyncio import AsyncSession

from app import subscriptions as sub_service
from app.auth import get_current_user, require_org_role, require_super_admin
from app.config import settings
from app.db import get_session
from app.errors import ApiError
from app.models import User

router = APIRouter(prefix="/platform", tags=["platform"])
org_router = APIRouter(prefix="/organizations", tags=["organizations"])


async def _platform_ctx(
    session: AsyncSession = Depends(get_session),
) -> None:
    """Phase 15 (RLS): platform endpoints run under the platform
    sentinel. Declared after ``require_super_admin`` in each
    signature, so the sentinel is only set once the caller is
    verified as a platform admin."""
    from app.rls import set_platform_context

    await set_platform_context(session)


# --- schemas ---------------------------------------------------------------

class PlanCreateRequest(BaseModel):
    name: str
    slug: str
    description: str | None = None
    # Phase 17 Step 1: a grade plan prices one grade ('prep1' /
    # 'prep2' / 'prep3'); NULL = org-wide plan.
    grade_level: str | None = None
    price_monthly_piasters: StrictInt = 0
    currency: str = "EGP"
    trial_days: StrictInt = 30
    max_students: StrictInt | None = None
    max_groups: StrictInt | None = None
    max_teachers: StrictInt | None = None
    max_video_lessons: StrictInt | None = None
    max_storage_mb: StrictInt | None = None
    max_assistants: StrictInt | None = None
    identity_level: str = "full"
    reports_enabled: bool = True
    custom_domain_enabled: bool = False
    priority_support: bool = False
    included_whatsapp_messages: StrictInt | None = None
    extra_student_price_piasters: StrictInt | None = None
    is_default: bool = False


class PlanUpdateRequest(BaseModel):
    name: str | None = None
    description: str | None = None
    grade_level: str | None = None
    price_monthly_piasters: StrictInt | None = None
    currency: str | None = None
    trial_days: StrictInt | None = None
    max_students: StrictInt | None = None
    max_groups: StrictInt | None = None
    max_teachers: StrictInt | None = None
    max_video_lessons: StrictInt | None = None
    max_storage_mb: StrictInt | None = None
    max_assistants: StrictInt | None = None
    identity_level: str | None = None
    reports_enabled: bool | None = None
    custom_domain_enabled: bool | None = None
    priority_support: bool | None = None
    included_whatsapp_messages: StrictInt | None = None
    extra_student_price_piasters: StrictInt | None = None
    is_active: bool | None = None
    is_default: bool | None = None


class PlanOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    slug: str
    description: str | None
    grade_level: str | None
    price_monthly_piasters: int
    currency: str
    trial_days: int
    max_students: int | None
    max_groups: int | None
    max_teachers: int | None
    max_video_lessons: int | None
    max_storage_mb: int | None = None
    max_assistants: int | None = None
    identity_level: str = "full"
    reports_enabled: bool = True
    custom_domain_enabled: bool = False
    priority_support: bool = False
    included_whatsapp_messages: int | None = None
    extra_student_price_piasters: int | None = None
    is_active: bool
    is_default: bool
    created_at: datetime
    updated_at: datetime


class CyclePriceOut(BaseModel):
    amount_piasters: int
    period_days: int
    multiplier: int


class CataloguePlanOut(PlanOut):
    cycles: dict[str, CyclePriceOut]


class EntitlementsOut(BaseModel):
    identity_level: str = "full"
    reports_enabled: bool = True
    custom_domain_enabled: bool = False
    priority_support: bool = False
    max_assistants: int | None = None
    included_whatsapp_messages: int | None = None
    extra_student_price_piasters: int | None = None


class UsageOut(BaseModel):
    used: int
    limit: int | None


class SubscriptionOut(BaseModel):
    id: uuid.UUID
    organization_id: uuid.UUID
    plan_id: uuid.UUID
    plan_name: str
    plan_slug: str
    plan_grade_level: str | None
    status: str
    effective_status: str
    provider: str
    trial_ends_at: datetime | None
    current_period_start: datetime | None
    current_period_end: datetime | None
    cancelled_at: datetime | None
    cancel_at_period_end: bool = False
    grace_ends_at: datetime | None = None
    trial_days_left: int | None
    entitlements: EntitlementsOut = EntitlementsOut()
    usage: dict[str, UsageOut]
    created_at: datetime
    updated_at: datetime


class ChangeSubscriptionRequest(BaseModel):
    plan_id: uuid.UUID | None = None
    status: str | None = None
    provider: str | None = None
    provider_customer_id: str | None = None
    provider_subscription_id: str | None = None


class PlatformOrgRow(BaseModel):
    organization_id: uuid.UUID
    name: str
    slug: str
    subscription_status: str
    stored_status: str
    plan_name: str
    plan_slug: str
    trial_ends_at: datetime | None
    students_count: int
    # Phase 22B (white label): whether the org's public landing
    # page is visible; the super admin hides it from the Platform
    # page (PATCH /organizations/{id}/identity).
    landing_public: bool
    created_at: datetime


class PlatformOrgsPage(BaseModel):
    items: list[PlatformOrgRow]
    total: int
    page: int
    per_page: int


class PlatformStatsOut(BaseModel):
    total_organizations: int
    organizations_by_status: dict[str, int]
    total_users: int
    total_students: int
    total_groups: int
    total_teachers: int
    # Legacy name; value = student fees collected inside orgs.
    total_payments_received_piasters: int
    student_fees_collected_piasters: int
    total_plans: int


# --- plans (SUPER_ADMIN) ---------------------------------------------------

@router.get("/plans", response_model=list[PlanOut])
async def list_plans(
    include_inactive: bool = Query(True),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    plans = await sub_service.list_plans(
        session, include_inactive=include_inactive
    )
    start = (page - 1) * per_page
    return [sub_service.plan_out(p) for p in plans[start:start + per_page]]


@router.post("/plans", response_model=PlanOut, status_code=201)
async def create_plan(
    payload: PlanCreateRequest,
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    plan = await sub_service.create_plan(
        session,
        super_admin=super_admin,
        name=payload.name,
        slug=payload.slug,
        description=payload.description,
        grade_level=payload.grade_level,
        price_monthly_piasters=payload.price_monthly_piasters,
        currency=payload.currency,
        trial_days=payload.trial_days,
        max_students=payload.max_students,
        max_groups=payload.max_groups,
        max_teachers=payload.max_teachers,
        max_video_lessons=payload.max_video_lessons,
        max_storage_mb=payload.max_storage_mb,
        max_assistants=payload.max_assistants,
        identity_level=payload.identity_level,
        reports_enabled=payload.reports_enabled,
        custom_domain_enabled=payload.custom_domain_enabled,
        priority_support=payload.priority_support,
        included_whatsapp_messages=(
            payload.included_whatsapp_messages
        ),
        extra_student_price_piasters=(
            payload.extra_student_price_piasters
        ),
        is_default=payload.is_default,
    )
    return sub_service.plan_out(plan)


@router.patch("/plans/{plan_id}", response_model=PlanOut)
async def update_plan(
    plan_id: uuid.UUID,
    payload: PlanUpdateRequest,
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    plan = await sub_service.update_plan(
        session,
        super_admin=super_admin,
        plan_id=plan_id,
        name=payload.name,
        description=payload.description,
        grade_level=payload.grade_level,
        price_monthly_piasters=payload.price_monthly_piasters,
        currency=payload.currency,
        trial_days=payload.trial_days,
        max_students=payload.max_students,
        max_groups=payload.max_groups,
        max_teachers=payload.max_teachers,
        max_video_lessons=payload.max_video_lessons,
        max_storage_mb=payload.max_storage_mb,
        max_assistants=payload.max_assistants,
        identity_level=payload.identity_level,
        reports_enabled=payload.reports_enabled,
        custom_domain_enabled=payload.custom_domain_enabled,
        priority_support=payload.priority_support,
        included_whatsapp_messages=(
            payload.included_whatsapp_messages
        ),
        extra_student_price_piasters=(
            payload.extra_student_price_piasters
        ),
        is_active=payload.is_active,
        is_default=payload.is_default,
    )
    return sub_service.plan_out(plan)


# --- platform stats + organizations (SUPER_ADMIN) ---------------------------

@router.get("/stats", response_model=PlatformStatsOut)
async def platform_stats(
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    return await sub_service.platform_stats(session)


@router.get("/organizations", response_model=PlatformOrgsPage)
async def list_platform_organizations(
    status: str | None = Query(None),
    q: str | None = Query(None),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    items, total = await sub_service.list_org_subscriptions(
        session, status=status, q=q, page=page, per_page=per_page
    )
    return PlatformOrgsPage(
        items=[PlatformOrgRow(**row) for row in items],
        total=total,
        page=page,
        per_page=per_page,
    )


@router.get(
    "/organizations/{organization_id}/subscription",
    response_model=SubscriptionOut,
)
async def get_platform_subscription(
    organization_id: uuid.UUID,
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    return await sub_service.org_subscription_detail(session, organization_id)


@router.patch(
    "/organizations/{organization_id}/subscription",
    response_model=SubscriptionOut,
)
async def change_platform_subscription(
    organization_id: uuid.UUID,
    payload: ChangeSubscriptionRequest,
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    return await sub_service.change_subscription(
        session,
        super_admin=super_admin,
        organization_id=organization_id,
        plan_id=payload.plan_id,
        status=payload.status,
        provider=payload.provider,
        provider_customer_id=payload.provider_customer_id,
        provider_subscription_id=payload.provider_subscription_id,
    )


# --- org self-service subscription ------------------------------------------

@org_router.get(
    "/{organization_id}/subscription", response_model=SubscriptionOut
)
async def get_org_subscription(
    organization_id: uuid.UUID,
    _membership=Depends(
        require_org_role("ORGANIZATION_OWNER", "ADMIN")
    ),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await sub_service.org_subscription_detail(session, organization_id)


@org_router.get(
    "/{organization_id}/subscription/plans",
    response_model=list[CataloguePlanOut],
)
async def list_org_plan_catalogue(
    organization_id: uuid.UUID,
    _membership=Depends(
        require_org_role("ORGANIZATION_OWNER", "ADMIN")
    ),
    session: AsyncSession = Depends(get_session),
):
    """Priced plans the org can buy (Silver/Gold/Platinum) with
    monthly/term/school-year prices. Read-only; buying = creating
    an invoice for a plan+cycle, paid by Vodafone Cash/InstaPay
    claim like every subscription invoice."""
    return await sub_service.priced_plan_catalogue(session)


# --- subscription billing: invoices / receipts / renewal / cancel ---
# Dec 13 money audit. Org OWNER/ADMIN see and pay their own invoices;
# only SUPER_ADMIN issues explicit-amount invoices, records manual
# payments, voids, or runs the lifecycle sweep. Cancel is OWNER-only.

from fastapi import File, Form, Header, Response, UploadFile  # noqa: E402

from app import billing as billing_service  # noqa: E402


class InvoiceOut(BaseModel):
    id: uuid.UUID
    organization_id: uuid.UUID
    subscription_id: uuid.UUID
    plan_id: uuid.UUID | None
    plan_name: str | None
    invoice_number: str
    receipt_number: str | None
    amount_piasters: int
    currency: str
    status: str
    provider: str | None
    period_start: datetime | None
    period_end: datetime | None
    due_at: datetime | None
    paid_at: datetime | None
    gateway: str | None
    gateway_order_id: str | None
    gateway_transaction_id: str | None
    payment_url: str | None
    description: str | None
    kind: str = "subscription"
    addon_period_days: int | None = None
    billing_cycle: str = "monthly"
    period_days: int | None = None
    extra_students: int = 0
    extra_amount_piasters: int = 0
    # Manual rail claim (Dec 13, additive; defaults keep old
    # payloads valid).
    claim_method: str | None = None
    claim_reference: str | None = None
    claim_status: str | None = None
    claim_rejection_reason: str | None = None
    has_claim_screenshot: bool = False
    created_at: datetime
    updated_at: datetime


class PlatformPaymentMethodOut(BaseModel):
    method: str
    configured: bool
    destination: str | None
    link: str | None
    steps: list[str]


class InvoicePaymentMethodsOut(BaseModel):
    invoice_id: uuid.UUID
    organization_id: uuid.UUID
    status: str
    amount_piasters: int
    currency: str
    methods: list[PlatformPaymentMethodOut]
    claim_method: str | None = None
    claim_reference: str | None = None
    claim_status: str | None = None
    claim_rejection_reason: str | None = None
    has_claim_screenshot: bool = False


class RejectInvoiceClaimRequest(BaseModel):
    reason: str


class InvoicePage(BaseModel):
    items: list[InvoiceOut]
    total: int
    page: int
    per_page: int


class PaymentRailConfigOut(BaseModel):
    method: str
    configured: bool
    invalid: bool
    masked_tail: str | None
    link_configured: bool = False
    env_vars: list[str]


class PricedPlanOut(BaseModel):
    id: uuid.UUID
    name: str
    slug: str
    price_monthly_piasters: int
    currency: str
    is_default: bool


class PaymentConfigOut(BaseModel):
    rails: list[PaymentRailConfigOut]
    any_configured: bool
    any_invalid: bool
    card_payments_enabled: bool
    subscription_price_configured: bool
    whatsapp_addon_price_configured: bool = False
    whatsapp_addon_price_piasters: int | None = None
    whatsapp_addon_period_days: int = 30
    priced_org_wide_plans: list[PricedPlanOut]
    ready_to_collect: bool


class PendingInvoiceClaimOut(InvoiceOut):
    organization_name: str
    claim_submitted_at: datetime | None = None


class CreateInvoiceRequest(BaseModel):
    # SUPER_ADMIN only (platform route). Org route ignores/rejects a
    # caller-chosen amount: an org never sets its own price. The
    # org MAY choose a priced plan + billing cycle (Dec 14).
    amount_piasters: StrictInt | None = None
    description: str | None = None
    plan_id: uuid.UUID | None = None
    billing_cycle: str = "monthly"




class InvoiceCheckoutOut(BaseModel):
    invoice_id: uuid.UUID
    amount_piasters: int
    currency: str
    gateway: str | None
    payment_url: str
    gateway_order_id: str
    already_created: bool


class CancelSubscriptionRequest(BaseModel):
    at_period_end: bool = True


class ManualPayRequest(BaseModel):
    idempotency_key: str | None = None


@org_router.get(
    "/{organization_id}/subscription/invoices",
    response_model=InvoicePage,
)
async def list_org_invoices(
    organization_id: uuid.UUID,
    status: str | None = Query(None),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    _membership=Depends(
        require_org_role("ORGANIZATION_OWNER", "ADMIN")
    ),
    session: AsyncSession = Depends(get_session),
):
    items, total = await billing_service.list_invoices(
        session,
        organization_id=organization_id,
        status=status,
        page=page,
        per_page=per_page,
    )
    return InvoicePage(
        items=[InvoiceOut(**i) for i in items],
        total=total,
        page=page,
        per_page=per_page,
    )


@org_router.post(
    "/{organization_id}/subscription/invoices",
    response_model=InvoiceOut,
    status_code=201,
)
async def create_org_invoice(
    organization_id: uuid.UUID,
    payload: CreateInvoiceRequest,
    idempotency_key: str | None = Header(None, alias="Idempotency-Key"),
    _membership=Depends(
        require_org_role("ORGANIZATION_OWNER", "ADMIN")
    ),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Issue a renewal invoice at the configured plan price. A
    caller-chosen amount is rejected (422) — pricing is the
    platform's, and an unconfigured price is an honest 422 from the
    service, never a guessed charge."""
    from app.errors import ApiError

    if payload.amount_piasters is not None:
        raise ApiError(
            422,
            "validation_error",
            "The invoice amount comes from the configured plan "
            "price; it cannot be chosen by the organization.",
        )
    invoice, _created = await billing_service.create_invoice(
        session,
        organization_id=organization_id,
        idempotency_key=idempotency_key,
        created_by=user,
        plan_id=payload.plan_id,
        billing_cycle=payload.billing_cycle,
    )
    return InvoiceOut(**billing_service.invoice_out(invoice))


@org_router.get(
    "/{organization_id}/subscription/invoices/{invoice_id}",
    response_model=InvoiceOut,
)
async def get_org_invoice(
    organization_id: uuid.UUID,
    invoice_id: uuid.UUID,
    _membership=Depends(
        require_org_role("ORGANIZATION_OWNER", "ADMIN")
    ),
    session: AsyncSession = Depends(get_session),
):
    """One invoice; once paid this is the receipt (receipt_number,
    paid_at, provider, gateway transaction id)."""
    invoice = await billing_service.get_invoice(
        session, organization_id=organization_id, invoice_id=invoice_id
    )
    return InvoiceOut(**billing_service.invoice_out(invoice))


@org_router.get(
    "/{organization_id}/subscription/invoices/{invoice_id}"
    "/payment-methods",
    response_model=InvoicePaymentMethodsOut,
)
async def invoice_payment_methods(
    organization_id: uuid.UUID,
    invoice_id: uuid.UUID,
    _membership=Depends(
        require_org_role("ORGANIZATION_OWNER", "ADMIN")
    ),
    session: AsyncSession = Depends(get_session),
):
    """How to pay this invoice: the platform's Vodafone Cash /
    InstaPay destinations (env-configured), amount, steps, and
    the current claim state."""
    return await billing_service.invoice_payment_methods(
        session, organization_id=organization_id, invoice_id=invoice_id
    )


@org_router.post(
    "/{organization_id}/subscription/invoices/{invoice_id}"
    "/payment-claim",
    response_model=InvoiceOut,
    status_code=201,
)
async def submit_invoice_payment_claim(
    organization_id: uuid.UUID,
    invoice_id: uuid.UUID,
    method: str = Form(...),
    transaction_reference: str = Form(...),
    screenshot: UploadFile | None = File(None),
    _membership=Depends(
        require_org_role("ORGANIZATION_OWNER", "ADMIN")
    ),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Submit a Vodafone Cash / InstaPay transfer reference for
    this invoice. Pending confirmation — NOT paid until a
    platform admin confirms."""
    shot = None
    if screenshot is not None and screenshot.filename:
        data = await screenshot.read(2 * 1024 * 1024 + 1)
        shot = (data, (screenshot.content_type or "").lower())
    result = await billing_service.submit_invoice_claim(
        session,
        user=user,
        organization_id=organization_id,
        invoice_id=invoice_id,
        method=method,
        transaction_reference=transaction_reference,
        screenshot=shot,
    )
    return InvoiceOut(**result)


@org_router.post(
    "/{organization_id}/subscription/invoices/{invoice_id}"
    "/checkout-online",
    response_model=InvoiceCheckoutOut,
)
async def checkout_org_invoice(
    organization_id: uuid.UUID,
    invoice_id: uuid.UUID,
    _membership=Depends(
        require_org_role("ORGANIZATION_OWNER", "ADMIN")
    ),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Paymob checkout for the invoice (503 until owner keys are
    set; replay returns the same payment URL). Owner decision
    Dec 13: card payments are disabled — 503 before any gateway
    call; pay by Vodafone Cash / InstaPay claim instead."""
    if not settings.card_payments_enabled:
        raise ApiError(
            503,
            "card_payments_disabled",
            "Card payments are disabled — pay by Vodafone Cash "
            "or InstaPay.",
        )
    return await billing_service.create_invoice_checkout(
        session,
        user=user,
        organization_id=organization_id,
        invoice_id=invoice_id,
    )


@org_router.post(
    "/{organization_id}/subscription/cancel",
    response_model=SubscriptionOut,
)
async def cancel_org_subscription(
    organization_id: uuid.UUID,
    payload: CancelSubscriptionRequest,
    _membership=Depends(require_org_role("ORGANIZATION_OWNER")),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await billing_service.cancel_subscription(
        session,
        organization_id=organization_id,
        at_period_end=payload.at_period_end,
        actor=user,
    )


@router.get("/payment-config", response_model=PaymentConfigOut)
async def platform_payment_config(
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    """Money-config readiness (masked destinations only): lets the
    owner verify the Railway env values + plan price in minutes
    instead of discovering a typo from a teacher."""
    return await billing_service.payment_config_status(session)


@router.get(
    "/subscription-invoice-claims",
    response_model=list[PendingInvoiceClaimOut],
)
async def pending_subscription_invoice_claims(
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    """Review queue for manual-rail subscription claims."""
    return await billing_service.list_pending_invoice_claims(session)


@router.post(
    "/organizations/{organization_id}/subscription/invoices",
    response_model=InvoiceOut,
    status_code=201,
)
async def create_platform_invoice(
    organization_id: uuid.UUID,
    payload: CreateInvoiceRequest,
    idempotency_key: str | None = Header(None, alias="Idempotency-Key"),
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    invoice, _created = await billing_service.create_invoice(
        session,
        organization_id=organization_id,
        amount_piasters=payload.amount_piasters,
        idempotency_key=idempotency_key,
        created_by=super_admin,
        description=payload.description,
        plan_id=payload.plan_id,
        billing_cycle=payload.billing_cycle,
    )
    return InvoiceOut(**billing_service.invoice_out(invoice))


@router.get(
    "/organizations/{organization_id}/subscription/invoices",
    response_model=InvoicePage,
)
async def list_platform_invoices(
    organization_id: uuid.UUID,
    status: str | None = Query(None),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    items, total = await billing_service.list_invoices(
        session,
        organization_id=organization_id,
        status=status,
        page=page,
        per_page=per_page,
    )
    return InvoicePage(
        items=[InvoiceOut(**i) for i in items],
        total=total,
        page=page,
        per_page=per_page,
    )


@router.post(
    "/organizations/{organization_id}/subscription/invoices"
    "/{invoice_id}/pay-manual",
    response_model=InvoiceOut,
)
async def pay_invoice_manual(
    organization_id: uuid.UUID,
    invoice_id: uuid.UUID,
    payload: ManualPayRequest,
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    result = await billing_service.record_manual_payment(
        session,
        super_admin=super_admin,
        organization_id=organization_id,
        invoice_id=invoice_id,
        idempotency_key=payload.idempotency_key,
    )
    result.pop("settlement", None)
    return InvoiceOut(**result)


@router.post(
    "/organizations/{organization_id}/subscription/invoices"
    "/{invoice_id}/void",
    response_model=InvoiceOut,
)
async def void_platform_invoice(
    organization_id: uuid.UUID,
    invoice_id: uuid.UUID,
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    result = await billing_service.void_invoice(
        session,
        super_admin=super_admin,
        organization_id=organization_id,
        invoice_id=invoice_id,
    )
    return InvoiceOut(**result)


@router.post(
    "/organizations/{organization_id}/subscription/invoices"
    "/{invoice_id}/payment-claim/confirm",
    response_model=InvoiceOut,
)
async def confirm_invoice_payment_claim(
    organization_id: uuid.UUID,
    invoice_id: uuid.UUID,
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    """SUPER_ADMIN: platform received the money — settle +
    renew (provider = the claim's rail)."""
    result = await billing_service.confirm_invoice_claim(
        session,
        super_admin=super_admin,
        organization_id=organization_id,
        invoice_id=invoice_id,
    )
    result.pop("settlement", None)
    return InvoiceOut(**result)


@router.post(
    "/organizations/{organization_id}/subscription/invoices"
    "/{invoice_id}/payment-claim/reject",
    response_model=InvoiceOut,
)
async def reject_invoice_payment_claim(
    organization_id: uuid.UUID,
    invoice_id: uuid.UUID,
    payload: RejectInvoiceClaimRequest,
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    """SUPER_ADMIN: reject with a reason; invoice stays open,
    reference freed."""
    result = await billing_service.reject_invoice_claim(
        session,
        super_admin=super_admin,
        organization_id=organization_id,
        invoice_id=invoice_id,
        reason=payload.reason,
    )
    return InvoiceOut(**result)


@router.get(
    "/organizations/{organization_id}/subscription/invoices"
    "/{invoice_id}/payment-claim/screenshot"
)
async def invoice_payment_claim_screenshot(
    organization_id: uuid.UUID,
    invoice_id: uuid.UUID,
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    data, media_type = await billing_service.invoice_claim_screenshot(
        session,
        super_admin=super_admin,
        organization_id=organization_id,
        invoice_id=invoice_id,
    )
    return Response(
        content=data, media_type=media_type,
        headers={"X-Content-Type-Options": "nosniff"},
    )


@router.post("/billing/sweep")
async def billing_sweep(
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    """Sync stored subscription statuses with live effective status
    (grace expiry -> suspended, cancel-at-period-end -> cancelled).
    Idempotent; enforcement never waits for it."""
    result = await billing_service.sweep_lifecycle(session)
    return {
        "transitioned": result["transitioned"],
        "transitions": [
            {
                "organization_id": str(t["organization_id"]),
                "old_status": t["old_status"],
                "new_status": t["new_status"],
            }
            for t in result["transitions"]
        ],
    }
