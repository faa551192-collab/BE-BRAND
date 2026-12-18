"""Teacher Hub service (Phase 18) — the teacher-page upgrade.

Everything the redesigned TeacherHome needs, plus the supporting
writes the page performs: teacher notes, per-student invite links,
group/exam duplication, and the printable attendance/grades sheet.

Design notes:
- One `GET /teacher/hub` call returns the whole page payload, so the
  frontend makes one request instead of a dozen. Each section is
  computed with org-scoped queries only; tenant isolation is enforced
  by the same `_resolve_role` + scoped queries as the rest of the
  app (plus RLS underneath).
- Money is INTEGER piasters everywhere, as in the rest of the app.
- "Week" is the Egyptian week, Saturday..Friday.
- A teacher sees only their own groups/students; an assistant sees
  org-wide groups/students but NEVER money (business, late payers,
  week money are hidden from assistants — they see only their one
  job's data); students and parents get a 403 on the hub.
"""

import secrets
import uuid
from datetime import UTC, date, datetime, time, timedelta

from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import core as core_service
from app.audit import log_audit
from app.branches import resolve_branch_id
from app.errors import ApiError
from app.finance_privacy import redact_money
from app.models import (
    AttendanceRecord,
    Exam,
    ExamQuestion,
    ExamResult,
    Fee,
    Group,
    GroupEnrollment,
    Homework,
    HomeworkSubmission,
    Organization,
    OrganizationMembership,
    Payment,
    Student,
    StudentInvite,
    StudentNote,
    User,
)
from app.security import hash_token
from app.subscriptions import (
    check_limit,
    require_growth_allowed,
    require_writes_allowed,
)
from app.tenancy import load_org_row, scoped_select

_MANAGE_ROLES = {"ORGANIZATION_OWNER", "ADMIN"}
# A student is "many absences" at 3+ absences in the last 30 days.
_MANY_ABSENCES_DAYS = 30
_MANY_ABSENCES_MIN = 3
# "Needs follow-up" = 3+ absences in a row (last records, any group).
_CONSECUTIVE_ABSENCES = 3


# --- scope -----------------------------------------------------------------

async def _hub_scope(
    session: AsyncSession, user: User, organization_id: uuid.UUID
) -> tuple[str, set[uuid.UUID] | None, set[uuid.UUID] | None]:
    """(role, group_ids or None for org-wide, student_ids or None).

    OWNER/ADMIN: everything. TEACHER: own groups/students only.
    ASSISTANT: org-wide (they have no group link). STUDENT/PARENT:
    no teacher page at all — 403."""
    role = await core_service._resolve_role(session, user, organization_id)
    if role in _MANAGE_ROLES or role == "ASSISTANT":
        return role, None, None
    if role == "TEACHER":
        group_ids = await core_service._teacher_group_ids(
            session, organization_id, user.id
        )
        student_ids = await core_service._teacher_student_ids(
            session, organization_id, user.id
        )
        return role, group_ids, student_ids
    raise ApiError(
        403,
        "forbidden",
        "You do not have permission for this resource.",
    )


def _js_weekday(d: date) -> int:
    """JS Date.getDay() for a date: 0=Sunday .. 6=Saturday."""
    return (d.weekday() + 1) % 7


def _week_bounds(today: date) -> tuple[date, date]:
    """The Egyptian week (Saturday..Friday) containing `today`."""
    start = today - timedelta(days=(today.weekday() + 2) % 7)
    return start, start + timedelta(days=6)


# --- business overview -----------------------------------------------------

async def _fee_balances(
    session: AsyncSession,
    organization_id: uuid.UUID,
    student_ids: set[uuid.UUID] | None,
) -> list[tuple[Fee, int, int]]:
    """(fee, paid, waived) for the scope's fees, newest due first.
    Phase 20A: a waiver reduces what is owed (it is not money
    collected), so it travels as its own column."""
    base, paid_col, waived_col = core_service._fees_paid_query(
        organization_id
    )
    if student_ids is not None:
        base = base.where(Fee.student_id.in_(student_ids))
    # Dec 13 scale fix: column-only rows (callers read only
    # student_id/amount/due_date). The hub calls this 3x per load;
    # full Fee ORM rows for 3,000 fees x3 was the hub's main cost.
    from types import SimpleNamespace

    stmt = base.with_only_columns(
        Fee.student_id,
        Fee.amount,
        Fee.due_date,
        paid_col.label("paid"),
        waived_col.label("waived"),
    ).order_by(Fee.due_date.asc().nulls_last(), Fee.created_at.desc(), Fee.id.desc())
    rows = (await session.execute(stmt)).all()
    return [
        (
            SimpleNamespace(
                student_id=row.student_id,
                amount=row.amount,
                due_date=row.due_date,
            ),
            int(row.paid),
            int(row.waived),
        )
        for row in rows
    ]


async def _business_overview(
    session: AsyncSession,
    organization_id: uuid.UUID,
    group_ids: set[uuid.UUID] | None,
    student_ids: set[uuid.UUID] | None,
    show_amounts: bool = True,
) -> dict:
    """Expected / collected / remaining money + who paid and who did
    not. Per-group money attributes a student's fees to every group
    they are currently enrolled in (a student in two groups counts in
    both — documented; the common case is one group per student, where
    the per-group rows sum exactly to the org totals)."""
    balances = await _fee_balances(session, organization_id, student_ids)
    expected = sum(f.amount for f, _, _ in balances)
    collected = sum(
        p for f, p, _ in balances
    )  # net payments (reversals are negative rows; waivers excluded)
    # Phase 20A: remaining subtracts waivers too — a waived fee is
    # settled, not still owed.
    remaining = sum(max(f.amount - p - w, 0) for f, p, w in balances)
    per_student_balance: dict[uuid.UUID, int] = {}
    per_student_due: dict[uuid.UUID, date | None] = {}
    for fee, paid, waived in balances:
        balance = fee.amount - paid - waived
        per_student_balance[fee.student_id] = (
            per_student_balance.get(fee.student_id, 0) + balance
        )
        if balance > 0 and fee.due_date is not None:
            current = per_student_due.get(fee.student_id)
            if current is None or fee.due_date < current:
                per_student_due[fee.student_id] = fee.due_date
    paid_students = sum(
        1 for b in per_student_balance.values() if b <= 0
    )
    unpaid_students = sum(1 for b in per_student_balance.values() if b > 0)
    today = date.today()
    top_unpaid_rows = sorted(
        (
            (sid, bal)
            for sid, bal in per_student_balance.items()
            if bal > 0
        ),
        key=lambda item: -item[1],
    )[:5]
    names = await core_service._student_names(
        session, organization_id, {sid for sid, _ in top_unpaid_rows}
    )
    codes = await _student_codes(
        session, organization_id, {sid for sid, _ in top_unpaid_rows}
    )
    top_unpaid = [
        {
            "student_id": sid,
            "full_name": names.get(sid),
            "code": codes.get(sid),
            "balance_piasters": bal,
            "due_date": per_student_due.get(sid),
            "days_overdue": (
                max(0, (today - per_student_due[sid]).days)
                if per_student_due.get(sid) is not None
                else None
            ),
        }
        for sid, bal in top_unpaid_rows
    ]
    # Per-group rollup. Dec 13 scale fix: per-student aggregates +
    # ONE enrollment-map query (was 1 query per group plus a full
    # balances scan per group — 60 groups x 3,000 fees).
    per_student_money: dict[uuid.UUID, list[int]] = {}
    for fee, paid, waived in balances:
        agg = per_student_money.setdefault(fee.student_id, [0, 0, 0])
        agg[0] += fee.amount
        agg[1] += paid
        agg[2] += max(fee.amount - paid - waived, 0)
    groups = await _scoped_groups(session, organization_id, group_ids)
    enrolled_by_group: dict[uuid.UUID, set[uuid.UUID]] = {}
    if groups:
        enrollment_rows = (
            await session.execute(
                select(GroupEnrollment.group_id, GroupEnrollment.student_id)
                .join(Student, Student.id == GroupEnrollment.student_id)
                .where(
                    GroupEnrollment.organization_id == organization_id,
                    GroupEnrollment.group_id.in_([g.id for g in groups]),
                    GroupEnrollment.ended_at.is_(None),
                    Student.deleted_at.is_(None),
                    Student.archived_at.is_(None),
                )
            )
        ).all()
        for gid, sid in enrollment_rows:
            enrolled_by_group.setdefault(gid, set()).add(sid)
    per_group: list[dict] = []
    for group in groups:
        enrolled = enrolled_by_group.get(group.id, set())
        if student_ids is not None:
            enrolled = enrolled & student_ids
        per_group.append(
            {
                "group_id": group.id,
                "name": group.name,
                "expected_piasters": sum(
                    per_student_money.get(sid, [0, 0, 0])[0]
                    for sid in enrolled
                ),
                "collected_piasters": sum(
                    per_student_money.get(sid, [0, 0, 0])[1]
                    for sid in enrolled
                ),
                "remaining_piasters": sum(
                    per_student_money.get(sid, [0, 0, 0])[2]
                    for sid in enrolled
                ),
                "paid_students": sum(
                    1
                    for sid in enrolled
                    if per_student_balance.get(sid, 0) <= 0
                    and sid in per_student_balance
                ),
                "unpaid_students": sum(
                    1
                    for sid in enrolled
                    if per_student_balance.get(sid, 0) > 0
                ),
            }
        )
    overview = {
        "expected_piasters": expected,
        "collected_piasters": collected,
        "remaining_piasters": remaining,
        "paid_students": paid_students,
        "unpaid_students": unpaid_students,
        "per_group": per_group,
        "top_unpaid": top_unpaid,
    }
    if not show_amounts:
        # Dec 12: supervision keeps paid/unpaid counts + who is
        # unpaid (by due date); every amount becomes None. Re-sort
        # top_unpaid by due date so ordering leaks no balance size.
        overview["top_unpaid"] = sorted(
            top_unpaid,
            key=lambda r: (r["due_date"] is None, r["due_date"]),
        )
        overview = redact_money(overview)
    return overview


