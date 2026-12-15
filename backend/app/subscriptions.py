"""Subscription service (Phase 14) — plans, subscriptions, limits,
enforcement.

Implements the Phase 2 design fragments that point at Phase 14:
- docs/DATABASE_SCHEMA.md — organizations.subscription_status
  (trial / active / past_due / suspended) and "Subscriptions/billing
  tables (Phase 14)".
- docs/RBAC_MATRIX.md rule 5 — platform administration (organizations,
  subscriptions, platform stats) is SUPER_ADMIN scope; support access
  never bypasses billing state.
- docs/PHASE0_AUDIT.md — "PHASE 14 — Subscription & Commercial
  Readiness — plans, billing, limits".

Design decisions (see DECISION_LOG D-010, D-011):
- Plans are configurable data (SUPER_ADMIN manages them).
- Owner-approved balanced pricing (Dec 14, 2026, migration
  price000001): Silver 399 EGP/mo (250 students, 2 assistants,
  basic identity, 5 GB, 0 included WhatsApp automation messages,
  extra student 1 EGP billed not blocked), Gold 699 (800, 5, full
  identity + reports, 20 GB, 500 messages, extra 0.75 EGP),
  Platinum 1299 (unlimited students/assistants, custom domain,
  priority support, 100 GB, 2000 messages). Term = 4x monthly,
  school year = 8x (app/billing.py). Starter stays the free
  30-day trial entry plan; the org picks a priced plan for its
  renewal invoice, or a SUPER_ADMIN moves it.
- Phase 17 Step 1 (owner decision Dec 9, 18:45) replaces the
  Growth 299 / Pro 599 defaults with grade plans: Prep 1 and Prep 2
  at 130 EGP/month per student, Prep 3 at 150 EGP/month per student,
  each with a 30-day trial (1 month free for every user, then renews
  normally). The mapping lives inside the existing org-level model:
  a grade plan is a SubscriptionPlan whose `grade_level` is
  'prep1' / 'prep2' / 'prep3' and whose price is that grade's
  per-student monthly price; the Starter plan stays the single
  default trial-entry plan (free, 30-day trial) because one org
  teaches several grades and a single default cannot be one grade.
  After the trial the platform admin moves the org onto the grade
  plan matching the org's main grade (PATCH
  /platform/organizations/{id}/subscription). Grade plans carry
  NULL (unlimited) student/group/teacher/lesson limits: the
  per-student price is charged through the existing fees/payments
  flow, so a head-count cap on the grade plan would double-count
  the same students. The old Growth/Pro rows stay in the table
  (deactivated, never offered) so past subscriptions keep their
  history; orgs already on them are NOT moved automatically —
  that needs the owner's say-so per org.
- One current subscription per organization (UNIQUE organization_id).
  The `status` on the subscription row is the source of truth; the
  `subscription_status` column on organizations is a cached copy kept
  in sync on explicit changes (create / change). Trial expiry is
  computed LIVE as an effective status — no background job is needed
  to expire a trial.
- Enforcement (all in the backend; the UI only hides what the backend
  already forbids):
  - trial: full writes, NO plan limits (owner decision Dec 13:
    the free month must not block a real teacher — e.g. 3,000
    students / 60 groups — so limits are skipped while the
    effective status is 'trial'; the seeded Starter caps only
    apply once the org is on a paid/active plan).
  - active: full writes, within the plan's limits.
  - past_due (trial/paid period ended, inside BILLING_GRACE_DAYS):
    growth is frozen (no new students, groups, teachers, lessons,
    members) but the org can still operate and pay, so it can get
    current again.
  - suspended (grace also passed) / cancelled (immediate, or
    cancel_at_period_end once the period ends): no writes at all
    (403); reads still work. Renewal = pay a subscription invoice
    (app/billing.py, Paymob or manual) — periods stack.
  - Plan limits are checked on creation (students, groups, teachers,
    video lessons). NULL limit = unlimited.
- Billing provider: 'manual' by default. Stripe customer/subscription
  ids are nullable columns ready for a future test-mode wiring — this
  phase makes NO live Stripe call and stores no live secret.
"""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit import log_audit
from app.config import settings
from app.errors import ApiError
from app.models import (
    Group,
    LearningMaterial,
    NotificationDelivery,
    Organization,
    OrganizationMembership,
    Payment,
    StoredFile,
    Student,
    Subscription,
    SubscriptionPlan,
    User,
)

SUBSCRIPTION_STATUSES = {"trial", "active", "past_due", "cancelled", "suspended"}
# Grades a plan can price (Phase 17 Step 1). A grade plan's price is
# the owner's per-student monthly price for that grade, in piasters.
GRADE_LEVELS = ("prep1", "prep2", "prep3")
GRADE_PLAN_PRICES_PIASTERS = {"prep1": 13000, "prep2": 13000, "prep3": 15000}
# Trial length on every current default plan: 1 month free (Phase 17
# Step 1). The trial length an org actually gets always comes from
# its plan's trial_days column; this constant is only the value the
# seed and the plan-creation default use.
DEFAULT_TRIAL_DAYS = 30
# Statuses that block every write (reads still work).
_WRITE_BLOCKED_STATUSES = {"suspended", "cancelled"}
# Dimensions a plan can limit. NULL limit = unlimited.
_LIMIT_DIMENSIONS = (
    "students", "groups", "teachers", "video_lessons", "storage_mb",
    "assistants", "whatsapp_messages",
)
# Feature entitlements (Dec 14 approved pricing). Trial = full
# access (the free month is unlimited); legacy plans default to
# full identity + reports so existing orgs lose nothing.
ENTITLEMENT_FEATURES = ("full_identity", "reports", "custom_domain")


def period_anchor(subscription: Subscription) -> datetime | None:
    """The instant the current entitlement runs out: trial end in
    trial, paid period end otherwise (trial end as fallback for a
    past_due row that never had a paid period)."""
    if subscription.status == "trial":
        return subscription.trial_ends_at
    return (
        subscription.current_period_end or subscription.trial_ends_at
    )


