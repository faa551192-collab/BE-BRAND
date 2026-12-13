"""Super Admin command center (Phase 22A, workstream A) — POST_PUSH_PLAN §20.

Platform-wide reads/writes for the SUPER_ADMIN only. Every function
runs under the platform sentinel (``set_platform_context``) and every
endpoint is gated by ``require_super_admin`` in
``app/routers/platform_admin.py`` — the UI only hides what the backend
already forbids.

What lives here (one function per command-center section):
- money_overview: MRR, paid vs trial, trial→paid conversion, churn,
  top-paying orgs.
- org_health: per-org health score 0–100 + live/dead/at-risk.
- churn_prediction: at-risk orgs with a suggested action each.
- onboarding_funnel: orgs by setup stage.
- star_teachers: most active teachers by REAL activity (attendance,
  exams, homework, lessons) — "teacher of the month" radar.
- abuse_flags: simple real signals — flag only, never auto-punish.
- support tickets (inbox) + active support grants (read-only view of
  the existing audit-log grant design — grant/revoke themselves stay
  in app/auth.py, max 8h, audit-logged; nothing is re-invented here).
- warn_org / suspend_org: audit-logged control actions.
- announcements: broadcast to all orgs.
- set_org_pricing: per-org price override (reuses the existing
  organizations.price_prep*_piasters columns).
- system_health: DB, failed jobs, recent errors, storage.
- platform_audit_logs: full audit view across all orgs.

Money is integer piasters in storage; EGP only at the display
boundary (the frontend formats). All rates below are defined in
their docstrings — there is no hidden "real" churn/MRR anywhere
else in the system, so each definition is stated where it is used.
"""

import os
import re
import shutil
import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit import log_audit
from app.errors import ApiError
from app.models import (
    AttendanceRecord,
    AuditLog,
    BackgroundJob,
    Exam,
    Group,
    Homework,
    LearningMaterial,
    Organization,
    OrganizationMembership,
    Payment,
    PlatformAnnouncement,
    StoredFile,
    Student,
    SupportTicket,
    User,
)
from app.rls import set_platform_context
from app.subscriptions import (
    change_subscription,
    effective_status,
    get_or_create_subscription,
    org_pricing_out,
)

# --- health score (documented formula) -----------------------------------
# Org health score, 0–100. Every point comes from a REAL row:
#   +25  has at least 1 student
#   +15  has at least 1 group
#   +25  any attendance recorded in the last 14 days
#   +20  subscription effectively 'active' (paying)
#   +10  subscription effectively 'trial' and not yet expired
#   +15  has any teaching content (≥1 exam, homework, or lesson)
# Status derived from the score + recency:
#   dead    = no activity at all in the last 30 days
#   at-risk = not dead, and (score < 50 OR past_due OR trial ends ≤ 7d)
#   live    = everything else
# "Activity" = the newest of: student created, group created, exam
# created, homework created, lesson created, attendance session date.
HEALTH_ACTIVITY_WINDOW_DAYS = 14
HEALTH_DEAD_WINDOW_DAYS = 30
HEALTH_AT_RISK_SCORE = 50
TRIAL_ENDING_SOON_DAYS = 7
CHURN_WINDOW_DAYS = 30

# Abuse detection thresholds (flags only — nothing here suspends,
# warns, or blocks anyone on its own).
ABUSE_STUDENT_COUNT_HARD_CAP = 500
ABUSE_STUDENT_MEDIAN_MULTIPLIER = 3
ABUSE_MEDIAN_MIN = 10

_ORG_PRICE_COLUMNS = {
    "prep1": "price_prep1_piasters",
    "prep2": "price_prep2_piasters",
    "prep3": "price_prep3_piasters",
}

_SUSPICIOUS_NAME_RE = re.compile(
    r"(https?://|www\.|\.(com|net|org|eg)\b|(.)\3{3,})", re.IGNORECASE
)

TICKET_STATUSES = ("open", "in_progress", "resolved")


async def _org_or_404(session: AsyncSession, organization_id: uuid.UUID):
    await set_platform_context(session)
    org = await session.get(Organization, organization_id)
    if org is None:
        raise ApiError(404, "not_found", "Organization not found.")
    return org


async def _all_orgs(session: AsyncSession) -> list[Organization]:
    await set_platform_context(session)
    return list(
        (
            await session.execute(
                select(Organization).order_by(Organization.created_at.desc())
            )
        )
        .scalars()
        .all()
    )


async def _org_monthly_amount(
    session: AsyncSession, org: Organization, now: datetime
) -> tuple[int, str]:
    """What this org pays per month in piasters, and why.

    Active orgs only contribute to MRR. A grade plan charges its
    per-student price × current student count; an org-wide plan
    charges its flat monthly price. Non-active orgs contribute 0.
    (Manual billing: this is the priced amount, not collected cash.)
    """
    sub = await get_or_create_subscription(session, org.id)
    if effective_status(sub, now) != "active":
        return 0, effective_status(sub, now)
    from app.models import SubscriptionPlan

    plan = await session.get(SubscriptionPlan, sub.plan_id)
    if plan is None:
        return 0, "active"
    if plan.grade_level is not None:
        students = (
            await session.execute(
                select(func.count())
                .select_from(Student)
                .where(
                    Student.organization_id == org.id,
                    Student.deleted_at.is_(None),
                )
            )
        ).scalar_one()
        return int(plan.price_monthly_piasters) * int(students), "active"
    return int(plan.price_monthly_piasters), "active"