async def _student_codes(
    session: AsyncSession,
    organization_id: uuid.UUID,
    student_ids: set[uuid.UUID],
) -> dict[uuid.UUID, str | None]:
    if not student_ids:
        return {}
    rows = (
        await session.execute(
            select(Student.id, Student.code).where(
                Student.organization_id == organization_id,
                Student.id.in_(student_ids),
            )
        )
    ).all()
    return {row[0]: row[1] for row in rows}


async def _scoped_groups(
    session: AsyncSession,
    organization_id: uuid.UUID,
    group_ids: set[uuid.UUID] | None,
) -> list[Group]:
    stmt = scoped_select(Group, organization_id).where(
        Group.deleted_at.is_(None)
    )
    if group_ids is not None:
        if not group_ids:
            return []
        stmt = stmt.where(Group.id.in_(group_ids))
    rows = (
        await session.execute(stmt.order_by(Group.created_at))
    ).scalars().all()
    return list(rows)


# --- today's sessions ------------------------------------------------------

async def _today_sessions(
    session: AsyncSession,
    organization_id: uuid.UUID,
    group_ids: set[uuid.UUID] | None,
    today: date,
) -> tuple[list[dict], list[dict]]:
    """(scheduled today ordered by start time, unscheduled groups).
    Each row carries whether attendance was already recorded today."""
    groups = await _scoped_groups(session, organization_id, group_ids)
    if not groups:
        return [], []
    by_id = {g.id: g for g in groups}
    schedules = await core_service._group_schedules_map(
        session, organization_id, [g.id for g in groups]
    )
    counts = await core_service._group_student_counts(
        session, organization_id, [g.id for g in groups]
    )
    weekday = _js_weekday(today)
    recorded_rows = (
        await session.execute(
            select(AttendanceRecord.group_id)
            .where(
                AttendanceRecord.organization_id == organization_id,
                AttendanceRecord.session_date == today,
                AttendanceRecord.group_id.in_(by_id.keys()),
            )
            .distinct()
        )
    ).scalars().all()
    recorded = set(recorded_rows)
    scheduled: list[dict] = []
    unscheduled: list[dict] = []
    for group in groups:
        todays = [
            s for s in schedules.get(group.id, []) if s["weekday"] == weekday
        ]
        base = {
            "group_id": group.id,
            "name": group.name,
            "grade_level": group.grade_level,
            "student_count": counts.get(group.id, 0),
            "recorded": group.id in recorded,
        }
        if todays:
            for slot in sorted(todays, key=lambda s: s["start_time"]):
                scheduled.append(
                    {
                        **base,
                        "start_time": slot["start_time"],
                        "end_time": slot["end_time"],
                    }
                )
        else:
            unscheduled.append(base)
    scheduled.sort(key=lambda s: (s["start_time"], s["name"]))
    return scheduled, unscheduled


# --- alerts & follow-up ----------------------------------------------------

async def _late_payers(
    session: AsyncSession,
    organization_id: uuid.UUID,
    student_ids: set[uuid.UUID] | None,
    today: date,
    limit: int = 5,
    show_amounts: bool = True,
) -> list[dict]:
    """Fees past due with a balance left, most overdue first."""
    balances = await _fee_balances(session, organization_id, student_ids)
    per_student: dict[uuid.UUID, dict] = {}
    for fee, paid, waived in balances:
        balance = fee.amount - paid - waived
        if balance <= 0 or fee.due_date is None or fee.due_date >= today:
            continue
        days = (today - fee.due_date).days
        current = per_student.get(fee.student_id)
        if current is None or days > current["days_overdue"]:
            per_student[fee.student_id] = {
                "student_id": fee.student_id,
                "balance_piasters": balance,
                "due_date": fee.due_date,
                "days_overdue": days,
            }
        else:
            current["balance_piasters"] += balance
    rows = sorted(
        per_student.values(), key=lambda r: -r["days_overdue"]
    )[:limit]
    names = await core_service._student_names(
        session, organization_id, {r["student_id"] for r in rows}
    )
    codes = await _student_codes(
        session, organization_id, {r["student_id"] for r in rows}
    )
    out = [
        {
            "student_id": r["student_id"],
            "full_name": names.get(r["student_id"]),
            "code": codes.get(r["student_id"]),
            "balance_piasters": r["balance_piasters"],
            "due_date": r["due_date"],
            "days_overdue": r["days_overdue"],
        }
        for r in rows
    ]
    return out if show_amounts else redact_money(out)


