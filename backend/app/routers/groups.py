"""Group endpoints (Phase 6) — API_SPECIFICATION.md §2 (Groups) and §3.

Base path /api/v1/groups. The organization is selected with a required
`?organization_id=` query parameter; it is a selector, never an
authority — membership in that organization is verified on every call
(SEC-AUTHZ-03) and a non-member gets a generic 403.

Group deletion (retention, owner spec Dec 12) deletes the group WITH
ALL its details — hard cascade, ORGANIZATION_OWNER only, and only
with the group's exact name typed as confirmation. Student-owned
records (students, fees/payments, links, notes) survive; see
app/retention.py for the precise semantics.
"""

import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict, StrictInt
from sqlalchemy.ext.asyncio import AsyncSession

from app import core as core_service
from app.auth import get_current_user
from app.db import get_session
from app.models import User

router = APIRouter(prefix="/groups", tags=["groups"])


# --- schemas ---------------------------------------------------------------

class ScheduleIn(BaseModel):
    # Phase 18: weekday follows JS Date.getDay(): 0=Sunday..6=Saturday.
    weekday: int
    start_time: str  # "HH:MM"
    end_time: str | None = None  # "HH:MM"


class ScheduleOut(BaseModel):
    weekday: int
    start_time: str
    end_time: str | None


class GroupCreateRequest(BaseModel):
    name: str
    grade_level: str
    teacher_user_id: uuid.UUID | None = None
    schedule_note: str | None = None
    # Phase 17 Step 2: omitted = the org's default branch.
    branch_id: uuid.UUID | None = None
    # Phase 18: real weekly schedule.
    schedules: list[ScheduleIn] | None = None
    # Phase 20A: the group's own per-student price (NULL = org
    # grade price) and max students (NULL = unlimited).
    price_piasters: StrictInt | None = None
    capacity: int | None = None


class GroupUpdateRequest(BaseModel):
    name: str | None = None
    grade_level: str | None = None
    teacher_user_id: uuid.UUID | None = None
    schedule_note: str | None = None
    # Phase 17 Step 2: omitted = no change (OWNER/ADMIN only move).
    branch_id: uuid.UUID | None = None
    # Phase 18: omitted = no change; [] clears the weekly schedule.
    schedules: list[ScheduleIn] | None = None
    # Phase 20A: omitted = no change; 0 clears the override/capacity.
    price_piasters: StrictInt | None = None
    capacity: int | None = None


class GroupOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    organization_id: uuid.UUID
    branch_id: uuid.UUID
    teacher_user_id: uuid.UUID | None
    name: str
    grade_level: str
    schedule_note: str | None
    student_count: int = 0
    # Phase 18: real weekly schedule.
    schedules: list[ScheduleOut] = []
    # Phase 20A: own price override, capacity, resolved price.
    price_piasters: StrictInt | None = None
    capacity: int | None = None
    effective_price_piasters: int | None = None
    created_at: datetime
    updated_at: datetime


class GroupsPage(BaseModel):
    items: list[GroupOut]
    total: int
    page: int
    per_page: int


class EnrollmentCreateRequest(BaseModel):
    student_id: uuid.UUID


class EnrollmentOut(BaseModel):
    group_id: uuid.UUID
    student_id: uuid.UUID
    full_name: str
    grade_level: str
    enrolled_at: datetime


class BulkEnrollmentsRequest(BaseModel):
    student_ids: list[uuid.UUID]


class BulkEnrollSkipped(BaseModel):
    student_id: str
    reason: str


class BulkEnrollmentsOut(BaseModel):
    added: list[str] = []
    skipped: list[BulkEnrollSkipped] = []


class GroupSummaryStudent(BaseModel):
    student_id: uuid.UUID
    full_name: str | None
    # None for supervision (status-only, Dec 12 payment privacy).
    total_fees: int | None
    paid: int | None
    waived: int | None = None
    remaining: int | None
    status: str


class GroupSummaryMoney(BaseModel):
    expected_piasters: int | None
    collected_piasters: int | None
    remaining_piasters: int | None
    paid_students: int
    unpaid_students: int
    students: list[GroupSummaryStudent]


class GroupSummaryOut(BaseModel):
    group: GroupOut
    student_count: int
    attendance_rate_pct: float | None
    attendance_total: int
    present: int
    absent: int
    late: int
    average_percentage: float | None
    exams_taken: int
    # Null for callers who may not see money (teachers — Phase 13).
    money: GroupSummaryMoney | None


# --- endpoints -------------------------------------------------------------