# --- 1. money ---------------------------------------------------------------

async def money_overview(session: AsyncSession) -> dict:
    """MRR + paid vs trial + trial→paid conversion + churn +
    top-paying orgs.

    - MRR: sum of _org_monthly_amount over effectively-'active' orgs.
    - Conversion: among orgs whose trial has ENDED (status is no
      longer 'trial', or trial_ends_at is past), the share that are
      'active' now. Null when no org's trial has ended yet.
    - Churn: orgs cancelled in the last 30 days, and that count as a
      share of ALL orgs (a simple 30-day churn share, not cohort
      churn — stated here so nobody reads more into it).
    - Step 5 money clarity: ``platform_saas_mrr_piasters`` is the
      platform's own subscription MRR (same value as
      ``mrr_piasters``, explicitly named); ``student_fees_collected
      _piasters`` is student fees collected INSIDE orgs (positive
      Payment rows, same definition as platform_stats) — teachers'
      money, NOT platform revenue. The two must never be summed or
      confused (live review: "100 ج.م received" vs MRR 0).
      ``trial_to_paid_conversion_status`` explains a null rate:
      "no_trial_ended_yet" vs "ok", so the UI shows a reason
      instead of a blank card.
    """
    await set_platform_context(session)
    now = datetime.now(timezone.utc)
    orgs = await _all_orgs(session)
    mrr = 0
    paid = 0
    trial = 0
    top: list[dict] = []
    trial_ended = 0
    converted = 0
    for org in orgs:
        sub = await get_or_create_subscription(session, org.id)
        eff = effective_status(sub, now)
        if eff == "active":
            paid += 1
        elif eff == "trial":
            trial += 1
        amount, _ = await _org_monthly_amount(session, org, now)
        mrr += amount
        if amount > 0:
            top.append(
                {
                    "organization_id": org.id,
                    "name": org.name,
                    "monthly_piasters": amount,
                }
            )
        ended = eff != "trial" or (
            sub.trial_ends_at is not None and now > sub.trial_ends_at
        )
        if ended:
            trial_ended += 1
            if eff == "active":
                converted += 1
    # Churned = subscriptions cancelled in the last 30 days.
    from app.models import Subscription

    churned_30d = (
        await session.execute(
            select(func.count())
            .select_from(Subscription)
            .where(
                Subscription.status == "cancelled",
                Subscription.cancelled_at.is_not(None),
                Subscription.cancelled_at
                >= now - timedelta(days=CHURN_WINDOW_DAYS),
            )
        )
    ).scalar_one()
    student_fees_collected = (
        await session.execute(
            select(func.coalesce(func.sum(Payment.amount), 0)).where(
                Payment.amount > 0
            )
        )
    ).scalar_one()
    total = len(orgs)
    return {
        "mrr_piasters": mrr,
        "platform_saas_mrr_piasters": mrr,
        "student_fees_collected_piasters": int(student_fees_collected),
        "paid_organizations": paid,
        "trial_organizations": trial,
        "total_organizations": total,
        "trial_to_paid_conversion_rate": (
            round(converted / trial_ended, 4) if trial_ended else None
        ),
        "trial_to_paid_conversion_status": (
            "ok" if trial_ended else "no_trial_ended_yet"
        ),
        "trial_ended_organizations": trial_ended,
        "converted_organizations": converted,
        "churned_last_30d": int(churned_30d),
        "churn_rate_30d": (
            round(int(churned_30d) / total, 4) if total else None
        ),
        "top_paying_organizations": sorted(
            top, key=lambda r: r["monthly_piasters"], reverse=True
        )[:10],
    }


# --- 2. org health / churn / funnel / star teachers -------------------------

async def _org_signals(
    session: AsyncSession, org: Organization, now: datetime
) -> dict:
    """Raw per-org signals behind the health score (one query batch
    per org — the platform has tens of orgs, not thousands, and the
    existing platform_stats/list_org_subscriptions already loop orgs
    the same way)."""
    org_id = org.id
    students = (
        await session.execute(
            select(func.count())
            .select_from(Student)
            .where(
                Student.organization_id == org_id,
                Student.deleted_at.is_(None),
            )
        )
    ).scalar_one()
    groups = (
        await session.execute(
            select(func.count())
            .select_from(Group)
            .where(
                Group.organization_id == org_id,
                Group.deleted_at.is_(None),
            )
        )
    ).scalar_one()
    recent_attendance = (
        await session.execute(
            select(func.count())
            .select_from(AttendanceRecord)
            .where(
                AttendanceRecord.organization_id == org_id,
                AttendanceRecord.session_date
                >= (now - timedelta(days=HEALTH_ACTIVITY_WINDOW_DAYS)).date(),
            )
        )
    ).scalar_one()
    content = (
        await session.execute(
            select(func.count())
            .select_from(Exam)
            .where(Exam.organization_id == org_id)
        )
    ).scalar_one() + (
        await session.execute(
            select(func.count())
            .select_from(Homework)
            .where(Homework.organization_id == org_id)
        )
    ).scalar_one() + (
        await session.execute(
            select(func.count())
            .select_from(LearningMaterial)
            .where(LearningMaterial.organization_id == org_id)
        )
    ).scalar_one()
    last_attendance_date = (
        await session.execute(
            select(func.max(AttendanceRecord.session_date)).where(
                AttendanceRecord.organization_id == org_id
            )
        )
    ).scalar_one()
    last_student = (
        await session.execute(
            select(func.max(Student.created_at)).where(
                Student.organization_id == org_id
            )
        )
    ).scalar_one()
    last_group = (
        await session.execute(
            select(func.max(Group.created_at)).where(
                Group.organization_id == org_id
            )
        )
    ).scalar_one()
    last_exam = (
        await session.execute(
            select(func.max(Exam.created_at)).where(
                Exam.organization_id == org_id
            )
        )
    ).scalar_one()
    last_homework = (
        await session.execute(
            select(func.max(Homework.created_at)).where(
                Homework.organization_id == org_id
            )
        )
    ).scalar_one()
    last_lesson = (
        await session.execute(
            select(func.max(LearningMaterial.created_at)).where(
                LearningMaterial.organization_id == org_id
            )
        )
    ).scalar_one()
    candidates = [last_student, last_group, last_exam, last_homework, last_lesson]
    if last_attendance_date is not None:
        candidates.append(
            datetime.combine(
                last_attendance_date, datetime.min.time(), tzinfo=timezone.utc
            )
        )
    last_activity = max((c for c in candidates if c is not None), default=None)
    if last_activity is not None and last_activity.tzinfo is None:
        last_activity = last_activity.replace(tzinfo=timezone.utc)
    sub = await get_or_create_subscription(session, org_id)
    return {
        "students": int(students),
        "groups": int(groups),
        "recent_attendance": int(recent_attendance),
        "content": int(content),
        "last_activity_at": last_activity,
        "subscription_status": effective_status(sub, now),
        "trial_ends_at": sub.trial_ends_at,
    }


