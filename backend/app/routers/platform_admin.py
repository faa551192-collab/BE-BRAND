"""Super Admin command-center endpoints (Phase 22A, workstream A).

Base path /api/v1/platform/* — SUPER_ADMIN only, backend-enforced
via ``require_super_admin`` on every route (a non-SUPER_ADMIN gets a
generic 403 whether the resource exists or not). Platform RLS
sentinel is set by ``_platform_ctx`` after the super-admin check,
same pattern as routers/subscriptions.py.

Support access itself is NOT re-invented here: grant/revoke stay at
POST /auth/support/grant|revoke (app/auth.py, max 8h, audit-logged);
this router only LISTS the currently active grants (read-only view
of the same audit-log source of truth).
"""

import uuid

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict, StrictInt
from sqlalchemy.ext.asyncio import AsyncSession

from app import platform_admin as service
from app.auth import get_current_user, require_super_admin
from app.db import get_session
from app.models import User

router = APIRouter(prefix="/platform", tags=["platform"])

# Orgs read active announcements (any signed-in user — this is how a
# broadcast actually reaches the orgs; the write side stays
# SUPER_ADMIN-only above).
org_router = APIRouter(prefix="/announcements", tags=["announcements"])


async def _platform_ctx(
    session: AsyncSession = Depends(get_session),
) -> None:
    from app.rls import set_platform_context

    await set_platform_context(session)


# --- schemas ---------------------------------------------------------------

class MoneyOverviewOut(BaseModel):
    mrr_piasters: int
    # Step 5: explicit split — platform SaaS MRR vs student fees
    # collected inside orgs (teachers' money, not platform revenue).
    platform_saas_mrr_piasters: int
    student_fees_collected_piasters: int
    paid_organizations: int
    trial_organizations: int
    total_organizations: int
    trial_to_paid_conversion_rate: float | None
    # "ok" | "no_trial_ended_yet" — explains a null rate.
    trial_to_paid_conversion_status: str
    trial_ended_organizations: int
    converted_organizations: int
    churned_last_30d: int
    churn_rate_30d: float | None
    top_paying_organizations: list[dict]


class OrgHealthRow(BaseModel):
    organization_id: uuid.UUID
    name: str
    slug: str
    health_score: int
    status: str
    subscription_status: str
    students_count: int
    groups_count: int
    last_activity_at: object | None = None
    trial_ends_at: object | None = None
    created_at: object


class ChurnRow(BaseModel):
    organization_id: uuid.UUID
    name: str
    health_score: int
    reason: str
    suggested_action: str
    subscription_status: str
    last_activity_at: object | None = None
    trial_ends_at: object | None = None


class FunnelOut(BaseModel):
    # Cumulative reached counts (monotonic); furthest_stages is the
    # exclusive distribution. See platform_admin.onboarding_funnel.
    stages: dict[str, int]
    furthest_stages: dict[str, int]
    total: int
    organizations: list[dict]


class StarTeacherRow(BaseModel):
    organization_id: uuid.UUID
    organization_name: str
    teacher_name: str
    activity_score: int
    attendance_marks: int
    exams_created: int
    homework_created: int
    lessons_uploaded: int


class TicketCreateRequest(BaseModel):
    organization_id: uuid.UUID
    subject: str
    note: str | None = None


class TicketUpdateRequest(BaseModel):
    reply: str | None = None  # Phase 23A
    status: str | None = None
    note: str | None = None
    subject: str | None = None


class TicketOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    organization_id: uuid.UUID
    organization_name: str
    subject: str
    note: str | None
    message: str | None = None
    reply: str | None = None
    status: str
    created_by: uuid.UUID | None
    created_at: object
    updated_at: object


class TicketsPage(BaseModel):
    items: list[TicketOut]
    total: int
    page: int
    per_page: int


class SupportGrantOut(BaseModel):
    organization_id: uuid.UUID | None
    organization_name: str
    granted_by: uuid.UUID | None
    granted_by_name: str
    starts_at: str | None
    ends_at: str | None
    reason: str


class AbuseOut(BaseModel):
    flagged_organizations: list[dict]
    login_lockouts_24h: int


class WarnRequest(BaseModel):
    reason: str


class WarnOut(BaseModel):
    organization_id: uuid.UUID
    name: str
    warned_at: object
    reason: str


class SuspendRequest(BaseModel):
    reason: str


class AnnouncementCreateRequest(BaseModel):
    title: str
    body: str


class AnnouncementUpdateRequest(BaseModel):
    title: str | None = None
    body: str | None = None
    is_active: bool | None = None


class AnnouncementOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    body: str
    audience: str
    is_active: bool
    created_by: uuid.UUID | None
    created_at: object
    updated_at: object


class OrgPricingSetRequest(BaseModel):
    # EGP at the boundary is the FRONTEND's job (it sends piasters);
    # this schema takes integer piasters per grade, None clears the
    # override back to the platform default.
    prep1_piasters: StrictInt | None = None
    prep2_piasters: StrictInt | None = None
    prep3_piasters: StrictInt | None = None


class SystemHealthOut(BaseModel):
    database_ok: bool
    jobs: dict
    recent_errors: list[dict]
    storage: dict


class AuditLogRow(BaseModel):
    id: uuid.UUID
    organization_id: uuid.UUID | None
    organization_name: str
    actor_user_id: uuid.UUID | None
    actor_name: str | None
    actor_email: str | None
    action: str
    target_type: str | None
    target_id: uuid.UUID | None
    details: dict
    created_at: object


class AuditLogPage(BaseModel):
    items: list[AuditLogRow]
    total: int
    page: int
    per_page: int


# --- 1. money ---------------------------------------------------------------