def grace_ends_at(subscription: Subscription) -> datetime | None:
    """End of the past_due grace window (anchor + BILLING_GRACE_DAYS),
    or None when there is no anchor to count from."""
    anchor = period_anchor(subscription)
    if anchor is None:
        return None
    return anchor + timedelta(days=settings.billing_grace_days)


def effective_status(subscription: Subscription, now: datetime | None = None) -> str:
    """The status that actually applies right now, computed live (no
    background job needed; the sweep only syncs the stored copy).

    Lifecycle (Dec 13 money audit):
    - trial (unlimited, Dec 13) -> past_due when the trial ends ->
      suspended once the grace window (BILLING_GRACE_DAYS, default
      7) also passes. Before this fix an expired trial was past_due
      FOREVER and an expired paid period stayed 'active' forever.
    - active -> past_due at current_period_end -> suspended after
      grace. Renewal (invoice payment) stacks a new period.
    - cancel_at_period_end -> full access until the anchor, then
      cancelled (cancel wins over grace).
    - stored past_due follows the same anchor+grace -> suspended.
    - suspended / cancelled are terminal here; only a renewal
      payment or a SUPER_ADMIN change revives them.
    - No anchor (legacy row with no dates) = stored status stands;
      we never invent an expiry we cannot prove.
    """
    if now is None:
        now = datetime.now(UTC)
    status = subscription.status
    if status in ("suspended", "cancelled"):
        return status
    anchor = period_anchor(subscription)
    if getattr(subscription, "cancel_at_period_end", False):
        if anchor is None or now > anchor:
            return "cancelled"
        return status
    if anchor is None or now <= anchor:
        return status
    # Anchor passed: grace window, then suspension.
    if now <= anchor + timedelta(days=settings.billing_grace_days):
        return "past_due"
    return "suspended"


def _org_status_for(subscription_status: str) -> str:
    """Map a subscription status onto the organizations column, which
    has no 'cancelled' value — a cancelled org is blocked like a
    suspended one."""
    return "suspended" if subscription_status == "cancelled" else subscription_status


async def get_default_plan(session: AsyncSession) -> SubscriptionPlan | None:
    """The default (trial entry-point) plan, if one is configured.

    Deterministic even if data ever holds two active defaults
    (gap-audit fix — scalar_one_or_none raised MultipleResultsFound
    and 500'd org creation): the most recently created/updated
    active default wins; id breaks exact ties."""
    result = await session.execute(
        select(SubscriptionPlan)
        .where(
            SubscriptionPlan.is_default.is_(True),
            SubscriptionPlan.is_active.is_(True),
        )
        .order_by(
            SubscriptionPlan.updated_at.desc(),
            SubscriptionPlan.created_at.desc(),
            SubscriptionPlan.id.desc(),
        )
        .limit(1)
    )
    return result.scalar_one_or_none()


def grade_price_piasters(grade_level: str) -> int:
    """The owner's per-student monthly price for a grade, in
    piasters (Phase 17 Step 1): 130 EGP for Prep 1 / Prep 2,
    150 EGP for Prep 3. Raises 422 for any other grade."""
    try:
        return GRADE_PLAN_PRICES_PIASTERS[grade_level]
    except KeyError:
        raise ApiError(
            422,
            "validation_error",
            f"grade_level must be one of {sorted(GRADE_LEVELS)}.",
        )


async def get_plan_for_grade(
    session: AsyncSession, grade_level: str
) -> SubscriptionPlan | None:
    """The active grade plan for a grade ('prep1' / 'prep2' /
    'prep3'), or None when no active plan prices that grade. This
    is the mapping the platform admin uses to move an org onto its
    grade's plan after the trial.

    Deterministic even with two active plans for one grade
    (gap-audit fix — scalar_one_or_none raised
    MultipleResultsFound): the most recently created/updated active
    plan wins, so repricing by creating a new plan takes effect
    immediately; id breaks exact ties."""
    grade_price_piasters(grade_level)  # 422 on an unknown grade
    result = await session.execute(
        select(SubscriptionPlan)
        .where(
            SubscriptionPlan.grade_level == grade_level,
            SubscriptionPlan.is_active.is_(True),
        )
        .order_by(
            SubscriptionPlan.updated_at.desc(),
            SubscriptionPlan.created_at.desc(),
            SubscriptionPlan.id.desc(),
        )
        .limit(1)
    )
    return result.scalar_one_or_none()


# --- per-organization prices (Phase 17 Step 1b) ---------------------------

# Column on Organization holding that grade's override price.
_ORG_PRICE_COLUMNS = {
    "prep1": "price_prep1_piasters",
    "prep2": "price_prep2_piasters",
    "prep3": "price_prep3_piasters",
}


async def org_grade_price_piasters(
    session: AsyncSession, organization_id: uuid.UUID, grade_level: str
) -> tuple[int, str]:
    """The per-student monthly price ONE organization charges for a
    grade, in piasters, with its source (Phase 17 Step 1b — owner
    decision Dec 9, 22:03: pricing is per-teacher configurable, not
    a fixed global price).

    Resolution order — first match wins:
    1. ``org_override`` — the org's own price for that grade
       (``organizations.price_prepN_piasters``), set by its
       OWNER/ADMIN. This is the org's business decision.
    2. ``platform_default`` — the active grade plan's price for
       that grade (the Step 1 seed: 130 EGP Prep 1/2, 150 EGP
       Prep 3). The plan row is the default price list, so a
       platform admin repricing the grade plan moves the default
       for every org without an override.
    3. The ``GRADE_PLAN_PRICES_PIASTERS`` constant — last resort
       only, when no active grade plan prices the grade (e.g. the
       plan was deactivated). Same values as the seed, so the
       answer never changes, only its source does.

    Raises 422 for an unknown grade and 404 for a missing org."""
    if grade_level not in GRADE_LEVELS:
        raise ApiError(
            422,
            "validation_error",
            f"grade_level must be one of {sorted(GRADE_LEVELS)}.",
        )
    org = await session.get(Organization, organization_id)
    if org is None:
        raise ApiError(404, "not_found", "Organization not found.")
    override = getattr(org, _ORG_PRICE_COLUMNS[grade_level])
    if override is not None:
        return int(override), "org_override"
    plan = await get_plan_for_grade(session, grade_level)
    if plan is not None:
        return int(plan.price_monthly_piasters), "platform_default"
    return grade_price_piasters(grade_level), "platform_default"