def _health_score(signals: dict) -> int:
    score = 0
    if signals["students"] >= 1:
        score += 25
    if signals["groups"] >= 1:
        score += 15
    if signals["recent_attendance"] >= 1:
        score += 25
    if signals["subscription_status"] == "active":
        score += 20
    elif signals["subscription_status"] == "trial":
        score += 10
    if signals["content"] >= 1:
        score += 15
    return score


def _health_status(
    score: int, signals: dict, now: datetime
) -> str:
    last = signals["last_activity_at"]
    if last is None or (now - last).days > HEALTH_DEAD_WINDOW_DAYS:
        return "dead"
    trial_ending = (
        signals["subscription_status"] == "trial"
        and signals["trial_ends_at"] is not None
        and (signals["trial_ends_at"] - now).days <= TRIAL_ENDING_SOON_DAYS
    )
    if (
        score < HEALTH_AT_RISK_SCORE
        or signals["subscription_status"] == "past_due"
        or trial_ending
    ):
        return "at_risk"
    return "live"


async def org_health(session: AsyncSession, *, page: int = 1, per_page: int = 20) -> list[dict]:
    """Every org with its health score, status, and the signals
    behind the score — the command center's org-health table."""
    await set_platform_context(session)
    now = datetime.now(timezone.utc)
    rows = []
    for org in await _all_orgs(session):
        signals = await _org_signals(session, org, now)
        score = _health_score(signals)
        rows.append(
            {
                "organization_id": org.id,
                "name": org.name,
                "slug": org.slug,
                "health_score": score,
                "status": _health_status(score, signals, now),
                "subscription_status": signals["subscription_status"],
                "students_count": signals["students"],
                "groups_count": signals["groups"],
                "last_activity_at": signals["last_activity_at"],
                "trial_ends_at": signals["trial_ends_at"],
                "created_at": org.created_at,
            }
        )
    rows = sorted(rows, key=lambda r: r["health_score"])
    start = (page - 1) * per_page
    return rows[start:start + per_page]


async def churn_prediction(session: AsyncSession, *, page: int = 1, per_page: int = 20) -> list[dict]:
    """At-risk orgs with a reason and ONE suggested action each.
    A suggestion, not an automation — nothing here contacts an org."""
    await set_platform_context(session)
    now = datetime.now(timezone.utc)
    rows = []
    for org in await _all_orgs(session):
        signals = await _org_signals(session, org, now)
        score = _health_score(signals)
        status = _health_status(score, signals, now)
        if status != "at_risk":
            continue
        if signals["subscription_status"] == "past_due":
            reason = "past_due"
            action = "send_renewal_reminder"
        elif signals["subscription_status"] == "trial":
            reason = "trial_ending_soon"
            action = "offer_paid_plan_before_trial_ends"
        elif signals["last_activity_at"] is None or (
            now - signals["last_activity_at"]
        ).days > HEALTH_ACTIVITY_WINDOW_DAYS:
            reason = "inactive"
            action = "check_in_offer_setup_help"
        else:
            reason = "low_health_score"
            action = "check_in_offer_setup_help"
        rows.append(
            {
                "organization_id": org.id,
                "name": org.name,
                "health_score": score,
                "reason": reason,
                "suggested_action": action,
                "subscription_status": signals["subscription_status"],
                "last_activity_at": signals["last_activity_at"],
                "trial_ends_at": signals["trial_ends_at"],
            }
        )
    rows = sorted(rows, key=lambda r: r["health_score"])
    start = (page - 1) * per_page
    return rows[start:start + per_page]


_FUNNEL_STAGES = (
    "created",
    "group_added",
    "students_added",
    "first_attendance",
)


