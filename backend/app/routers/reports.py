"""Report endpoints (Phase 13) — API_SPECIFICATION.md §2 (Reports &
audit) and docs/PHASE13_NOTIFICATIONS_REPORTS.md.

- GET /reports/students/{id}: full report for one student — their
  groups, attendance summary, grade summary, recent attendance, and
  (only for callers who may see this student's money: OWNER/ADMIN,
  the student themself, or their parent) the finance section.
- GET /reports/groups/{id}: full report for one group — the roster
  with per-student attendance rate + grade average, the group's exams,
  and (OWNER/ADMIN only) the finance totals. A STUDENT/PARENT caller
  sees only their own / linked children's roster rows.
- GET /audit-logs: the organization's audit trail, newest first.
  OWNER/ADMIN only (SUPER_ADMIN via an active time-limited support
  grant, RBAC rule 5). Platform-wide audit is a later addition.
"""

import uuid
from datetime import date, datetime

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app import core as core_service
from app.auth import get_current_user, rate_limit_dependency
from app.db import get_session
from app.errors import ApiError
from app.jobs import QueueUnavailable, create_job_row, enqueue_job
from app.models import User
from app.routers.attendance import AttendanceSummaryRow
from app.routers.exams import ExamOut, GradeSummaryRow
from app.routers.finance import FeeOut
from app.routers.students import StudentOut
from app.tenancy import require_org_member

router = APIRouter(prefix="/reports", tags=["reports"])
audit_router = APIRouter(prefix="/audit-logs", tags=["reports"])


class ReportGroupRow(BaseModel):
    id: uuid.UUID
    name: str
    grade_level: str


class StudentFinanceSection(BaseModel):
    # None for supervision (status-only, Dec 12 payment privacy).
    total_fees: int | None
    total_paid: int | None
    total_outstanding: int | None
    fees: list[FeeOut]


class StudentReportOut(BaseModel):
    student: StudentOut
    groups: list[ReportGroupRow]
    attendance: AttendanceSummaryRow
    grades: GradeSummaryRow
    recent_attendance: list[dict]
    finance: StudentFinanceSection | None


class RosterRow(BaseModel):
    student_id: uuid.UUID
    full_name: str
    grade_level: str
    attendance_rate: float | None
    attendance_total: int
    present: int
    absent: int
    late: int
    exams_taken: int
    average_percentage: float | None


class GroupFinanceSection(BaseModel):
    total_fees: int
    total_paid: int
    total_outstanding: int


class GroupReportOut(BaseModel):
    group: dict
    roster: list[RosterRow]
    exams: list[ExamOut]
    finance: GroupFinanceSection | None


class AuditLogOut(BaseModel):
    id: uuid.UUID
    organization_id: uuid.UUID | None
    actor_user_id: uuid.UUID | None
    actor_name: str | None = None
    action: str
    target_type: str | None
    target_id: uuid.UUID | None
    details: dict
    created_at: datetime


class AtRiskStudentOut(BaseModel):
    student_id: uuid.UUID
    full_name: str | None
    grade_level: str
    attendance_rate: float | None
    attendance_total: int
    present: int
    absent: int
    exams_taken: int
    average_percentage: float | None
    # 'low_attendance' (rate < 75%) and/or 'low_grades' (avg < 50%).
    reasons: list[str]


class GroupCompareFinanceOut(BaseModel):
    total_fees: int
    total_paid: int
    total_outstanding: int


class GroupCompareRowOut(BaseModel):
    group_id: uuid.UUID
    group_name: str
    grade_level: str
    student_count: int
    attendance_rate_pct: float | None
    average_percentage: float | None
    exams_taken: int
    finance: GroupCompareFinanceOut | None


class WeeklyTrendWeekOut(BaseModel):
    week_start: date
    week_end: date
    attendance_rate_pct: float | None
    sessions: int
    collected_piasters: int | None  # None for supervision


class WeeklyTopStudentOut(BaseModel):
    student_id: uuid.UUID
    full_name: str | None
    attendance_rate_pct: float
    sessions: int
    average_percentage: float | None


class WeeklyTrendOut(BaseModel):
    weeks: list[WeeklyTrendWeekOut]
    top_students: list[WeeklyTopStudentOut]


class AttentionGroupOut(BaseModel):
    group_id: uuid.UUID
    group_name: str
    grade_level: str


class AttentionStudentOut(BaseModel):
    student_id: uuid.UUID
    full_name: str
    grade_level: str


class AttentionExamOut(BaseModel):
    exam_id: uuid.UUID
    title: str
    group_id: uuid.UUID
    group_name: str | None
    missing_count: int


class AttentionOut(BaseModel):
    groups_without_video: list[AttentionGroupOut]
    students_without_fees: list[AttentionStudentOut]
    ungraded_exams: list[AttentionExamOut]


@router.get("/at-risk", response_model=list[AtRiskStudentOut])
async def at_risk(
    organization_id: uuid.UUID = Query(...),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
    _rate: None = Depends(rate_limit_dependency("report_at_risk")),
):
    """Phase 21B: students flagged by the at-risk thresholds
    (attendance < 75% and/or average < 50%). Advanced report:
    Gold+ entitlement (Dec 14 pricing); Silver keeps the basic
    student/group reports + export."""
    from app.subscriptions import require_entitlement

    await require_entitlement(session, organization_id, "reports")
    return await core_service.at_risk_students(
        session, user=user, organization_id=organization_id,
        page=page, per_page=per_page,
    )


