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
from datetime import datetime

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app import core as core_service
from app.auth import get_current_user, rate_limit_dependency
from app.db import get_session
from app.models import User
from app.routers.attendance import AttendanceSummaryRow
from app.routers.exams import ExamOut, GradeSummaryRow
from app.routers.finance import FeeOut
from app.routers.students import StudentOut

router = APIRouter(prefix="/reports", tags=["reports"])
audit_router = APIRouter(prefix="/audit-logs", tags=["reports"])


class ReportGroupRow(BaseModel):
    id: uuid.UUID
    name: str
    grade_level: str


class StudentFinanceSection(BaseModel):
    total_fees: int
    total_paid: int
    total_outstanding: int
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
    action: str
    target_type: str | None
    target_id: uuid.UUID | None
    details: dict
    created_at: datetime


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


@audit_router.get("", response_model=AuditLogPage)
async def audit_logs(
    organization_id: uuid.UUID = Query(...),
    action: str | None = Query(None),
    actor_user_id: uuid.UUID | None = Query(None),
    page: int = Query(1, ge=1),
    per_page: int = Query(20, ge=1, le=100),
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
        page=page,
        per_page=per_page,
    )
    return AuditLogPage(
        items=[AuditLogOut(**item) for item in items],
        total=total,
        page=page,
        per_page=per_page,
    )
