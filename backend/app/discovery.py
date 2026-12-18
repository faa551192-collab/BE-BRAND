"""Mono-identity discovery reads (Dec 15): attendance roster, global
search, owner activity feed.

These are read-only compositions over existing tables — no new
storage. Every function resolves the caller's role through
``core._resolve_role`` (membership verified, SUPER_ADMIN support
resolves to ADMIN) and scopes rows exactly like the existing list
endpoints, so nothing here widens who can see what:

- Roster: staff who may RECORD attendance for the group
  (``core._check_record_scope`` — owner/admin, the group's teacher
  or an active substitute, an attendance-job assistant). A student
  or parent never sees the whole class roster.
- Search: students scoped like ``GET /students``, groups scoped
  like ``GET /groups``. Fee STATUS only, never amounts; group
  prices never travel.
- Activity: staff only. Payment EVENTS are ORGANIZATION_OWNER
  only (Batch F Wave 1 closure C1, Dec 16 2026): a payment event
  is financial data even without an amount, so admin/assistant/
  teacher feeds contain no payment/waiver/reversal events at all.
  A teacher's feed is scoped to their own groups/students.
"""

import uuid
from datetime import date, datetime
from zoneinfo import ZoneInfo

from sqlalchemy import case, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import core as core_service
from app.errors import ApiError
from app.models import (
    AttendanceRecord,
    Exam,
    ExamResult,
    Group,
    GroupEnrollment,
    Homework,
    HomeworkSubmission,
    Payment,
    Student,
    User,
)
from app.tenancy import load_org_row, scoped_select

_CAIRO = ZoneInfo("Africa/Cairo")
_STAFF_ROLES = {"ORGANIZATION_OWNER", "ADMIN", "TEACHER", "ASSISTANT"}


def _cairo_today() -> date:
    return datetime.now(_CAIRO).date()


# --- attendance roster -----------------------------------------------------

async def attendance_roster(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID,
    session_date: date | None = None,
) -> dict:
    """One session's roster in one call: enrolled students, each
    one's status that day (None = not marked yet), present/absent/
    late/remaining counters, and the group's schedule that weekday.
    Replaces the frontend stitching enrollments + attendance list."""
    group = await load_org_row(session, Group, group_id, organization_id)
    core_service._check_not_deleted(group, "Group")
    await core_service._check_record_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    day = session_date or _cairo_today()
    students = (
        await session.execute(
            select(Student)
            .join(
                GroupEnrollment,
                GroupEnrollment.student_id == Student.id,
            )
            .where(
                GroupEnrollment.organization_id == organization_id,
                GroupEnrollment.group_id == group.id,
                GroupEnrollment.ended_at.is_(None),
                Student.organization_id == organization_id,
                Student.deleted_at.is_(None),
                Student.archived_at.is_(None),
            )
            .order_by(Student.full_name, Student.id)
        )
    ).scalars().all()
    records = (
        await session.execute(
            select(AttendanceRecord).where(
                AttendanceRecord.organization_id == organization_id,
                AttendanceRecord.group_id == group.id,
                AttendanceRecord.session_date == day,
            )
        )
    ).scalars().all()
    by_student = {row.student_id: row for row in records}
    weekday = (day.weekday() + 1) % 7  # JS getDay: 0=Sunday
    schedule_map = await core_service._group_schedules_map(
        session, organization_id, [group.id]
    )
    day_schedules = [
        entry
        for entry in schedule_map.get(group.id, [])
        if entry["weekday"] == weekday
    ]
    counts = {"present": 0, "absent": 0, "late": 0}
    rows = []
    for student in students:
        record = by_student.get(student.id)
        status = record.status if record is not None else None
        if status in counts:
            counts[status] += 1
        rows.append(
            {
                "student_id": student.id,
                "full_name": student.full_name,
                "code": student.code,
                "grade_level": student.grade_level,
                "photo_url": core_service._photo_url(student),
                "status": status,
                "attendance_record_id": record.id if record else None,
            }
        )
    marked = counts["present"] + counts["absent"] + counts["late"]
    return {
        "group_id": group.id,
        "group_name": group.name,
        "grade_level": group.grade_level,
        "session_date": day,
        "weekday": weekday,
        "start_time": day_schedules[0]["start_time"] if day_schedules else None,
        "end_time": day_schedules[0]["end_time"] if day_schedules else None,
        "schedules": day_schedules,
        "counts": {
            "total": len(rows),
            "present": counts["present"],
            "absent": counts["absent"],
            "late": counts["late"],
            "marked": marked,
            "remaining": len(rows) - marked,
        },
        "students": rows,
    }


