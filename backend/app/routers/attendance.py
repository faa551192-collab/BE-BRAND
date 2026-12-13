"""Attendance endpoints (Phase 7) — API_SPECIFICATION.md §2 (Attendance)
and RBAC_MATRIX.md.

Base path /api/v1/attendance. The organization is selected with a
required `?organization_id=` query parameter; it is a selector, never
an authority — membership in that organization is verified on every
call (SEC-AUTHZ-03) and a non-member gets a generic 403.

- POST /attendance: record (or re-mark) one session for a whole group.
  OWNER/ADMIN, the group's own teacher, or an assistant.
- GET /attendance: owner-scope read, filterable by group_id, student_id,
  session_date, or a date range.
- GET /attendance/summary: per-student statistics (present/absent/late/
  total/rate) for a group, a student, or the caller's whole scope.
- GET /attendance/{id}: one record.
- PATCH /attendance/{id}: correct one record. OWNER/ADMIN or the group's
  own teacher (assistants record sessions but do not correct single rows).

`/summary` is registered before `/{record_id}` so the literal segment is
never parsed as a record id.
"""

import uuid
from datetime import date, datetime

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict
from sqlalchemy.ext.asyncio import AsyncSession

from app import core as core_service
from app.auth import get_current_user
from app.db import get_session
from app.models import User

router = APIRouter(prefix="/attendance", tags=["attendance"])


# --- schemas ---------------------------------------------------------------

class AttendanceItemRequest(BaseModel):
    student_id: uuid.UUID
    status: str


class AttendanceRecordRequest(BaseModel):
    group_id: uuid.UUID
    session_date: date
    records: list[AttendanceItemRequest]


class AttendanceUpdateRequest(BaseModel):
    status: str


class AttendanceScanRequest(BaseModel):
    """Phase 19: one QR scan — the teacher/assistant points the phone
    camera at a student's card. ``qr_payload`` is the full
    ``BE-BRAND:ATTEND:<org>:<code>`` payload or a bare code."""

    group_id: uuid.UUID
    qr_payload: str
    session_date: date | None = None


class AttendanceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    organization_id: uuid.UUID
    group_id: uuid.UUID
    student_id: uuid.UUID
    student_name: str | None
    group_name: str | None
    session_date: date
    status: str
    recorded_by: uuid.UUID
    created_at: datetime
    updated_at: datetime


class AttendancePage(BaseModel):
    items: list[AttendanceOut]
    total: int
    page: int
    per_page: int


class AttendanceScanOut(BaseModel):
    record: AttendanceOut
    student_id: uuid.UUID
    full_name: str
    code: str | None
    already_recorded: bool


class AttendanceSummaryRow(BaseModel):
    student_id: uuid.UUID
    full_name: str
    grade_level: str
    present: int
    absent: int
    late: int
    total: int
    rate: float | None


class AttendanceSummaryPage(BaseModel):
    items: list[AttendanceSummaryRow]
    total: int
    page: int
    per_page: int


# --- endpoints -------------------------------------------------------------

@router.post("", response_model=list[AttendanceOut], status_code=201)
async def record_attendance(
    payload: AttendanceRecordRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    rows = await core_service.record_attendance(
        session,
        user=user,
        organization_id=organization_id,
        group_id=payload.group_id,
        session_date=payload.session_date,
        records=[
            {"student_id": item.student_id, "status": item.status}
            for item in payload.records
        ],
    )
    return [AttendanceOut(**row) for row in rows]


@router.post("/scan", response_model=AttendanceScanOut, status_code=201)
async def scan_attendance(
    payload: AttendanceScanRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Phase 19: record attendance from one QR scan. The scanned
    student is marked present for the session; scanning an already
    present student returns the existing row with
    ``already_recorded`` true. Same write scope as recording
    attendance (OWNER/ADMIN, the group's own teacher, or an
    attendance-job assistant)."""
    result = await core_service.scan_attendance(
        session,
        user=user,
        organization_id=organization_id,
        group_id=payload.group_id,
        qr_payload=payload.qr_payload,
        session_date=payload.session_date,
    )
    return AttendanceScanOut(
        record=AttendanceOut(**result["record"]),
        student_id=result["student_id"],
        full_name=result["full_name"],
        code=result["code"],
        already_recorded=result["already_recorded"],
    )


@router.get("", response_model=AttendancePage)
async def list_attendance(
    organization_id: uuid.UUID = Query(...),
    group_id: uuid.UUID | None = Query(None),
    student_id: uuid.UUID | None = Query(None),
    session_date: date | None = Query(None),
    date_from: date | None = Query(None),
    date_to: date | None = Query(None),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    items, total = await core_service.list_attendance(
        session,
        user=user,
        organization_id=organization_id,
        group_id=group_id,
        student_id=student_id,
        session_date=session_date,
        date_from=date_from,
        date_to=date_to,
        page=page,
        per_page=per_page,
    )
    return AttendancePage(
        items=[AttendanceOut(**item) for item in items],
        total=total,
        page=page,
        per_page=per_page,
    )


@router.get("/summary", response_model=AttendanceSummaryPage)
async def attendance_summary(
    organization_id: uuid.UUID = Query(...),
    group_id: uuid.UUID | None = Query(None),
    student_id: uuid.UUID | None = Query(None),
    date_from: date | None = Query(None),
    date_to: date | None = Query(None),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    items, total = await core_service.attendance_summary(
        session,
        user=user,
        organization_id=organization_id,
        group_id=group_id,
        student_id=student_id,
        date_from=date_from,
        date_to=date_to,
        page=page,
        per_page=per_page,
    )
    return AttendanceSummaryPage(
        items=[AttendanceSummaryRow(**item) for item in items],
        total=total,
        page=page,
        per_page=per_page,
    )


@router.get("/{record_id}", response_model=AttendanceOut)
async def get_attendance(
    record_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    row = await core_service.get_attendance(
        session,
        user=user,
        organization_id=organization_id,
        record_id=record_id,
    )
    return AttendanceOut(**row)


@router.patch("/{record_id}", response_model=AttendanceOut)
async def update_attendance(
    record_id: uuid.UUID,
    payload: AttendanceUpdateRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    row = await core_service.update_attendance(
        session,
        user=user,
        organization_id=organization_id,
        record_id=record_id,
        status=payload.status,
    )
    return AttendanceOut(**row)