async def _many_absences(
    session: AsyncSession,
    organization_id: uuid.UUID,
    student_ids: set[uuid.UUID] | None,
    today: date,
    limit: int = 5,
) -> list[dict]:
    """Students with 3+ absences in the last 30 days, worst first."""
    since = today - timedelta(days=_MANY_ABSENCES_DAYS)
    stmt = (
        select(
            AttendanceRecord.student_id,
            func.count().label("absences"),
        )
        .where(
            AttendanceRecord.organization_id == organization_id,
            AttendanceRecord.status == "absent",
            AttendanceRecord.session_date >= since,
        )
        .group_by(AttendanceRecord.student_id)
        .having(func.count() >= _MANY_ABSENCES_MIN)
        .order_by(func.count().desc())
        .limit(limit)
    )
    if student_ids is not None:
        if not student_ids:
            return []
        stmt = stmt.where(AttendanceRecord.student_id.in_(student_ids))
    rows = (await session.execute(stmt)).all()
    names = await core_service._student_names(
        session, organization_id, {r[0] for r in rows}
    )
    codes = await _student_codes(
        session, organization_id, {r[0] for r in rows}
    )
    return [
        {
            "student_id": sid,
            "full_name": names.get(sid),
            "code": codes.get(sid),
            "absences_30d": int(count),
        }
        for sid, count in rows
    ]


async def _needs_follow_up(
    session: AsyncSession,
    organization_id: uuid.UUID,
    group_ids: set[uuid.UUID] | None,
    student_ids: set[uuid.UUID] | None,
    today: date,
    limit: int = 20,
    show_amounts: bool = True,
) -> list[dict]:
    """3+ absences in a row (the student's last records, any group)
    OR a late payment. Absences first, then late payers by days overdue."""
    # Candidates: students with any absence in the last 30 days.
    since = today - timedelta(days=_MANY_ABSENCES_DAYS)
    cand_stmt = (
        select(AttendanceRecord.student_id)
        .where(
            AttendanceRecord.organization_id == organization_id,
            AttendanceRecord.status == "absent",
            AttendanceRecord.session_date >= since,
        )
        .distinct()
    )
    if student_ids is not None:
        if not student_ids:
            cand_ids: set[uuid.UUID] = set()
        else:
            cand_stmt = cand_stmt.where(
                AttendanceRecord.student_id.in_(student_ids)
            )
            cand_ids = set((await session.execute(cand_stmt)).scalars().all())
    else:
        cand_ids = set((await session.execute(cand_stmt)).scalars().all())
    # Last 3 records per candidate (any group), newest first.
    consecutive: dict[uuid.UUID, int] = {}
    if cand_ids:
        rows = (
            await session.execute(
                select(
                    AttendanceRecord.student_id,
                    AttendanceRecord.status,
                    AttendanceRecord.session_date,
                )
                .where(
                    AttendanceRecord.organization_id == organization_id,
                    AttendanceRecord.student_id.in_(cand_ids),
                )
                .order_by(
                    AttendanceRecord.student_id,
                    AttendanceRecord.session_date.desc(),
                )
            )
        ).all()
        per_student: dict[uuid.UUID, list[str]] = {}
        for sid, status, _d in rows:
            per_student.setdefault(sid, []).append(status)
        for sid, statuses in per_student.items():
            streak = 0
            for status in statuses:
                if status == "absent":
                    streak += 1
                else:
                    break
            if streak >= _CONSECUTIVE_ABSENCES:
                consecutive[sid] = streak
    late = await _late_payers(
        session, organization_id, student_ids, today, limit=limit,
        show_amounts=show_amounts,
    )
    late_ids = {r["student_id"] for r in late}
    # Group name for display: the student's first current group.
    group_names = await _student_first_group_names(
        session, organization_id, set(consecutive) | late_ids
    )
    names = await core_service._student_names(
        session, organization_id, set(consecutive) | late_ids
    )
    codes = await _student_codes(
        session, organization_id, set(consecutive) | late_ids
    )
    items: list[dict] = []
    for sid, streak in sorted(
        consecutive.items(), key=lambda item: -item[1]
    ):
        items.append(
            {
                "student_id": sid,
                "full_name": names.get(sid),
                "code": codes.get(sid),
                "group_name": group_names.get(sid),
                "reason": "absences_3_consecutive",
                "detail": f"{streak} غياب متتالي",
            }
        )
    for row in late:
        if row["student_id"] in consecutive:
            continue
        items.append(
            {
                "student_id": row["student_id"],
                "full_name": row["full_name"],
                "code": row["code"],
                "group_name": group_names.get(row["student_id"]),
                "reason": "late_payment",
                "detail": (
                    f"متأخر {row['days_overdue']} يوم — "
                    f"متبقي {row['balance_piasters']} قرش"
                    if show_amounts
                    else f"متأخر {row['days_overdue']} يوم في الدفع"
                ),
            }
        )
    return items[:limit]


async def _student_first_group_names(
    session: AsyncSession,
    organization_id: uuid.UUID,
    student_ids: set[uuid.UUID],
) -> dict[uuid.UUID, str | None]:
    if not student_ids:
        return {}
    rows = (
        await session.execute(
            select(GroupEnrollment.student_id, Group.name)
            .join(Group, Group.id == GroupEnrollment.group_id)
            .where(
                GroupEnrollment.organization_id == organization_id,
                GroupEnrollment.student_id.in_(student_ids),
                GroupEnrollment.ended_at.is_(None),
                Group.deleted_at.is_(None),
            )
            .order_by(GroupEnrollment.created_at)
        )
    ).all()
    out: dict[uuid.UUID, str | None] = {}
    for sid, name in rows:
        out.setdefault(sid, name)
    return out


# --- pending homework & week summary ---------------------------------------

async def _pending_homework(
    session: AsyncSession,
    organization_id: uuid.UUID,
    group_ids: set[uuid.UUID] | None,
    is_assistant: bool,
) -> dict:
    """Submissions waiting to be graded. Assistants never grade
    homework (their one job is attendance / exam grades / fees), so
    they see an empty list here."""
    if is_assistant:
        return {"count": 0, "items": []}
    stmt = (
        select(
            Homework.id,
            Homework.title,
            Homework.due_date,
            Group.name,
            func.count(HomeworkSubmission.id).label("ungraded"),
        )
        .join(Group, Group.id == Homework.group_id)
        .join(
            HomeworkSubmission,
            and_(
                HomeworkSubmission.homework_id == Homework.id,
                HomeworkSubmission.status == "submitted",
            ),
        )
        .where(Homework.organization_id == organization_id)
        .group_by(Homework.id, Homework.title, Homework.due_date, Group.name)
        .order_by(Homework.due_date.asc().nulls_last())
    )
    if group_ids is not None:
        if not group_ids:
            return {"count": 0, "items": []}
        stmt = stmt.where(Homework.group_id.in_(group_ids))
    rows = (await session.execute(stmt)).all()
    items = [
        {
            "homework_id": row[0],
            "title": row[1],
            "due_date": row[2],
            "group_name": row[3],
            "ungraded_count": int(row[4]),
        }
        for row in rows
    ]
    return {"count": sum(i["ungraded_count"] for i in items), "items": items}