async def onboarding_funnel(session: AsyncSession) -> dict:
    """New-teacher onboarding funnel — orgs by setup stage:
    created → group added → students added → first attendance.

    Step 5 fix: ``stages`` is CUMULATIVE (orgs that REACHED at
    least that stage), so counts are monotonic non-increasing —
    the old exclusive furthest-stage counting rendered the demo
    org as 0/0/0/1, which reads as broken. ``furthest_stages``
    keeps the old exclusive distribution for anyone who wants it,
    and each org row still carries its own furthest ``stage``."""
    await set_platform_context(session)
    now = datetime.now(timezone.utc)
    furthest_stages = {stage: 0 for stage in _FUNNEL_STAGES}
    per_org = []
    for org in await _all_orgs(session):
        signals = await _org_signals(session, org, now)
        # First attendance EVER (not just recent) is the last stage.
        ever_attendance = (
            await session.execute(
                select(func.count())
                .select_from(AttendanceRecord)
                .where(AttendanceRecord.organization_id == org.id)
            )
        ).scalar_one()
        if ever_attendance >= 1:
            stage = "first_attendance"
        elif signals["students"] >= 1:
            stage = "students_added"
        elif signals["groups"] >= 1:
            stage = "group_added"
        else:
            stage = "created"
        furthest_stages[stage] += 1
        per_org.append(
            {
                "organization_id": org.id,
                "name": org.name,
                "stage": stage,
                "created_at": org.created_at,
            }
        )
    stages = {}
    reached = 0
    for stage in reversed(_FUNNEL_STAGES):
        reached += furthest_stages[stage]
        stages[stage] = reached
    return {
        "stages": stages,
        "furthest_stages": furthest_stages,
        "total": len(per_org),
        "organizations": per_org,
    }


async def star_teachers(session: AsyncSession, *, limit: int = 10) -> list[dict]:
    """Star-teacher radar: the most active teachers of the last 30
    days, ranked by REAL activity only — attendance records marked,
    exams created, homework set, lessons uploaded. No stored points,
    no manual awards (same honesty rule as the student leaderboard).
    The "teacher" of an org is its ORGANIZATION_OWNER (one-teacher
    orgs); when an org has no owner membership the org name stands
    in. Activity is counted per org, not per individual teacher user,
    because attendance is recorded per org and a multi-teacher org's
    rows do not carry a reliable per-teacher split."""
    await set_platform_context(session)
    now = datetime.now(timezone.utc)
    since = now - timedelta(days=30)
    rows = []
    for org in await _all_orgs(session):
        org_id = org.id
        attendance = (
            await session.execute(
                select(func.count())
                .select_from(AttendanceRecord)
                .where(
                    AttendanceRecord.organization_id == org_id,
                    AttendanceRecord.created_at >= since,
                )
            )
        ).scalar_one()
        exams = (
            await session.execute(
                select(func.count())
                .select_from(Exam)
                .where(
                    Exam.organization_id == org_id,
                    Exam.created_at >= since,
                )
            )
        ).scalar_one()
        homework = (
            await session.execute(
                select(func.count())
                .select_from(Homework)
                .where(
                    Homework.organization_id == org_id,
                    Homework.created_at >= since,
                )
            )
        ).scalar_one()
        lessons = (
            await session.execute(
                select(func.count())
                .select_from(LearningMaterial)
                .where(
                    LearningMaterial.organization_id == org_id,
                    LearningMaterial.created_at >= since,
                )
            )
        ).scalar_one()
        # Weights: one attendance mark = 1, one exam = 5, one homework
        # = 3, one lesson upload = 5. Documented here, not tuned
        # silently — an exam/lesson is a bigger act than one mark.
        score = (
            int(attendance) + 5 * int(exams) + 3 * int(homework) + 5 * int(lessons)
        )
        if score == 0:
            continue
        owner = (
            await session.execute(
                select(User.full_name)
                .join(
                    OrganizationMembership,
                    OrganizationMembership.user_id == User.id,
                )
                .where(
                    OrganizationMembership.organization_id == org_id,
                    OrganizationMembership.role == "ORGANIZATION_OWNER",
                )
                .order_by(OrganizationMembership.created_at)
                .limit(1)
            )
        ).scalar_one_or_none()
        rows.append(
            {
                "organization_id": org_id,
                "organization_name": org.name,
                "teacher_name": owner or org.name,
                "activity_score": score,
                "attendance_marks": int(attendance),
                "exams_created": int(exams),
                "homework_created": int(homework),
                "lessons_uploaded": int(lessons),
            }
        )
    return sorted(rows, key=lambda r: r["activity_score"], reverse=True)[:limit]


# --- 3. support ---------------------------------------------------------------