@router.post("", response_model=GroupOut, status_code=201)
async def create_group(
    payload: GroupCreateRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    group = await core_service.create_group(
        session,
        user=user,
        organization_id=organization_id,
        name=payload.name,
        grade_level=payload.grade_level,
        teacher_user_id=payload.teacher_user_id,
        schedule_note=payload.schedule_note,
        branch_id=payload.branch_id,
        schedules=(
            [s.model_dump() for s in payload.schedules]
            if payload.schedules is not None
            else None
        ),
        price_piasters=payload.price_piasters,
        capacity=payload.capacity,
    )
    return GroupOut(**group)


@router.get("", response_model=GroupsPage)
async def list_groups(
    organization_id: uuid.UUID = Query(...),
    q: str | None = Query(None),
    grade_level: str | None = Query(None),
    teacher_user_id: uuid.UUID | None = Query(None),
    branch_id: uuid.UUID | None = Query(None),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    items, total = await core_service.list_groups(
        session,
        user=user,
        organization_id=organization_id,
        q=q,
        grade_level=grade_level,
        teacher_user_id=teacher_user_id,
        branch_id=branch_id,
        page=page,
        per_page=per_page,
    )
    return GroupsPage(
        items=[GroupOut(**item) for item in items],
        total=total,
        page=page,
        per_page=per_page,
    )


@router.get("/{group_id}", response_model=GroupOut)
async def get_group(
    group_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    group = await core_service.get_group(
        session, user=user, organization_id=organization_id, group_id=group_id
    )
    return GroupOut(**group)


@router.patch("/{group_id}", response_model=GroupOut)
async def update_group(
    group_id: uuid.UUID,
    payload: GroupUpdateRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    group = await core_service.update_group(
        session,
        user=user,
        organization_id=organization_id,
        group_id=group_id,
        name=payload.name,
        grade_level=payload.grade_level,
        teacher_user_id=payload.teacher_user_id,
        schedule_note=payload.schedule_note,
        branch_id=payload.branch_id,
        schedules=(
            [s.model_dump() for s in payload.schedules]
            if payload.schedules is not None
            else None
        ),
        price_piasters=payload.price_piasters,
        capacity=payload.capacity,
    )
    return GroupOut(**group)


class GroupDeleteRequest(BaseModel):
    # Typed confirmation: must equal the group's exact name.
    confirm_name: str | None = None


@router.delete("/{group_id}")
async def delete_group(
    group_id: uuid.UUID,
    payload: GroupDeleteRequest | None = None,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await core_service.delete_group(
        session,
        user=user,
        organization_id=organization_id,
        group_id=group_id,
        confirm_name=payload.confirm_name if payload else None,
    )


# --- enrollments -----------------------------------------------------------

@router.get("/{group_id}/enrollments", response_model=list[EnrollmentOut])
async def list_enrollments(
    group_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    rows = await core_service.list_enrollments(
        session, user=user, organization_id=organization_id, group_id=group_id,
        page=page, per_page=per_page,
    )
    return [EnrollmentOut(**row) for row in rows]


@router.post(
    "/{group_id}/enrollments", response_model=EnrollmentOut, status_code=201
)
async def add_enrollment(
    group_id: uuid.UUID,
    payload: EnrollmentCreateRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    row = await core_service.add_enrollment(
        session,
        user=user,
        organization_id=organization_id,
        group_id=group_id,
        student_id=payload.student_id,
    )
    return EnrollmentOut(**row)


@router.delete("/{group_id}/enrollments/{student_id}")
async def remove_enrollment(
    group_id: uuid.UUID,
    student_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    await core_service.remove_enrollment(
        session,
        user=user,
        organization_id=organization_id,
        group_id=group_id,
        student_id=student_id,
    )
    return {"status": "ok"}


# --- Phase 20A: bulk enroll + group summary -------------------------------

@router.post(
    "/{group_id}/enrollments/bulk",
    response_model=BulkEnrollmentsOut,
    status_code=201,
)
async def bulk_add_enrollments(
    group_id: uuid.UUID,
    payload: BulkEnrollmentsRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Add many students to a group in one call. Partial success is
    normal — see the skipped list (already_enrolled, archived,
    group_full, ...). Capacity is a hard block."""
    result = await core_service.bulk_add_enrollments(
        session,
        user=user,
        organization_id=organization_id,
        group_id=group_id,
        student_ids=payload.student_ids,
    )
    return BulkEnrollmentsOut(**result)


@router.get("/{group_id}/summary", response_model=GroupSummaryOut)
async def group_summary(
    group_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """The group on one click: attendance rate, average grade, and
    money for this group only (who paid / who did not). The money
    section is null for teachers (Phase 13 — no financial data)."""
    summary = await core_service.group_summary(
        session, user=user, organization_id=organization_id, group_id=group_id
    )
    return GroupSummaryOut(**summary)