async def _week_summary(
    session: AsyncSession,
    organization_id: uuid.UUID,
    group_ids: set[uuid.UUID] | None,
    student_ids: set[uuid.UUID] | None,
    today: date,
) -> dict:
    """Sessions held this week (Sat..Fri), attendance rate, and money
    collected this week. Assistants get the sessions/rate but no
    money (collected is None for them)."""
    week_start, week_end = _week_bounds(today)
    rec_stmt = select(AttendanceRecord).where(
        AttendanceRecord.organization_id == organization_id,
        AttendanceRecord.session_date >= week_start,
        AttendanceRecord.session_date <= week_end,
    )
    if group_ids is not None:
        if not group_ids:
            sessions, total, present = 0, 0, 0
        else:
            rec_stmt = rec_stmt.where(
                AttendanceRecord.group_id.in_(group_ids)
            )
            rows = (await session.execute(rec_stmt)).scalars().all()
            sessions = len({(r.group_id, r.session_date) for r in rows})
            total = len(rows)
            present = sum(
                1 for r in rows if r.status in ("present", "late")
            )
    else:
        rows = (await session.execute(rec_stmt)).scalars().all()
        sessions = len({(r.group_id, r.session_date) for r in rows})
        total = len(rows)
        present = sum(1 for r in rows if r.status in ("present", "late"))
    rate = round(100.0 * present / total, 1) if total else None
    return {
        "week_start": week_start,
        "week_end": week_end,
        "sessions": sessions,
        "attendance_rate_pct": rate,
        "collected_piasters": None,  # filled by the caller when allowed
    }


async def _week_collected(
    session: AsyncSession,
    organization_id: uuid.UUID,
    student_ids: set[uuid.UUID] | None,
    week_start: date,
    week_end: date,
) -> int:
    stmt = select(func.coalesce(func.sum(Payment.amount), 0)).where(
        Payment.organization_id == organization_id,
        Payment.received_at >= datetime.combine(week_start, time.min, tzinfo=UTC),
        Payment.received_at
        < datetime.combine(week_end + timedelta(days=1), time.min, tzinfo=UTC),
    )
    if student_ids is not None:
        if not student_ids:
            return 0
        stmt = stmt.where(Payment.student_id.in_(student_ids))
    return int((await session.execute(stmt)).scalar_one())


async def _assistants_list(
    session: AsyncSession, organization_id: uuid.UUID
) -> list[dict]:
    rows = (
        await session.execute(
            select(OrganizationMembership, User)
            .join(User, User.id == OrganizationMembership.user_id)
            .where(
                OrganizationMembership.organization_id == organization_id,
                OrganizationMembership.role == "ASSISTANT",
            )
            .order_by(OrganizationMembership.created_at)
        )
    ).all()
    return [
        {
            "user_id": m.user_id,
            "email": u.email,
            "full_name": u.full_name,
            "assistant_job": m.assistant_job,
        }
        for m, u in rows
    ]


# --- hub -------------------------------------------------------------------

# First-run journey: the day-one checklist, in the order a stranger
# teacher actually does them. Derived live from existence — no
# stored onboarding state to drift out of sync with reality.
_ONBOARDING_STEPS = (
    "create_group",
    "add_student",
    "record_attendance",
    "create_fee",
    "assign_homework",
    "share_invite_link",
)


async def _onboarding(
    session: AsyncSession,
    organization_id: uuid.UUID,
    group_ids: set[uuid.UUID] | None,
    student_ids: set[uuid.UUID] | None,
) -> dict:
    """Empty-state / first-run signal for the hub.

    A brand-new org previously returned all-zero sections with no
    hint what to do first — indistinguishable from a broken page.
    Each step is done when at least one such row exists in the
    caller's hub scope (org-wide for owner/admin/assistant, own
    groups/students for a teacher), so the checklist never leaks
    another teacher's progress. ``next_step`` is the first undone
    step, or None when the center is fully set up."""

    async def _exists(stmt) -> bool:
        return (
            await session.execute(stmt.limit(1))
        ).scalar_one_or_none() is not None

    def _scoped(model, ids, column):
        stmt = scoped_select(model, organization_id)
        if ids is not None:
            if not ids:
                return None
            stmt = stmt.where(column.in_(ids))
        return stmt

    checks: dict[str, bool] = {}
    stmt = _scoped(Group, group_ids, Group.id)
    checks["create_group"] = stmt is not None and await _exists(
        stmt.where(Group.deleted_at.is_(None))
    )
    stmt = _scoped(Student, student_ids, Student.id)
    checks["add_student"] = stmt is not None and await _exists(
        stmt.where(Student.deleted_at.is_(None))
    )
    for key, model in (
        ("record_attendance", AttendanceRecord),
        ("assign_homework", Homework),
        ("share_invite_link", StudentInvite),
    ):
        stmt = _scoped(model, group_ids, model.group_id)
        checks[key] = stmt is not None and await _exists(stmt)
    stmt = _scoped(Fee, student_ids, Fee.student_id)
    checks["create_fee"] = stmt is not None and await _exists(stmt)

    steps = [
        {"key": key, "done": checks[key]} for key in _ONBOARDING_STEPS
    ]
    completed = sum(1 for s in steps if s["done"])
    next_step = next((s["key"] for s in steps if not s["done"]), None)
    return {
        "steps": steps,
        "completed": completed,
        "total": len(steps),
        "next_step": next_step,
        "is_complete": next_step is None,
    }


async def get_hub(
    session: AsyncSession, *, user: User, organization_id: uuid.UUID
) -> dict:
    """The whole TeacherHome payload in one call (GET /teacher/hub)."""
    role, group_ids, student_ids = await _hub_scope(
        session, user, organization_id
    )
    today = date.today()
    is_assistant = role == "ASSISTANT"
    # Dec 12 payment privacy: only the OWNER sees amounts. Admin /
    # teacher / assistant supervision sees who paid (counts +
    # unpaid names + due dates) with every amount None.
    show_amounts = role == "ORGANIZATION_OWNER"
    business = await _business_overview(
        session, organization_id, group_ids, student_ids,
        show_amounts=show_amounts,
    )
    scheduled, unscheduled = await _today_sessions(
        session, organization_id, group_ids, today
    )
    late_payers = await _late_payers(
        session, organization_id, student_ids, today,
        show_amounts=show_amounts,
    )
    many_absences = await _many_absences(
        session, organization_id, student_ids, today
    )
    follow_up = await _needs_follow_up(
        session, organization_id, group_ids, student_ids, today,
        show_amounts=show_amounts,
    )
    pending = await _pending_homework(
        session, organization_id, group_ids, is_assistant
    )
    week = await _week_summary(
        session, organization_id, group_ids, student_ids, today
    )
    if show_amounts:
        week["collected_piasters"] = await _week_collected(
            session,
            organization_id,
            student_ids,
            week["week_start"],
            week["week_end"],
        )
    assistants = (
        await _assistants_list(session, organization_id)
        if role in _MANAGE_ROLES
        else []
    )
    onboarding = await _onboarding(
        session, organization_id, group_ids, student_ids
    )
    return {
        "onboarding": onboarding,
        "business": business,
        "today_sessions": scheduled,
        "unscheduled_groups": unscheduled,
        "alerts": {
            "late_payers": late_payers,
            "many_absences": many_absences,
        },
        "needs_follow_up": follow_up,
        "pending_homework": pending,
        "week_summary": week,
        "assistants": assistants,
    }


# --- student file ----------------------------------------------------------