@router.get("/money", response_model=MoneyOverviewOut)
async def money_overview(
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    return await service.money_overview(session)


# --- 2. org health / churn / funnel / star teachers -------------------------

@router.get("/org-health", response_model=list[OrgHealthRow])
async def org_health(
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    return await service.org_health(session, page=page, per_page=per_page)


@router.get("/churn", response_model=list[ChurnRow])
async def churn_prediction(
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    return await service.churn_prediction(session, page=page, per_page=per_page)


@router.get("/onboarding", response_model=FunnelOut)
async def onboarding_funnel(
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    return await service.onboarding_funnel(session)


@router.get("/star-teachers", response_model=list[StarTeacherRow])
async def star_teachers(
    limit: int = Query(20, ge=1, le=50),
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    return await service.star_teachers(session, limit=limit)


# --- 3. support ---------------------------------------------------------------

@router.get("/support/tickets", response_model=TicketsPage)
async def list_support_tickets(
    status: str | None = Query(None),
    organization_id: uuid.UUID | None = Query(None),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    items, total = await service.list_tickets(
        session, status=status, organization_id=organization_id,
        page=page, per_page=per_page,
    )
    return TicketsPage(
        items=[TicketOut(**row) for row in items],
        total=total, page=page, per_page=per_page,
    )


@router.post("/support/tickets", response_model=TicketOut, status_code=201)
async def create_support_ticket(
    payload: TicketCreateRequest,
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    return await service.create_ticket(
        session,
        super_admin=super_admin,
        organization_id=payload.organization_id,
        subject=payload.subject,
        note=payload.note,
    )


@router.patch("/support/tickets/{ticket_id}", response_model=TicketOut)
async def update_support_ticket(
    ticket_id: uuid.UUID,
    payload: TicketUpdateRequest,
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    return await service.update_ticket(
        session,
        super_admin=super_admin,
        ticket_id=ticket_id,
        status=payload.status,
        note=payload.note,
        subject=payload.subject,
        reply=payload.reply,
    )


@router.get("/support/grants", response_model=list[SupportGrantOut])
async def list_support_grants(
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    return await service.active_support_grants(session, page=page, per_page=per_page)


# --- 4. quality / control -----------------------------------------------------

@router.get("/abuse", response_model=AbuseOut)
async def abuse_flags(
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    return await service.abuse_flags(session)


@router.post("/organizations/{organization_id}/warn", response_model=WarnOut)
async def warn_organization(
    organization_id: uuid.UUID,
    payload: WarnRequest,
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    return await service.warn_org(
        session,
        super_admin=super_admin,
        organization_id=organization_id,
        reason=payload.reason,
    )


@router.post("/organizations/{organization_id}/suspend")
async def suspend_organization(
    organization_id: uuid.UUID,
    payload: SuspendRequest,
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    return await service.suspend_org(
        session,
        super_admin=super_admin,
        organization_id=organization_id,
        reason=payload.reason,
    )


@router.get("/announcements", response_model=list[AnnouncementOut])
async def list_announcements(
    include_inactive: bool = Query(True),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    return await service.list_announcements(
        session, include_inactive=include_inactive,
        page=page, per_page=per_page,
    )


@router.post("/announcements", response_model=AnnouncementOut, status_code=201)
async def create_announcement(
    payload: AnnouncementCreateRequest,
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    return await service.create_announcement(
        session,
        super_admin=super_admin,
        title=payload.title,
        body=payload.body,
    )


@router.patch("/announcements/{announcement_id}", response_model=AnnouncementOut)
async def update_announcement(
    announcement_id: uuid.UUID,
    payload: AnnouncementUpdateRequest,
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    return await service.update_announcement(
        session,
        super_admin=super_admin,
        announcement_id=announcement_id,
        title=payload.title,
        body=payload.body,
        is_active=payload.is_active,
    )


# --- 5. plans & pricing (per-org override) --------------------------------------

@router.get("/organizations/{organization_id}/pricing")
async def get_org_pricing(
    organization_id: uuid.UUID,
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    """SUPER_ADMIN reads an org's per-grade price overrides (prefills
    the command-center pricing form)."""
    from app.subscriptions import org_pricing_out

    return await org_pricing_out(session, organization_id)


@router.patch("/organizations/{organization_id}/pricing")
async def set_org_pricing(
    organization_id: uuid.UUID,
    payload: OrgPricingSetRequest,
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    prices = {
        grade: getattr(payload, f"{grade}_piasters")
        for grade in ("prep1", "prep2", "prep3")
        if f"{grade}_piasters" in payload.model_fields_set
    }
    return await service.set_org_pricing(
        session,
        super_admin=super_admin,
        organization_id=organization_id,
        prices=prices,
    )


# --- org-facing: active announcements (any signed-in user) --------------------

@org_router.get("/active", response_model=list[AnnouncementOut])
async def active_announcements(
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await service.list_announcements(
        session, include_inactive=False, page=page, per_page=per_page
    )


# --- 6. system health + full audit log ------------------------------------------

@router.get("/system-health", response_model=SystemHealthOut)
async def system_health(
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    return await service.system_health(session)


@router.get("/audit-logs", response_model=AuditLogPage)
async def platform_audit_logs(
    organization_id: uuid.UUID | None = Query(None),
    action: str | None = Query(None),
    actor_user_id: uuid.UUID | None = Query(None),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    super_admin: User = Depends(require_super_admin),
    _ctx=Depends(_platform_ctx),
    session: AsyncSession = Depends(get_session),
):
    items, total = await service.platform_audit_logs(
        session,
        organization_id=organization_id,
        action=action,
        actor_user_id=actor_user_id,
        page=page,
        per_page=per_page,
    )
    return AuditLogPage(
        items=[AuditLogRow(**row) for row in items],
        total=total, page=page, per_page=per_page,
    )