# --- global search -----------------------------------------------------------

async def global_search(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    q: str | None,
    limit: int = 10,
) -> dict:
    """Students + groups in one call for the home search bar.
    Arabic-variant-insensitive on both sides, like the student list.
    An empty query returns empty lists (the bar's resting state)."""
    role = await core_service._resolve_role(session, user, organization_id)
    needle_text = (q or "").strip()
    if not needle_text:
        return {"q": "", "students": [], "groups": []}
    needle = (
        f"%{core_service._escape_like(core_service.normalize_arabic_search(needle_text))}%"
    )

    student_stmt = scoped_select(Student, organization_id).where(
        Student.archived_at.is_(None),
        or_(
            core_service._arabic_search_column(Student.full_name).ilike(
                needle, escape="\\"
            ),
            core_service._arabic_search_column(Student.code).ilike(
                needle, escape="\\"
            ),
        ),
    )
    group_stmt = scoped_select(Group, organization_id).where(
        core_service._arabic_search_column(Group.name).ilike(
            needle, escape="\\"
        )
    )
    if role in core_service._MANAGE_ROLES or role == "ASSISTANT":
        pass  # org-wide, as in the list endpoints
    elif role == "TEACHER":
        allowed_students = await core_service._teacher_student_ids(
            session, organization_id, user.id
        )
        student_stmt = student_stmt.where(
            Student.id.in_(allowed_students)
            if allowed_students
            else Student.id.is_(None)
        )
        # Same scope as GET /groups: the teacher's own groups.
        group_stmt = group_stmt.where(Group.teacher_user_id == user.id)
    elif role == "PARENT":
        allowed_students = await core_service._parent_student_ids(
            session, organization_id, user.id
        )
        allowed_groups = await core_service._parent_group_ids(
            session, organization_id, user.id
        )
        student_stmt = student_stmt.where(
            Student.id.in_(allowed_students)
            if allowed_students
            else Student.id.is_(None)
        )
        group_stmt = group_stmt.where(
            Group.id.in_(allowed_groups)
            if allowed_groups
            else Group.id.is_(None)
        )
    elif role == "STUDENT":
        linked = await core_service._linked_student_id(
            session, organization_id, user.id
        )
        allowed_groups = (
            await core_service._student_group_ids(
                session, organization_id, linked
            )
            if linked is not None
            else set()
        )
        student_stmt = student_stmt.where(
            Student.id == linked if linked is not None else Student.id.is_(None)
        )
        group_stmt = group_stmt.where(
            Group.id.in_(allowed_groups)
            if allowed_groups
            else Group.id.is_(None)
        )
    else:
        raise ApiError(
            403, "forbidden", "You do not have permission to search."
        )

    students = (
        await session.execute(
            student_stmt.order_by(Student.full_name, Student.id).limit(limit)
        )
    ).scalars().all()
    groups = (
        await session.execute(
            group_stmt.order_by(Group.name, Group.id).limit(limit)
        )
    ).scalars().all()
    fee_totals = await core_service._student_fee_totals(
        session, organization_id, [s.id for s in students]
    )
    group_counts = await core_service._group_student_counts(
        session, organization_id, [g.id for g in groups]
    )
    schedules = await core_service._group_schedules_map(
        session, organization_id, [g.id for g in groups]
    )
    return {
        "q": needle_text,
        "students": [
            {
                "id": student.id,
                "full_name": student.full_name,
                "grade_level": student.grade_level,
                "code": student.code,
                "photo_url": core_service._photo_url(student),
                # Status only — search never carries amounts.
                "fee_status": (
                    fee_totals[student.id]["status"]
                    if student.id in fee_totals
                    else "none"
                ),
            }
            for student in students
        ],
        "groups": [
            {
                "id": group.id,
                "name": group.name,
                "grade_level": group.grade_level,
                "student_count": group_counts.get(group.id, 0),
                "schedules": schedules.get(group.id, []),
            }
            for group in groups
        ],
    }