async def get_student_file(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID,
    # Phase 21B: the parent home shows the FULL attendance history
    # from day one, so the caller may ask for more than the default
    # 30 recent records (clamped to 500).
    attendance_limit: int = 30,
) -> dict:
    """The full student file in one click (POST_PUSH_PLAN.md §5):
    attendance/absence, exams/grades, fees, homework, lessons,
    notes. Same read scoping as get_student."""
    student = await load_org_row(session, Student, student_id, organization_id)
    if student.deleted_at is not None:
        raise ApiError(404, "not_found", "Student not found.")
    await core_service._student_access(
        session, user=user, organization_id=organization_id, student=student
    )
    groups_rows = (
        await session.execute(
            select(Group)
            .join(
                GroupEnrollment,
                GroupEnrollment.group_id == Group.id,
            )
            .where(
                GroupEnrollment.organization_id == organization_id,
                GroupEnrollment.student_id == student.id,
                GroupEnrollment.ended_at.is_(None),
                Group.deleted_at.is_(None),
            )
            .order_by(Group.created_at)
        )
    ).scalars().all()
    attendance_rows = (
        await session.execute(
            select(AttendanceRecord)
            .where(
                AttendanceRecord.organization_id == organization_id,
                AttendanceRecord.student_id == student.id,
            )
            .order_by(AttendanceRecord.session_date.desc())
            .limit(max(1, min(attendance_limit, 500)))
        )
    ).scalars().all()
    group_names = {
        g.id: g.name
        for g in (
            await session.execute(
                select(Group).where(
                    Group.organization_id == organization_id,
                )
            )
        ).scalars().all()
    }
    att_counts = (
        await session.execute(
            select(AttendanceRecord.status, func.count())
            .where(
                AttendanceRecord.organization_id == organization_id,
                AttendanceRecord.student_id == student.id,
            )
            .group_by(AttendanceRecord.status)
        )
    ).all()
    counts = {status: int(n) for status, n in att_counts}
    total_att = sum(counts.values())
    att_rate = (
        round(
            100.0
            * (counts.get("present", 0) + counts.get("late", 0))
            / total_att,
            1,
        )
        if total_att
        else None
    )
    results_rows = (
        await session.execute(
            select(ExamResult, Exam)
            .join(Exam, Exam.id == ExamResult.exam_id)
            .where(
                ExamResult.organization_id == organization_id,
                ExamResult.student_id == student.id,
            )
            .order_by(Exam.exam_date.desc().nulls_last())
        )
    ).all()
    fees_rows = await _student_file_fees(
        session,
        user=user,
        organization_id=organization_id,
        student=student,
    )
    # Homework: every assignment of the student's ACTIVE groups
    # (even before any submission — state derives to 'missing'),
    # PLUS any homework this student already submitted to, so
    # history survives a transfer out of the group. The submission
    # is LEFT-joined for this student only; org scoping on every
    # table keeps tenant isolation.
    active_group_ids = (
        select(GroupEnrollment.group_id)
        .join(Group, Group.id == GroupEnrollment.group_id)
        .where(
            GroupEnrollment.organization_id == organization_id,
            GroupEnrollment.student_id == student.id,
            GroupEnrollment.ended_at.is_(None),
            Group.organization_id == organization_id,
            Group.deleted_at.is_(None),
        )
    )
    has_submission = (
        select(HomeworkSubmission.id)
        .where(
            HomeworkSubmission.organization_id == organization_id,
            HomeworkSubmission.student_id == student.id,
            HomeworkSubmission.homework_id == Homework.id,
        )
        .correlate(Homework)
        .exists()
    )
    subs_rows = (
        await session.execute(
            select(Homework, HomeworkSubmission)
            .outerjoin(
                HomeworkSubmission,
                and_(
                    HomeworkSubmission.homework_id == Homework.id,
                    HomeworkSubmission.organization_id == organization_id,
                    HomeworkSubmission.student_id == student.id,
                ),
            )
            .where(
                Homework.organization_id == organization_id,
                or_(
                    Homework.group_id.in_(active_group_ids),
                    has_submission,
                ),
            )
            .order_by(Homework.due_date.desc().nulls_last())
            .limit(50)
        )
    ).all()
    # Teacher notes are staff-internal: a STUDENT/PARENT reading
    # their own file gets every other section but never the notes.
    viewer_role = await core_service._resolve_role(
        session, user, organization_id
    )
    notes = (
        await list_notes(
            session, user=user, organization_id=organization_id,
            student_id=student.id,
        )
        if viewer_role not in ("STUDENT", "PARENT")
        else []
    )
    # Gap wave: submission files live in homework_submission_files;
    # the student file flags availability + the latest file's type,
    # plus the two-state mark.
    hw_files = await core_service._submission_files(
        session,
        organization_id,
        [sub.id for _hw, sub in subs_rows if sub is not None],
    )
    homework_out = []
    for hw, sub in subs_rows:
        files = hw_files.get(sub.id, []) if sub is not None else []
        homework_out.append(
            {
                "homework_id": hw.id,
                "title": hw.title,
                "due_date": hw.due_date,
                "status": sub.status if sub is not None else None,
                "grade": sub.grade if sub is not None else None,
                "total_marks": hw.total_marks,
                "feedback": sub.feedback if sub is not None else None,
                # Phase 20C + gap wave: files are flagged here
                # (opened from Homework); latest file wins the type.
                "mark": sub.mark if sub is not None else None,
                "state": core_service._homework_state(sub, bool(files)),
                "file_count": len(files),
                "file_available": bool(files)
                or (sub is not None and sub.file_storage_key is not None),
                "file_mime_type": (
                    files[-1].mime_type
                    if files
                    else (sub.file_mime_type if sub is not None else None)
                ),
                "file_original_name": (
                    files[-1].original_name
                    if files
                    else (
                        sub.file_original_name if sub is not None else None
                    )
                ),
            }
        )
    return {
        "student": core_service._student_out(
            student, viewer_role=viewer_role
        ),
        "groups": [
            {"id": g.id, "name": g.name, "grade_level": g.grade_level}
            for g in groups_rows
        ],
        "attendance": {
            "present": counts.get("present", 0),
            "absent": counts.get("absent", 0),
            "late": counts.get("late", 0),
            "total": total_att,
            "rate_pct": att_rate,
            "recent": [
                {
                    "session_date": r.session_date,
                    "status": r.status,
                    "group_name": group_names.get(r.group_id),
                }
                for r in attendance_rows
            ],
        },
        "exams": [
            {
                "exam_id": exam.id,
                "title": exam.title,
                "total_marks": exam.total_marks,
                "exam_date": exam.exam_date,
                "marks": result.marks,
            }
            for result, exam in results_rows
        ],
        "fees": fees_rows,
        "homework": homework_out,
        "notes": notes,
    }


async def _student_file_fees(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student: Student,
) -> list[dict]:
    """Fees section of the student file (Dec 12 payment privacy).

    One path through core.list_fees, whose read scope now covers
    every role: OWNER full amounts; ADMIN/ASSISTANT org-wide
    status-only; TEACHER status-only for their own students (the
    file's _student_access already verified this student is
    theirs); STUDENT/PARENT their own amounts."""
    fees_rows, _ = await core_service.list_fees(
        session,
        user=user,
        organization_id=organization_id,
        student_id=student.id,
        page=1,
        per_page=50,
    )
    return fees_rows


# --- teacher notes ---------------------------------------------------------

def _note_out(note: StudentNote, teacher_name: str | None = None) -> dict:
    return {
        "id": note.id,
        "organization_id": note.organization_id,
        "student_id": note.student_id,
        "teacher_user_id": note.teacher_user_id,
        "teacher_name": teacher_name,
        "note": note.note,
        "created_at": note.created_at,
        "updated_at": note.updated_at,
    }


async def _note_write_scope(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student: Student,
) -> None:
    """Notes are written by OWNER/ADMIN or the student's own teacher.
    Assistants never write notes (one job only)."""
    role = await core_service._resolve_role(session, user, organization_id)
    if role in _MANAGE_ROLES:
        return
    if role == "TEACHER":
        allowed = await core_service._teacher_student_ids(
            session, organization_id, user.id
        )
        if student.id in allowed:
            return
    raise ApiError(
        403,
        "forbidden",
        "You do not have permission to write notes for this student.",
    )