async def org_pricing_out(
    session: AsyncSession, organization_id: uuid.UUID
) -> dict:
    """The org's per-grade price configuration for the settings UI:
    each grade's override (None = use the platform default) plus
    the effective price and its source, resolved by
    ``org_grade_price_piasters``. Used by GET
    /organizations/{id}/pricing."""
    org = await session.get(Organization, organization_id)
    if org is None:
        raise ApiError(404, "not_found", "Organization not found.")
    prices: dict[str, dict] = {}
    for grade in GRADE_LEVELS:
        effective, source = await org_grade_price_piasters(
            session, organization_id, grade
        )
        prices[grade] = {
            "override_piasters": getattr(
                org, _ORG_PRICE_COLUMNS[grade]
            ),
            "effective_piasters": effective,
            "source": source,
        }
    return {"organization_id": organization_id, "prices": prices}


async def get_subscription(
    session: AsyncSession, organization_id: uuid.UUID
) -> Subscription | None:
    result = await session.execute(
        select(Subscription).where(
            Subscription.organization_id == organization_id
        )
    )
    return result.scalar_one_or_none()


async def get_or_create_subscription(
    session: AsyncSession, organization_id: uuid.UUID, *, commit: bool = False
) -> Subscription:
    """Return the org's subscription, creating a trial one on the
    default plan when the org has none (every org created before
    Phase 14, and every org created through a path that did not go
    through create_organization). Flushes only; the caller commits —
    except read endpoints, which pass commit=True so the lazy row
    persists."""
    sub = await get_subscription(session, organization_id)
    if sub is not None:
        return sub
    plan = await get_default_plan(session)
    if plan is None:
        raise ApiError(
            500,
            "subscription_not_configured",
            "No default subscription plan is configured.",
        )
    now = datetime.now(UTC)
    trial_end = now + timedelta(days=plan.trial_days)
    sub = Subscription(
        organization_id=organization_id,
        plan_id=plan.id,
        status="trial",
        provider="manual",
        trial_ends_at=trial_end,
        current_period_start=now,
        current_period_end=trial_end,
    )
    session.add(sub)
    try:
        async with session.begin_nested():
            await session.flush()
    except Exception:
        # Unique organization_id: a concurrent/lazy creation (or a row
        # hidden by a stale RLS context) already created it. Recover
        # the existing row instead of surfacing generic record-exists.
        session.expunge(sub)
        existing = await get_subscription(session, organization_id)
        if existing is None:
            raise
        return existing
    org = await session.get(Organization, organization_id)
    if org is not None:
        org.subscription_status = "trial"
    if commit:
        await session.commit()
        await session.refresh(sub)
    return sub


async def create_trial_subscription(
    session: AsyncSession, organization: Organization
) -> Subscription:
    """Create the trial subscription for a freshly created org (called
    from organizations.create_organization, inside its transaction)."""
    plan = await get_default_plan(session)
    if plan is None:
        raise ApiError(
            500,
            "subscription_not_configured",
            "No default subscription plan is configured.",
        )
    now = datetime.now(UTC)
    trial_end = now + timedelta(days=plan.trial_days)
    sub = Subscription(
        organization_id=organization.id,
        plan_id=plan.id,
        status="trial",
        provider="manual",
        trial_ends_at=trial_end,
        current_period_start=now,
        current_period_end=trial_end,
    )
    session.add(sub)
    await session.flush()
    organization.subscription_status = "trial"
    return sub


# --- usage + limits ---------------------------------------------------------