# --- activity feed -----------------------------------------------------------

def _event(
    *,
    kind: str,
    event_id: str,
    title: str,
    created_at: datetime,
    student_id: uuid.UUID | None = None,
    student_name: str | None = None,
    group_id: uuid.UUID | None = None,
    group_name: str | None = None,
    amount_piasters: int | None = None,
    details: dict | None = None,
) -> dict:
    return {
        "id": event_id,
        "kind": kind,
        "title": title,
        "student_id": student_id,
        "student_name": student_name,
        "group_id": group_id,
        "group_name": group_name,
        "amount_piasters": amount_piasters,
        "created_at": created_at,
        "details": details or {},
    }


async def activity_feed(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    limit: int = 20,
) -> dict:
    """Readable recent activity for the home timeline: payments,
    attendance sessions, exam grading, homework submissions/grading.
    Staff only; payment events owner-only (C1); teacher scoped to
    own students/groups. Each source is fetched at ``limit`` rows and merged —
    bounded work, never a full-table scan into Python."""
    role = await core_service._resolve_role(session, user, organization_id)
    if role not in _STAFF_ROLES:
        raise ApiError(
            403, "forbidden", "Activity is for staff."
        )
    show_amounts = role == "ORGANIZATION_OWNER"
    teacher_group_ids: set[uuid.UUID] | None = None
    teacher_student_ids: set[uuid.UUID] | None = None
    if role == "TEACHER":
        teacher_group_ids = await core_service._teacher_group_ids(
            session, organization_id, user.id
        )
        teacher_student_ids = await core_service._teacher_student_ids(
            session, organization_id, user.id
        )
    events: list[dict] = []

    if show_amounts:
        # Payments (append-only money rows; waiver = forgiven, not paid).
        # C1: only the owner ever receives payment-type events — a
        # payment event is financial data even without an amount.
        payment_stmt = (
            select(Payment, Student.full_name)
            .join(Student, Student.id == Payment.student_id)
            .where(Payment.organization_id == organization_id)
            .order_by(Payment.received_at.desc(), Payment.created_at.desc())
            .limit(limit)
        )
        if teacher_student_ids is not None:
            payment_stmt = payment_stmt.where(
                Payment.student_id.in_(teacher_student_ids)
                if teacher_student_ids
                else Payment.student_id.is_(None)
            )
        for payment, student_name in (await session.execute(payment_stmt)).all():
            if payment.method == "waiver":
                kind, title = "fee_waived", f"إعفاء من رسوم {student_name}"
            elif payment.amount < 0:
                kind, title = "payment_reversal", f"استرجاع دفعة {student_name}"
            else:
                kind, title = "payment", f"دفعة من {student_name}"
            events.append(
                _event(
                    kind=kind,
                    event_id=f"{kind}:{payment.id}",
                    title=title,
                    created_at=payment.received_at,
                    student_id=payment.student_id,
                    student_name=student_name,
                    amount_piasters=payment.amount if show_amounts else None,
                    details={"method": payment.method},
                )
            )

    # Attendance sessions, aggregated per group + day.
    attendance_stmt = (
        select(
            AttendanceRecord.group_id,
            AttendanceRecord.session_date,
            Group.name,
            func.sum(
                case((AttendanceRecord.status == "present", 1), else_=0)
            ),
            func.sum(
                case((AttendanceRecord.status == "absent", 1), else_=0)
            ),
            func.sum(
                case((AttendanceRecord.status == "late", 1), else_=0)
            ),
            func.max(AttendanceRecord.updated_at),
        )
        .join(Group, Group.id == AttendanceRecord.group_id)
        .where(AttendanceRecord.organization_id == organization_id)
        .group_by(
            AttendanceRecord.group_id,
            AttendanceRecord.session_date,
            Group.name,
        )
        .order_by(func.max(AttendanceRecord.updated_at).desc())
        .limit(limit)
    )
    if teacher_group_ids is not None:
        attendance_stmt = attendance_stmt.where(
            AttendanceRecord.group_id.in_(teacher_group_ids)
            if teacher_group_ids
            else AttendanceRecord.group_id.is_(None)
        )
    for group_id, session_date, group_name, present, absent, late, ts in (
        await session.execute(attendance_stmt)
    ).all():
        events.append(
            _event(
                kind="attendance",
                event_id=f"attendance:{group_id}:{session_date.isoformat()}",
                title=f"حضور {group_name}",
                created_at=ts,
                group_id=group_id,
                group_name=group_name,
                details={
                    "session_date": session_date.isoformat(),
                    "present": int(present or 0),
                    "absent": int(absent or 0),
                    "late": int(late or 0),
                },
            )
        )

    # Exam results recorded (grading).
    exam_stmt = (
        select(ExamResult, Exam.title, Exam.group_id, Exam.total_marks,
               Student.full_name)
        .join(Exam, Exam.id == ExamResult.exam_id)
        .join(Student, Student.id == ExamResult.student_id)
        .where(ExamResult.organization_id == organization_id)
        .order_by(ExamResult.updated_at.desc(), ExamResult.created_at.desc())
        .limit(limit)
    )
    if teacher_student_ids is not None:
        exam_stmt = exam_stmt.where(
            ExamResult.student_id.in_(teacher_student_ids)
            if teacher_student_ids
            else ExamResult.student_id.is_(None)
        )
    for result, exam_title, group_id, total_marks, student_name in (
        await session.execute(exam_stmt)
    ).all():
        events.append(
            _event(
                kind="exam_graded",
                event_id=f"exam_graded:{result.id}",
                title=f"تصحيح {exam_title} — {student_name}",
                created_at=result.updated_at,
                student_id=result.student_id,
                student_name=student_name,
                group_id=group_id,
                details={
                    "exam_id": str(result.exam_id),
                    "marks": str(result.marks),
                    "total_marks": str(total_marks),
                },
            )
        )

    # Homework submitted / graded.
    homework_stmt = (
        select(HomeworkSubmission, Homework.title, Homework.group_id,
               Student.full_name)
        .join(Homework, Homework.id == HomeworkSubmission.homework_id)
        .join(Student, Student.id == HomeworkSubmission.student_id)
        .where(
            HomeworkSubmission.organization_id == organization_id,
            HomeworkSubmission.status.in_(("submitted", "graded")),
        )
        .order_by(HomeworkSubmission.updated_at.desc())
        .limit(limit)
    )
    if teacher_group_ids is not None:
        homework_stmt = homework_stmt.where(
            Homework.group_id.in_(teacher_group_ids)
            if teacher_group_ids
            else Homework.group_id.is_(None)
        )
    for submission, hw_title, group_id, student_name in (
        await session.execute(homework_stmt)
    ).all():
        graded = submission.status == "graded"
        kind = "homework_graded" if graded else "homework_submitted"
        title = (
            f"تصحيح واجب {hw_title} — {student_name}"
            if graded
            else f"تسليم واجب {hw_title} — {student_name}"
        )
        events.append(
            _event(
                kind=kind,
                event_id=f"{kind}:{submission.id}",
                title=title,
                created_at=submission.graded_at or submission.updated_at,
                student_id=submission.student_id,
                student_name=student_name,
                group_id=group_id,
                details={
                    "homework_id": str(submission.homework_id),
                    "status": submission.status,
                    "mark": submission.mark,
                },
            )
        )

    events.sort(key=lambda event: event["created_at"], reverse=True)
    return {"items": events[:limit], "limit": limit}