async def create_note(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID,
    note: str,
) -> dict:
    student = await load_org_row(session, Student, student_id, organization_id)
    if student.deleted_at is not None:
        raise ApiError(404, "not_found", "Student not found.")
    await _note_write_scope(
        session, user=user, organization_id=organization_id, student=student
    )
    await require_writes_allowed(session, organization_id)
    text = note.strip()
    if not text or len(text) > 2000:
        raise ApiError(
            422, "validation_error", "note must be 1-2000 characters."
        )
    row = StudentNote(
        organization_id=organization_id,
        student_id=student.id,
        teacher_user_id=user.id,
        note=text,
    )
    session.add(row)
    await log_audit(
        session,
        action="student.note_created",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="student",
        target_id=student.id,
        details={},
    )
    await session.commit()
    await session.refresh(row)
    return _note_out(row, user.full_name)


async def list_notes(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID,
    page: int = 1,
    per_page: int = 20,
) -> list[dict]:
    student = await load_org_row(session, Student, student_id, organization_id)
    if student.deleted_at is not None:
        raise ApiError(404, "not_found", "Student not found.")
    # Staff only (OWNER/ADMIN, the student's own teacher via
    # _student_access, or an assistant — assistants may read notes,
    # never write them). STUDENT/PARENT must never see teacher
    # notes, not even about themselves / their child.
    role = await core_service._resolve_role(
        session, user, organization_id
    )
    if role in ("STUDENT", "PARENT"):
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to read teacher notes.",
        )
    await core_service._student_access(
        session, user=user, organization_id=organization_id, student=student
    )
    rows = (
        await session.execute(
            select(StudentNote)
            .where(
                StudentNote.organization_id == organization_id,
                StudentNote.student_id == student.id,
            )
            .order_by(StudentNote.created_at.desc())
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).scalars().all()
    names: dict[uuid.UUID, str] = {}
    if rows:
        users = (
            await session.execute(
                select(User.id, User.full_name).where(
                    User.id.in_({r.teacher_user_id for r in rows})
                )
            )
        ).all()
        names = {row[0]: row[1] for row in users}
    return [
        _note_out(r, names.get(r.teacher_user_id)) for r in rows
    ]


async def update_note(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    note_id: uuid.UUID,
    note: str,
) -> dict:
    row = await load_org_row(session, StudentNote, note_id, organization_id)
    role = await core_service._resolve_role(session, user, organization_id)
    if role not in _MANAGE_ROLES and row.teacher_user_id != user.id:
        raise ApiError(
            403,
            "forbidden",
            "You can only edit your own notes.",
        )
    await require_writes_allowed(session, organization_id)
    text = note.strip()
    if not text or len(text) > 2000:
        raise ApiError(
            422, "validation_error", "note must be 1-2000 characters."
        )
    row.note = text
    await log_audit(
        session,
        action="student.note_updated",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="student",
        target_id=row.student_id,
        details={"note_id": str(row.id)},
    )
    await session.commit()
    await session.refresh(row)
    return _note_out(row, user.full_name)


async def delete_note(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    note_id: uuid.UUID,
) -> None:
    row = await load_org_row(session, StudentNote, note_id, organization_id)
    role = await core_service._resolve_role(session, user, organization_id)
    if role not in _MANAGE_ROLES and row.teacher_user_id != user.id:
        raise ApiError(
            403,
            "forbidden",
            "You can only delete your own notes.",
        )
    await require_writes_allowed(session, organization_id)
    await log_audit(
        session,
        action="student.note_deleted",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="student",
        target_id=row.student_id,
        details={"note_id": str(row.id)},
    )
    await session.delete(row)
    await session.commit()


# --- invite links ----------------------------------------------------------

_INVITE_TTL_DAYS = 30


def _invite_out(
    invite: StudentInvite,
    group_name: str | None = None,
    raw_token: str | None = None,
) -> dict:
    # Phase A (M1): the raw token exists only in the create
    # response. List/revoke return token/url as None — the link
    # cannot be re-displayed from the stored hash; create a fresh
    # invite to re-share.
    return {
        "id": invite.id,
        "organization_id": invite.organization_id,
        "student_id": invite.student_id,
        "group_id": invite.group_id,
        "group_name": group_name,
        "token": raw_token,
        "url": f"/invite/{raw_token}" if raw_token else None,
        "expires_at": invite.expires_at,
        "used_at": invite.used_at,
        "revoked_at": invite.revoked_at,
        "created_at": invite.created_at,
    }


async def _invite_create_scope(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group: Group,
) -> None:
    """OWNER/ADMIN, or the group's own teacher."""
    role = await core_service._resolve_role(session, user, organization_id)
    if role in _MANAGE_ROLES:
        return
    if role == "TEACHER" and group.teacher_user_id == user.id:
        return
    raise ApiError(
        403,
        "forbidden",
        "You do not have permission to create invites for this group.",
    )


async def create_invite(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID,
    student_id: uuid.UUID | None = None,
) -> dict:
    group = await load_org_row(session, Group, group_id, organization_id)
    if group.deleted_at is not None:
        raise ApiError(404, "not_found", "Group not found.")
    await _invite_create_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    await require_writes_allowed(session, organization_id)
    if student_id is not None:
        student = await load_org_row(
            session, Student, student_id, organization_id
        )
        if student.deleted_at is not None:
            raise ApiError(404, "not_found", "Student not found.")
    raw_token = secrets.token_urlsafe(24)
    invite = StudentInvite(
        organization_id=organization_id,
        student_id=student_id,
        group_id=group.id,
        token_hash=hash_token(raw_token),
        created_by=user.id,
        expires_at=datetime.now(UTC)
        + timedelta(days=_INVITE_TTL_DAYS),
    )
    session.add(invite)
    await log_audit(
        session,
        action="student.invite_created",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="student_invite",
        target_id=invite.id,
        details={
            "group_id": str(group.id),
            "student_id": str(student_id) if student_id else None,
        },
    )
    await session.commit()
    await session.refresh(invite)
    return _invite_out(invite, group.name, raw_token=raw_token)


async def list_invites(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID | None = None,
    group_id: uuid.UUID | None = None,
    page: int = 1,
    per_page: int = 20,
) -> list[dict]:
    role = await core_service._resolve_role(session, user, organization_id)
    stmt = scoped_select(StudentInvite, organization_id).order_by(
        StudentInvite.created_at.desc()
    )
    if student_id is not None:
        stmt = stmt.where(StudentInvite.student_id == student_id)
    if group_id is not None:
        group = await load_org_row(session, Group, group_id, organization_id)
        if role == "TEACHER" and group.teacher_user_id != user.id:
            raise ApiError(
                403,
                "forbidden",
                "You do not have permission for this group.",
            )
        stmt = stmt.where(StudentInvite.group_id == group_id)
    elif role == "TEACHER":
        own = await core_service._teacher_group_ids(
            session, organization_id, user.id
        )
        if not own:
            return []
        stmt = stmt.where(StudentInvite.group_id.in_(own))
    elif role not in _MANAGE_ROLES:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to list invites.",
        )
    rows = (
        await session.execute(
            stmt.offset((page - 1) * per_page).limit(per_page)
        )
    ).scalars().all()
    names = {}
    if rows:
        groups = (
            await session.execute(
                select(Group.id, Group.name).where(
                    Group.organization_id == organization_id,
                    Group.id.in_({r.group_id for r in rows}),
                )
            )
        ).all()
        names = {row[0]: row[1] for row in groups}
    return [_invite_out(r, names.get(r.group_id)) for r in rows]