@router.get("/groups/compare", response_model=list[GroupCompareRowOut])
async def compare_groups(
    organization_id: uuid.UUID = Query(...),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
    _rate: None = Depends(rate_limit_dependency("report_group")),
):
    """Phase 21B: attendance / grades / money side by side for the
    org's groups. Advanced report (Gold+)."""
    from app.subscriptions import require_entitlement

    await require_entitlement(session, organization_id, "reports")
    return await core_service.groups_compare(
        session, user=user, organization_id=organization_id,
        page=page, per_page=per_page,
    )


@router.get("/weekly-trend", response_model=WeeklyTrendOut)
async def weekly_trend(
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
    _rate: None = Depends(rate_limit_dependency("report_weekly_trend")),
):
    """Phase 21B: attendance rate + income over the last 4 Egyptian
    weeks, plus the top 3 students of the current week. Advanced
    report (Gold+)."""
    from app.subscriptions import require_entitlement

    await require_entitlement(session, organization_id, "reports")
    return await core_service.weekly_trend(
        session, user=user, organization_id=organization_id
    )


@router.get("/attention", response_model=AttentionOut)
async def attention(
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
    _rate: None = Depends(rate_limit_dependency("report_attention")),
):
    """Phase 21B: groups with no video, students with no fee
    recorded, exams with ungraded students. Advanced report
    (Gold+)."""
    from app.subscriptions import require_entitlement

    await require_entitlement(session, organization_id, "reports")
    return await core_service.attention_items(
        session, user=user, organization_id=organization_id
    )


class AuditLogPage(BaseModel):
    items: list[AuditLogOut]
    total: int
    page: int
    per_page: int


@router.get("/students/{student_id}", response_model=StudentReportOut)
async def student_report(
    student_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
    _rate: None = Depends(rate_limit_dependency("report_student")),
):
    report = await core_service.student_report(
        session,
        user=user,
        organization_id=organization_id,
        student_id=student_id,
    )
    return StudentReportOut(**report)


@router.get("/groups/{group_id}", response_model=GroupReportOut)
async def group_report(
    group_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
    _rate: None = Depends(rate_limit_dependency("report_group")),
):
    report = await core_service.group_report(
        session,
        user=user,
        organization_id=organization_id,
        group_id=group_id,
    )
    return GroupReportOut(**report)


class ReportExportJobOut(BaseModel):
    job_id: uuid.UUID
    status: str


@router.post(
    "/groups/{group_id}/export",
    response_model=ReportExportJobOut,
    status_code=202,
)
async def export_group_report(
    group_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
    _rate: None = Depends(rate_limit_dependency("report_group")),
):
    """Phase D: generate a group report in the background instead of
    building it in the request. Creates a ``background_jobs`` row and
    enqueues it; poll ``GET /api/v1/jobs/{job_id}`` — the finished
    report (JSON) is in the job's ``result``. If the queue (Redis) is
    unreachable the request fails with 503. The synchronous
    GET /reports/groups/{id} endpoint is unchanged."""
    # Membership first: it also sets the RLS org context, without
    # which the background_jobs INSERT is rejected by its WITH CHECK
    # policy.
    await require_org_member(session, user.id, organization_id)
    # Security gate (IDOR): authorize the GROUP before queueing —
    # membership alone let any member queue an export for another
    # org's (or another teacher's) group id and rely on the worker
    # to refuse later. The worker still re-checks via
    # core.group_report (defense in depth).
    from app.models import Group
    from app.tenancy import load_org_row

    group = await load_org_row(session, Group, group_id, organization_id)
    await core_service._group_access(
        session, user=user, organization_id=organization_id, group=group
    )
    # P0 export scope: stricter than the read gate above (support
    # grant / student / parent never export; assistant only an
    # assigned group inside their assigned function).
    await core_service.assert_group_report_export_scope(
        session, user=user, organization_id=organization_id,
        group_id=group_id,
    )
    row = await create_job_row(
        session,
        job_name="export_group_report_job",
        organization_id=organization_id,
        requested_by_user_id=user.id,
        payload={"group_id": str(group_id)},
    )
    await session.commit()
    try:
        await enqueue_job(
            "export_group_report_job",
            row.id,
            organization_id=str(organization_id),
            user_id=str(user.id),
            group_id=str(group_id),
        )
    except QueueUnavailable:
        await session.delete(row)
        await session.commit()
        raise ApiError(503, "queue_unavailable", "The background queue is unavailable. Try again later.")
    return ReportExportJobOut(job_id=row.id, status="queued")


@audit_router.get("", response_model=AuditLogPage)
async def audit_logs(
    organization_id: uuid.UUID = Query(...),
    action: str | None = Query(None),
    actor_user_id: uuid.UUID | None = Query(None),
    target_type: str | None = Query(None),
    date_from: date | None = Query(None),
    date_to: date | None = Query(None),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
    _rate: None = Depends(rate_limit_dependency("audit_logs")),
):
    items, total = await core_service.list_audit_logs(
        session,
        user=user,
        organization_id=organization_id,
        action=action,
        actor_user_id=actor_user_id,
        target_type=target_type,
        date_from=date_from,
        date_to=date_to,
        page=page,
        per_page=per_page,
    )
    return AuditLogPage(
        items=[AuditLogOut(**item) for item in items],
        total=total,
        page=page,
        per_page=per_page,
    )