async def list_tickets(
    session: AsyncSession,
    *,
    status: str | None = None,
    organization_id: uuid.UUID | None = None,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[dict], int]:
    """Support inbox, newest first. SUPER_ADMIN only (router gate)."""
    await set_platform_context(session)
    base = select(SupportTicket)
    if status is not None:
        base = base.where(SupportTicket.status == status)
    if organization_id is not None:
        base = base.where(SupportTicket.organization_id == organization_id)
    total = (
        await session.execute(
            select(func.count()).select_from(base.subquery())
        )
    ).scalar_one()
    rows = (
        await session.execute(
            base.order_by(SupportTicket.created_at.desc())
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).scalars().all()
    org_names = {}
    for row in rows:
        if row.organization_id not in org_names:
            org = await session.get(Organization, row.organization_id)
            org_names[row.organization_id] = org.name if org else ""
    return [
        {
            "id": r.id,
            "organization_id": r.organization_id,
            "organization_name": org_names.get(r.organization_id, ""),
            "subject": r.subject,
            "note": r.note, "message": r.message, "reply": r.reply,
            "status": r.status,
            "created_by": r.created_by,
            "created_at": r.created_at,
            "updated_at": r.updated_at,
        }
        for r in rows
    ], int(total)


async def create_ticket(
    session: AsyncSession,
    *,
    super_admin: User,
    organization_id: uuid.UUID,
    subject: str,
    note: str | None = None,
) -> dict:
    if not super_admin.is_super_admin:
        raise ApiError(
            403, "forbidden", "Only a platform admin can manage support tickets."
        )
    org = await _org_or_404(session, organization_id)
    subject = (subject or "").strip()
    if not subject:
        raise ApiError(422, "validation_error", "Subject is required.")
    row = SupportTicket(
        organization_id=org.id,
        subject=subject,
        note=(note or "").strip() or None,
        status="open",
        created_by=super_admin.id,
    )
    session.add(row)
    await log_audit(
        session,
        action="support_ticket.created",
        actor_user_id=super_admin.id,
        organization_id=org.id,
        target_type="support_ticket",
        target_id=row.id,
        details={"subject": subject},
    )
    await session.commit()
    await session.refresh(row)
    return {
        "id": row.id,
        "organization_id": row.organization_id,
        "organization_name": org.name,
        "subject": row.subject,
        "note": row.note, "message": row.message, "reply": row.reply,
        "status": row.status,
        "created_by": row.created_by,
        "created_at": row.created_at,
        "updated_at": row.updated_at,
    }


async def update_ticket(
    session: AsyncSession,
    *,
    super_admin: User,
    ticket_id: uuid.UUID,
    status: str | None = None,
    note: str | None = None,
    subject: str | None = None,
    reply: str | None = None,
) -> dict:
    if not super_admin.is_super_admin:
        raise ApiError(
            403, "forbidden", "Only a platform admin can manage support tickets."
        )
    await set_platform_context(session)
    row = await session.get(SupportTicket, ticket_id)
    if row is None:
        raise ApiError(404, "not_found", "Support ticket not found.")
    if status is not None:
        if status not in TICKET_STATUSES:
            raise ApiError(
                422,
                "validation_error",
                f"Status must be one of {sorted(TICKET_STATUSES)}.",
            )
        row.status = status
    if note is not None:
        row.note = note.strip() or None
    if reply is not None:  # Phase 23A: reply shown to the requester
        from datetime import datetime as _dt, timezone as _tz
        row.reply = reply.strip() or None
        row.replied_at = _dt.now(_tz.utc) if row.reply else None
    if subject is not None:
        if not subject.strip():
            raise ApiError(422, "validation_error", "Subject is required.")
        row.subject = subject.strip()
    await log_audit(
        session,
        action="support_ticket.updated",
        actor_user_id=super_admin.id,
        organization_id=row.organization_id,
        target_type="support_ticket",
        target_id=row.id,
        details={"status": row.status},
    )
    await session.commit()
    await session.refresh(row)
    org = await session.get(Organization, row.organization_id)
    return {
        "id": row.id,
        "organization_id": row.organization_id,
        "organization_name": org.name if org else "",
        "subject": row.subject,
        "note": row.note, "message": row.message, "reply": row.reply,
        "status": row.status,
        "created_by": row.created_by,
        "created_at": row.created_at,
        "updated_at": row.updated_at,
    }


async def active_support_grants(session: AsyncSession, *, page: int = 1, per_page: int = 20) -> list[dict]:
    """Currently active support grants, derived from the audit log —
    the SAME source of truth app/auth.py uses (latest grant/revoke
    event per admin+org, auto-expired by ends_at). Read-only here:
    granting/revoking stays at POST /auth/support/grant|revoke."""
    await set_platform_context(session)
    now = datetime.now(timezone.utc)
    rows = (
        await session.execute(
            select(AuditLog)
            .where(
                AuditLog.action.in_(
                    ["support_access_granted", "support_access_revoked"]
                ),
                # Grants last at most 8h, so older events can never
                # describe a currently-active grant.
                AuditLog.created_at >= now - timedelta(hours=8),
            )
            .order_by(AuditLog.created_at.desc())
        )
    ).scalars().all()
    seen: set[tuple[str, str]] = set()
    grants = []
    for row in rows:
        key = (str(row.actor_user_id), str(row.organization_id))
        if key in seen:
            continue
        seen.add(key)
        if row.action != "support_access_granted":
            continue
        details = row.details or {}
        ends_at = details.get("ends_at")
        if not ends_at:
            continue
        end = datetime.fromisoformat(ends_at)
        if end.tzinfo is None:
            end = end.replace(tzinfo=timezone.utc)
        if now >= end:
            continue
        org = (
            await session.get(Organization, row.organization_id)
            if row.organization_id
            else None
        )
        admin = (
            await session.get(User, row.actor_user_id)
            if row.actor_user_id
            else None
        )
        grants.append(
            {
                "organization_id": row.organization_id,
                "organization_name": org.name if org else "",
                "granted_by": row.actor_user_id,
                "granted_by_name": admin.full_name if admin else "",
                "starts_at": details.get("starts_at"),
                "ends_at": ends_at,
                "reason": details.get("reason", ""),
            }
        )
    start = (page - 1) * per_page
    return grants[start:start + per_page]


# --- 4. quality / control -----------------------------------------------------

async def abuse_flags(session: AsyncSession) -> dict:
    """Abuse detection — FLAGS ONLY, never auto-punishment. A human
    (the SUPER_ADMIN) decides what, if anything, to do with a flag.
    Signals (all real rows, all documented):
    - abnormal_students: student count > 500, or > 3× the platform
      median when the median is ≥ 10 (a real teaching org is tens of
      students; a 4-digit roster on a prep-English SaaS is either a
      data import gone wrong or abuse — either way a human looks).
    - suspicious_name: the org name contains a URL, a 4+ repeated
      character run, is over 80 chars, or is mostly digits/symbols
      (spam/SEO org names, not teacher names).
    - login_lockouts_24h: platform-wide count of auth.login_locked
      audit events in the last 24h — a PLATFORM signal, not per-org
      (lockout rows carry no organization_id by design: no email or
      IP is stored in them, see routers/auth.py).
    """
    await set_platform_context(session)
    now = datetime.now(timezone.utc)
    counts = []
    flagged = []
    for org in await _all_orgs(session):
        students = (
            await session.execute(
                select(func.count())
                .select_from(Student)
                .where(
                    Student.organization_id == org.id,
                    Student.deleted_at.is_(None),
                )
            )
        ).scalar_one()
        counts.append(int(students))
        signals = await _org_signals(session, org, now)
        reasons: list[str] = []
        if signals["students"] > ABUSE_STUDENT_COUNT_HARD_CAP:
            reasons.append("abnormal_students")
        name = org.name or ""
        letters = sum(1 for ch in name if ch.isalpha())
        if (
            _SUSPICIOUS_NAME_RE.search(name)
            or len(name) > 80
            or (len(name) > 0 and letters / len(name) < 0.5)
        ):
            reasons.append("suspicious_name")
        if reasons:
            flagged.append(
                {
                    "organization_id": org.id,
                    "name": org.name,
                    "students_count": signals["students"],
                    "reasons": reasons,
                    "created_at": org.created_at,
                }
            )
    if counts:
        ordered = sorted(counts)
        median = ordered[len(ordered) // 2]
        if median >= ABUSE_MEDIAN_MIN:
            for org in await _all_orgs(session):
                students = (
                    await session.execute(
                        select(func.count())
                        .select_from(Student)
                        .where(
                            Student.organization_id == org.id,
                            Student.deleted_at.is_(None),
                        )
                    )
                ).scalar_one()
                if int(students) > ABUSE_STUDENT_MEDIAN_MULTIPLIER * median:
                    existing = next(
                        (
                            f
                            for f in flagged
                            if f["organization_id"] == org.id
                        ),
                        None,
                    )
                    if existing is None:
                        flagged.append(
                            {
                                "organization_id": org.id,
                                "name": org.name,
                                "students_count": int(students),
                                "reasons": ["abnormal_students"],
                                "created_at": org.created_at,
                            }
                        )
                    elif "abnormal_students" not in existing["reasons"]:
                        existing["reasons"].append("abnormal_students")
    lockouts = (
        await session.execute(
            select(func.count())
            .select_from(AuditLog)
            .where(
                AuditLog.action == "auth.login_locked",
                AuditLog.created_at >= now - timedelta(hours=24),
            )
        )
    ).scalar_one()
    return {
        "flagged_organizations": flagged,
        "login_lockouts_24h": int(lockouts),
    }


async def warn_org(
    session: AsyncSession,
    *,
    super_admin: User,
    organization_id: uuid.UUID,
    reason: str,
) -> dict:
    """Warn an org: an audit-logged warning only. It changes NO
    state — no suspension, no data change — the warning itself is the
    record (visible in the platform audit log)."""
    if not super_admin.is_super_admin:
        raise ApiError(
            403, "forbidden", "Only a platform admin can warn an organization."
        )
    org = await _org_or_404(session, organization_id)
    reason = (reason or "").strip()
    if not reason:
        raise ApiError(422, "validation_error", "A reason is required.")
    now = datetime.now(timezone.utc)
    await log_audit(
        session,
        action="org_warned",
        actor_user_id=super_admin.id,
        organization_id=org.id,
        target_type="organization",
        target_id=org.id,
        details={"reason": reason},
    )
    await session.commit()
    return {
        "organization_id": org.id,
        "name": org.name,
        "warned_at": now,
        "reason": reason,
    }


async def suspend_org(
    session: AsyncSession,
    *,
    super_admin: User,
    organization_id: uuid.UUID,
    reason: str,
) -> dict:
    """Suspend an org: sets the subscription to 'suspended' (which
    blocks every write, reads still work — see subscriptions.py) via
    the existing change_subscription, then records the reason in a
    second audit event. Unsuspend = PATCH the subscription back to
    'active' from the platform page."""
    if not super_admin.is_super_admin:
        raise ApiError(
            403, "forbidden", "Only a platform admin can suspend an organization."
        )
    org = await _org_or_404(session, organization_id)
    reason = (reason or "").strip()
    if not reason:
        raise ApiError(422, "validation_error", "A reason is required.")
    out = await change_subscription(
        session,
        super_admin=super_admin,
        organization_id=org.id,
        status="suspended",
    )
    await log_audit(
        session,
        action="org_suspended",
        actor_user_id=super_admin.id,
        organization_id=org.id,
        target_type="organization",
        target_id=org.id,
        details={"reason": reason},
    )
    await session.commit()
    return {**out, "suspend_reason": reason}


# --- announcements ------------------------------------------------------------

async def list_announcements(
    session: AsyncSession, *, include_inactive: bool = True,
    page: int = 1, per_page: int = 20,
) -> list[dict]:
    await set_platform_context(session)
    stmt = select(PlatformAnnouncement).order_by(
        PlatformAnnouncement.created_at.desc()
    )
    if not include_inactive:
        stmt = stmt.where(PlatformAnnouncement.is_active.is_(True))
    rows = (
        await session.execute(
            stmt.offset((page - 1) * per_page).limit(per_page)
        )
    ).scalars().all()
    return [
        {
            "id": r.id,
            "title": r.title,
            "body": r.body,
            "audience": r.audience,
            "is_active": r.is_active,
            "created_by": r.created_by,
            "created_at": r.created_at,
            "updated_at": r.updated_at,
        }
        for r in rows
    ]


async def create_announcement(
    session: AsyncSession,
    *,
    super_admin: User,
    title: str,
    body: str,
) -> dict:
    if not super_admin.is_super_admin:
        raise ApiError(
            403, "forbidden", "Only a platform admin can announce."
        )
    title = (title or "").strip()
    body = (body or "").strip()
    if not title or not body:
        raise ApiError(
            422, "validation_error", "Title and body are required."
        )
    await set_platform_context(session)
    row = PlatformAnnouncement(
        title=title, body=body, audience="all", created_by=super_admin.id
    )
    session.add(row)
    await log_audit(
        session,
        action="platform_announcement.created",
        actor_user_id=super_admin.id,
        target_type="platform_announcement",
        target_id=row.id,
        details={"title": title},
    )
    await session.commit()
    await session.refresh(row)
    return {
        "id": row.id,
        "title": row.title,
        "body": row.body,
        "audience": row.audience,
        "is_active": row.is_active,
        "created_by": row.created_by,
        "created_at": row.created_at,
        "updated_at": row.updated_at,
    }


async def update_announcement(
    session: AsyncSession,
    *,
    super_admin: User,
    announcement_id: uuid.UUID,
    title: str | None = None,
    body: str | None = None,
    is_active: bool | None = None,
) -> dict:
    if not super_admin.is_super_admin:
        raise ApiError(
            403, "forbidden", "Only a platform admin can announce."
        )
    await set_platform_context(session)
    row = await session.get(PlatformAnnouncement, announcement_id)
    if row is None:
        raise ApiError(404, "not_found", "Announcement not found.")
    if title is not None:
        if not title.strip():
            raise ApiError(422, "validation_error", "Title is required.")
        row.title = title.strip()
    if body is not None:
        if not body.strip():
            raise ApiError(422, "validation_error", "Body is required.")
        row.body = body.strip()
    if is_active is not None:
        row.is_active = is_active
    await log_audit(
        session,
        action="platform_announcement.updated",
        actor_user_id=super_admin.id,
        target_type="platform_announcement",
        target_id=row.id,
        details={"is_active": row.is_active},
    )
    await session.commit()
    await session.refresh(row)
    return {
        "id": row.id,
        "title": row.title,
        "body": row.body,
        "audience": row.audience,
        "is_active": row.is_active,
        "created_by": row.created_by,
        "created_at": row.created_at,
        "updated_at": row.updated_at,
    }


# --- 5. plans & pricing (per-org override) --------------------------------------

async def set_org_pricing(
    session: AsyncSession,
    *,
    super_admin: User,
    organization_id: uuid.UUID,
    prices: dict[str, int | None],
) -> dict:
    """SUPER_ADMIN sets an org's custom per-grade price (override).
    Reuses the existing organizations.price_prep*_piasters columns —
    the same columns the org owner edits themselves (PATCH
    /organizations/{id}/pricing); the difference is the gate: a
    SUPER_ADMIN is not an org member, so this does NOT go through
    _require_manage_access, and it does NOT apply the suspended-write
    block (an admin fixing prices on a suspended org is legitimate).
    A value is the new override in integer piasters; None CLEARS the
    override back to the platform default for that grade. Audit event
    org.pricing_updated records old → new per grade."""
    if not super_admin.is_super_admin:
        raise ApiError(
            403, "forbidden", "Only a platform admin can set org pricing."
        )
    org = await _org_or_404(session, organization_id)
    for grade in prices:
        if grade not in _ORG_PRICE_COLUMNS:
            raise ApiError(
                422,
                "validation_error",
                f"grade must be one of {sorted(_ORG_PRICE_COLUMNS)}.",
            )
    changes: dict[str, dict] = {}
    for grade, value in prices.items():
        column = _ORG_PRICE_COLUMNS[grade]
        if value is not None:
            if isinstance(value, bool) or not isinstance(value, int):
                raise ApiError(
                    422,
                    "validation_error",
                    "Price must be an integer number of piasters.",
                )
            if value <= 0 or value > 100_000_000:
                raise ApiError(
                    422,
                    "validation_error",
                    "Price must be positive (piasters).",
                )
        old = getattr(org, column)
        if old != value:
            changes[grade] = {"old_piasters": old, "new_piasters": value}
        setattr(org, column, value)
    if changes:
        await log_audit(
            session,
            action="org.pricing_updated",
            actor_user_id=super_admin.id,
            organization_id=org.id,
            target_type="organization",
            target_id=org.id,
            details={"changes": changes, "by": "super_admin"},
        )
    await session.commit()
    return await org_pricing_out(session, org.id)


# --- 6. system health + full audit log ------------------------------------------

async def system_health(session: AsyncSession) -> dict:
    """System health for the command center. All real, all local:
    - database: a SELECT 1 round-trip (same check as /health/db).
    - failed_jobs: the dead-letter list (status='failed') + counts.
    - recent_errors: the failed jobs ARE the recent errors — the app
      has no separate error table (Sentry is wired but OFF without a
      DSN, so there is no external error feed to show); the list
      carries each job's stored error text.
    - storage: disk usage of the volume holding the upload storage
      dir + the storage dir's own size (walk capped at 20,000 files —
      past that the size is marked truncated rather than walked
      forever). Logo/photo/homework bytes live in Postgres
      (stored_files) and are reported separately as
      db_stored_files_*; the disk number now covers lesson videos
      and scratch only (ephemeral — object storage is step 7).
    """
    await set_platform_context(session)
    from app.config import settings
    from pathlib import Path

    db_ok = True
    try:
        await session.execute(select(1))
    except Exception:
        db_ok = False
    failed = (
        await session.execute(
            select(BackgroundJob)
            .where(BackgroundJob.status == "failed")
            .order_by(BackgroundJob.created_at.desc())
            .limit(20)
        )
    ).scalars().all()
    failed_count = (
        await session.execute(
            select(func.count())
            .select_from(BackgroundJob)
            .where(BackgroundJob.status == "failed")
        )
    ).scalar_one()
    queued = (
        await session.execute(
            select(func.count())
            .select_from(BackgroundJob)
            .where(BackgroundJob.status == "queued")
        )
    ).scalar_one()
    running = (
        await session.execute(
            select(func.count())
            .select_from(BackgroundJob)
            .where(BackgroundJob.status == "running")
        )
    ).scalar_one()
    storage_root = Path(__file__).resolve().parent.parent / settings.storage_dir
    disk = shutil.disk_usage(storage_root) if storage_root.exists() else None
    if disk is None:
        # Storage dir does not exist yet (no uploads) — report the
        # backend dir's volume instead of failing the whole endpoint.
        storage_root = Path(__file__).resolve().parent.parent
        disk = shutil.disk_usage(storage_root)
    total_size = 0
    files = 0
    truncated = False
    for dirpath, _dirnames, filenames in os.walk(storage_root):
        for name in filenames:
            files += 1
            if files > 20000:
                truncated = True
                break
            try:
                total_size += os.path.getsize(os.path.join(dirpath, name))
            except OSError:
                continue
        if truncated:
            break
    db_files = (
        await session.execute(
            select(
                func.count(StoredFile.id),
                func.coalesce(func.sum(StoredFile.size_bytes), 0),
            )
        )
    ).one()
    return {
        "database_ok": db_ok,
        "jobs": {
            "failed_count": int(failed_count),
            "queued_count": int(queued),
            "running_count": int(running),
            "failed": [
                {
                    "id": j.id,
                    "organization_id": j.organization_id,
                    "job_name": j.job_name,
                    "error": j.error,
                    "attempts": j.attempts,
                    "created_at": j.created_at,
                }
                for j in failed
            ],
        },
        "recent_errors": [
            {
                "job_id": j.id,
                "job_name": j.job_name,
                "error": j.error,
                "created_at": j.created_at,
            }
            for j in failed
        ],
        "storage": {
            "path": str(storage_root),
            "disk_total_bytes": disk.total,
            "disk_used_bytes": disk.used,
            "disk_free_bytes": disk.free,
            "storage_dir_bytes": total_size,
            "storage_dir_files": files,
            "storage_dir_truncated": truncated,
            "db_stored_files_count": int(db_files[0]),
            "db_stored_files_bytes": int(db_files[1]),
        },
    }


async def platform_audit_logs(
    session: AsyncSession,
    *,
    organization_id: uuid.UUID | None = None,
    action: str | None = None,
    actor_user_id: uuid.UUID | None = None,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[dict], int]:
    """Full audit-log view across ALL orgs (SUPER_ADMIN only).
    The org-scoped GET /audit-logs stays as it is; this is the
    platform-wide addition the spec called 'a later addition'."""
    await set_platform_context(session)
    base = select(AuditLog)
    if organization_id is not None:
        base = base.where(AuditLog.organization_id == organization_id)
    if action is not None:
        base = base.where(AuditLog.action == action)
    if actor_user_id is not None:
        base = base.where(AuditLog.actor_user_id == actor_user_id)
    total = (
        await session.execute(
            select(func.count()).select_from(base.subquery())
        )
    ).scalar_one()
    rows = (
        await session.execute(
            base.order_by(AuditLog.created_at.desc())
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).scalars().all()
    actor_names: dict = {}
    org_names: dict = {}
    out = []
    for row in rows:
        if row.actor_user_id and row.actor_user_id not in actor_names:
            u = await session.get(User, row.actor_user_id)
            actor_names[row.actor_user_id] = (
                (u.full_name, u.email) if u else (None, None)
            )
        if row.organization_id and row.organization_id not in org_names:
            o = await session.get(Organization, row.organization_id)
            org_names[row.organization_id] = o.name if o else ""
        name, email = actor_names.get(row.actor_user_id, (None, None))
        out.append(
            {
                "id": row.id,
                "organization_id": row.organization_id,
                "organization_name": org_names.get(row.organization_id, ""),
                "actor_user_id": row.actor_user_id,
                "actor_name": name,
                "actor_email": email,
                "action": row.action,
                "target_type": row.target_type,
                "target_id": row.target_id,
                "details": row.details,
                "created_at": row.created_at,
            }
        )
    return out, int(total)