async def revoke_invite(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    invite_id: uuid.UUID,
) -> dict:
    invite = await load_org_row(
        session, StudentInvite, invite_id, organization_id
    )
    group = await load_org_row(
        session, Group, invite.group_id, organization_id
    )
    await _invite_create_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    await require_writes_allowed(session, organization_id)
    if invite.revoked_at is None:
        invite.revoked_at = datetime.now(UTC)
        await log_audit(
            session,
            action="student.invite_revoked",
            actor_user_id=user.id,
            organization_id=organization_id,
            target_type="student_invite",
            target_id=invite.id,
            details={},
        )
        await session.commit()
        await session.refresh(invite)
    return _invite_out(invite, group.name)


async def _load_invite_by_token(
    session: AsyncSession, token: str
) -> StudentInvite:
    """Public lookup. A wrong token is a 404; a dead token is a 410
    with a distinct code per state (used / revoked / expired) so the
    invite page can show the right Fusha message — the token is
    random, so telling the states apart leaks nothing enumerable."""
    row = (
        await session.execute(
            select(StudentInvite).where(
                StudentInvite.token_hash == hash_token(token)
            )
        )
    ).scalar_one_or_none()
    if row is None:
        raise ApiError(404, "invite_not_found", "Invite not found.")
    now = datetime.now(UTC)
    if row.used_at is not None:
        raise ApiError(410, "invite_used", "This invite was already used.")
    if row.revoked_at is not None:
        raise ApiError(410, "invite_revoked", "This invite was revoked.")
    if row.expires_at is not None and row.expires_at < now:
        raise ApiError(410, "invite_expired", "This invite has expired.")
    return row


async def get_public_invite(
    session: AsyncSession, *, token: str
) -> dict:
    """Public invite preview (no auth): just enough to render the
    registration page — org name, group name, grade. Never leaks
    student lists, money, or member data.

    The token IS the authorization (a random secret, like the signed
    video-watch token): it is looked up under the platform sentinel
    first, then the invite's own org context is set for the rest of
    the read — with no auth there is no org context yet, and RLS
    would otherwise hide the row (fail closed)."""
    from app.rls import set_org_context, set_platform_context

    await set_platform_context(session)
    invite = await _load_invite_by_token(session, token)
    await set_org_context(session, invite.organization_id)
    org = await session.get(Organization, invite.organization_id)
    group = await session.get(Group, invite.group_id)
    student_name = None
    if invite.student_id is not None:
        student = await session.get(Student, invite.student_id)
        student_name = student.full_name if student else None
    from app.consent import current_consent_payload

    return {
        "organization_name": org.name if org else None,
        "group_name": group.name if group else None,
        "grade_level": group.grade_level if group else None,
        "student_name": student_name,
        "expires_at": invite.expires_at,
        # Launch blocker: the registration page renders the current
        # guardian-consent text and must send its version back.
        "consent": current_consent_payload(),
    }