async def _count_dimension(
    session: AsyncSession, organization_id: uuid.UUID, dimension: str
) -> int:
    if dimension == "students":
        result = await session.execute(
            select(func.count())
            .select_from(Student)
            .where(
                Student.organization_id == organization_id,
                Student.deleted_at.is_(None),
            )
        )
    elif dimension == "groups":
        result = await session.execute(
            select(func.count())
            .select_from(Group)
            .where(
                Group.organization_id == organization_id,
                Group.deleted_at.is_(None),
            )
        )
    elif dimension == "teachers":
        result = await session.execute(
            select(func.count())
            .select_from(OrganizationMembership)
            .where(
                OrganizationMembership.organization_id == organization_id,
                OrganizationMembership.role == "TEACHER",
            )
        )
    elif dimension == "storage_mb":
        result = await session.execute(
            select(func.coalesce(func.sum(StoredFile.size_bytes), 0)).where(
                StoredFile.organization_id == organization_id
            )
        )
        total = result.scalar_one()
        return -(-total // (1024 * 1024))  # ceil to MB
    elif dimension == "assistants":
        result = await session.execute(
            select(func.count())
            .select_from(OrganizationMembership)
            .where(
                OrganizationMembership.organization_id == organization_id,
                OrganizationMembership.role == "ASSISTANT",
            )
        )
    elif dimension == "whatsapp_messages":
        # Automated WhatsApp sends in the CURRENT period (the
        # balance the send gate in app/jobs.py checks). Manual
        # wa.me never lands here and is never counted.
        sub = await get_subscription(session, organization_id)
        since = None
        if sub is not None:
            since = sub.current_period_start or sub.trial_ends_at
        stmt = (
            select(func.count())
            .select_from(NotificationDelivery)
            .where(
                NotificationDelivery.organization_id == organization_id,
                NotificationDelivery.channel == "whatsapp",
                NotificationDelivery.status.in_(("sent", "delivered")),
            )
        )
        if since is not None:
            stmt = stmt.where(
                NotificationDelivery.created_at >= since
            )
        result = await session.execute(stmt)
    elif dimension == "video_lessons":
        result = await session.execute(
            select(func.count())
            .select_from(LearningMaterial)
            .where(LearningMaterial.organization_id == organization_id)
        )
    else:
        raise ValueError(f"Unknown limit dimension: {dimension}")
    return result.scalar_one()


async def plan_usage(
    session: AsyncSession, organization_id: uuid.UUID
) -> dict:
    """Usage per limit dimension: {dimension: {"used": n, "limit": n|None}}.
    The plan is resolved from the org's (possibly lazily created)
    subscription."""
    sub = await get_or_create_subscription(session, organization_id)
    plan = await session.get(SubscriptionPlan, sub.plan_id)
    # Dec 13: during the free trial there is no effective limit
    # (see check_limit), so usage reports limit=None — the UI must
    # not show "50 students max" to a teacher still in trial.
    in_trial = effective_status(sub) == "trial"
    usage = {}
    for dimension in _LIMIT_DIMENSIONS:
        used = await _count_dimension(session, organization_id, dimension)
        if dimension == "whatsapp_messages":
            limit = getattr(
                plan, "included_whatsapp_messages", None
            )
        else:
            limit = getattr(plan, f"max_{dimension}", None)
        usage[dimension] = {
            "used": used,
            "limit": None if in_trial else limit,
        }
    return usage


async def check_limit(
    session: AsyncSession,
    organization_id: uuid.UUID,
    dimension: str,
    additional: int = 1,
) -> None:
    """Raise 422 plan_limit_reached when creating `additional` more
    items in `dimension` would exceed the plan's limit. NULL = unlimited.
    `additional` defaults to 1 — the one item being created; a bulk
    import passes the whole file's row count.

    Dec 13 (owner decision, 3,000-student simulation): while the
    effective status is 'trial' limits do NOT block — the free
    month is unlimited so a real teacher can load their whole
    centre before paying. Paid/active plans still enforce, and an
    expired trial is effectively past_due (growth frozen by
    require_growth_allowed), so this cannot be used to grow for
    free forever."""
    sub = await get_or_create_subscription(session, organization_id)
    if effective_status(sub) == "trial":
        return
    plan = await session.get(SubscriptionPlan, sub.plan_id)
    limit = getattr(plan, f"max_{dimension}", None)
    if limit is None:
        return
    if (
        dimension == "students"
        and getattr(plan, "extra_student_price_piasters", None)
        is not None
    ):
        # Approved pricing: students above the included count are
        # BILLED per extra student on the renewal invoice
        # (app/billing.py), never a hard stop mid-term.
        return
    used = await _count_dimension(session, organization_id, dimension)
    if used + additional > limit:
        raise ApiError(
            422,
            "plan_limit_reached",
            f"The {plan.name} plan allows at most {limit} {dimension} "
            f"({used} already used). Upgrade the plan to add more.",
            details={"dimension": dimension, "limit": limit, "used": used},
        )



async def check_storage_limit(
    session: AsyncSession,
    organization_id: uuid.UUID,
    additional_bytes: int,
    replacing_bytes: int = 0,
) -> None:
    """Plan storage budget gate for uploads (Dec 13 cost control).

    Byte-accurate version of check_limit for the storage_mb
    dimension: replacing an existing file only counts the delta.
    Trial is unlimited; NULL plan limit is unlimited."""
    sub = await get_or_create_subscription(session, organization_id)
    if effective_status(sub) == "trial":
        return
    plan = await session.get(SubscriptionPlan, sub.plan_id)
    if plan is None or plan.max_storage_mb is None:
        return
    used = (
        await session.execute(
            select(func.coalesce(func.sum(StoredFile.size_bytes), 0)).where(
                StoredFile.organization_id == organization_id
            )
        )
    ).scalar_one()
    projected = used - replacing_bytes + additional_bytes
    limit_bytes = plan.max_storage_mb * 1024 * 1024
    if projected > limit_bytes:
        raise ApiError(
            422,
            "plan_limit_reached",
            f"The {plan.name} plan allows at most "
            f"{plan.max_storage_mb} MB of stored files "
            f"({used // (1024 * 1024)} MB already used). "
            "Delete old files or upgrade the plan.",
            details={
                "dimension": "storage_mb",
                "limit": plan.max_storage_mb,
                "used": -(-used // (1024 * 1024)),
            },
        )


# --- feature entitlements (Dec 14 approved pricing) -------------------------

def plan_entitlements(plan: SubscriptionPlan) -> dict:
    """The entitlement set one plan grants (display + gates)."""
    return {
        "identity_level": getattr(plan, "identity_level", "full"),
        "reports_enabled": bool(
            getattr(plan, "reports_enabled", True)
        ),
        "custom_domain_enabled": bool(
            getattr(plan, "custom_domain_enabled", False)
        ),
        "priority_support": bool(
            getattr(plan, "priority_support", False)
        ),
        "max_assistants": getattr(plan, "max_assistants", None),
        "included_whatsapp_messages": getattr(
            plan, "included_whatsapp_messages", None
        ),
        "extra_student_price_piasters": getattr(
            plan, "extra_student_price_piasters", None
        ),
    }


async def require_entitlement(
    session: AsyncSession, organization_id: uuid.UUID, feature: str
) -> None:
    """403 plan_entitlement_required when the org's plan does not
    include `feature` ('full_identity' / 'reports' /
    'custom_domain'). Trial is full access; a suspended org is
    already write-blocked by require_writes_allowed where that
    applies — reads of reports still check the plan here."""
    if feature not in ENTITLEMENT_FEATURES:
        raise ValueError(f"Unknown entitlement feature: {feature}")
    # RLS: some callers (reports) reach here before any membership
    # check set the org context; without it the subscription row
    # is invisible and lazy-create would violate the policy.
    # Setting the claimed org only narrows visibility — the
    # caller's own membership/role checks still run after.
    from app.rls import set_org_context

    await set_org_context(session, organization_id)
    sub = await get_or_create_subscription(session, organization_id)
    if effective_status(sub) == "trial":
        return
    plan = await session.get(SubscriptionPlan, sub.plan_id)
    ent = plan_entitlements(plan)
    allowed = {
        "full_identity": ent["identity_level"] == "full",
        "reports": ent["reports_enabled"],
        "custom_domain": ent["custom_domain_enabled"],
    }[feature]
    if not allowed:
        raise ApiError(
            403,
            "plan_entitlement_required",
            f"The {plan.name} plan does not include this feature. "
            "Upgrade the plan to use it.",
            details={"feature": feature, "plan_slug": plan.slug},
        )


async def whatsapp_message_balance(
    session: AsyncSession, organization_id: uuid.UUID
) -> dict:
    """Automated-WhatsApp balance for the send gate: included
    messages on the plan + any add-on pack allowance (env
    WHATSAPP_ADDON_INCLUDED_MESSAGES, owner-configured; 0 = the
    add-on grants activation only), minus sends this period.
    ``limit`` None = unlimited (legacy plans / trial)."""
    from app.rls import set_org_context

    await set_org_context(session, organization_id)
    sub = await get_or_create_subscription(session, organization_id)
    plan = await session.get(SubscriptionPlan, sub.plan_id)
    included = getattr(plan, "included_whatsapp_messages", None)
    used = await _count_dimension(
        session, organization_id, "whatsapp_messages"
    )
    if included is None or effective_status(sub) == "trial":
        return {"used": used, "limit": None, "remaining": None}
    pack = int(
        getattr(settings, "whatsapp_addon_included_messages", 0) or 0
    )
    limit = included + pack
    return {
        "used": used,
        "limit": limit,
        "remaining": max(0, limit - used),
    }


async def priced_plan_catalogue(session: AsyncSession) -> list[dict]:
    """Active org-wide priced plans with cycle prices, for the
    org's own subscription page (owner/admin). Grade plans price
    per student and are never offered here."""
    from app.billing import BILLING_CYCLES

    plans = (
        await session.execute(
            select(SubscriptionPlan)
            .where(
                SubscriptionPlan.is_active.is_(True),
                SubscriptionPlan.grade_level.is_(None),
                SubscriptionPlan.price_monthly_piasters > 0,
            )
            .order_by(SubscriptionPlan.price_monthly_piasters)
        )
    ).scalars().all()
    out = []
    for plan in plans:
        row = plan_out(plan)
        row["cycles"] = {
            cycle: {
                "amount_piasters": (
                    plan.price_monthly_piasters * spec["multiplier"]
                ),
                "period_days": spec["period_days"],
                "multiplier": spec["multiplier"],
            }
            for cycle, spec in BILLING_CYCLES.items()
        }
        out.append(row)
    return out


# --- enforcement gates ------------------------------------------------------

async def require_writes_allowed(
    session: AsyncSession, organization_id: uuid.UUID
) -> None:
    """Raise 403 when the org's subscription blocks every write
    (suspended / cancelled). Reads are never blocked by this gate."""
    sub = await get_or_create_subscription(session, organization_id)
    if effective_status(sub) in _WRITE_BLOCKED_STATUSES:
        raise ApiError(
            403,
            "subscription_suspended",
            "This organization's subscription is suspended. Contact the "
            "platform administrator to restore access.",
        )


async def require_growth_allowed(
    session: AsyncSession, organization_id: uuid.UUID
) -> None:
    """Growth gate for creating students, groups, teachers, lessons and
    members: suspended/cancelled is a 403 (via require_writes_allowed);
    past_due freezes growth with a 422 but still lets the org operate
    and pay, so it can get current again."""
    await require_writes_allowed(session, organization_id)
    sub = await get_or_create_subscription(session, organization_id)
    if effective_status(sub) == "past_due":
        raise ApiError(
            422,
            "subscription_past_due",
            "The subscription is past due. New students, groups, "
            "teachers and lessons are frozen until the subscription "
            "is renewed.",
        )


# --- plans (SUPER_ADMIN) ----------------------------------------------------

async def list_plans(
    session: AsyncSession, *, include_inactive: bool = True
) -> list[SubscriptionPlan]:
    stmt = select(SubscriptionPlan).order_by(
        SubscriptionPlan.price_monthly_piasters,
        SubscriptionPlan.created_at,
    )
    if not include_inactive:
        stmt = stmt.where(SubscriptionPlan.is_active.is_(True))
    result = await session.execute(stmt)
    return list(result.scalars().all())


async def create_plan(
    session: AsyncSession,
    *,
    super_admin: User,
    name: str,
    slug: str,
    description: str | None,
    price_monthly_piasters: int,
    currency: str,
    trial_days: int,
    max_students: int | None,
    max_groups: int | None,
    max_teachers: int | None,
    max_video_lessons: int | None,
    max_storage_mb: int | None = None,
    is_default: bool = False,
    grade_level: str | None = None,
    max_assistants: int | None = None,
    identity_level: str = "full",
    reports_enabled: bool = True,
    custom_domain_enabled: bool = False,
    priority_support: bool = False,
    included_whatsapp_messages: int | None = None,
    extra_student_price_piasters: int | None = None,
) -> SubscriptionPlan:
    if not super_admin.is_super_admin:
        raise ApiError(
            403, "forbidden", "Only a platform admin can manage plans."
        )
    if grade_level is not None and grade_level not in GRADE_LEVELS:
        raise ApiError(
            422,
            "validation_error",
            f"grade_level must be one of {sorted(GRADE_LEVELS)}.",
        )
    slug = slug.strip().lower()
    if not slug:
        raise ApiError(422, "validation_error", "Slug must not be empty.")
    existing = (
        await session.execute(
            select(SubscriptionPlan.id).where(
                SubscriptionPlan.slug == slug
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        raise ApiError(
            409, "conflict", "A plan with this slug already exists."
        )
    # Security gate C: sanity ceilings (int32 overflow would 500;
    # trial_days huge overflows timedelta at subscription start).
    if not (0 <= price_monthly_piasters <= 100_000_000) or not (
        0 <= trial_days <= 3650
    ):
        raise ApiError(
            422,
            "validation_error",
            "Price/trial days out of range.",
        )
    _cur = (currency or "").strip().upper()
    if len(_cur) != 3 or not _cur.isalpha():
        raise ApiError(
            422, "validation_error",
            "currency must be a 3-letter code (e.g. EGP).",
        )
    for label, value in [
        ("max_students", max_students),
        ("max_groups", max_groups),
        ("max_teachers", max_teachers),
        ("max_video_lessons", max_video_lessons),
        ("max_storage_mb", max_storage_mb),
        ("max_assistants", max_assistants),
        ("included_whatsapp_messages", included_whatsapp_messages),
        ("extra_student_price_piasters",
         extra_student_price_piasters),
    ]:
        if value is not None and not (0 <= value <= 1_000_000):
            raise ApiError(
                422, "validation_error", f"{label} out of range."
            )
    if identity_level not in ("basic", "full"):
        raise ApiError(
            422, "validation_error",
            "identity_level must be 'basic' or 'full'.",
        )
    if is_default:
        # Clear the old default (single default plan).
        old_defaults = (
            await session.execute(
                select(SubscriptionPlan).where(
                    SubscriptionPlan.is_default.is_(True)
                )
            )
        ).scalars().all()
        for old in old_defaults:
            old.is_default = False
    plan = SubscriptionPlan(
        name=name.strip(),
        slug=slug,
        description=description.strip() if description else None,
        grade_level=grade_level,
        price_monthly_piasters=price_monthly_piasters,
        currency=currency.strip().upper() or "EGP",
        trial_days=trial_days,
        max_students=max_students,
        max_groups=max_groups,
        max_teachers=max_teachers,
        max_video_lessons=max_video_lessons,
        max_storage_mb=max_storage_mb,
        max_assistants=max_assistants,
        identity_level=identity_level,
        reports_enabled=reports_enabled,
        custom_domain_enabled=custom_domain_enabled,
        priority_support=priority_support,
        included_whatsapp_messages=included_whatsapp_messages,
        extra_student_price_piasters=extra_student_price_piasters,
        is_default=is_default,
    )
    session.add(plan)
    await session.flush()
    await log_audit(
        session,
        action="plan.created",
        actor_user_id=super_admin.id,
        organization_id=None,
        target_type="subscription_plan",
        target_id=plan.id,
        details={"slug": slug, "name": plan.name},
    )
    await session.commit()
    await session.refresh(plan)
    return plan


async def update_plan(
    session: AsyncSession,
    *,
    super_admin: User,
    plan_id: uuid.UUID,
    name: str | None = None,
    description: str | None = None,
    price_monthly_piasters: int | None = None,
    currency: str | None = None,
    trial_days: int | None = None,
    max_students: int | None = None,
    max_groups: int | None = None,
    max_teachers: int | None = None,
    max_video_lessons: int | None = None,
    max_storage_mb: int | None = None,
    is_active: bool | None = None,
    is_default: bool | None = None,
    grade_level: str | None = None,
    max_assistants: int | None = None,
    identity_level: str | None = None,
    reports_enabled: bool | None = None,
    custom_domain_enabled: bool | None = None,
    priority_support: bool | None = None,
    included_whatsapp_messages: int | None = None,
    extra_student_price_piasters: int | None = None,
) -> SubscriptionPlan:
    if not super_admin.is_super_admin:
        raise ApiError(
            403, "forbidden", "Only a platform admin can manage plans."
        )
    plan = await session.get(SubscriptionPlan, plan_id)
    if plan is None:
        raise ApiError(404, "not_found", "Plan not found.")
    # Step 5: audit the money-relevant change (old → new), not just
    # the slug, so a price edit is traceable in the audit log.
    old_price_piasters = plan.price_monthly_piasters
    old_trial_days = plan.trial_days
    if is_active is False:
        in_use = (
            await session.execute(
                select(func.count())
                .select_from(Subscription)
                .where(Subscription.plan_id == plan.id)
            )
        ).scalar_one()
        if in_use > 0:
            raise ApiError(
                409,
                "conflict",
                "Cannot deactivate a plan that organizations are "
                "subscribed to. Move them to another plan first.",
            )
    if is_default is True:
        old_defaults = (
            await session.execute(
                select(SubscriptionPlan).where(
                    SubscriptionPlan.is_default.is_(True),
                    SubscriptionPlan.id != plan.id,
                )
            )
        ).scalars().all()
        for old in old_defaults:
            old.is_default = False
        plan.is_default = True
    elif is_default is False and plan.is_default:
        raise ApiError(
            409,
            "conflict",
            "There must always be one default plan. Set another plan "
            "as default first.",
        )
    if name is not None:
        if not name.strip():
            raise ApiError(422, "validation_error", "Name must not be empty.")
        plan.name = name.strip()
    if description is not None:
        plan.description = description.strip() or None
    if price_monthly_piasters is not None:
        if not (0 <= price_monthly_piasters <= 100_000_000):
            raise ApiError(
                422, "validation_error", "Price out of range."
            )
        plan.price_monthly_piasters = price_monthly_piasters
    if currency is not None:
        _cur = currency.strip().upper()
        if len(_cur) != 3 or not _cur.isalpha():
            raise ApiError(
                422, "validation_error",
                "currency must be a 3-letter code (e.g. EGP).",
            )
        plan.currency = _cur
    if trial_days is not None:
        if not (0 <= trial_days <= 3650):
            raise ApiError(
                422, "validation_error", "Trial days out of range."
            )
        plan.trial_days = trial_days
    for field, value in [
        ("max_students", max_students),
        ("max_groups", max_groups),
        ("max_teachers", max_teachers),
        ("max_video_lessons", max_video_lessons),
        ("max_storage_mb", max_storage_mb),
        ("max_assistants", max_assistants),
        ("included_whatsapp_messages", included_whatsapp_messages),
        ("extra_student_price_piasters",
         extra_student_price_piasters),
    ]:
        if value is not None:
            if not (0 <= value <= 1_000_000):
                raise ApiError(
                    422,
                    "validation_error",
                    f"{field} out of range.",
                )
            setattr(plan, field, value)
    if is_active is not None:
        plan.is_active = is_active
    if grade_level is not None:
        if grade_level not in GRADE_LEVELS:
            raise ApiError(
                422,
                "validation_error",
                f"grade_level must be one of {sorted(GRADE_LEVELS)}.",
            )
        plan.grade_level = grade_level
    if identity_level is not None:
        if identity_level not in ("basic", "full"):
            raise ApiError(
                422, "validation_error",
                "identity_level must be 'basic' or 'full'.",
            )
        plan.identity_level = identity_level
    for field, value in [
        ("reports_enabled", reports_enabled),
        ("custom_domain_enabled", custom_domain_enabled),
        ("priority_support", priority_support),
    ]:
        if value is not None:
            setattr(plan, field, value)
    await log_audit(
        session,
        action="plan.updated",
        actor_user_id=super_admin.id,
        organization_id=None,
        target_type="subscription_plan",
        target_id=plan.id,
        details={
            "slug": plan.slug,
            "old_price_monthly_piasters": old_price_piasters,
            "new_price_monthly_piasters": plan.price_monthly_piasters,
            "old_trial_days": old_trial_days,
            "new_trial_days": plan.trial_days,
        },
    )
    await session.commit()
    await session.refresh(plan)
    return plan


# --- subscriptions (SUPER_ADMIN + org self-service) --------------------------

def subscription_out(
    subscription: Subscription,
    plan: SubscriptionPlan,
    usage: dict,
    now: datetime | None = None,
) -> dict:
    """Serialize a subscription with its plan, effective status and
    usage. trial_days_left is None unless the (effective) status is
    trial."""
    if now is None:
        now = datetime.now(UTC)
    eff = effective_status(subscription, now)
    trial_days_left = None
    if eff == "trial" and subscription.trial_ends_at is not None:
        delta = subscription.trial_ends_at - now
        trial_days_left = int(max(0, -(-delta.total_seconds() // 86400)))
    return {
        "id": subscription.id,
        "organization_id": subscription.organization_id,
        "plan_id": subscription.plan_id,
        "plan_name": plan.name,
        "plan_slug": plan.slug,
        "plan_grade_level": plan.grade_level,
        "status": subscription.status,
        "effective_status": eff,
        "provider": subscription.provider,
        "trial_ends_at": subscription.trial_ends_at,
        "current_period_start": subscription.current_period_start,
        "current_period_end": subscription.current_period_end,
        "cancelled_at": subscription.cancelled_at,
        "cancel_at_period_end": bool(
            getattr(subscription, "cancel_at_period_end", False)
        ),
        "grace_ends_at": (
            grace_ends_at(subscription)
            if eff == "past_due"
            else None
        ),
        "trial_days_left": trial_days_left,
        "entitlements": plan_entitlements(plan),
        "usage": usage,
        "created_at": subscription.created_at,
        "updated_at": subscription.updated_at,
    }


def plan_out(plan: SubscriptionPlan) -> dict:
    return {
        "id": plan.id,
        "name": plan.name,
        "slug": plan.slug,
        "description": plan.description,
        "grade_level": plan.grade_level,
        "price_monthly_piasters": plan.price_monthly_piasters,
        "currency": plan.currency,
        "trial_days": plan.trial_days,
        "max_students": plan.max_students,
        "max_groups": plan.max_groups,
        "max_teachers": plan.max_teachers,
        "max_video_lessons": plan.max_video_lessons,
        "max_storage_mb": plan.max_storage_mb,
        **plan_entitlements(plan),
        "is_active": plan.is_active,
        "is_default": plan.is_default,
        "created_at": plan.created_at,
        "updated_at": plan.updated_at,
    }


async def org_subscription_detail(
    session: AsyncSession, organization_id: uuid.UUID
) -> dict:
    """Full subscription view for one org (used by the org's own
    subscription page and by the platform admin). Lazily creates the
    trial subscription for pre-Phase-14 orgs."""
    sub = await get_or_create_subscription(
        session, organization_id, commit=True
    )
    plan = await session.get(SubscriptionPlan, sub.plan_id)
    usage = await plan_usage(session, organization_id)
    return subscription_out(sub, plan, usage)


async def change_subscription(
    session: AsyncSession,
    *,
    super_admin: User,
    organization_id: uuid.UUID,
    plan_id: uuid.UUID | None = None,
    status: str | None = None,
    provider: str | None = None,
    provider_customer_id: str | None = None,
    provider_subscription_id: str | None = None,
) -> dict:
    """SUPER_ADMIN changes an org's plan and/or subscription status.
    Syncs organizations.subscription_status and writes an audit event.
    Activating sets a fresh 30-day period; cancelling stamps
    cancelled_at (cleared when the status leaves 'cancelled')."""
    if not super_admin.is_super_admin:
        raise ApiError(
            403,
            "forbidden",
            "Only a platform admin can manage subscriptions.",
        )
    # Phase 15 (RLS): a platform operation runs under the sentinel.
    from app.rls import set_platform_context

    await set_platform_context(session)
    org = await session.get(Organization, organization_id)
    if org is None:
        raise ApiError(404, "not_found", "Organization not found.")
    sub = await get_or_create_subscription(session, organization_id)
    old_status = sub.status
    old_plan_id = sub.plan_id
    if plan_id is not None:
        plan = await session.get(SubscriptionPlan, plan_id)
        if plan is None:
            raise ApiError(404, "not_found", "Plan not found.")
        if not plan.is_active:
            raise ApiError(
                422,
                "validation_error",
                "Cannot assign an inactive plan.",
            )
        sub.plan_id = plan.id
    if status is not None:
        if status not in SUBSCRIPTION_STATUSES:
            raise ApiError(
                422,
                "validation_error",
                f"Status must be one of {sorted(SUBSCRIPTION_STATUSES)}.",
            )
        sub.status = status
        now = datetime.now(UTC)
        if status == "cancelled":
            sub.cancelled_at = now
            sub.cancel_at_period_end = False
        elif old_status == "cancelled":
            sub.cancelled_at = None
        if status == "trial":
            plan_row = await session.get(SubscriptionPlan, sub.plan_id)
            trial_days = plan_row.trial_days if plan_row else 30
            sub.trial_ends_at = now + timedelta(days=max(1, trial_days))
            sub.current_period_start = now
            sub.current_period_end = sub.trial_ends_at
            sub.cancel_at_period_end = False
            sub.cancelled_at = None
        if status == "active":
            sub.current_period_start = now
            sub.current_period_end = now + timedelta(
                days=settings.billing_period_days
            )
            sub.trial_ends_at = None
            sub.cancel_at_period_end = False
            sub.cancelled_at = None
    if provider is not None:
        if provider not in ("manual", "stripe", "paymob"):
            raise ApiError(
                422,
                "validation_error",
                "Provider must be 'manual', 'stripe' or 'paymob'.",
            )
        sub.provider = provider
    if provider_customer_id is not None:
        sub.provider_customer_id = provider_customer_id or None
    if provider_subscription_id is not None:
        sub.provider_subscription_id = provider_subscription_id or None
    org.subscription_status = _org_status_for(
        effective_status(sub, datetime.now(UTC))
    )
    await log_audit(
        session,
        action="subscription.changed",
        actor_user_id=super_admin.id,
        organization_id=organization_id,
        target_type="subscription",
        target_id=sub.id,
        details={
            "old_status": old_status,
            "new_status": sub.status,
            "old_plan_id": str(old_plan_id),
            "new_plan_id": str(sub.plan_id),
            "provider": sub.provider,
        },
    )
    await session.commit()
    await session.refresh(sub)
    plan = await session.get(SubscriptionPlan, sub.plan_id)
    usage = await plan_usage(session, organization_id)
    return subscription_out(sub, plan, usage)


async def list_org_subscriptions(
    session: AsyncSession,
    *,
    status: str | None = None,
    q: str | None = None,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[dict], int]:
    """SUPER_ADMIN platform view: every organization with its
    subscription (effective status), plan and student count. Filter by
    effective status and/or name/slug search."""
    # Phase 15 (RLS): a platform-wide read runs under the sentinel.
    from app.rls import set_platform_context

    await set_platform_context(session)
    stmt = select(Organization).order_by(Organization.created_at.desc())
    if q:
        # LIKE wildcards in q are literal text, not pattern syntax.
        needle = "%" + (
            q.strip()
            .replace("\\", "\\\\")
            .replace("%", "\\%")
            .replace("_", "\\_")
        ) + "%"
        stmt = stmt.where(
            Organization.name.ilike(needle, escape="\\")
            | Organization.slug.ilike(needle, escape="\\")
        )
    total = (
        await session.execute(
            select(func.count()).select_from(stmt.subquery())
        )
    ).scalar_one()
    orgs = (
        await session.execute(stmt.offset((page - 1) * per_page).limit(per_page))
    ).scalars().all()
    now = datetime.now(UTC)
    rows = []
    for org in orgs:
        sub = await get_or_create_subscription(session, org.id)
        plan = await session.get(SubscriptionPlan, sub.plan_id)
        eff = effective_status(sub, now)
        if status is not None and eff != status:
            continue
        students = await _count_dimension(session, org.id, "students")
        rows.append(
            {
                "organization_id": org.id,
                "name": org.name,
                "slug": org.slug,
                "subscription_status": eff,
                "stored_status": sub.status,
                "plan_name": plan.name,
                "plan_slug": plan.slug,
                "trial_ends_at": sub.trial_ends_at,
                "students_count": students,
                "landing_public": org.landing_public,
                "created_at": org.created_at,
            }
        )
    # The status filter above is applied after pagination (effective
    # status is computed live); re-count the filtered total the same way.
    if status is not None:
        all_orgs = (await session.execute(select(Organization))).scalars().all()
        filtered_total = 0
        for org in all_orgs:
            sub = await get_or_create_subscription(session, org.id)
            if effective_status(sub, now) != status:
                continue
            if q and q.strip().lower() not in org.name.lower() and q.strip().lower() not in org.slug.lower():
                continue
            filtered_total += 1
        total = filtered_total
    await session.commit()
    return rows, total


async def platform_stats(session: AsyncSession) -> dict:
    """Aggregate platform numbers for the SUPER_ADMIN dashboard.
    Money is the platform-wide sum of received (positive) payments in
    piasters — an aggregate total, never a single organization's
    breakdown. Step 5 clarity: those payments are STUDENT FEES
    collected inside orgs (teachers' money), not platform SaaS
    revenue — exposed explicitly as ``student_fees_collected
    _piasters``; ``total_payments_received_piasters`` stays as the
    legacy alias with the identical value. Platform SaaS MRR lives
    in platform_admin.money_overview."""
    # Phase 15 (RLS): a platform-wide read runs under the sentinel.
    from app.rls import set_platform_context

    await set_platform_context(session)
    orgs = (await session.execute(select(Organization))).scalars().all()
    now = datetime.now(UTC)
    by_status: dict[str, int] = {}
    for org in orgs:
        sub = await get_or_create_subscription(session, org.id)
        eff = effective_status(sub, now)
        by_status[eff] = by_status.get(eff, 0) + 1
    total_users = (
        await session.execute(select(func.count()).select_from(User))
    ).scalar_one()
    total_students = (
        await session.execute(
            select(func.count())
            .select_from(Student)
            .where(Student.deleted_at.is_(None))
        )
    ).scalar_one()
    total_groups = (
        await session.execute(
            select(func.count())
            .select_from(Group)
            .where(Group.deleted_at.is_(None))
        )
    ).scalar_one()
    total_teachers = (
        await session.execute(
            select(func.count())
            .select_from(OrganizationMembership)
            .where(OrganizationMembership.role == "TEACHER")
        )
    ).scalar_one()
    total_received = (
        await session.execute(
            select(func.coalesce(func.sum(Payment.amount), 0)).where(
                Payment.amount > 0
            )
        )
    ).scalar_one()
    total_plans = (
        await session.execute(
            select(func.count()).select_from(SubscriptionPlan)
        )
    ).scalar_one()
    await session.commit()
    return {
        "total_organizations": len(orgs),
        "organizations_by_status": by_status,
        "total_users": total_users,
        "total_students": total_students,
        "total_groups": total_groups,
        "total_teachers": total_teachers,
        "total_payments_received_piasters": int(total_received),
        "student_fees_collected_piasters": int(total_received),
        "total_plans": total_plans,
    }
