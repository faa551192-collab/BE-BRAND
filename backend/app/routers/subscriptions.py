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
from app.db import get_session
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
    is_active: bool
    is_default: bool
    created_at: datetime
    updated_at: datetime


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
    trial_days_left: int | None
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