async def redeem_invite(
    session: AsyncSession,
    *,
    token: str,
    full_name: str,
    phone: str | None = None,
    parent_phone: str | None = None,
    guardian_name: str | None = None,
    guardian_phone: str | None = None,
    relationship: str | None = None,
    consent_version: str | None = None,
    consent_accepted: bool = False,
    whatsapp_opt_in: bool = False,
) -> dict:
    """Public redemption (no auth): the student registers their data
    and is auto-enrolled in the invite's group. One-shot — the invite
    is marked used in the same transaction as the enrollment, so a
    replayed request sees a 410 instead of creating a second record.

    The token IS the authorization (a random secret, like the signed
    video-watch token): looked up under the platform sentinel first,
    then the invite's own org context is set for the rest of the
    work — with no auth there is no org context yet, and RLS would
    otherwise hide every row (fail closed)."""
    from app.rls import set_org_context, set_platform_context

    await set_platform_context(session)
    invite = await _load_invite_by_token(session, token)
    await set_org_context(session, invite.organization_id)
    organization_id = invite.organization_id
    # Launch blocker: no guardian consent, no registration. Checked
    # after the token (a bad token stays a generic 404) and before
    # any write, so a refused redemption never burns the invite.
    from app.consent import validate_grant_inputs

    guardian_name_clean, guardian_phone_clean = validate_grant_inputs(
        guardian_name=guardian_name,
        guardian_phone=guardian_phone or parent_phone,
        consent_version=consent_version,
        consent_accepted=consent_accepted,
    )
    group = await load_org_row(
        session, Group, invite.group_id, organization_id
    )
    if group.deleted_at is not None:
        raise ApiError(410, "invite_revoked", "This invite was revoked.")
    name = core_service._validate_name(full_name)
    # Lock the invite row so two concurrent redemptions cannot both
    # pass the used_at check.
    await session.execute(
        select(StudentInvite)
        .where(StudentInvite.id == invite.id)
        .with_for_update()
    )
    await session.refresh(invite)
    if invite.used_at is not None:
        raise ApiError(410, "invite_used", "This invite was already used.")
    if invite.revoked_at is not None:
        raise ApiError(410, "invite_revoked", "This invite was revoked.")
    if invite.student_id is not None:
        student = await load_org_row(
            session, Student, invite.student_id, organization_id
        )
        if student.deleted_at is not None:
            raise ApiError(410, "invite_revoked", "This invite was revoked.")
    else:
        await require_growth_allowed(session, organization_id)
        await check_limit(session, organization_id, "students")
        branch_id = await resolve_branch_id(
            session, organization_id, group.branch_id
        )
        # Step 5: invite-registered students get an auto code.
        (auto_code,) = await core_service.generate_student_codes(
            session, organization_id
        )
        student = Student(
            organization_id=organization_id,
            branch_id=branch_id,
            full_name=name,
            grade_level=group.grade_level,
            phone=phone.strip() if phone else None,
            parent_phone=parent_phone.strip() if parent_phone else None,
            code=auto_code,
        )
        session.add(student)
        await session.flush()
    # Step 5: backfill a pre-existing codeless student too.
    await core_service.ensure_student_code(session, student)
    existing = (
        await session.execute(
            select(GroupEnrollment).where(
                GroupEnrollment.organization_id == organization_id,
                GroupEnrollment.group_id == group.id,
                GroupEnrollment.student_id == student.id,
                GroupEnrollment.ended_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if existing is None:
        session.add(
            GroupEnrollment(
                organization_id=organization_id,
                group_id=group.id,
                student_id=student.id,
            )
        )
    invite.used_at = datetime.now(UTC)
    # Guardian consent in the SAME transaction as the enrollment.
    from app.consent import record_grant

    if not student.parent_phone:
        student.parent_phone = guardian_phone_clean
    await record_grant(
        session,
        organization_id=organization_id,
        student=student,
        guardian_name=guardian_name_clean,
        guardian_phone=guardian_phone_clean,
        relationship=relationship,
        whatsapp_opt_in=whatsapp_opt_in,
        source="invite",
    )
    await log_audit(
        session,
        action="student.invite_redeemed",
        actor_user_id=None,
        organization_id=organization_id,
        target_type="student",
        target_id=student.id,
        details={"group_id": str(group.id)},
    )
    await session.commit()
    await session.refresh(student)
    return {
        "student_id": student.id,
        "full_name": student.full_name,
        "group_id": group.id,
        "group_name": group.name,
        "status": "ok",
    }


# --- duplicate group / exam --------------------------------------------------

async def duplicate_group(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID,
    name: str | None = None,
) -> dict:
    """Copy a group for the next term: same grade/teacher/branch/
    weekly schedule, NO enrollments (a new term has new students).
    OWNER/ADMIN, or the group's own teacher."""
    group = await load_org_row(session, Group, group_id, organization_id)
    if group.deleted_at is not None:
        raise ApiError(404, "not_found", "Group not found.")
    await core_service._group_access(
        session, user=user, organization_id=organization_id, group=group, write=True
    )
    await require_writes_allowed(session, organization_id)
    await require_growth_allowed(session, organization_id)
    await check_limit(session, organization_id, "groups")
    new_name = (
        name.strip()
        if name and name.strip()
        else f"{group.name} — نسخة"
    )
    new_group = Group(
        organization_id=organization_id,
        branch_id=group.branch_id,
        teacher_user_id=group.teacher_user_id,
        name=core_service._validate_name(new_name, "name"),
        grade_level=group.grade_level,
        schedule_note=group.schedule_note,
    )
    session.add(new_group)
    await session.flush()
    schedules = await core_service._group_schedules_map(
        session, organization_id, [group.id]
    )
    parsed = core_service._validate_schedules(
        schedules.get(group.id, [])
    )
    await core_service._replace_group_schedules(
        session, organization_id, new_group.id, parsed
    )
    await log_audit(
        session,
        action="group.duplicated",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="group",
        target_id=new_group.id,
        details={"source_group_id": str(group.id)},
    )
    await session.commit()
    await session.refresh(new_group)
    schedule_map = await core_service._group_schedules_map(
        session, organization_id, [new_group.id]
    )
    return core_service._group_out(
        new_group, 0, schedule_map.get(new_group.id, [])
    )


async def duplicate_exam(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    exam_id: uuid.UUID,
    title: str | None = None,
    exam_date: date | None = None,
) -> dict:
    """Copy an exam for the next term: same group/title/marks, NO
    results. Same write scope as creating an exam (OWNER/ADMIN, own
    teacher, or a grades-job assistant). Phase 19: the copy keeps
    the exam's mode and Forms URL, and a built-in MCQ exam's
    questions are copied too (no results — the copy is a fresh
    exam)."""
    exam = await load_org_row(session, Exam, exam_id, organization_id)
    group = None
    if exam.group_id is not None:
        group = await load_org_row(
            session, Group, exam.group_id, organization_id
        )
    await core_service._exam_write_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    await require_writes_allowed(session, organization_id)
    new_title = (
        title.strip()
        if title and title.strip()
        else f"{exam.title} — نسخة"
    )
    new_exam = Exam(
        organization_id=organization_id,
        group_id=exam.group_id,
        title=core_service._validate_name(new_title, "title"),
        total_marks=exam.total_marks,
        exam_date=exam_date,
        mode=exam.mode,
        forms_url=exam.forms_url,
        # Batch B: a copy starts as a draft, never live by accident.
        status="draft",
    )
    session.add(new_exam)
    await session.flush()
    question_count = 0
    if exam.mode == "mcq":
        source_questions = (
            await session.execute(
                select(ExamQuestion)
                .where(
                    ExamQuestion.organization_id == organization_id,
                    ExamQuestion.exam_id == exam.id,
                )
                .order_by(ExamQuestion.position)
            )
        ).scalars().all()
        for q in source_questions:
            session.add(
                ExamQuestion(
                    organization_id=organization_id,
                    exam_id=new_exam.id,
                    position=q.position,
                    question_text=q.question_text,
                    options=list(q.options),
                    correct_option=q.correct_option,
                )
            )
        question_count = len(source_questions)
        await session.flush()
    await log_audit(
        session,
        action="exam.duplicated",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="exam",
        target_id=new_exam.id,
        details={"source_exam_id": str(exam.id)},
    )
    await session.commit()
    await session.refresh(new_exam)
    return core_service._exam_out(
        new_exam, group.name if group else None, question_count
    )


# --- printable sheet -------------------------------------------------------

async def get_print_sheet(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID,
) -> dict:
    """Data for the printable attendance/grades sheet of one group:
    enrolled students (with codes), the last 8 session dates with
    each student's status, and the group's exams with each student's
    marks. The frontend renders it as a print-friendly page.

    Staff scope only: this is bulk peer data (every classmate's
    attendance + marks), so _group_access alone is NOT enough — it
    lets an enrolled STUDENT / linked PARENT read their group.
    Reuse the group-report export gate (OWNER/ADMIN, the group's
    teacher, or an assistant whose job is attendance/grades/all
    AND who is assigned to this group; no support-grant export),
    then _group_access for the teacher-own/delegation check."""
    group = await load_org_row(session, Group, group_id, organization_id)
    if group.deleted_at is not None:
        raise ApiError(404, "not_found", "Group not found.")
    await core_service.assert_group_report_export_scope(
        session, user=user, organization_id=organization_id,
        group_id=group.id,
    )
    await core_service._group_access(
        session, user=user, organization_id=organization_id, group=group
    )
    enrolled_ids = await core_service._enrolled_student_ids(
        session, organization_id, group.id
    )
    students = []
    if enrolled_ids:
        rows = (
            await session.execute(
                select(Student)
                .where(
                    Student.organization_id == organization_id,
                    Student.id.in_(enrolled_ids),
                    Student.deleted_at.is_(None),
                )
                .order_by(Student.full_name)
            )
        ).scalars().all()
        students = [
            {
                "student_id": s.id,
                "full_name": s.full_name,
                "code": s.code,
            }
            for s in rows
        ]
    session_dates = (
        await session.execute(
            select(AttendanceRecord.session_date)
            .where(
                AttendanceRecord.organization_id == organization_id,
                AttendanceRecord.group_id == group.id,
            )
            .distinct()
            .order_by(AttendanceRecord.session_date.desc())
            .limit(8)
        )
    ).scalars().all()
    session_dates = sorted(session_dates)
    attendance: dict[str, dict[str, str]] = {}
    if enrolled_ids and session_dates:
        recs = (
            await session.execute(
                select(AttendanceRecord)
                .where(
                    AttendanceRecord.organization_id == organization_id,
                    AttendanceRecord.group_id == group.id,
                    AttendanceRecord.session_date.in_(session_dates),
                )
            )
        ).scalars().all()
        for rec in recs:
            attendance.setdefault(str(rec.student_id), {})[
                rec.session_date.isoformat()
            ] = rec.status
    exams_rows = (
        await session.execute(
            select(Exam)
            .where(
                Exam.organization_id == organization_id,
                Exam.group_id == group.id,
            )
            .order_by(Exam.exam_date.desc().nulls_last())
            .limit(5)
        )
    ).scalars().all()
    exams = []
    for exam in exams_rows:
        results = (
            await session.execute(
                select(ExamResult)
                .where(
                    ExamResult.organization_id == organization_id,
                    ExamResult.exam_id == exam.id,
                )
            )
        ).scalars().all()
        exams.append(
            {
                "exam_id": exam.id,
                "title": exam.title,
                "total_marks": exam.total_marks,
                "exam_date": exam.exam_date,
                "marks": {
                    str(r.student_id): r.marks for r in results
                },
            }
        )
    return {
        "group": {
            "id": group.id,
            "name": group.name,
            "grade_level": group.grade_level,
        },
        "students": students,
        "session_dates": session_dates,
        "attendance": attendance,
        "exams": exams,
    }
