"""Core management service (Phase 6): students, groups, enrollments,
guardian links, Excel/CSV import and export. Phase 7 added attendance
(recording, list/get, correction, summary). Phase 8 adds exams & grades
(exam CRUD per the API spec, bulk grade entry, single-result correction,
result lists, per-student grade summary). Phase 9 adds finance (fees,
append-only payments with idempotency keys and reversal rows, arrears,
collection history).

Implements the Phase 2 design:
- docs/DATABASE_SCHEMA.md — students / groups / group_enrollments /
  guardian_links (soft delete on students and groups only).
- docs/RBAC_MATRIX.md — who may create/read/update/delete students and
  groups, and who may manage enrollments and imports.
- docs/API_SPECIFICATION.md §2 (Students, Groups) and §3 (auth first,
  then authorize; org from the caller's membership, never from the
  request; generic 403; writes in a transaction).

How the organization is selected: the Phase 6 endpoints are top-level
(`/students`, `/groups`), so the caller selects the organization with a
required `?organization_id=` query parameter. That parameter is a
*selector*, never an authority: every call verifies the caller's
membership in that organization (or an active SUPER_ADMIN support grant,
RBAC rule 5) and answers a generic 403 otherwise. Single-resource
endpoints resolve the row with `load_org_row` in the selected
organization, so a row from another organization is a 403, never a leak.

Scope clarifications (documented, not silent — the schema has no
assistant↔group link, so the matrix's "own groups" qualifier cannot be
evaluated for assistants):
- TEACHER student/group access is scoped to groups where
  `teacher_user_id == caller` ("own groups").
- ASSISTANT is org-scoped for student/group reads and enrollment
  changes (the matrix grants assistants student reads, enrollment
  management and attendance; with no assistant-group link the only
  workable reading is org scope). Assistants may NOT create/update/
  delete students or groups, and may NOT import/export.
- STUDENT-role users cannot read student records in Phase 6: the schema
  has no user↔student link, so "own record" cannot be resolved. Student
  self-service is Phase 12. (PARENT reads work through guardian_links.)
- Phase 12 adds the user↔student link (`student_links`, mirroring
  guardian_links) and opens self-service: a STUDENT reads only their
  own record, groups, attendance and grades; a PARENT reads only their
  linked children. Financial data stays OWNER/ADMIN-only (RBAC rule 4)
  — students and parents never see fees. Phase 12 also adds learning
  materials (videos) with signed, expiring watch URLs.
- Phase 13 changes the finance rule (owner-approved Dec 8, 2026):
  a STUDENT may read ONLY their own fees (amount, due date, balance,
  payment history) and a PARENT only their linked children's fees.
  Teachers and assistants still see no finance data, and all finance
  WRITES stay OWNER/ADMIN only. The read scope is enforced by
  `_finance_read_scope` in the five finance read functions; the write
  functions keep the strict `_finance_scope`.
- A TEACHER may create students (matrix allows it); the created student
  is readable by that teacher only once enrolled in one of their groups.
"""

import csv
import io
import os
import uuid
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path

from sqlalchemy import case, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit import log_audit
from app.auth import super_admin_has_support
from app.config import settings
from app.errors import ApiError
from app.models import (
    AttendanceRecord,
    AuditLog,
    Exam,
    ExamResult,
    Fee,
    Group,
    GroupEnrollment,
    GuardianLink,
    LearningMaterial,
    Notification,
    NotificationPreference,
    OrganizationMembership,
    Payment,
    PaymentIntent,
    Student,
    StudentLink,
    User,
)
from app.payment_gateways import GatewayError, get_payment_gateway
from app.signed_urls import sign_watch_token
from app.subscriptions import (
    check_limit,
    require_growth_allowed,
    require_writes_allowed,
)
from app.tenancy import load_org_row, require_org_member, scoped_select

GRADE_LEVELS = {"prep1", "prep2", "prep3"}

# Import limits (abuse guard; a 500-row file is already a large batch).
MAX_IMPORT_ROWS = 500
MAX_IMPORT_BYTES = 5 * 1024 * 1024
IMPORT_COLUMNS = ("full_name", "grade_level", "phone", "parent_phone", "notes")
REQUIRED_IMPORT_COLUMNS = ("full_name", "grade_level")

_MANAGE_ROLES = {"ORGANIZATION_OWNER", "ADMIN"}
_CREATE_STUDENT_ROLES = {"ORGANIZATION_OWNER", "ADMIN", "TEACHER"}
_CREATE_GROUP_ROLES = {"ORGANIZATION_OWNER", "ADMIN", "TEACHER"}


# --- role resolution -------------------------------------------------------

async def _resolve_role(
    session: AsyncSession, user: User, organization_id: uuid.UUID
) -> str:
    """The caller's effective role in this organization.

    SUPER_ADMIN with an active, time-limited support grant acts as
    ORGANIZATION_OWNER (RBAC rule 5). Anyone without a membership (and
    without support) gets a generic 403 — whether the org exists or not.
    """
    if user.is_super_admin:
        if await super_admin_has_support(
            session, user=user, organization_id=organization_id
        ):
            return "ORGANIZATION_OWNER"
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission for this organization.",
        )
    membership = await require_org_member(session, user.id, organization_id)
    return membership.role


async def _teacher_group_ids(
    session: AsyncSession, organization_id: uuid.UUID, teacher_id: uuid.UUID
) -> set[uuid.UUID]:
    rows = (
        await session.execute(
            select(Group.id).where(
                Group.organization_id == organization_id,
                Group.teacher_user_id == teacher_id,
                Group.deleted_at.is_(None),
            )
        )
    ).scalars().all()
    return set(rows)


async def _teacher_student_ids(
    session: AsyncSession, organization_id: uuid.UUID, teacher_id: uuid.UUID
) -> set[uuid.UUID]:
    group_ids = await _teacher_group_ids(session, organization_id, teacher_id)
    if not group_ids:
        return set()
    rows = (
        await session.execute(
            select(GroupEnrollment.student_id)
            .join(Student, Student.id == GroupEnrollment.student_id)
            .where(
                GroupEnrollment.organization_id == organization_id,
                GroupEnrollment.group_id.in_(group_ids),
                Student.deleted_at.is_(None),
            )
        )
    ).scalars().all()
    return set(rows)


async def _parent_student_ids(
    session: AsyncSession, organization_id: uuid.UUID, parent_id: uuid.UUID
) -> set[uuid.UUID]:
    rows = (
        await session.execute(
            select(GuardianLink.student_id).where(
                GuardianLink.organization_id == organization_id,
                GuardianLink.parent_user_id == parent_id,
            )
        )
    ).scalars().all()
    return set(rows)


async def _linked_student_id(
    session: AsyncSession, organization_id: uuid.UUID, user_id: uuid.UUID
) -> uuid.UUID | None:
    """The student record a STUDENT-role user is linked to (Phase 12,
    `student_links`), or None when the user has no link. A user is
    linked to at most one student per organization (UNIQUE
    user_id+student_id), so this is a single id, not a set."""
    row = (
        await session.execute(
            select(StudentLink.student_id).where(
                StudentLink.organization_id == organization_id,
                StudentLink.user_id == user_id,
            )
        )
    ).scalar_one_or_none()
    return row


async def _student_group_ids(
    session: AsyncSession, organization_id: uuid.UUID, student_id: uuid.UUID
) -> set[uuid.UUID]:
    """Groups a student is enrolled in (non-deleted student)."""
    rows = (
        await session.execute(
            select(GroupEnrollment.group_id)
            .join(Student, Student.id == GroupEnrollment.student_id)
            .where(
                GroupEnrollment.organization_id == organization_id,
                GroupEnrollment.student_id == student_id,
                Student.deleted_at.is_(None),
            )
        )
    ).scalars().all()
    return set(rows)


def _validate_grade(grade_level: str) -> str:
    grade = grade_level.strip()
    if grade not in GRADE_LEVELS:
        raise ApiError(
            422,
            "validation_error",
            "grade_level must be one of: prep1, prep2, prep3.",
        )
    return grade


def _validate_name(value: str, field: str = "full_name") -> str:
    name = value.strip()
    if not name:
        raise ApiError(422, "validation_error", f"{field} must not be empty.")
    return name


def _check_not_deleted(row, what: str):
    """A soft-deleted row is 'not found' for active purposes."""
    if getattr(row, "deleted_at", None) is not None:
        raise ApiError(404, "not_found", f"{what} not found.")


async def _student_access(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student: Student,
    write: bool = False,
) -> None:
    """Role check for one student row (after load_org_row proved it is in
    this org). Raises a generic 403 when the caller may not touch it."""
    role = await _resolve_role(session, user, organization_id)
    if role in _MANAGE_ROLES:
        return
    if role == "TEACHER":
        allowed = await _teacher_student_ids(session, organization_id, user.id)
        if student.id in allowed:
            return
    elif role == "ASSISTANT":
        if not write:
            return
    elif role == "PARENT":
        if not write:
            allowed = await _parent_student_ids(
                session, organization_id, user.id
            )
            if student.id in allowed:
                return
    elif role == "STUDENT":
        # Phase 12: a student reads only their own linked record, never
        # writes. An unlinked student user has no resolvable identity.
        if not write:
            linked = await _linked_student_id(
                session, organization_id, user.id
            )
            if linked is not None and student.id == linked:
                return
    raise ApiError(
        403,
        "forbidden",
        "You do not have permission for this resource.",
    )


async def _group_access(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group: Group,
    write: bool = False,
) -> None:
    """Role check for one group row. Teachers only touch their own groups;
    assistants may read any group in the org but never write one.
    Phase 12: a student reads only groups they are enrolled in; a parent
    reads only groups containing a linked child; neither ever writes."""
    role = await _resolve_role(session, user, organization_id)
    if role in _MANAGE_ROLES:
        return
    if role == "TEACHER":
        if group.teacher_user_id == user.id:
            return
    elif role == "ASSISTANT":
        if not write:
            return
    elif role == "STUDENT":
        if not write:
            linked = await _linked_student_id(
                session, organization_id, user.id
            )
            if linked is not None:
                enrolled = await _student_group_ids(
                    session, organization_id, linked
                )
                if group.id in enrolled:
                    return
    elif role == "PARENT":
        if not write:
            allowed = await _parent_group_ids(
                session, organization_id, user.id
            )
            if group.id in allowed:
                return
    raise ApiError(
        403,
        "forbidden",
        "You do not have permission for this resource.",
    )


async def _group_student_counts(
    session: AsyncSession,
    organization_id: uuid.UUID,
    group_ids: list[uuid.UUID],
) -> dict[uuid.UUID, int]:
    """Active (non-deleted) students per group — one query for a page."""
    if not group_ids:
        return {}
    rows = (
        await session.execute(
            select(GroupEnrollment.group_id, func.count())
            .join(Student, Student.id == GroupEnrollment.student_id)
            .where(
                GroupEnrollment.organization_id == organization_id,
                GroupEnrollment.group_id.in_(group_ids),
                Student.deleted_at.is_(None),
            )
            .group_by(GroupEnrollment.group_id)
        )
    ).all()
    return {group_id: count for group_id, count in rows}


def _student_out(student: Student) -> dict:
    return {
        "id": student.id,
        "organization_id": student.organization_id,
        "full_name": student.full_name,
        "phone": student.phone,
        "parent_phone": student.parent_phone,
        "grade_level": student.grade_level,
        "notes": student.notes,
        "created_at": student.created_at,
        "updated_at": student.updated_at,
    }


def _group_out(group: Group, student_count: int = 0) -> dict:
    return {
        "id": group.id,
        "organization_id": group.organization_id,
        "teacher_user_id": group.teacher_user_id,
        "name": group.name,
        "grade_level": group.grade_level,
        "schedule_note": group.schedule_note,
        "student_count": student_count,
        "created_at": group.created_at,
        "updated_at": group.updated_at,
    }


# --- students --------------------------------------------------------------

async def create_student(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    full_name: str,
    grade_level: str,
    phone: str | None = None,
    parent_phone: str | None = None,
    notes: str | None = None,
) -> Student:
    """ORG_OWNER / ADMIN / TEACHER (matrix). A teacher's created student is
    readable by them only once enrolled in one of their groups."""
    role = await _resolve_role(session, user, organization_id)
    if role not in _CREATE_STUDENT_ROLES:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to create students.",
        )
    # Phase 14: growth gate + student limit for the plan.
    await require_growth_allowed(session, organization_id)
    await check_limit(session, organization_id, "students")
    student = Student(
        organization_id=organization_id,
        full_name=_validate_name(full_name),
        grade_level=_validate_grade(grade_level),
        phone=phone.strip() if phone else None,
        parent_phone=parent_phone.strip() if parent_phone else None,
        notes=notes.strip() if notes else None,
    )
    session.add(student)
    await session.flush()
    await log_audit(
        session,
        action="student.created",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="student",
        target_id=student.id,
        details={"grade_level": student.grade_level},
    )
    await session.commit()
    await session.refresh(student)
    return student


async def list_students(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    q: str | None = None,
    grade_level: str | None = None,
    group_id: uuid.UUID | None = None,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[Student], int]:
    """Search / filter / paginate. The result set is scoped by role:
    OWNER/ADMIN see all; TEACHER sees own-group students; ASSISTANT sees
    the org (documented scope clarification); PARENT sees only their
    linked children; STUDENT sees only their own linked record
    (Phase 12 — a student with no link has no resolvable scope)."""
    role = await _resolve_role(session, user, organization_id)
    stmt = scoped_select(Student, organization_id)
    if grade_level is not None:
        stmt = stmt.where(Student.grade_level == _validate_grade(grade_level))
    if q:
        stmt = stmt.where(Student.full_name.ilike(f"%{q.strip()}%"))
    if group_id is not None:
        # The filter group must belong to this org (403 otherwise).
        await load_org_row(session, Group, group_id, organization_id)
        stmt = stmt.join(
            GroupEnrollment,
            GroupEnrollment.student_id == Student.id,
        ).where(GroupEnrollment.group_id == group_id)
    if role in _MANAGE_ROLES or role == "ASSISTANT":
        pass  # org-wide (assistant: documented scope clarification)
    elif role == "TEACHER":
        allowed = await _teacher_student_ids(session, organization_id, user.id)
        if not allowed:
            return [], 0
        stmt = stmt.where(Student.id.in_(allowed))
    elif role == "PARENT":
        allowed = await _parent_student_ids(session, organization_id, user.id)
        if not allowed:
            return [], 0
        stmt = stmt.where(Student.id.in_(allowed))
    elif role == "STUDENT":
        linked = await _linked_student_id(session, organization_id, user.id)
        if linked is None:
            return [], 0
        stmt = stmt.where(Student.id == linked)
    else:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to list students.",
        )
    total = (
        await session.execute(
            select(func.count()).select_from(stmt.subquery())
        )
    ).scalar_one()
    rows = (
        await session.execute(
            stmt.order_by(Student.created_at.desc())
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).scalars().all()
    return list(rows), total


async def get_student(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID,
) -> Student:
    student = await load_org_row(session, Student, student_id, organization_id)
    _check_not_deleted(student, "Student")
    await _student_access(
        session, user=user, organization_id=organization_id, student=student
    )
    return student


async def update_student(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID,
    full_name: str | None = None,
    phone: str | None = None,
    parent_phone: str | None = None,
    grade_level: str | None = None,
    notes: str | None = None,
) -> Student:
    """ORG_OWNER / ADMIN / TEACHER (own groups only)."""
    student = await load_org_row(session, Student, student_id, organization_id)
    _check_not_deleted(student, "Student")
    await _student_access(
        session,
        user=user,
        organization_id=organization_id,
        student=student,
        write=True,
    )
    # Phase 14: a suspended/cancelled subscription blocks every write.
    await require_writes_allowed(session, organization_id)
    if full_name is not None:
        student.full_name = _validate_name(full_name)
    if phone is not None:
        student.phone = phone.strip() or None
    if parent_phone is not None:
        student.parent_phone = parent_phone.strip() or None
    if grade_level is not None:
        student.grade_level = _validate_grade(grade_level)
    if notes is not None:
        student.notes = notes.strip() or None
    await log_audit(
        session,
        action="student.updated",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="student",
        target_id=student.id,
        details={},
    )
    await session.commit()
    await session.refresh(student)
    return student


async def delete_student(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID,
) -> None:
    """ORG_OWNER / ADMIN only. Soft delete (deleted_at). Enrollments stay
    as history, but the student disappears from lists and rosters."""
    role = await _resolve_role(session, user, organization_id)
    if role not in _MANAGE_ROLES:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to delete students.",
        )
    # Phase 14: a suspended/cancelled subscription blocks every write.
    await require_writes_allowed(session, organization_id)
    student = await load_org_row(session, Student, student_id, organization_id)
    _check_not_deleted(student, "Student")
    student.deleted_at = datetime.now(timezone.utc)
    await log_audit(
        session,
        action="student.deleted",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="student",
        target_id=student.id,
        details={},
    )
    await session.commit()


# --- guardian links (RBAC rule 2: parents see only their children) --------

async def link_guardian(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID,
    parent_user_id: uuid.UUID,
) -> dict:
    """ORG_OWNER / ADMIN only. Links a parent user to a student so the
    parent can read that child. 409 when already linked; the parent must
    be a member of this org (422 otherwise)."""
    role = await _resolve_role(session, user, organization_id)
    if role not in _MANAGE_ROLES:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to manage guardian links.",
        )
    # Phase 14: a suspended/cancelled subscription blocks every write.
    await require_writes_allowed(session, organization_id)
    student = await load_org_row(session, Student, student_id, organization_id)
    _check_not_deleted(student, "Student")
    parent = await session.get(User, parent_user_id)
    if parent is None:
        raise ApiError(404, "not_found", "Parent user not found.")
    membership = await session.execute(
        select(OrganizationMembership).where(
            OrganizationMembership.organization_id == organization_id,
            OrganizationMembership.user_id == parent_user_id,
        )
    )
    if membership.scalar_one_or_none() is None:
        raise ApiError(
            422,
            "validation_error",
            "The parent must be a member of this organization.",
        )
    existing = (
        await session.execute(
            select(GuardianLink).where(
                GuardianLink.parent_user_id == parent_user_id,
                GuardianLink.student_id == student_id,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        raise ApiError(409, "conflict", "This parent is already linked.")
    link = GuardianLink(
        organization_id=organization_id,
        parent_user_id=parent_user_id,
        student_id=student_id,
    )
    session.add(link)
    await log_audit(
        session,
        action="guardian.linked",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="student",
        target_id=student.id,
        details={"parent_user_id": str(parent_user_id)},
    )
    await session.commit()
    return {
        "student_id": student_id,
        "parent_user_id": parent_user_id,
    }


async def unlink_guardian(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID,
    parent_user_id: uuid.UUID,
) -> None:
    role = await _resolve_role(session, user, organization_id)
    if role not in _MANAGE_ROLES:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to manage guardian links.",
        )
    # Phase 14: a suspended/cancelled subscription blocks every write.
    await require_writes_allowed(session, organization_id)
    student = await load_org_row(session, Student, student_id, organization_id)
    _check_not_deleted(student, "Student")
    link = (
        await session.execute(
            select(GuardianLink).where(
                GuardianLink.organization_id == organization_id,
                GuardianLink.parent_user_id == parent_user_id,
                GuardianLink.student_id == student_id,
            )
        )
    ).scalar_one_or_none()
    if link is None:
        raise ApiError(404, "not_found", "Guardian link not found.")
    await session.delete(link)
    await log_audit(
        session,
        action="guardian.unlinked",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="student",
        target_id=student.id,
        details={"parent_user_id": str(parent_user_id)},
    )
    await session.commit()


async def list_guardians(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID,
) -> list[dict]:
    role = await _resolve_role(session, user, organization_id)
    if role not in _MANAGE_ROLES:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to list guardian links.",
        )
    student = await load_org_row(session, Student, student_id, organization_id)
    _check_not_deleted(student, "Student")
    rows = (
        await session.execute(
            select(GuardianLink, User)
            .join(User, User.id == GuardianLink.parent_user_id)
            .where(
                GuardianLink.organization_id == organization_id,
                GuardianLink.student_id == student_id,
            )
            .order_by(GuardianLink.created_at)
        )
    ).all()
    return [
        {
            "student_id": student_id,
            "parent_user_id": link.parent_user_id,
            "parent_email": parent.email,
            "parent_full_name": parent.full_name,
        }
        for link, parent in rows
    ]


# --- groups ----------------------------------------------------------------

async def create_group(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    name: str,
    grade_level: str,
    teacher_user_id: uuid.UUID | None = None,
    schedule_note: str | None = None,
) -> Group:
    """ORG_OWNER / ADMIN / TEACHER. A teacher creates only their own
    groups (teacher_user_id is forced to the caller); OWNER/ADMIN may
    assign any TEACHER member of the org, or leave it unassigned."""
    role = await _resolve_role(session, user, organization_id)
    if role not in _CREATE_GROUP_ROLES:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to create groups.",
        )
    if role == "TEACHER":
        if teacher_user_id is not None and teacher_user_id != user.id:
            raise ApiError(
                403,
                "forbidden",
                "Teachers can only create their own groups.",
            )
        teacher_user_id = user.id
    elif teacher_user_id is not None:
        teacher = await session.get(User, teacher_user_id)
        if teacher is None:
            raise ApiError(404, "not_found", "Teacher user not found.")
        membership = (
            await session.execute(
                select(OrganizationMembership).where(
                    OrganizationMembership.organization_id == organization_id,
                    OrganizationMembership.user_id == teacher_user_id,
                    OrganizationMembership.role == "TEACHER",
                )
            )
        ).scalar_one_or_none()
        if membership is None:
            raise ApiError(
                422,
                "validation_error",
                "The teacher must be a TEACHER member of this organization.",
            )
    # Phase 14: growth gate + group limit for the plan.
    await require_growth_allowed(session, organization_id)
    await check_limit(session, organization_id, "groups")
    group = Group(
        organization_id=organization_id,
        teacher_user_id=teacher_user_id,
        name=_validate_name(name, "name"),
        grade_level=_validate_grade(grade_level),
        schedule_note=schedule_note.strip() if schedule_note else None,
    )
    session.add(group)
    await session.flush()
    await log_audit(
        session,
        action="group.created",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="group",
        target_id=group.id,
        details={"grade_level": group.grade_level},
    )
    await session.commit()
    await session.refresh(group)
    return _group_out(group, 0)


async def list_groups(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    q: str | None = None,
    grade_level: str | None = None,
    teacher_user_id: uuid.UUID | None = None,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[dict], int]:
    """OWNER/ADMIN see all; TEACHER sees only their own groups; ASSISTANT
    sees the org read-only (documented scope clarification); PARENT sees
    groups containing a linked child; STUDENT sees groups they are
    enrolled in (Phase 12)."""
    role = await _resolve_role(session, user, organization_id)
    stmt = scoped_select(Group, organization_id)
    if grade_level is not None:
        stmt = stmt.where(Group.grade_level == _validate_grade(grade_level))
    if q:
        stmt = stmt.where(Group.name.ilike(f"%{q.strip()}%"))
    if teacher_user_id is not None:
        stmt = stmt.where(Group.teacher_user_id == teacher_user_id)
    if role in _MANAGE_ROLES or role == "ASSISTANT":
        pass  # org-wide
    elif role == "TEACHER":
        stmt = stmt.where(Group.teacher_user_id == user.id)
    elif role == "PARENT":
        allowed = await _parent_group_ids(session, organization_id, user.id)
        if not allowed:
            return [], 0
        stmt = stmt.where(Group.id.in_(allowed))
    elif role == "STUDENT":
        linked = await _linked_student_id(session, organization_id, user.id)
        if linked is None:
            return [], 0
        allowed = await _student_group_ids(
            session, organization_id, linked
        )
        if not allowed:
            return [], 0
        stmt = stmt.where(Group.id.in_(allowed))
    else:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to list groups.",
        )
    total = (
        await session.execute(
            select(func.count()).select_from(stmt.subquery())
        )
    ).scalar_one()
    rows = (
        await session.execute(
            stmt.order_by(Group.created_at.desc())
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).scalars().all()
    groups = list(rows)
    counts = await _group_student_counts(
        session, organization_id, [g.id for g in groups]
    )
    return [_group_out(g, counts.get(g.id, 0)) for g in groups], total


async def get_group(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID,
) -> dict:
    group = await load_org_row(session, Group, group_id, organization_id)
    _check_not_deleted(group, "Group")
    await _group_access(
        session, user=user, organization_id=organization_id, group=group
    )
    counts = await _group_student_counts(session, organization_id, [group.id])
    return _group_out(group, counts.get(group.id, 0))


async def update_group(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID,
    name: str | None = None,
    grade_level: str | None = None,
    teacher_user_id: uuid.UUID | None = None,
    schedule_note: str | None = None,
) -> Group:
    """ORG_OWNER / ADMIN / TEACHER (own groups). Only OWNER/ADMIN may
    reassign the teacher; a teacher updates name/grade/schedule only."""
    group = await load_org_row(session, Group, group_id, organization_id)
    _check_not_deleted(group, "Group")
    role = await _resolve_role(session, user, organization_id)
    if role == "TEACHER":
        if group.teacher_user_id != user.id:
            raise ApiError(
                403,
                "forbidden",
                "You do not have permission for this resource.",
            )
        if teacher_user_id is not None:
            raise ApiError(
                403,
                "forbidden",
                "Teachers cannot reassign a group.",
            )
    elif role not in _MANAGE_ROLES:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to update groups.",
        )
    # Phase 14: a suspended/cancelled subscription blocks every write.
    await require_writes_allowed(session, organization_id)
    if name is not None:
        group.name = _validate_name(name, "name")
    if grade_level is not None:
        group.grade_level = _validate_grade(grade_level)
    if teacher_user_id is not None and role in _MANAGE_ROLES:
        teacher = await session.get(User, teacher_user_id)
        if teacher is None:
            raise ApiError(404, "not_found", "Teacher user not found.")
        membership = (
            await session.execute(
                select(OrganizationMembership).where(
                    OrganizationMembership.organization_id == organization_id,
                    OrganizationMembership.user_id == teacher_user_id,
                    OrganizationMembership.role == "TEACHER",
                )
            )
        ).scalar_one_or_none()
        if membership is None:
            raise ApiError(
                422,
                "validation_error",
                "The teacher must be a TEACHER member of this organization.",
            )
        group.teacher_user_id = teacher_user_id
    if schedule_note is not None:
        group.schedule_note = schedule_note.strip() or None
    await log_audit(
        session,
        action="group.updated",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="group",
        target_id=group.id,
        details={},
    )
    await session.commit()
    await session.refresh(group)
    counts = await _group_student_counts(session, organization_id, [group.id])
    return _group_out(group, counts.get(group.id, 0))


async def delete_group(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID,
) -> None:
    """ORG_OWNER / ADMIN only. Soft delete; blocked (409) while students
    are enrolled — remove (or reassign) the enrollments first."""
    role = await _resolve_role(session, user, organization_id)
    if role not in _MANAGE_ROLES:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to delete groups.",
        )
    # Phase 14: a suspended/cancelled subscription blocks every write.
    await require_writes_allowed(session, organization_id)
    group = await load_org_row(session, Group, group_id, organization_id)
    _check_not_deleted(group, "Group")
    enrolled = (
        await session.execute(
            select(func.count())
            .select_from(GroupEnrollment)
            .where(GroupEnrollment.group_id == group.id)
        )
    ).scalar_one()
    if enrolled > 0:
        raise ApiError(
            409,
            "conflict",
            "Group has enrolled students; remove the enrollments first.",
        )
    group.deleted_at = datetime.now(timezone.utc)
    await log_audit(
        session,
        action="group.deleted",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="group",
        target_id=group.id,
        details={},
    )
    await session.commit()


# --- enrollments -----------------------------------------------------------

async def _check_enrollment_scope(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group: Group,
) -> None:
    """Who may change a group's roster: OWNER/ADMIN, the group's own
    teacher, or an assistant (org-scoped, documented scope
    clarification)."""
    role = await _resolve_role(session, user, organization_id)
    if role in _MANAGE_ROLES:
        return
    if role == "TEACHER" and group.teacher_user_id == user.id:
        return
    if role == "ASSISTANT":
        return
    raise ApiError(
        403,
        "forbidden",
        "You do not have permission to manage enrollments.",
    )


async def list_enrollments(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID,
) -> list[dict]:
    """The group's roster: enrolled, non-deleted students with their
    enrollment date. OWNER/ADMIN, the group's teacher, or an assistant.
    Phase 12: a student sees only their own enrollment row in a group
    they belong to; a parent sees only their linked children's rows
    (RBAC rule 3 — a student never sees other students' records)."""
    group = await load_org_row(session, Group, group_id, organization_id)
    _check_not_deleted(group, "Group")
    await _group_access(
        session, user=user, organization_id=organization_id, group=group
    )
    role = await _resolve_role(session, user, organization_id)
    stmt = (
        select(GroupEnrollment, Student)
        .join(Student, Student.id == GroupEnrollment.student_id)
        .where(
            GroupEnrollment.organization_id == organization_id,
            GroupEnrollment.group_id == group_id,
            Student.deleted_at.is_(None),
        )
    )
    if role == "STUDENT":
        linked = await _linked_student_id(session, organization_id, user.id)
        if linked is None:
            return []
        stmt = stmt.where(GroupEnrollment.student_id == linked)
    elif role == "PARENT":
        allowed = await _parent_student_ids(session, organization_id, user.id)
        if not allowed:
            return []
        stmt = stmt.where(GroupEnrollment.student_id.in_(allowed))
    rows = (await session.execute(stmt.order_by(GroupEnrollment.enrolled_at))).all()
    return [
        {
            "group_id": group_id,
            "student_id": student.id,
            "full_name": student.full_name,
            "grade_level": student.grade_level,
            "enrolled_at": enrollment.enrolled_at,
        }
        for enrollment, student in rows
    ]


async def add_enrollment(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID,
    student_id: uuid.UUID,
) -> dict:
    group = await load_org_row(session, Group, group_id, organization_id)
    _check_not_deleted(group, "Group")
    await _check_enrollment_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    # Phase 14: a suspended/cancelled subscription blocks every write.
    await require_writes_allowed(session, organization_id)
    student = await load_org_row(session, Student, student_id, organization_id)
    _check_not_deleted(student, "Student")
    existing = (
        await session.execute(
            select(GroupEnrollment).where(
                GroupEnrollment.group_id == group_id,
                GroupEnrollment.student_id == student_id,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        raise ApiError(
            409, "conflict", "This student is already enrolled in the group."
        )
    enrollment = GroupEnrollment(
        organization_id=organization_id,
        group_id=group_id,
        student_id=student_id,
    )
    session.add(enrollment)
    await session.flush()
    await log_audit(
        session,
        action="enrollment.added",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="group",
        target_id=group_id,
        details={"student_id": str(student_id)},
    )
    await session.commit()
    await session.refresh(enrollment)
    return {
        "group_id": group_id,
        "student_id": student.id,
        "full_name": student.full_name,
        "grade_level": student.grade_level,
        "enrolled_at": enrollment.enrolled_at,
    }


async def remove_enrollment(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID,
    student_id: uuid.UUID,
) -> None:
    group = await load_org_row(session, Group, group_id, organization_id)
    _check_not_deleted(group, "Group")
    await _check_enrollment_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    # Phase 14: a suspended/cancelled subscription blocks every write.
    await require_writes_allowed(session, organization_id)
    # The student must be in this org (403 otherwise); a missing student
    # is a 404 on the enrollment, not on the student.
    student = await session.get(Student, student_id)
    if student is None or student.organization_id != organization_id:
        raise ApiError(404, "not_found", "Enrollment not found.")
    enrollment = (
        await session.execute(
            select(GroupEnrollment).where(
                GroupEnrollment.group_id == group_id,
                GroupEnrollment.student_id == student_id,
            )
        )
    ).scalar_one_or_none()
    if enrollment is None:
        raise ApiError(404, "not_found", "Enrollment not found.")
    await session.delete(enrollment)
    await log_audit(
        session,
        action="enrollment.removed",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="group",
        target_id=group_id,
        details={"student_id": str(student_id)},
    )
    await session.commit()


# --- import / export -------------------------------------------------------

def _normalize_headers(headers: list) -> dict[str, int]:
    """Map normalized header name -> column index. Unknown columns are
    ignored; missing required columns are a file-level error."""
    mapping: dict[str, int] = {}
    for idx, raw in enumerate(headers):
        if raw is None:
            continue
        name = str(raw).strip().lower()
        if name and name not in mapping:
            mapping[name] = idx
    missing = [c for c in REQUIRED_IMPORT_COLUMNS if c not in mapping]
    if missing:
        raise ApiError(
            422,
            "validation_error",
            "Missing required column(s): " + ", ".join(missing) + ".",
        )
    return mapping


def _parse_csv(data: bytes) -> list[dict]:
    text = data.decode("utf-8-sig")
    reader = csv.reader(io.StringIO(text))
    rows = [row for row in reader if any(cell.strip() for cell in row)]
    if not rows:
        raise ApiError(422, "validation_error", "The file has no data rows.")
    headers = _normalize_headers(rows[0])
    parsed = []
    for i, row in enumerate(rows[1:], start=2):
        parsed.append(
            {
                col: (
                    row[idx].strip()
                    if idx < len(row) and row[idx] is not None
                    else ""
                )
                for col, idx in headers.items()
            }
            | {"_row": i}
        )
    return parsed


def _parse_xlsx(data: bytes) -> list[dict]:
    import openpyxl

    try:
        wb = openpyxl.load_workbook(
            io.BytesIO(data), read_only=True, data_only=True
        )
    except Exception:
        raise ApiError(
            422, "validation_error", "Could not read the Excel file."
        )
    ws = wb.active
    rows = [row for row in ws.iter_rows(values_only=True)]
    rows = [row for row in rows if any(c is not None and str(c).strip() for c in row)]
    if not rows:
        raise ApiError(422, "validation_error", "The file has no data rows.")
    headers = _normalize_headers(list(rows[0]))
    parsed = []
    for i, row in enumerate(rows[1:], start=2):
        parsed.append(
            {
                col: (
                    str(row[idx]).strip()
                    if idx < len(row) and row[idx] is not None
                    else ""
                )
                for col, idx in headers.items()
            }
            | {"_row": i}
        )
    return parsed


def _validate_import_rows(rows: list[dict]) -> list[dict]:
    """Validate every row first (atomic import: one bad row rejects the
    whole file, nothing is created). Returns cleaned row dicts."""
    if len(rows) > MAX_IMPORT_ROWS:
        raise ApiError(
            422,
            "validation_error",
            f"Too many rows: {len(rows)} (max {MAX_IMPORT_ROWS}).",
        )
    errors: list[dict] = []
    cleaned: list[dict] = []
    for row in rows:
        row_no = row["_row"]
        full_name = (row.get("full_name") or "").strip()
        grade = (row.get("grade_level") or "").strip()
        if not full_name:
            errors.append(
                {"row": row_no, "field": "full_name",
                 "message": "full_name must not be empty."}
            )
        if grade not in GRADE_LEVELS:
            errors.append(
                {"row": row_no, "field": "grade_level",
                 "message": "grade_level must be one of: prep1, prep2, prep3."}
            )
        if not errors or all(e["row"] != row_no for e in errors):
            cleaned.append(
                {
                    "full_name": full_name,
                    "grade_level": grade,
                    "phone": (row.get("phone") or "").strip() or None,
                    "parent_phone": (row.get("parent_phone") or "").strip()
                    or None,
                    "notes": (row.get("notes") or "").strip() or None,
                }
            )
    if errors:
        raise ApiError(
            422,
            "validation_error",
            f"{len(errors)} row(s) failed validation; nothing was imported.",
            details=errors,
        )
    if not cleaned:
        raise ApiError(422, "validation_error", "The file has no data rows.")
    return cleaned


async def import_students(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    filename: str,
    data: bytes,
) -> dict:
    """ORG_OWNER / ADMIN only. Excel (.xlsx) or CSV. Atomic: every row is
    validated before anything is created; one bad row rejects the file."""
    role = await _resolve_role(session, user, organization_id)
    if role not in _MANAGE_ROLES:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to import students.",
        )
    if len(data) > MAX_IMPORT_BYTES:
        raise ApiError(
            422, "validation_error", "File is too large (max 5 MB)."
        )
    if not data:
        raise ApiError(422, "validation_error", "The file is empty.")
    name = (filename or "").strip().lower()
    if name.endswith(".csv"):
        rows = _parse_csv(data)
    elif name.endswith((".xlsx", ".xls")):
        rows = _parse_xlsx(data)
    else:
        raise ApiError(
            422,
            "validation_error",
            "Unsupported file type; upload a .csv or .xlsx file.",
        )
    cleaned = _validate_import_rows(rows)
    # Phase 14: growth gate + student limit for the whole file.
    await require_growth_allowed(session, organization_id)
    await check_limit(session, organization_id, "students", additional=len(cleaned))
    created: list[Student] = []
    for item in cleaned:
        student = Student(
            organization_id=organization_id,
            full_name=item["full_name"],
            grade_level=item["grade_level"],
            phone=item["phone"],
            parent_phone=item["parent_phone"],
            notes=item["notes"],
        )
        session.add(student)
        created.append(student)
    await session.flush()
    await log_audit(
        session,
        action="student.imported",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="student",
        target_id=None,
        details={"created": len(created), "filename": filename},
    )
    await session.commit()
    return {
        "created": len(created),
        "student_ids": [str(s.id) for s in created],
    }


def _sanitize_csv_cell(value: str) -> str:
    """Neutralize CSV formula injection (SEC-API-07 / T11).

    A cell that starts (after leading spaces/tabs, which spreadsheet
    apps trim) with ``=``, ``+``, ``-`` or ``@`` — or starts with a
    tab / carriage return — is executed as a formula when the file is
    opened in Excel/Sheets. Prefixing such a cell with a single quote
    forces it to be treated as plain text. Applied to every
    user-controlled column in every CSV export.
    """
    if not value:
        return value
    stripped = value.lstrip(" \t")
    if stripped and (
        stripped[0] in "=+-@"
        or value[0] in "\t\r"
    ):
        return "'" + value
    return value


async def export_students_csv(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    q: str | None = None,
    grade_level: str | None = None,
    group_id: uuid.UUID | None = None,
) -> str:
    """CSV export of the caller's visible students (same role scoping and
    filters as the list endpoint). OWNER/ADMIN, TEACHER (own groups),
    ASSISTANT (org scope); PARENT sees only their children."""
    role = await _resolve_role(session, user, organization_id)
    if role == "STUDENT":
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to export students.",
        )
    stmt = scoped_select(Student, organization_id)
    if grade_level is not None:
        stmt = stmt.where(Student.grade_level == _validate_grade(grade_level))
    if q:
        stmt = stmt.where(Student.full_name.ilike(f"%{q.strip()}%"))
    if group_id is not None:
        await load_org_row(session, Group, group_id, organization_id)
        stmt = stmt.join(
            GroupEnrollment,
            GroupEnrollment.student_id == Student.id,
        ).where(GroupEnrollment.group_id == group_id)
    if role == "TEACHER":
        allowed = await _teacher_student_ids(session, organization_id, user.id)
        if not allowed:
            rows: list[Student] = []
        else:
            stmt = stmt.where(Student.id.in_(allowed))
            rows = (
                await session.execute(stmt.order_by(Student.created_at.desc()))
            ).scalars().all()
    elif role == "PARENT":
        allowed = await _parent_student_ids(session, organization_id, user.id)
        if not allowed:
            rows = []
        else:
            stmt = stmt.where(Student.id.in_(allowed))
            rows = (
                await session.execute(stmt.order_by(Student.created_at.desc()))
            ).scalars().all()
    else:
        rows = (
            await session.execute(stmt.order_by(Student.created_at.desc()))
        ).scalars().all()
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["full_name", "phone", "parent_phone", "grade_level", "notes"])
    for s in rows:
        writer.writerow(
            [
                _sanitize_csv_cell(s.full_name),
                _sanitize_csv_cell(s.phone or ""),
                _sanitize_csv_cell(s.parent_phone or ""),
                _sanitize_csv_cell(s.grade_level),
                _sanitize_csv_cell(s.notes or ""),
            ]
        )
    return buf.getvalue()


# --- attendance (Phase 7) --------------------------------------------------

ATTENDANCE_STATUSES = {"present", "absent", "late"}

_RECORD_ATTENDANCE_ROLES = {"ORGANIZATION_OWNER", "ADMIN", "TEACHER", "ASSISTANT"}
_PATCH_ATTENDANCE_ROLES = {"ORGANIZATION_OWNER", "ADMIN", "TEACHER"}


def _validate_attendance_status(status: str) -> str:
    value = status.strip().lower()
    if value not in ATTENDANCE_STATUSES:
        raise ApiError(
            422,
            "validation_error",
            "status must be one of: present, absent, late.",
        )
    return value


def _validate_session_date(session_date: date) -> date:
    if session_date > date.today():
        raise ApiError(
            422,
            "validation_error",
            "session_date must not be in the future.",
        )
    return session_date


def _validate_date_range(
    date_from: date | None, date_to: date | None
) -> None:
    if date_from is not None and date_to is not None and date_from > date_to:
        raise ApiError(
            422,
            "validation_error",
            "date_from must not be after date_to.",
        )


async def _check_record_scope(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group: Group,
) -> None:
    """Who may record attendance for a group: OWNER/ADMIN, the group's
    own teacher, or an assistant (org-scoped, documented scope
    clarification from Phase 6)."""
    role = await _resolve_role(session, user, organization_id)
    if role in _MANAGE_ROLES:
        return
    if role == "TEACHER":
        if group.teacher_user_id == user.id:
            return
    elif role == "ASSISTANT":
        return
    raise ApiError(
        403,
        "forbidden",
        "You do not have permission to record attendance for this group.",
    )


async def _attendance_read_scope(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group: Group | None = None,
    student: Student | None = None,
) -> None:
    """Role check for reading attendance rows. OWNER/ADMIN read all;
    TEACHER reads only their own groups; ASSISTANT reads org-wide
    (Phase 6 scope clarification); PARENT reads only linked children;
    STUDENT reads only their own linked record (Phase 12)."""
    role = await _resolve_role(session, user, organization_id)
    if role in _MANAGE_ROLES or role == "ASSISTANT":
        return
    if role == "TEACHER":
        if group is not None:
            # A pinned group must be the teacher's own.
            if group.teacher_user_id == user.id:
                return
        elif student is not None:
            allowed = await _teacher_student_ids(
                session, organization_id, user.id
            )
            if student.id in allowed:
                return
        else:
            # No filter pinned: the list/summary query restricts to
            # the teacher's own groups itself.
            return
    elif role == "PARENT":
        if student is not None:
            # A pinned student must be one of the parent's children.
            allowed = await _parent_student_ids(
                session, organization_id, user.id
            )
            if student.id in allowed:
                return
        else:
            # Group pinned or nothing pinned: the list/summary query
            # restricts to the parent's linked children itself.
            return
    elif role == "STUDENT":
        linked = await _linked_student_id(session, organization_id, user.id)
        if student is not None:
            # A pinned student must be the student's own record.
            if linked is not None and student.id == linked:
                return
        elif group is not None:
            # A pinned group must be one the student is enrolled in.
            if linked is not None:
                enrolled = await _student_group_ids(
                    session, organization_id, linked
                )
                if group.id in enrolled:
                    return
        else:
            # No filter pinned: the list/summary query restricts to
            # the student's own record itself — an unlinked student
            # gets an empty list, not a 403 (empty-state contract).
            return
    raise ApiError(
        403,
        "forbidden",
        "You do not have permission to read attendance.",
    )


def _attendance_out(
    record: AttendanceRecord,
    student_name: str | None = None,
    group_name: str | None = None,
) -> dict:
    return {
        "id": record.id,
        "organization_id": record.organization_id,
        "group_id": record.group_id,
        "student_id": record.student_id,
        "student_name": student_name,
        "group_name": group_name,
        "session_date": record.session_date,
        "status": record.status,
        "recorded_by": record.recorded_by,
        "created_at": record.created_at,
        "updated_at": record.updated_at,
    }


async def _attendance_names(
    session: AsyncSession,
    organization_id: uuid.UUID,
    records: list[AttendanceRecord],
) -> tuple[dict, dict]:
    """Batch-load student/group display names for a page of records."""
    student_ids = {r.student_id for r in records}
    group_ids = {r.group_id for r in records}
    student_names: dict = {}
    group_names: dict = {}
    if student_ids:
        rows = (
            await session.execute(
                select(Student.id, Student.full_name).where(
                    Student.organization_id == organization_id,
                    Student.id.in_(student_ids),
                )
            )
        ).all()
        student_names = {row[0]: row[1] for row in rows}
    if group_ids:
        rows = (
            await session.execute(
                select(Group.id, Group.name).where(
                    Group.organization_id == organization_id,
                    Group.id.in_(group_ids),
                )
            )
        ).all()
        group_names = {row[0]: row[1] for row in rows}
    return student_names, group_names


async def _enrolled_student_ids(
    session: AsyncSession,
    organization_id: uuid.UUID,
    group_id: uuid.UUID,
) -> set[uuid.UUID]:
    """Non-deleted students enrolled in one group."""
    rows = (
        await session.execute(
            select(GroupEnrollment.student_id)
            .join(Student, Student.id == GroupEnrollment.student_id)
            .where(
                GroupEnrollment.organization_id == organization_id,
                GroupEnrollment.group_id == group_id,
                Student.deleted_at.is_(None),
            )
        )
    ).scalars().all()
    return set(rows)


async def record_attendance(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID,
    session_date: date,
    records: list[dict],
) -> list[dict]:
    """Record (or re-mark) one session for a whole group, in one
    transaction (API_SPECIFICATION.md §2 Attendance, §3 rules 4-5).

    OWNER/ADMIN, the group's own teacher, or an assistant. Every
    student must be enrolled (non-deleted) in the group; one bad row
    rejects the whole session (422, nothing written). Re-marking a
    student already recorded for this session updates the row instead
    of duplicating it (UNIQUE group_id/student_id/session_date), so
    the endpoint is idempotent per session.
    """
    group = await load_org_row(session, Group, group_id, organization_id)
    _check_not_deleted(group, "Group")
    await _check_record_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    # Phase 14: a suspended/cancelled subscription blocks every write.
    await require_writes_allowed(session, organization_id)
    _validate_session_date(session_date)
    if not records:
        raise ApiError(
            422,
            "validation_error",
            "records must contain at least one student.",
        )
    seen: set[uuid.UUID] = set()
    payload: list[tuple[uuid.UUID, str]] = []
    for item in records:
        student_id = item["student_id"]
        if student_id in seen:
            raise ApiError(
                422,
                "validation_error",
                "Duplicate student in records.",
            )
        seen.add(student_id)
        payload.append(
            (student_id, _validate_attendance_status(item["status"]))
        )
    enrolled = await _enrolled_student_ids(session, organization_id, group.id)
    for student_id, _status in payload:
        if student_id not in enrolled:
            raise ApiError(
                422,
                "validation_error",
                "Every student must be enrolled in this group.",
            )
    # Lock this session's rows before changing them (spec §3 rule 5).
    existing_rows = (
        await session.execute(
            select(AttendanceRecord)
            .where(
                AttendanceRecord.organization_id == organization_id,
                AttendanceRecord.group_id == group.id,
                AttendanceRecord.session_date == session_date,
            )
            .with_for_update()
        )
    ).scalars().all()
    by_student = {row.student_id: row for row in existing_rows}
    created = 0
    updated = 0
    out_records: list[AttendanceRecord] = []
    # Phase 13: only students who BECAME absent in this session get a
    # notification — re-marking an already-absent student does not
    # re-notify their parents.
    newly_absent: list[uuid.UUID] = []
    for student_id, status in payload:
        row = by_student.get(student_id)
        if row is None:
            row = AttendanceRecord(
                organization_id=organization_id,
                group_id=group.id,
                student_id=student_id,
                session_date=session_date,
                status=status,
                recorded_by=user.id,
            )
            session.add(row)
            created += 1
            if status == "absent":
                newly_absent.append(student_id)
        else:
            if row.status != "absent" and status == "absent":
                newly_absent.append(student_id)
            row.status = status
            row.recorded_by = user.id
            updated += 1
        out_records.append(row)
    await session.flush()
    await log_audit(
        session,
        action="attendance.recorded",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="group",
        target_id=group.id,
        details={
            "session_date": session_date.isoformat(),
            "created": created,
            "updated": updated,
        },
    )
    if newly_absent:
        absent_names = await _student_names(
            session, organization_id, set(newly_absent)
        )
        for sid in newly_absent:
            await _notify_student_and_parents(
                session,
                organization_id=organization_id,
                student_id=sid,
                type="absence",
                title=f"غياب — {session_date.isoformat()}",
                body=(
                    f"تم تسجيل غياب {absent_names.get(sid, 'الطالب')} "
                    f"في مجموعة {group.name} بتاريخ "
                    f"{session_date.isoformat()}."
                ),
                entity_type="group",
                entity_id=group.id,
            )
    await session.commit()
    for row in out_records:
        await session.refresh(row)
    student_names, group_names = await _attendance_names(
        session, organization_id, out_records
    )
    return [
        _attendance_out(
            row,
            student_names.get(row.student_id),
            group_names.get(row.group_id),
        )
        for row in out_records
    ]


async def list_attendance(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID | None = None,
    student_id: uuid.UUID | None = None,
    session_date: date | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[dict], int]:
    """Owner-scope read (API_SPECIFICATION.md §2 Attendance).
    TEACHER sees only their own groups; ASSISTANT reads org-wide;
    PARENT sees only linked children; STUDENT sees only their own
    linked record (Phase 12)."""
    _validate_date_range(date_from, date_to)
    role = await _resolve_role(session, user, organization_id)
    group = None
    student = None
    if group_id is not None:
        group = await load_org_row(session, Group, group_id, organization_id)
        _check_not_deleted(group, "Group")
    if student_id is not None:
        student = await load_org_row(
            session, Student, student_id, organization_id
        )
        _check_not_deleted(student, "Student")
    await _attendance_read_scope(
        session,
        user=user,
        organization_id=organization_id,
        group=group,
        student=student,
    )
    stmt = scoped_select(AttendanceRecord, organization_id)
    if group_id is not None:
        stmt = stmt.where(AttendanceRecord.group_id == group_id)
    if student_id is not None:
        stmt = stmt.where(AttendanceRecord.student_id == student_id)
    if session_date is not None:
        stmt = stmt.where(AttendanceRecord.session_date == session_date)
    if date_from is not None:
        stmt = stmt.where(AttendanceRecord.session_date >= date_from)
    if date_to is not None:
        stmt = stmt.where(AttendanceRecord.session_date <= date_to)
    if role == "TEACHER":
        own_groups = await _teacher_group_ids(
            session, organization_id, user.id
        )
        if not own_groups:
            return [], 0
        stmt = stmt.where(AttendanceRecord.group_id.in_(own_groups))
    elif role == "PARENT":
        allowed = await _parent_student_ids(
            session, organization_id, user.id
        )
        if not allowed:
            return [], 0
        stmt = stmt.where(AttendanceRecord.student_id.in_(allowed))
    elif role == "STUDENT":
        linked = await _linked_student_id(session, organization_id, user.id)
        if linked is None:
            return [], 0
        stmt = stmt.where(AttendanceRecord.student_id == linked)
    total = (
        await session.execute(
            select(func.count()).select_from(stmt.subquery())
        )
    ).scalar_one()
    rows = (
        await session.execute(
            stmt.order_by(
                AttendanceRecord.session_date.desc(),
                AttendanceRecord.created_at.desc(),
            )
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).scalars().all()
    records = list(rows)
    student_names, group_names = await _attendance_names(
        session, organization_id, records
    )
    return [
        _attendance_out(
            row,
            student_names.get(row.student_id),
            group_names.get(row.group_id),
        )
        for row in records
    ], total


async def get_attendance(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    record_id: uuid.UUID,
) -> dict:
    record = await load_org_row(
        session, AttendanceRecord, record_id, organization_id
    )
    group = await load_org_row(
        session, Group, record.group_id, organization_id
    )
    student = await load_org_row(
        session, Student, record.student_id, organization_id
    )
    await _attendance_read_scope(
        session,
        user=user,
        organization_id=organization_id,
        group=group,
        student=student,
    )
    student_names, group_names = await _attendance_names(
        session, organization_id, [record]
    )
    return _attendance_out(
        record,
        student_names.get(record.student_id),
        group_names.get(record.group_id),
    )


async def update_attendance(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    record_id: uuid.UUID,
    status: str,
) -> dict:
    """PATCH one record (API_SPECIFICATION.md §2 Attendance).
    OWNER/ADMIN or the group's own teacher — assistants may record a
    session but may not correct single rows (spec)."""
    status = _validate_attendance_status(status)
    record = await load_org_row(
        session, AttendanceRecord, record_id, organization_id
    )
    group = await load_org_row(
        session, Group, record.group_id, organization_id
    )
    _check_not_deleted(group, "Group")
    role = await _resolve_role(session, user, organization_id)
    if role == "TEACHER":
        if group.teacher_user_id != user.id:
            raise ApiError(
                403,
                "forbidden",
                "You do not have permission for this resource.",
            )
    elif role not in _MANAGE_ROLES:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to update attendance.",
        )
    # Phase 14: a suspended/cancelled subscription blocks every write.
    await require_writes_allowed(session, organization_id)
    # Lock the row before changing it (spec §3 rule 5).
    locked = (
        await session.execute(
            select(AttendanceRecord)
            .where(AttendanceRecord.id == record.id)
            .with_for_update()
        )
    ).scalar_one()
    locked.status = status
    locked.recorded_by = user.id
    await log_audit(
        session,
        action="attendance.updated",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="attendance_record",
        target_id=record.id,
        details={
            "group_id": str(group.id),
            "session_date": record.session_date.isoformat(),
            "status": status,
        },
    )
    await session.commit()
    await session.refresh(locked)
    student_names, group_names = await _attendance_names(
        session, organization_id, [locked]
    )
    return _attendance_out(
        locked,
        student_names.get(locked.student_id),
        group_names.get(locked.group_id),
    )


async def _paginate_students(
    session: AsyncSession, stmt, *, page: int, per_page: int
) -> tuple[list, int]:
    """Total + one page of students, paginated in SQL. The summary
    endpoints used to load EVERY student into memory and slice in
    Python — with thousands of students, every page request loaded
    the whole org. Now the database does the paging (COUNT for the
    total, OFFSET/LIMIT for the page)."""
    total = (
        await session.execute(
            select(func.count()).select_from(stmt.subquery())
        )
    ).scalar_one()
    page_students = (
        await session.execute(
            stmt.offset((page - 1) * per_page).limit(per_page)
        )
    ).scalars().all()
    return page_students, total


async def attendance_summary(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID | None = None,
    student_id: uuid.UUID | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[dict], int]:
    """Per-student attendance statistics: present / absent / late /
    total / rate (rate = (present + late) / total, null when nothing
    is recorded yet). Students with no records still appear, with
    total 0 — a student who never attended must be visible.

    Scope follows the list endpoint: OWNER/ADMIN/ASSISTANT org-wide,
    TEACHER their own groups, PARENT their linked children."""
    _validate_date_range(date_from, date_to)
    role = await _resolve_role(session, user, organization_id)
    group = None
    student = None
    if group_id is not None:
        group = await load_org_row(session, Group, group_id, organization_id)
        _check_not_deleted(group, "Group")
    if student_id is not None:
        student = await load_org_row(
            session, Student, student_id, organization_id
        )
        _check_not_deleted(student, "Student")
    await _attendance_read_scope(
        session,
        user=user,
        organization_id=organization_id,
        group=group,
        student=student,
    )
    if student is not None:
        total = 1
        page_students = [student] if page == 1 else []
    elif group is not None:
        enrolled = await _enrolled_student_ids(
            session, organization_id, group.id
        )
        if role == "PARENT":
            allowed = await _parent_student_ids(
                session, organization_id, user.id
            )
            enrolled &= allowed
        elif role == "STUDENT":
            linked = await _linked_student_id(
                session, organization_id, user.id
            )
            enrolled &= {linked} if linked is not None else set()
        if not enrolled:
            return [], 0
        stmt = (
            select(Student)
            .where(
                Student.organization_id == organization_id,
                Student.id.in_(enrolled),
                Student.deleted_at.is_(None),
            )
            .order_by(Student.created_at.desc())
        )
        page_students, total = await _paginate_students(
            session, stmt, page=page, per_page=per_page
        )
    else:
        stmt = scoped_select(Student, organization_id)
        if role == "TEACHER":
            allowed = await _teacher_student_ids(
                session, organization_id, user.id
            )
            if not allowed:
                return [], 0
            stmt = stmt.where(Student.id.in_(allowed))
        elif role == "PARENT":
            allowed = await _parent_student_ids(
                session, organization_id, user.id
            )
            if not allowed:
                return [], 0
            stmt = stmt.where(Student.id.in_(allowed))
        elif role == "STUDENT":
            linked = await _linked_student_id(
                session, organization_id, user.id
            )
            if linked is None:
                return [], 0
            stmt = stmt.where(Student.id == linked)
        stmt = stmt.order_by(Student.created_at.desc())
        page_students, total = await _paginate_students(
            session, stmt, page=page, per_page=per_page
        )
    if not page_students:
        return [], total
    counts_stmt = (
        select(
            AttendanceRecord.student_id,
            AttendanceRecord.status,
            func.count(),
        )
        .where(
            AttendanceRecord.organization_id == organization_id,
            AttendanceRecord.student_id.in_([s.id for s in page_students]),
        )
        .group_by(AttendanceRecord.student_id, AttendanceRecord.status)
    )
    if group_id is not None:
        counts_stmt = counts_stmt.where(
            AttendanceRecord.group_id == group_id
        )
    if date_from is not None:
        counts_stmt = counts_stmt.where(
            AttendanceRecord.session_date >= date_from
        )
    if date_to is not None:
        counts_stmt = counts_stmt.where(
            AttendanceRecord.session_date <= date_to
        )
    count_rows = (await session.execute(counts_stmt)).all()
    counts: dict[uuid.UUID, dict[str, int]] = {}
    for sid, status, count in count_rows:
        counts.setdefault(sid, {"present": 0, "absent": 0, "late": 0})
        counts[sid][status] = count
    items = []
    for s in page_students:
        c = counts.get(s.id, {"present": 0, "absent": 0, "late": 0})
        total_marked = c["present"] + c["absent"] + c["late"]
        rate = (
            round((c["present"] + c["late"]) / total_marked, 2)
            if total_marked
            else None
        )
        items.append(
            {
                "student_id": s.id,
                "full_name": s.full_name,
                "grade_level": s.grade_level,
                "present": c["present"],
                "absent": c["absent"],
                "late": c["late"],
                "total": total_marked,
                "rate": rate,
            }
        )
    return items, total


# --- exams & grades (Phase 8) -----------------------------------------------

# NUMERIC(8,2): at most 999999.99, at most 2 decimal places.
_MAX_MARKS = Decimal("999999.99")


def _to_decimal(value) -> Decimal:
    """Coerce an incoming marks value to Decimal, rejecting anything
    that is not a plain number (bool, text, NaN, infinity)."""
    if isinstance(value, bool) or value is None:
        raise ApiError(422, "validation_error", "Marks must be a number.")
    try:
        number = Decimal(str(value))
    except (InvalidOperation, ValueError):
        raise ApiError(422, "validation_error", "Marks must be a number.")
    if not number.is_finite():
        raise ApiError(422, "validation_error", "Marks must be a number.")
    return number


def _validate_total_marks(value) -> Decimal:
    """total_marks: NUMERIC(8,2), CHECK (total_marks > 0) in the schema.
    The database would reject a bad value too, but the API must answer
    422 with a readable message, not a 500."""
    total = _to_decimal(value)
    if total <= 0:
        raise ApiError(
            422, "validation_error", "total_marks must be greater than 0."
        )
    if total > _MAX_MARKS or -total.as_tuple().exponent > 2:
        raise ApiError(
            422,
            "validation_error",
            "total_marks must have at most 2 decimal places and be at most 999999.99.",
        )
    return total


def _validate_marks(value, total_marks: Decimal) -> Decimal:
    """A result's marks: 0 <= marks <= exam.total_marks (the schema has
    CHECK (marks >= 0); the upper bound is enforced by the app, per
    DATABASE_SCHEMA.md). Money is integer piasters; MARKS stay
    NUMERIC(8,2) — the merged design decision, not changed here."""
    marks = _to_decimal(value)
    if marks < 0:
        raise ApiError(
            422, "validation_error", "marks must not be negative."
        )
    if marks > total_marks:
        raise ApiError(
            422,
            "validation_error",
            "marks must not exceed the exam total_marks.",
        )
    if marks > _MAX_MARKS or -marks.as_tuple().exponent > 2:
        raise ApiError(
            422,
            "validation_error",
            "marks must have at most 2 decimal places and be at most 999999.99.",
        )
    return marks


async def _parent_group_ids(
    session: AsyncSession, organization_id: uuid.UUID, parent_id: uuid.UUID
) -> set[uuid.UUID]:
    """Groups that contain at least one of the parent's linked children."""
    children = await _parent_student_ids(session, organization_id, parent_id)
    if not children:
        return set()
    rows = (
        await session.execute(
            select(GroupEnrollment.group_id)
            .join(Student, Student.id == GroupEnrollment.student_id)
            .where(
                GroupEnrollment.organization_id == organization_id,
                GroupEnrollment.student_id.in_(children),
                Student.deleted_at.is_(None),
            )
        )
    ).scalars().all()
    return set(rows)


async def _exam_write_scope(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group: Group | None,
) -> None:
    """Who may create exams and enter/edit grades (API_SPECIFICATION.md
    §2 Exams & grades; RBAC_MATRIX.md): OWNER/ADMIN, or the group's own
    teacher. ASSISTANT may record attendance but may NOT enter grades
    (matrix row 'Enter / edit grades' has no assistant tick).
    An organization-wide exam (group None) belongs to no teacher, so
    only OWNER/ADMIN may create or grade it."""
    role = await _resolve_role(session, user, organization_id)
    if role in _MANAGE_ROLES:
        return
    if role == "TEACHER" and group is not None:
        if group.teacher_user_id == user.id:
            return
    raise ApiError(
        403,
        "forbidden",
        "You do not have permission to manage exams or grades for this group.",
    )


async def _exam_read_scope(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group: Group | None = None,
    student: Student | None = None,
    strict_group: bool = False,
) -> None:
    """Role check for reading exams and grades. OWNER/ADMIN/ASSISTANT
    read org-wide (assistant: Phase 6 scope clarification — no
    assistant↔group link exists). TEACHER reads their own groups' exams
    plus organization-wide exams (group NULL applies to all students,
    including theirs); a pinned group must be their own. PARENT reads
    exams of groups containing a linked child, plus organization-wide
    exams. STUDENT reads exams of groups they are enrolled in, plus
    organization-wide exams, and only their own result rows
    (Phase 12).

    The parent's pinned-group check follows the attendance pattern: on
    list endpoints the query itself restricts to the parent's children
    (a parent with no child in the group sees an empty list, not a
    403); on single-resource reads (get_exam, strict_group=True) the
    group must contain a linked child. The student follows the same
    pattern with their own enrollment."""
    role = await _resolve_role(session, user, organization_id)
    if role in _MANAGE_ROLES or role == "ASSISTANT":
        return
    if role == "TEACHER":
        if group is not None:
            if group.teacher_user_id == user.id:
                return
        elif student is not None:
            allowed = await _teacher_student_ids(
                session, organization_id, user.id
            )
            if student.id in allowed:
                return
        else:
            # No filter pinned: the list/summary query restricts to the
            # teacher's own groups (plus org-wide exams) itself.
            return
    elif role == "PARENT":
        if student is not None:
            allowed = await _parent_student_ids(
                session, organization_id, user.id
            )
            if student.id in allowed:
                return
        elif group is not None:
            if strict_group:
                allowed = await _parent_group_ids(
                    session, organization_id, user.id
                )
                if group.id in allowed:
                    return
            else:
                # List endpoints: the query restricts to the parent's
                # linked children itself (empty list, not 403).
                return
        else:
            # No filter pinned: the list/summary query restricts to the
            # parent's linked children itself.
            return
    elif role == "STUDENT":
        linked = await _linked_student_id(session, organization_id, user.id)
        if student is not None:
            # A pinned student must be the student's own record.
            if linked is not None and student.id == linked:
                return
        elif group is not None:
            if strict_group:
                if linked is not None:
                    enrolled = await _student_group_ids(
                        session, organization_id, linked
                    )
                    if group.id in enrolled:
                        return
            else:
                # List endpoints: the query restricts to the student's
                # own groups itself (empty list, not 403).
                return
        else:
            # No filter pinned: the list/summary query restricts to the
            # student's own groups itself — an unlinked student gets
            # an empty list, not a 403 (empty-state contract).
            return
    raise ApiError(
        403,
        "forbidden",
        "You do not have permission to read exams or grades.",
    )


def _exam_out(exam: Exam, group_name: str | None = None) -> dict:
    return {
        "id": exam.id,
        "organization_id": exam.organization_id,
        "group_id": exam.group_id,
        "group_name": group_name,
        "title": exam.title,
        "total_marks": exam.total_marks,
        "exam_date": exam.exam_date,
        "created_at": exam.created_at,
        "updated_at": exam.updated_at,
    }


def _result_out(
    result: ExamResult,
    student_name: str | None = None,
    total_marks: Decimal | None = None,
    exam_date: date | None = None,
) -> dict:
    total = total_marks if total_marks is not None else Decimal("0")
    percentage = (
        float(round((result.marks / total) * 100, 2)) if total > 0 else None
    )
    return {
        "id": result.id,
        "organization_id": result.organization_id,
        "exam_id": result.exam_id,
        "student_id": result.student_id,
        "student_name": student_name,
        "marks": result.marks,
        "total_marks": total,
        "percentage": percentage,
        "exam_date": exam_date,
        "created_at": result.created_at,
        "updated_at": result.updated_at,
    }


async def _exam_names(
    session: AsyncSession,
    organization_id: uuid.UUID,
    exams: list[Exam],
) -> dict:
    """Batch-load group display names for a page of exams."""
    group_ids = {e.group_id for e in exams if e.group_id is not None}
    if not group_ids:
        return {}
    rows = (
        await session.execute(
            select(Group.id, Group.name).where(
                Group.organization_id == organization_id,
                Group.id.in_(group_ids),
            )
        )
    ).all()
    return {row[0]: row[1] for row in rows}


async def create_exam(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID | None,
    title: str,
    total_marks,
    exam_date: date | None,
) -> dict:
    """Create an exam (API_SPECIFICATION.md §2 Exams & grades).
    group_id NULL = organization-wide exam. OWNER/ADMIN or the group's
    own teacher; an org-wide exam may only be created by OWNER/ADMIN."""
    title = _validate_name(title, "title")
    total = _validate_total_marks(total_marks)
    group = None
    if group_id is not None:
        group = await load_org_row(session, Group, group_id, organization_id)
        _check_not_deleted(group, "Group")
    await _exam_write_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    # Phase 14: a suspended/cancelled subscription blocks every write.
    await require_writes_allowed(session, organization_id)
    exam = Exam(
        organization_id=organization_id,
        group_id=group.id if group is not None else None,
        title=title,
        total_marks=total,
        exam_date=exam_date,
    )
    session.add(exam)
    await session.flush()
    await log_audit(
        session,
        action="exams.created",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="exam",
        target_id=exam.id,
        details={
            "group_id": str(group.id) if group is not None else None,
            "title": title,
            "total_marks": str(total),
        },
    )
    # Phase 13: notify the students who will sit this exam (the
    # group's enrolled students, or every student in the org for an
    # organization-wide exam).
    if group is not None:
        exam_student_ids = await _enrolled_student_ids(
            session, organization_id, group.id
        )
    else:
        exam_rows = (
            await session.execute(
                select(Student.id).where(
                    Student.organization_id == organization_id,
                    Student.deleted_at.is_(None),
                )
            )
        ).scalars().all()
        exam_student_ids = set(exam_rows)
    for sid in exam_student_ids:
        await _notify_student_and_parents(
            session,
            organization_id=organization_id,
            student_id=sid,
            type="exam_created",
            title=f"امتحان جديد — {title}",
            body=(
                f"تم تحديد امتحان {title} (الدرجة الكلية {total})"
                + (
                    f" لمجموعة {group.name}."
                    if group is not None
                    else " لكل طلاب المنظمة."
                )
            ),
            entity_type="exam",
            entity_id=exam.id,
        )
    await session.commit()
    await session.refresh(exam)
    group_names = await _exam_names(session, organization_id, [exam])
    return _exam_out(exam, group_names.get(exam.group_id))


async def record_results(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    exam_id: uuid.UUID,
    results: list[dict],
) -> list[dict]:
    """Bulk grade entry (POST /exams/{id}/results, API_SPECIFICATION.md
    §2 Exams & grades, §3 rules 4-5).

    OWNER/ADMIN or the exam group's own teacher (assistants may NOT
    enter grades — RBAC matrix). One transaction: one bad row rejects
    the whole submission (422, nothing written). Every student must be
    enrolled (non-deleted) in the exam's group — or, for an
    organization-wide exam, a non-deleted student of the organization.
    Re-entering results for the same exam+student updates the row
    instead of duplicating it (UNIQUE exam_id/student_id), so bulk
    entry is idempotent per exam. Existing rows are locked
    (SELECT ... FOR UPDATE) before changing them.
    """
    exam = await load_org_row(session, Exam, exam_id, organization_id)
    group = None
    if exam.group_id is not None:
        group = await load_org_row(
            session, Group, exam.group_id, organization_id
        )
        _check_not_deleted(group, "Group")
    await _exam_write_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    # Phase 14: a suspended/cancelled subscription blocks every write.
    await require_writes_allowed(session, organization_id)
    if not results:
        raise ApiError(
            422,
            "validation_error",
            "results must contain at least one student.",
        )
    seen: set[uuid.UUID] = set()
    payload: list[tuple[uuid.UUID, Decimal]] = []
    for item in results:
        student_id = item["student_id"]
        if student_id in seen:
            raise ApiError(
                422,
                "validation_error",
                "Duplicate student in results.",
            )
        seen.add(student_id)
        payload.append(
            (student_id, _validate_marks(item["marks"], exam.total_marks))
        )
    if exam.group_id is not None:
        eligible = await _enrolled_student_ids(
            session, organization_id, exam.group_id
        )
        for student_id, _marks in payload:
            if student_id not in eligible:
                raise ApiError(
                    422,
                    "validation_error",
                    "Every student must be enrolled in this exam's group.",
                )
    else:
        rows = (
            await session.execute(
                select(Student.id).where(
                    Student.organization_id == organization_id,
                    Student.deleted_at.is_(None),
                )
            )
        ).scalars().all()
        eligible = set(rows)
        for student_id, _marks in payload:
            if student_id not in eligible:
                raise ApiError(
                    422,
                    "validation_error",
                    "Every student must belong to this organization.",
                )
    # Lock this exam's rows before changing them (spec §3 rule 5).
    existing_rows = (
        await session.execute(
            select(ExamResult)
            .where(
                ExamResult.organization_id == organization_id,
                ExamResult.exam_id == exam.id,
            )
            .with_for_update()
        )
    ).scalars().all()
    by_student = {row.student_id: row for row in existing_rows}
    created = 0
    updated = 0
    out_rows: list[ExamResult] = []
    # Phase 13: only NEW results or CHANGED marks notify — re-entering
    # the same marks does not re-notify the student and their parents.
    changed: list[tuple[uuid.UUID, Decimal]] = []
    for student_id, marks in payload:
        row = by_student.get(student_id)
        if row is None:
            row = ExamResult(
                organization_id=organization_id,
                exam_id=exam.id,
                student_id=student_id,
                marks=marks,
            )
            session.add(row)
            created += 1
            changed.append((student_id, marks))
        else:
            if row.marks != marks:
                changed.append((student_id, marks))
            row.marks = marks
            updated += 1
        out_rows.append(row)
    await session.flush()
    await log_audit(
        session,
        action="exams.results_recorded",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="exam",
        target_id=exam.id,
        details={"created": created, "updated": updated},
    )
    if changed:
        grade_names = await _student_names(
            session, organization_id, {sid for sid, _ in changed}
        )
        for sid, marks in changed:
            pct = (
                float(marks) / float(exam.total_marks) * 100
                if exam.total_marks
                else None
            )
            await _notify_student_and_parents(
                session,
                organization_id=organization_id,
                student_id=sid,
                type="grade_posted",
                title=f"نتيجة جديدة — {exam.title}",
                body=(
                    f"درجة {grade_names.get(sid, 'الطالب')} في "
                    f"{exam.title}: {marks} من {exam.total_marks}"
                    + (f" ({pct:.1f}%)." if pct is not None else ".")
                ),
                entity_type="exam",
                entity_id=exam.id,
            )
    await session.commit()
    for row in out_rows:
        await session.refresh(row)
    student_names: dict = {}
    student_ids = {r.student_id for r in out_rows}
    if student_ids:
        name_rows = (
            await session.execute(
                select(Student.id, Student.full_name).where(
                    Student.organization_id == organization_id,
                    Student.id.in_(student_ids),
                )
            )
        ).all()
        student_names = {row[0]: row[1] for row in name_rows}
    return [
        _result_out(
            row,
            student_names.get(row.student_id),
            exam.total_marks,
            exam.exam_date,
        )
        for row in out_rows
    ]


async def update_result(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    exam_id: uuid.UUID,
    student_id: uuid.UUID,
    marks,
) -> dict:
    """Correct one result (PATCH /exams/{id}/results/{student_id}).
    OWNER/ADMIN or the exam group's own teacher — assistants may not
    correct grades (RBAC matrix). The result must already exist (bulk
    entry creates it); a missing result is 404, not an upsert."""
    exam = await load_org_row(session, Exam, exam_id, organization_id)
    marks_value = _validate_marks(marks, exam.total_marks)
    group = None
    if exam.group_id is not None:
        group = await load_org_row(
            session, Group, exam.group_id, organization_id
        )
        _check_not_deleted(group, "Group")
    await _exam_write_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    # Phase 14: a suspended/cancelled subscription blocks every write.
    await require_writes_allowed(session, organization_id)
    row = (
        await session.execute(
            select(ExamResult).where(
                ExamResult.organization_id == organization_id,
                ExamResult.exam_id == exam.id,
                ExamResult.student_id == student_id,
            )
        )
    ).scalar_one_or_none()
    if row is None:
        raise ApiError(404, "not_found", "Result not found.")
    # Lock the row before changing it (spec §3 rule 5).
    locked = (
        await session.execute(
            select(ExamResult)
            .where(ExamResult.id == row.id)
            .with_for_update()
        )
    ).scalar_one()
    locked.marks = marks_value
    await log_audit(
        session,
        action="exams.result_updated",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="exam_result",
        target_id=row.id,
        details={
            "exam_id": str(exam.id),
            "student_id": str(student_id),
            "marks": str(marks_value),
        },
    )
    await session.commit()
    await session.refresh(locked)
    student = await load_org_row(
        session, Student, student_id, organization_id
    )
    return _result_out(
        locked, student.full_name, exam.total_marks, exam.exam_date
    )



async def list_exams(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID | None = None,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[dict], int]:
    """Owner-scope read (API_SPECIFICATION.md §2 Exams & grades).
    TEACHER sees their own groups' exams plus organization-wide exams;
    ASSISTANT reads org-wide; PARENT sees exams of groups containing a
    linked child, plus organization-wide exams; STUDENT sees exams of
    groups they are enrolled in, plus organization-wide exams
    (Phase 12)."""
    role = await _resolve_role(session, user, organization_id)
    group = None
    if group_id is not None:
        group = await load_org_row(session, Group, group_id, organization_id)
        _check_not_deleted(group, "Group")
    await _exam_read_scope(
        session,
        user=user,
        organization_id=organization_id,
        group=group,
    )
    stmt = scoped_select(Exam, organization_id)
    if group_id is not None:
        stmt = stmt.where(Exam.group_id == group_id)
    elif role == "TEACHER":
        own_groups = await _teacher_group_ids(
            session, organization_id, user.id
        )
        stmt = stmt.where(
            (Exam.group_id.is_(None))
            | (Exam.group_id.in_(own_groups))
            if own_groups
            else (Exam.group_id.is_(None))
        )
    elif role == "PARENT":
        allowed_groups = await _parent_group_ids(
            session, organization_id, user.id
        )
        stmt = stmt.where(
            (Exam.group_id.is_(None))
            | (Exam.group_id.in_(allowed_groups))
            if allowed_groups
            else (Exam.group_id.is_(None))
        )
    elif role == "STUDENT":
        linked = await _linked_student_id(session, organization_id, user.id)
        if linked is None:
            return [], 0
        own_groups = await _student_group_ids(
            session, organization_id, linked
        )
        stmt = stmt.where(
            (Exam.group_id.is_(None))
            | (Exam.group_id.in_(own_groups))
            if own_groups
            else (Exam.group_id.is_(None))
        )
    total = (
        await session.execute(
            select(func.count()).select_from(stmt.subquery())
        )
    ).scalar_one()
    rows = (
        await session.execute(
            stmt.order_by(
                Exam.exam_date.desc().nulls_last(),
                Exam.created_at.desc(),
            )
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).scalars().all()
    exams = list(rows)
    group_names = await _exam_names(session, organization_id, exams)
    return [
        _exam_out(exam, group_names.get(exam.group_id)) for exam in exams
    ], total


async def get_exam(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    exam_id: uuid.UUID,
) -> dict:
    exam = await load_org_row(session, Exam, exam_id, organization_id)
    group = None
    if exam.group_id is not None:
        group = await load_org_row(
            session, Group, exam.group_id, organization_id
        )
    await _exam_read_scope(
        session,
        user=user,
        organization_id=organization_id,
        group=group,
        strict_group=True,
    )
    group_names = await _exam_names(session, organization_id, [exam])
    return _exam_out(exam, group_names.get(exam.group_id))


async def list_results(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    exam_id: uuid.UUID,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[dict], int]:
    """Owner-scope read of one exam's results (GET /exams/{id}/results).
    TEACHER sees only their own groups' students (for an org-wide exam,
    only students enrolled in their groups); PARENT only linked
    children; ASSISTANT org-wide; STUDENT only their own result row
    (Phase 12)."""
    exam = await load_org_row(session, Exam, exam_id, organization_id)
    group = None
    if exam.group_id is not None:
        group = await load_org_row(
            session, Group, exam.group_id, organization_id
        )
    await _exam_read_scope(
        session,
        user=user,
        organization_id=organization_id,
        group=group,
    )
    role = await _resolve_role(session, user, organization_id)
    stmt = scoped_select(ExamResult, organization_id).where(
        ExamResult.exam_id == exam.id
    )
    if role == "TEACHER" and exam.group_id is None:
        allowed = await _teacher_student_ids(
            session, organization_id, user.id
        )
        if not allowed:
            return [], 0
        stmt = stmt.where(ExamResult.student_id.in_(allowed))
    elif role == "PARENT":
        allowed = await _parent_student_ids(
            session, organization_id, user.id
        )
        if not allowed:
            return [], 0
        stmt = stmt.where(ExamResult.student_id.in_(allowed))
    elif role == "STUDENT":
        linked = await _linked_student_id(session, organization_id, user.id)
        if linked is None:
            return [], 0
        stmt = stmt.where(ExamResult.student_id == linked)
    total = (
        await session.execute(
            select(func.count()).select_from(stmt.subquery())
        )
    ).scalar_one()
    rows = (
        await session.execute(
            stmt.order_by(ExamResult.created_at.desc())
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).scalars().all()
    results = list(rows)
    student_names: dict = {}
    student_ids = {r.student_id for r in results}
    if student_ids:
        name_rows = (
            await session.execute(
                select(Student.id, Student.full_name).where(
                    Student.organization_id == organization_id,
                    Student.id.in_(student_ids),
                )
            )
        ).all()
        student_names = {row[0]: row[1] for row in name_rows}
    return [
        _result_out(
            row,
            student_names.get(row.student_id),
            exam.total_marks,
            exam.exam_date,
        )
        for row in results
    ], total


async def list_student_results(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[dict], int]:
    """One student's results across all exams (GET /students/{id}/results).
    TEACHER only for students in their groups; PARENT only linked
    children; ASSISTANT org-wide; STUDENT only their own linked
    record (Phase 12)."""
    student = await load_org_row(
        session, Student, student_id, organization_id
    )
    _check_not_deleted(student, "Student")
    await _exam_read_scope(
        session,
        user=user,
        organization_id=organization_id,
        student=student,
    )
    stmt = (
        select(ExamResult, Exam)
        .join(Exam, Exam.id == ExamResult.exam_id)
        .where(
            ExamResult.organization_id == organization_id,
            ExamResult.student_id == student.id,
        )
    )
    total = (
        await session.execute(
            select(func.count()).select_from(stmt.subquery())
        )
    ).scalar_one()
    rows = (
        await session.execute(
            stmt.order_by(
                Exam.exam_date.desc().nulls_last(),
                Exam.created_at.desc(),
            )
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).all()
    return [
        {
            **_result_out(
                result, student.full_name, exam.total_marks, exam.exam_date
            ),
            "exam_title": exam.title,
        }
        for result, exam in rows
    ], total


async def grades_summary(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID | None = None,
    student_id: uuid.UUID | None = None,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[dict], int]:
    """Per-student grade summary: per-exam marks/percentage plus the
    overall total and average percentage (average = total obtained /
    total marks across the student's exams, rounded to 2 decimals,
    null when the student has no results yet). Students with no results
    still appear (exams_taken 0) — a student who never sat an exam must
    be visible. Scope follows the list endpoints; when a group is
    pinned, results are restricted to that group's exams plus
    organization-wide exams, so one teacher's group report never leaks
    another group's grades."""
    role = await _resolve_role(session, user, organization_id)
    group = None
    student = None
    if group_id is not None:
        group = await load_org_row(session, Group, group_id, organization_id)
        _check_not_deleted(group, "Group")
    if student_id is not None:
        student = await load_org_row(
            session, Student, student_id, organization_id
        )
        _check_not_deleted(student, "Student")
    await _exam_read_scope(
        session,
        user=user,
        organization_id=organization_id,
        group=group,
        student=student,
    )
    if student is not None:
        total = 1
        page_students = [student] if page == 1 else []
    elif group is not None:
        enrolled = await _enrolled_student_ids(
            session, organization_id, group.id
        )
        if role == "PARENT":
            allowed = await _parent_student_ids(
                session, organization_id, user.id
            )
            enrolled &= allowed
        elif role == "STUDENT":
            linked = await _linked_student_id(
                session, organization_id, user.id
            )
            enrolled &= {linked} if linked is not None else set()
        if not enrolled:
            return [], 0
        stmt = (
            select(Student)
            .where(
                Student.organization_id == organization_id,
                Student.id.in_(enrolled),
                Student.deleted_at.is_(None),
            )
            .order_by(Student.created_at.desc())
        )
        page_students, total = await _paginate_students(
            session, stmt, page=page, per_page=per_page
        )
    else:
        stmt = scoped_select(Student, organization_id)
        if role == "TEACHER":
            allowed = await _teacher_student_ids(
                session, organization_id, user.id
            )
            if not allowed:
                return [], 0
            stmt = stmt.where(Student.id.in_(allowed))
        elif role == "PARENT":
            allowed = await _parent_student_ids(
                session, organization_id, user.id
            )
            if not allowed:
                return [], 0
            stmt = stmt.where(Student.id.in_(allowed))
        elif role == "STUDENT":
            linked = await _linked_student_id(
                session, organization_id, user.id
            )
            if linked is None:
                return [], 0
            stmt = stmt.where(Student.id == linked)
        stmt = stmt.order_by(Student.created_at.desc())
        page_students, total = await _paginate_students(
            session, stmt, page=page, per_page=per_page
        )
    if not page_students:
        return [], total
    results_stmt = (
        select(ExamResult, Exam)
        .join(Exam, Exam.id == ExamResult.exam_id)
        .where(
            ExamResult.organization_id == organization_id,
            ExamResult.student_id.in_([s.id for s in page_students]),
        )
        .order_by(
            Exam.exam_date.desc().nulls_last(),
            Exam.created_at.desc(),
        )
    )
    if group_id is not None:
        results_stmt = results_stmt.where(
            (Exam.group_id == group_id) | (Exam.group_id.is_(None))
        )
    result_rows = (await session.execute(results_stmt)).all()
    by_student: dict[uuid.UUID, list] = {}
    for result, exam in result_rows:
        by_student.setdefault(result.student_id, []).append((result, exam))
    items = []
    for s in page_students:
        entries = by_student.get(s.id, [])
        total_marks = sum(
            (exam.total_marks for _r, exam in entries), Decimal("0")
        )
        total_obtained = sum(
            (r.marks for r, _e in entries), Decimal("0")
        )
        average_percentage = (
            float(round((total_obtained / total_marks) * 100, 2))
            if entries and total_marks > 0
            else None
        )
        items.append(
            {
                "student_id": s.id,
                "full_name": s.full_name,
                "grade_level": s.grade_level,
                "exams_taken": len(entries),
                "total_marks": total_marks,
                "total_obtained": total_obtained,
                "average_percentage": average_percentage,
                "exams": [
                    {
                        "exam_id": exam.id,
                        "title": exam.title,
                        "exam_date": exam.exam_date,
                        "total_marks": exam.total_marks,
                        "marks": result.marks,
                        "percentage": (
                            float(
                                round(
                                    (result.marks / exam.total_marks) * 100, 2
                                )
                            )
                            if exam.total_marks > 0
                            else None
                        ),
                    }
                    for result, exam in entries
                ],
            }
        )
    return items, total



# --- fees & payments (Phase 9) ----------------------------------------------

_FINANCE_METHODS = {"cash", "transfer", "other", "online"}
_FEE_STATUSES = {"unpaid", "partial", "paid"}


async def _finance_scope(
    session: AsyncSession, *, user: User, organization_id: uuid.UUID
) -> None:
    """Finance WRITES (create fee / record payment) are OWNER/ADMIN
    only (RBAC_MATRIX.md rule 4; API_SPECIFICATION.md §2 Finance).
    Reads use `_finance_read_scope` (Phase 13)."""
    role = await _resolve_role(session, user, organization_id)
    if role not in _MANAGE_ROLES:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to access financial data.",
        )


async def _finance_read_scope(
    session: AsyncSession, *, user: User, organization_id: uuid.UUID
) -> set[uuid.UUID] | None:
    """Read scope for financial data (Phase 13 — owner-approved change
    to RBAC_MATRIX.md rule 4, Dec 8, 2026). OWNER/ADMIN see everything
    (returns None = unrestricted). A STUDENT sees only their own linked
    record's fees; a PARENT sees only their linked children's fees
    (returns the allowed student-id set; an empty set means 'sees
    nothing' — lists come back empty, single reads of other students'
    fees are 403). Teachers and assistants still get no finance access
    at all. Writes still use `_finance_scope` (OWNER/ADMIN only)."""
    role = await _resolve_role(session, user, organization_id)
    if role in _MANAGE_ROLES:
        return None
    if role == "STUDENT":
        linked = await _linked_student_id(session, organization_id, user.id)
        return {linked} if linked is not None else set()
    if role == "PARENT":
        return await _parent_student_ids(session, organization_id, user.id)
    raise ApiError(
        403,
        "forbidden",
        "You do not have permission to access financial data.",
    )


def _derive_fee_status(amount: int, paid: int) -> str:
    """A fee's status is derived from the sum of its payments, never
    stored as a mutable field (DATABASE_SCHEMA.md, fees/payments)."""
    if paid <= 0:
        return "unpaid"
    if paid < amount:
        return "partial"
    return "paid"


def _validate_fee_amount(value) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise ApiError(
            422,
            "validation_error",
            "amount must be an integer number of piasters.",
        )
    if value <= 0:
        raise ApiError(
            422, "validation_error", "amount must be greater than 0."
        )
    return value


def _validate_payment_amount(value) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise ApiError(
            422,
            "validation_error",
            "amount must be an integer number of piasters.",
        )
    if value == 0:
        raise ApiError(
            422, "validation_error", "amount must not be 0."
        )
    return value


def _validate_method(value: str) -> str:
    method = value.strip().lower()
    if method not in _FINANCE_METHODS:
        raise ApiError(
            422,
            "validation_error",
            "method must be one of: cash, transfer, other.",
        )
    return method


def _validate_currency(value: str | None) -> str:
    if value is None:
        return "EGP"
    currency = value.strip().upper()
    if len(currency) != 3 or not currency.isalpha():
        raise ApiError(
            422,
            "validation_error",
            "currency must be a 3-letter code (e.g. EGP).",
        )
    return currency


async def _student_names(
    session: AsyncSession,
    organization_id: uuid.UUID,
    student_ids: set[uuid.UUID],
) -> dict[uuid.UUID, str]:
    """Batch-load student display names for a page of rows."""
    if not student_ids:
        return {}
    rows = (
        await session.execute(
            select(Student.id, Student.full_name).where(
                Student.organization_id == organization_id,
                Student.id.in_(student_ids),
            )
        )
    ).all()
    return {row[0]: row[1] for row in rows}


async def _fee_paid_map(
    session: AsyncSession,
    organization_id: uuid.UUID,
    fee_ids: list[uuid.UUID],
) -> dict[uuid.UUID, int]:
    """Sum of payment amounts per fee — one query for a page."""
    if not fee_ids:
        return {}
    rows = (
        await session.execute(
            select(
                Payment.fee_id,
                func.coalesce(func.sum(Payment.amount), 0),
            )
            .where(
                Payment.organization_id == organization_id,
                Payment.fee_id.in_(fee_ids),
            )
            .group_by(Payment.fee_id)
        )
    ).all()
    return {fee_id: int(paid) for fee_id, paid in rows}


def _fees_paid_query(organization_id: uuid.UUID):
    """Base select of fees joined with their payment sums.

    Returns (query, paid_col) where paid_col is the per-fee paid sum
    (0 when a fee has no payments). Shared by list_fees (status
    filter) and arrears (balance > 0)."""
    paid_sub = (
        select(
            Payment.fee_id,
            func.coalesce(func.sum(Payment.amount), 0).label("paid"),
        )
        .where(Payment.organization_id == organization_id)
        .group_by(Payment.fee_id)
        .subquery()
    )
    paid_col = func.coalesce(paid_sub.c.paid, 0)
    base = (
        select(Fee, paid_col.label("paid"))
        .outerjoin(paid_sub, paid_sub.c.fee_id == Fee.id)
        .where(Fee.organization_id == organization_id)
    )
    return base, paid_col


def _fee_out(
    fee: Fee, paid: int, student_name: str | None = None
) -> dict:
    return {
        "id": fee.id,
        "organization_id": fee.organization_id,
        "student_id": fee.student_id,
        "student_name": student_name,
        "amount": fee.amount,
        "currency": fee.currency,
        "due_date": fee.due_date,
        "description": fee.description,
        "status": _derive_fee_status(fee.amount, paid),
        "paid": paid,
        "balance": fee.amount - paid,
        "created_at": fee.created_at,
        "updated_at": fee.updated_at,
    }


def _payment_out(
    payment: Payment, student_name: str | None = None
) -> dict:
    return {
        "id": payment.id,
        "organization_id": payment.organization_id,
        "fee_id": payment.fee_id,
        "student_id": payment.student_id,
        "student_name": student_name,
        "amount": payment.amount,
        "currency": payment.currency,
        "method": payment.method,
        "received_by": payment.received_by,
        "received_at": payment.received_at,
        "idempotency_key": payment.idempotency_key,
        "reversal_of": payment.reversal_of,
        "created_at": payment.created_at,
        "updated_at": payment.updated_at,
    }


async def create_fee(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID,
    amount: int,
    currency: str | None = None,
    due_date: date | None = None,
    description: str | None = None,
) -> dict:
    """Record a fee for a student (POST /fees). OWNER/ADMIN only.

    Money is integer piasters (15000 = 150.00 EGP), never floats or
    NUMERIC (Phase 2 merged decision D-007). The stored `status`
    column is not written — status is derived from payments on read.
    """
    await _finance_scope(session, user=user, organization_id=organization_id)
    # Phase 14: a suspended/cancelled subscription blocks every write.
    await require_writes_allowed(session, organization_id)
    student = await load_org_row(session, Student, student_id, organization_id)
    _check_not_deleted(student, "Student")
    amount = _validate_fee_amount(amount)
    currency = _validate_currency(currency)
    description = description.strip() if description else None
    fee = Fee(
        organization_id=organization_id,
        student_id=student.id,
        amount=amount,
        currency=currency,
        due_date=due_date,
        description=description,
    )
    session.add(fee)
    await session.flush()
    await log_audit(
        session,
        action="fees.created",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="fee",
        target_id=fee.id,
        details={
            "student_id": str(student.id),
            "amount": amount,
            "currency": currency,
        },
    )
    # Phase 13: the student and their parents learn a fee is due.
    await _notify_student_and_parents(
        session,
        organization_id=organization_id,
        student_id=student.id,
        type="fee_due",
        title=f"رسوم جديدة — {_format_egp(amount)}",
        body=(
            f"تم تسجيل رسوم {_format_egp(amount)} على "
            f"{student.full_name}"
            + (
                f" — تستحق بتاريخ {due_date.isoformat()}."
                if due_date
                else "."
            )
        ),
        entity_type="fee",
        entity_id=fee.id,
    )
    await session.commit()
    await session.refresh(fee)
    return _fee_out(fee, 0, student.full_name)


async def list_fees(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID | None = None,
    status: str | None = None,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[dict], int]:
    """List fees with derived status (GET /fees). OWNER/ADMIN see all;
    STUDENT sees only their own fees, PARENT only their linked
    children's fees (Phase 13 — owner-approved rule 4 change). Teachers
    and assistants still get 403. An explicit `student_id` outside the
    caller's allowed set is a 403; an unlinked student/parent gets an
    empty list (200 + total 0), same as the Phase 12 list contract.

    The `status` filter is applied in SQL against the derived status
    (paid >= amount -> paid, paid > 0 -> partial, else unpaid), so
    pagination stays in the database."""
    allowed = await _finance_read_scope(
        session, user=user, organization_id=organization_id
    )
    if status is not None and status not in _FEE_STATUSES:
        raise ApiError(
            422,
            "validation_error",
            "status must be one of: unpaid, partial, paid.",
        )
    if student_id is not None:
        student = await load_org_row(
            session, Student, student_id, organization_id
        )
        _check_not_deleted(student, "Student")
        if allowed is not None and student_id not in allowed:
            raise ApiError(
                403,
                "forbidden",
                "You do not have permission to access financial data.",
            )
    if allowed is not None and not allowed:
        return [], 0
    base, paid_col = _fees_paid_query(organization_id)
    if allowed is not None:
        base = base.where(Fee.student_id.in_(allowed))
    if student_id is not None:
        base = base.where(Fee.student_id == student_id)
    if status is not None:
        status_expr = case(
            (paid_col >= Fee.amount, "paid"),
            (paid_col > 0, "partial"),
            else_="unpaid",
        )
        base = base.where(status_expr == status)
    total = (
        await session.execute(
            select(func.count()).select_from(base.subquery())
        )
    ).scalar_one()
    rows = (
        await session.execute(
            base.order_by(Fee.created_at.desc())
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).all()
    fees = [row[0] for row in rows]
    names = await _student_names(
        session, organization_id, {f.student_id for f in fees}
    )
    return (
        [
            _fee_out(fee, int(paid), names.get(fee.student_id))
            for fee, paid in rows
        ],
        total,
    )


async def get_fee(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    fee_id: uuid.UUID,
) -> dict:
    """One fee with derived status, paid and balance (GET /fees/{id}).
    OWNER/ADMIN, or STUDENT (own fee) / PARENT (linked child's fee)
    — any other student's fee is a 403 (Phase 13 rule 4 change)."""
    allowed = await _finance_read_scope(
        session, user=user, organization_id=organization_id
    )
    fee = await load_org_row(session, Fee, fee_id, organization_id)
    if allowed is not None and fee.student_id not in allowed:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to access financial data.",
        )
    paid_map = await _fee_paid_map(session, organization_id, [fee.id])
    names = await _student_names(session, organization_id, {fee.student_id})
    return _fee_out(
        fee, paid_map.get(fee.id, 0), names.get(fee.student_id)
    )


async def create_online_checkout(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    fee_id: uuid.UUID,
    gateway=None,
) -> dict:
    """Start an online checkout for one fee's REMAINING balance (POST
    /fees/{id}/checkout-online). Scope is the same as reading the fee
    (OWNER/ADMIN any fee; STUDENT own; PARENT a child's fee — via
    ``get_fee``). The gateway is called FIRST with order_ref = the
    new intent id; the intent row is created only after the gateway
    returns a checkout URL, so a gateway failure leaves no orphan
    row. A fee with nothing left to pay is a 409. The customer pays
    exactly the remaining balance — never more, never less.
    ``gateway`` is for tests (a fake); production uses
    ``get_payment_gateway()``."""
    fee_out = await get_fee(
        session, user=user, organization_id=organization_id, fee_id=fee_id
    )
    remaining = fee_out["balance"]
    if remaining <= 0:
        raise ApiError(
            409, "conflict", "This fee has nothing left to pay."
        )
    fee = await load_org_row(session, Fee, fee_id, organization_id)
    student = await load_org_row(
        session, Student, fee.student_id, organization_id
    )
    chosen = gateway if gateway is not None else get_payment_gateway()
    intent_id = uuid.uuid4()
    try:
        checkout = await chosen.create_checkout(
            amount_piasters=remaining,
            currency=fee.currency,
            order_ref=str(intent_id),
            customer_name=student.full_name,
            customer_email=user.email,
            customer_phone=user.phone,
        )
    except GatewayError as exc:
        raise ApiError(
            502, "gateway_error", f"Payment gateway failed: {exc}"
        ) from exc
    intent = PaymentIntent(
        id=intent_id,
        organization_id=organization_id,
        fee_id=fee.id,
        student_id=fee.student_id,
        amount=remaining,
        currency=fee.currency,
        gateway=chosen.name,
        gateway_order_id=checkout.gateway_order_id,
        status="pending",
        payment_url=checkout.payment_url,
        requested_by_user_id=user.id,
    )
    session.add(intent)
    await session.commit()
    return {
        "payment_intent_id": intent.id,
        "fee_id": fee.id,
        "amount": remaining,
        "currency": fee.currency,
        "gateway": chosen.name,
        "payment_url": checkout.payment_url,
        "gateway_order_id": checkout.gateway_order_id,
    }


async def handle_paymob_webhook(
    session: AsyncSession,
    payload: dict,
    *,
    gateway=None,
) -> dict:
    """Handle one Paymob transaction webhook (POST
    /payments/webhooks/paymob). The callback is trusted ONLY after
    its HMAC signature verifies — otherwise anyone could forge a
    "payment succeeded" message. Steps: verify → parse → find the
    intent by the gateway order id (locked FOR UPDATE, so concurrent
    duplicate webhooks serialize) → if already succeeded, return
    already_processed (idempotent replay) → if not success/pending,
    mark failed → if the amount/currency mismatches the intent, mark
    failed (the money is NOT recorded — the payload is kept on the
    intent for the owner to investigate) → otherwise record the money
    as an append-only Payment row (method "online", idempotency key
    ``paymob:<transaction id>``) with an audit log entry and the
    payment-received notification, and mark the intent succeeded.

    The money was already taken by Paymob, so it MUST be recorded
    even if the org's subscription would block a manual write (a
    gateway payment is an external settlement, not a user write) —
    the Payment row is therefore created directly here, with the same
    guards as ``record_payment`` (fee locked FOR UPDATE, append-only,
    audit log, notification). ``gateway`` is for tests (a fake);
    production uses ``get_payment_gateway()``."""
    chosen = gateway if gateway is not None else get_payment_gateway()
    signature = payload.get("hmac")
    if not chosen.verify_webhook_signature(payload, signature):
        raise ApiError(
            401, "unauthorized", "Invalid webhook signature."
        )
    try:
        event = chosen.parse_webhook(payload)
    except GatewayError as exc:
        raise ApiError(
            422, "validation_error", f"Malformed webhook: {exc}"
        ) from exc
    if not event["gateway_order_id"]:
        raise ApiError(
            422, "validation_error", "Webhook has no order id."
        )
    intent = (
        await session.execute(
            select(PaymentIntent)
            .where(
                PaymentIntent.gateway_order_id
                == event["gateway_order_id"]
            )
            .with_for_update()
        )
    ).scalars().first()
    if intent is None:
        raise ApiError(404, "not_found", "Unknown gateway order.")
    intent.webhook_payload = payload
    if intent.status == "succeeded":
        await session.commit()
        return {"status": "already_processed"}
    if not event["success"] or event["pending"]:
        intent.status = "failed"
        await session.commit()
        return {"status": "failed"}
    if (
        event["amount_piasters"] != intent.amount
        or event["currency"] != intent.currency
    ):
        intent.status = "failed"
        await session.commit()
        return {"status": "amount_mismatch"}
    # Idempotency: the Paymob transaction id is the payment's
    # idempotency key — a replayed webhook finds the existing payment.
    idempotency_key = f"paymob:{event['gateway_transaction_id']}"
    existing = (
        await session.execute(
            select(Payment).where(
                Payment.idempotency_key == idempotency_key
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        intent.status = "succeeded"
        intent.gateway_transaction_id = event["gateway_transaction_id"]
        await session.commit()
        return {"status": "already_processed", "payment_id": existing.id}
    fee = await load_org_row(
        session, Fee, intent.fee_id, intent.organization_id
    )
    await session.execute(
        select(Fee)
        .where(
            Fee.id == fee.id,
            Fee.organization_id == intent.organization_id,
        )
        .with_for_update()
    )
    owner_id = (
        await session.execute(
            select(OrganizationMembership.user_id).where(
                OrganizationMembership.organization_id
                == intent.organization_id,
                OrganizationMembership.role == "ORGANIZATION_OWNER",
            )
        )
    ).scalars().first()
    received_by = owner_id or intent.requested_by_user_id
    payment = Payment(
        organization_id=intent.organization_id,
        fee_id=fee.id,
        student_id=fee.student_id,
        amount=event["amount_piasters"],
        currency=event["currency"],
        method="online",
        received_by=received_by,
        idempotency_key=idempotency_key,
    )
    session.add(payment)
    await session.flush()
    await log_audit(
        session,
        action="payments.recorded",
        actor_user_id=received_by,
        organization_id=intent.organization_id,
        target_type="payment",
        target_id=payment.id,
        details={
            "fee_id": str(fee.id),
            "amount": event["amount_piasters"],
            "method": "online",
            "gateway": "paymob",
            "gateway_transaction_id": event["gateway_transaction_id"],
        },
    )
    names = await _student_names(
        session, intent.organization_id, {fee.student_id}
    )
    student_name = names.get(fee.student_id, "الطالب")
    await _notify_student_and_parents(
        session,
        organization_id=intent.organization_id,
        student_id=fee.student_id,
        type="payment_received",
        title=f"تم استلام دفعة — {_format_egp(event['amount_piasters'])}",
        body=(
            f"تم استلام {_format_egp(event['amount_piasters'])} (online) "
            f"من {student_name}."
        ),
        entity_type="payment",
        entity_id=payment.id,
    )
    intent.status = "succeeded"
    intent.gateway_transaction_id = event["gateway_transaction_id"]
    await session.commit()
    return {"status": "succeeded", "payment_id": payment.id}


async def record_payment(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    fee_id: uuid.UUID,
    amount: int,
    method: str,
    currency: str | None = None,
    idempotency_key: str | None = None,
    reversal_of: uuid.UUID | None = None,
) -> tuple[dict, bool]:
    """Record a payment (POST /fees/{id}/payments). OWNER/ADMIN only.

    APPEND-ONLY (Phase 2 merged decision D-007; API_SPECIFICATION.md
    §3 rule 6): the app never UPDATEs or DELETEs a payment row. A
    correction is a new row with a negative amount and `reversal_of`
    pointing at the original payment of the same fee. A negative
    amount without `reversal_of` is rejected, and a reversal must
    carry a negative amount. The fee row is locked (SELECT ... FOR
    UPDATE) before writing (spec §3 rule 5).

    Returns (payment_dict, created). An idempotency-key replay returns
    the original payment with created=False and writes nothing.
    """
    await _finance_scope(session, user=user, organization_id=organization_id)
    # Phase 14: a suspended/cancelled subscription blocks every write.
    await require_writes_allowed(session, organization_id)
    fee = await load_org_row(session, Fee, fee_id, organization_id)
    if idempotency_key is not None:
        existing = (
            await session.execute(
                select(Payment).where(
                    Payment.organization_id == organization_id,
                    Payment.idempotency_key == idempotency_key,
                )
            )
        ).scalar_one_or_none()
        if existing is not None:
            names = await _student_names(
                session, organization_id, {existing.student_id}
            )
            return (
                _payment_out(existing, names.get(existing.student_id)),
                False,
            )
    amount = _validate_payment_amount(amount)
    method = _validate_method(method)
    currency = _validate_currency(currency)
    original = None
    if reversal_of is not None:
        if amount >= 0:
            raise ApiError(
                422,
                "validation_error",
                "A reversal payment must have a negative amount.",
            )
        original = await load_org_row(
            session, Payment, reversal_of, organization_id
        )
        if original.fee_id != fee.id:
            raise ApiError(
                422,
                "validation_error",
                "reversal_of must reference a payment of the same fee.",
            )
    elif amount < 0:
        raise ApiError(
            422,
            "validation_error",
            "A negative payment must reverse an existing payment "
            "(reversal_of).",
        )
    # Lock the fee row (and the reversed row) before writing.
    await session.execute(
        select(Fee)
        .where(
            Fee.id == fee.id, Fee.organization_id == organization_id
        )
        .with_for_update()
    )
    if original is not None:
        await session.execute(
            select(Payment).where(Payment.id == original.id).with_for_update()
        )
    payment = Payment(
        organization_id=organization_id,
        fee_id=fee.id,
        student_id=fee.student_id,
        amount=amount,
        currency=currency,
        method=method,
        received_by=user.id,
        idempotency_key=idempotency_key,
        reversal_of=reversal_of,
    )
    session.add(payment)
    try:
        await session.flush()
    except IntegrityError:
        # The idempotency key is globally UNIQUE in the schema; a
        # collision from another organization is a client error, not
        # a server error.
        await session.rollback()
        raise ApiError(
            409,
            "conflict",
            "idempotency_key is already in use.",
        )
    await log_audit(
        session,
        action="payments.reversed" if reversal_of else "payments.recorded",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="payment",
        target_id=payment.id,
        details={
            "fee_id": str(fee.id),
            "amount": amount,
            "method": method,
            "reversal_of": str(reversal_of) if reversal_of else None,
        },
    )
    # Phase 13: the student and their parents learn a payment landed
    # (or was reversed as a correction).
    pay_names = await _student_names(
        session, organization_id, {payment.student_id}
    )
    pay_student = pay_names.get(payment.student_id, "الطالب")
    if amount < 0:
        await _notify_student_and_parents(
            session,
            organization_id=organization_id,
            student_id=payment.student_id,
            type="payment_reversed",
            title="تم تصحيح دفعة",
            body=(
                f"تم تصحيح دفعة {_format_egp(-amount)} لـ {pay_student}."
            ),
            entity_type="payment",
            entity_id=payment.id,
        )
    else:
        await _notify_student_and_parents(
            session,
            organization_id=organization_id,
            student_id=payment.student_id,
            type="payment_received",
            title=f"تم استلام دفعة — {_format_egp(amount)}",
            body=(
                f"تم استلام {_format_egp(amount)} ({method}) "
                f"من {pay_student}."
            ),
            entity_type="payment",
            entity_id=payment.id,
        )
    await session.commit()
    await session.refresh(payment)
    names = await _student_names(
        session, organization_id, {payment.student_id}
    )
    return _payment_out(payment, names.get(payment.student_id)), True


async def list_payments(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    fee_id: uuid.UUID,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[dict], int]:
    """Collection history for one fee (GET /fees/{id}/payments),
    newest first. OWNER/ADMIN, or STUDENT (own fee) / PARENT (linked
    child's fee) — any other student's fee is a 403."""
    allowed = await _finance_read_scope(
        session, user=user, organization_id=organization_id
    )
    fee = await load_org_row(session, Fee, fee_id, organization_id)
    if allowed is not None and fee.student_id not in allowed:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to access financial data.",
        )
    base = scoped_select(Payment, organization_id).where(
        Payment.fee_id == fee.id
    )
    total = (
        await session.execute(
            select(func.count()).select_from(base.subquery())
        )
    ).scalar_one()
    rows = (
        await session.execute(
            base.order_by(
                Payment.received_at.desc(), Payment.created_at.desc()
            )
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).scalars().all()
    names = await _student_names(
        session, organization_id, {p.student_id for p in rows}
    )
    return (
        [_payment_out(p, names.get(p.student_id)) for p in rows],
        total,
    )


async def arrears(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[dict], int, int]:
    """Fees with an outstanding balance (GET /finance/arrears).
    OWNER/ADMIN see all; STUDENT sees only their own arrears, PARENT
    only their linked children's (Phase 13 rule 4 change).
    Returns (items, total, total_outstanding) where total_outstanding
    is the sum of all outstanding balances in piasters, scoped to the
    caller. A fee is in arrears while paid < amount; an overpaid fee
    (paid >= amount) is not."""
    allowed = await _finance_read_scope(
        session, user=user, organization_id=organization_id
    )
    if allowed is not None and not allowed:
        return [], 0, 0
    base, paid_col = _fees_paid_query(organization_id)
    if allowed is not None:
        base = base.where(Fee.student_id.in_(allowed))
    balance_col = Fee.amount - paid_col
    base = base.where(balance_col > 0)
    total = (
        await session.execute(
            select(func.count()).select_from(base.subquery())
        )
    ).scalar_one()
    sub = base.subquery()
    total_outstanding = (
        await session.execute(
            select(func.coalesce(func.sum(sub.c.amount - sub.c.paid), 0))
        )
    ).scalar_one()
    rows = (
        await session.execute(
            base.order_by(
                Fee.due_date.asc().nulls_last(), Fee.created_at.desc()
            )
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).all()
    fees = [row[0] for row in rows]
    names = await _student_names(
        session, organization_id, {f.student_id for f in fees}
    )
    today = date.today()
    items = []
    for fee, paid in rows:
        paid = int(paid)
        days_overdue = None
        if fee.due_date is not None:
            days_overdue = max(0, (today - fee.due_date).days)
        items.append(
            {
                "fee_id": fee.id,
                "student_id": fee.student_id,
                "student_name": names.get(fee.student_id),
                "amount": fee.amount,
                "paid": paid,
                "balance": fee.amount - paid,
                "due_date": fee.due_date,
                "days_overdue": days_overdue,
                "status": _derive_fee_status(fee.amount, paid),
            }
        )
    return items, total, int(total_outstanding)


async def collection_history(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID | None = None,
    method: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[dict], int, int]:
    """All payments in the organization, newest first
    (GET /finance/collection-history). OWNER/ADMIN see all; STUDENT
    sees only their own payments, PARENT only their linked children's
    (Phase 13 rule 4 change). Returns (items, total, total_collected)
    where total_collected is the sum of payment amounts (piasters) in
    the filtered set — reversals count negative, so it is the net
    collected amount, scoped to the caller."""
    allowed = await _finance_read_scope(
        session, user=user, organization_id=organization_id
    )
    if student_id is not None:
        student = await load_org_row(
            session, Student, student_id, organization_id
        )
        _check_not_deleted(student, "Student")
        if allowed is not None and student_id not in allowed:
            raise ApiError(
                403,
                "forbidden",
                "You do not have permission to access financial data.",
            )
    if allowed is not None and not allowed:
        return [], 0, 0
    if method is not None:
        method = _validate_method(method)
    base = scoped_select(Payment, organization_id)
    if allowed is not None:
        base = base.where(Payment.student_id.in_(allowed))
    if student_id is not None:
        base = base.where(Payment.student_id == student_id)
    if method is not None:
        base = base.where(Payment.method == method)
    if date_from is not None:
        base = base.where(
            Payment.received_at
            >= datetime.combine(date_from, time.min, tzinfo=timezone.utc)
        )
    if date_to is not None:
        base = base.where(
            Payment.received_at
            < datetime.combine(
                date_to + timedelta(days=1), time.min, tzinfo=timezone.utc
            )
        )
    total = (
        await session.execute(
            select(func.count()).select_from(base.subquery())
        )
    ).scalar_one()
    sub = base.subquery()
    total_collected = (
        await session.execute(
            select(func.coalesce(func.sum(sub.c.amount), 0))
        )
    ).scalar_one()
    rows = (
        await session.execute(
            base.order_by(
                Payment.received_at.desc(), Payment.created_at.desc()
            )
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).scalars().all()
    names = await _student_names(
        session, organization_id, {p.student_id for p in rows}
    )
    return (
        [_payment_out(p, names.get(p.student_id)) for p in rows],
        total,
        int(total_collected),
    )


# --- student links & self-service (Phase 12) --------------------------------

async def link_student_user(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID,
    student_user_id: uuid.UUID,
) -> dict:
    """ORG_OWNER / ADMIN only. Links a login user to a student record so
    that user can sign in as a STUDENT and see their own data. 409 when
    already linked; the linked user must be a member of this org (422
    otherwise) and must hold the STUDENT role in this org (422
    otherwise — linking an owner/teacher account as a "student" would
    blur the role boundary)."""
    role = await _resolve_role(session, user, organization_id)
    if role not in _MANAGE_ROLES:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to manage student links.",
        )
    # Phase 14: a suspended/cancelled subscription blocks every write.
    await require_writes_allowed(session, organization_id)
    student = await load_org_row(session, Student, student_id, organization_id)
    _check_not_deleted(student, "Student")
    linked_user = await session.get(User, student_user_id)
    if linked_user is None:
        raise ApiError(404, "not_found", "Student user not found.")
    membership = (
        await session.execute(
            select(OrganizationMembership).where(
                OrganizationMembership.organization_id == organization_id,
                OrganizationMembership.user_id == student_user_id,
            )
        )
    ).scalar_one_or_none()
    if membership is None:
        raise ApiError(
            422,
            "validation_error",
            "The student user must be a member of this organization.",
        )
    if membership.role != "STUDENT":
        raise ApiError(
            422,
            "validation_error",
            "The linked user must hold the STUDENT role in this organization.",
        )
    existing = (
        await session.execute(
            select(StudentLink).where(
                StudentLink.user_id == student_user_id,
                StudentLink.student_id == student_id,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        raise ApiError(409, "conflict", "This user is already linked.")
    link = StudentLink(
        organization_id=organization_id,
        user_id=student_user_id,
        student_id=student_id,
    )
    session.add(link)
    await log_audit(
        session,
        action="student.linked",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="student",
        target_id=student.id,
        details={"student_user_id": str(student_user_id)},
    )
    await session.commit()
    return {
        "student_id": student_id,
        "user_id": student_user_id,
    }


async def unlink_student_user(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID,
    student_user_id: uuid.UUID,
) -> None:
    role = await _resolve_role(session, user, organization_id)
    if role not in _MANAGE_ROLES:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to manage student links.",
        )
    # Phase 14: a suspended/cancelled subscription blocks every write.
    await require_writes_allowed(session, organization_id)
    student = await load_org_row(session, Student, student_id, organization_id)
    _check_not_deleted(student, "Student")
    link = (
        await session.execute(
            select(StudentLink).where(
                StudentLink.organization_id == organization_id,
                StudentLink.user_id == student_user_id,
                StudentLink.student_id == student_id,
            )
        )
    ).scalar_one_or_none()
    if link is None:
        raise ApiError(404, "not_found", "Student link not found.")
    await session.delete(link)
    await log_audit(
        session,
        action="student.unlinked",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="student",
        target_id=student.id,
        details={"student_user_id": str(student_user_id)},
    )
    await session.commit()


async def get_student_link(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID,
) -> dict | None:
    """The login user linked to this student record, if any.
    OWNER/ADMIN only (the link is an admin fact, not student data)."""
    role = await _resolve_role(session, user, organization_id)
    if role not in _MANAGE_ROLES:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to read student links.",
        )
    student = await load_org_row(session, Student, student_id, organization_id)
    _check_not_deleted(student, "Student")
    row = (
        await session.execute(
            select(StudentLink, User)
            .join(User, User.id == StudentLink.user_id)
            .where(
                StudentLink.organization_id == organization_id,
                StudentLink.student_id == student_id,
            )
        )
    ).first()
    if row is None:
        return None
    link, linked_user = row
    return {
        "student_id": student_id,
        "user_id": link.user_id,
        "user_email": linked_user.email,
        "user_full_name": linked_user.full_name,
    }


async def my_student(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
) -> dict:
    """The caller's own linked student record (GET /me/student).
    STUDENT role only; 404 when the user has no link in this org."""
    role = await _resolve_role(session, user, organization_id)
    if role != "STUDENT":
        raise ApiError(
            403,
            "forbidden",
            "Only a student can read their own record this way.",
        )
    linked = await _linked_student_id(session, organization_id, user.id)
    if linked is None:
        raise ApiError(
            404, "not_found", "No student record is linked to this account."
        )
    student = await load_org_row(session, Student, linked, organization_id)
    _check_not_deleted(student, "Student")
    return _student_out(student)


async def my_children(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
) -> list[dict]:
    """The caller's linked children (GET /me/children). PARENT role
    only; an empty list (not a 403) when no children are linked yet."""
    role = await _resolve_role(session, user, organization_id)
    if role != "PARENT":
        raise ApiError(
            403,
            "forbidden",
            "Only a parent can list their children this way.",
        )
    allowed = await _parent_student_ids(session, organization_id, user.id)
    if not allowed:
        return []
    rows = (
        await session.execute(
            select(Student).where(
                Student.organization_id == organization_id,
                Student.id.in_(allowed),
                Student.deleted_at.is_(None),
            )
        )
    ).scalars().all()
    return [_student_out(s) for s in rows]


# --- learning materials / video protection (Phase 12) -----------------------

_VIDEO_MIME_TYPES = {"video/mp4", "video/webm", "video/quicktime", "video/x-msvideo"}


def _storage_root() -> Path:
    """Local file store for learning materials. Never served directly."""
    root = Path(__file__).resolve().parent.parent / settings.storage_dir
    root.mkdir(parents=True, exist_ok=True)
    return root


def _safe_filename(filename: str) -> str:
    name = os.path.basename(filename or "video").strip() or "video"
    keep = [c if (c.isalnum() or c in "._-") else "_" for c in name]
    return "".join(keep)[:120] or "video"


def _material_out(material: LearningMaterial, group_name: str | None = None) -> dict:
    return {
        "id": material.id,
        "organization_id": material.organization_id,
        "group_id": material.group_id,
        "group_name": group_name,
        "title": material.title,
        "mime_type": material.mime_type,
        "file_size_bytes": material.file_size_bytes,
        "duration_seconds": material.duration_seconds,
        "created_by": material.created_by,
        "created_at": material.created_at,
        "updated_at": material.updated_at,
    }


async def _material_group_ids(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    role: str,
) -> set[uuid.UUID] | None:
    """Groups whose materials this caller may see. None means
    organization-wide (OWNER/ADMIN/ASSISTANT)."""
    if role in _MANAGE_ROLES or role == "ASSISTANT":
        return None
    if role == "TEACHER":
        return await _teacher_group_ids(session, organization_id, user.id)
    if role == "PARENT":
        return await _parent_group_ids(session, organization_id, user.id)
    if role == "STUDENT":
        linked = await _linked_student_id(session, organization_id, user.id)
        if linked is None:
            return set()
        return await _student_group_ids(session, organization_id, linked)
    return set()


async def _material_access(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    material: LearningMaterial,
    write: bool = False,
) -> None:
    """Who may see / manage one material. Upload and delete are
    OWNER/ADMIN or the group's own teacher. Reading follows the same
    scope as exams: a student sees their groups' materials plus
    org-wide ones; a parent sees their children's groups' plus
    org-wide ones; org-wide materials (group NULL) belong to everyone
    in the org with a read role."""
    role = await _resolve_role(session, user, organization_id)
    if write:
        if role in _MANAGE_ROLES:
            return
        if role == "TEACHER" and material.group_id is not None:
            group = await load_org_row(
                session, Group, material.group_id, organization_id
            )
            if group.teacher_user_id == user.id:
                return
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to manage learning materials.",
        )
    if role in _MANAGE_ROLES or role == "ASSISTANT":
        return
    if material.group_id is None:
        return  # org-wide material: every org member with a read role
    allowed = await _material_group_ids(
        session, user=user, organization_id=organization_id, role=role
    )
    if allowed is not None and material.group_id in allowed:
        return
    raise ApiError(
        403,
        "forbidden",
        "You do not have permission for this learning material.",
    )


async def upload_material(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID | None,
    title: str,
    filename: str,
    mime_type: str,
    data: bytes,
) -> dict:
    """OWNER/ADMIN, or the group's own teacher. Stores the file bytes
    under backend/storage/<organization_id>/ (never a client-supplied
    path) and creates the material row in one transaction: a failed
    write rolls the row back, and a failed row leaves no orphan file
    on disk (the file is removed again)."""
    role = await _resolve_role(session, user, organization_id)
    if role not in _MANAGE_ROLES and role != "TEACHER":
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to upload learning materials.",
        )
    group = None
    if group_id is not None:
        group = await load_org_row(session, Group, group_id, organization_id)
        _check_not_deleted(group, "Group")
        if role == "TEACHER" and group.teacher_user_id != user.id:
            raise ApiError(
                403,
                "forbidden",
                "Teachers can only upload to their own groups.",
            )
    # Phase 14: growth gate + video-lesson limit for the plan.
    await require_growth_allowed(session, organization_id)
    await check_limit(session, organization_id, "video_lessons")
    clean_title = title.strip()
    if not clean_title:
        raise ApiError(422, "validation_error", "title must not be empty.")
    if mime_type not in _VIDEO_MIME_TYPES:
        raise ApiError(
            422,
            "validation_error",
            "Only video files are accepted (mp4, webm, mov, avi).",
        )
    if len(data) > settings.video_max_upload_bytes:
        raise ApiError(422, "validation_error", "File is too large (max 500 MB).")
    if not data:
        raise ApiError(422, "validation_error", "The file is empty.")
    material_id = uuid.uuid4()
    storage_key = f"{organization_id}/{material_id}_{_safe_filename(filename)}"
    path = _storage_root() / storage_key
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        path.write_bytes(data)
    except OSError as exc:
        raise ApiError(500, "storage_error", "Could not store the video file.") from exc
    material = LearningMaterial(
        id=material_id,
        organization_id=organization_id,
        group_id=group_id,
        title=clean_title,
        storage_key=storage_key,
        mime_type=mime_type,
        file_size_bytes=len(data),
        created_by=user.id,
    )
    session.add(material)
    try:
        await session.flush()
        await log_audit(
            session,
            action="material.uploaded",
            actor_user_id=user.id,
            organization_id=organization_id,
            target_type="learning_material",
            target_id=material.id,
            details={"title": clean_title, "group_id": str(group_id)},
        )
        await session.commit()
    except Exception:
        await session.rollback()
        try:
            path.unlink(missing_ok=True)
        except OSError:
            pass
        raise
    group_names = {}
    if group is not None:
        group_names = {group.id: group.name}
    return _material_out(material, group_names.get(material.group_id))


async def list_materials(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID | None = None,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[dict], int]:
    """Owner-scope read. TEACHER sees own groups' materials plus
    org-wide ones; ASSISTANT org-wide; PARENT sees children's groups'
    plus org-wide; STUDENT sees their own groups' plus org-wide."""
    role = await _resolve_role(session, user, organization_id)
    group = None
    if group_id is not None:
        group = await load_org_row(session, Group, group_id, organization_id)
        _check_not_deleted(group, "Group")
        # A pinned group must be visible to the caller (same strict
        # rule as exams); the list query restricts itself otherwise.
        probe = LearningMaterial(
            organization_id=organization_id, group_id=group.id
        )
        await _material_access(
            session, user=user, organization_id=organization_id, material=probe
        )
    stmt = scoped_select(LearningMaterial, organization_id)
    if group_id is not None:
        stmt = stmt.where(LearningMaterial.group_id == group_id)
    elif role not in _MANAGE_ROLES and role != "ASSISTANT":
        allowed = await _material_group_ids(
            session, user=user, organization_id=organization_id, role=role
        )
        if allowed is not None:
            stmt = stmt.where(
                (LearningMaterial.group_id.is_(None))
                | (LearningMaterial.group_id.in_(allowed))
                if allowed
                else (LearningMaterial.group_id.is_(None))
            )
    total = (
        await session.execute(
            select(func.count()).select_from(stmt.subquery())
        )
    ).scalar_one()
    rows = (
        await session.execute(
            stmt.order_by(LearningMaterial.created_at.desc())
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).scalars().all()
    materials = list(rows)
    group_names: dict = {}
    group_ids = {m.group_id for m in materials if m.group_id is not None}
    if group_ids:
        name_rows = (
            await session.execute(
                select(Group.id, Group.name).where(
                    Group.organization_id == organization_id,
                    Group.id.in_(group_ids),
                )
            )
        ).all()
        group_names = {row[0]: row[1] for row in name_rows}
    return [
        _material_out(m, group_names.get(m.group_id)) for m in materials
    ], total


async def get_material(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    material_id: uuid.UUID,
) -> dict:
    material = await load_org_row(
        session, LearningMaterial, material_id, organization_id
    )
    await _material_access(
        session, user=user, organization_id=organization_id, material=material
    )
    group_name = None
    if material.group_id is not None:
        group = await load_org_row(
            session, Group, material.group_id, organization_id
        )
        group_name = group.name
    return _material_out(material, group_name)


async def delete_material(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    material_id: uuid.UUID,
) -> None:
    """OWNER/ADMIN only. Removes the row and the file bytes."""
    material = await load_org_row(
        session, LearningMaterial, material_id, organization_id
    )
    await _material_access(
        session,
        user=user,
        organization_id=organization_id,
        material=material,
        write=True,
    )
    # Phase 14: a suspended/cancelled subscription blocks every write.
    await require_writes_allowed(session, organization_id)
    path = _storage_root() / material.storage_key
    await session.delete(material)
    await log_audit(
        session,
        action="material.deleted",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="learning_material",
        target_id=material.id,
        details={"title": material.title},
    )
    await session.commit()
    try:
        path.unlink(missing_ok=True)
    except OSError:
        pass


async def material_watch_url(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    material_id: uuid.UUID,
) -> dict:
    """Mint a signed, expiring watch URL for one material. The token is
    bound to the requesting user and the material, and dies after
    `video_watch_ttl_seconds` (15 min). The file bytes themselves are
    never in this response — only the /stream URL that carries the
    token. Scope is re-checked here AND at stream time."""
    material = await load_org_row(
        session, LearningMaterial, material_id, organization_id
    )
    await _material_access(
        session, user=user, organization_id=organization_id, material=material
    )
    path = _storage_root() / material.storage_key
    if not path.is_file():
        raise ApiError(
            404, "not_found", "The video file is not available."
        )
    token = sign_watch_token(
        material.id, user.id, material.organization_id
    )
    return {
        "watch_url": f"/api/v1/stream/{token}",
        "expires_in_seconds": settings.video_watch_ttl_seconds,
        "mime_type": material.mime_type,
        "title": material.title,
    }


async def stream_material_file(
    session: AsyncSession,
    *,
    material_id: uuid.UUID,
    user_id: uuid.UUID,
) -> tuple[LearningMaterial, Path]:
    """Resolve a verified watch token to the file on disk. The caller
    (the /stream endpoint) has already verified the token's signature
    and expiry; this re-checks that the token's user may still see the
    material (still enrolled / still linked / still a member), so
    revoking access also kills outstanding links. Returns the material
    row and the absolute file path."""
    material = await session.get(LearningMaterial, material_id)
    if material is None:
        raise ApiError(404, "not_found", "Video not found.")
    member = await session.execute(
        select(OrganizationMembership).where(
            OrganizationMembership.organization_id == material.organization_id,
            OrganizationMembership.user_id == user_id,
        )
    )
    if member.scalar_one_or_none() is None:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission for this video.",
        )
    # Rebuild a minimal user for the scope check (role comes from the
    # membership row, not from the token).
    from app.models import User as UserModel

    token_user = await session.get(UserModel, user_id)
    if token_user is None:
        raise ApiError(403, "forbidden", "You do not have permission.")
    await _material_access(
        session,
        user=token_user,
        organization_id=material.organization_id,
        material=material,
    )
    path = _storage_root() / material.storage_key
    if not path.is_file():
        raise ApiError(404, "not_found", "Video not found.")
    return material, path

# --- notifications & reports (Phase 13) -------------------------------------

_NOTIFICATION_TYPES = {
    "grade_posted",
    "exam_created",
    "absence",
    "fee_due",
    "payment_received",
    "payment_reversed",
}


def _format_egp(piasters: int) -> str:
    """Integer piasters → '150.00 ج.م' for notification bodies."""
    return f"{piasters / 100:,.2f} ج.م"


def _notification_out(row: Notification) -> dict:
    return {
        "id": row.id,
        "organization_id": row.organization_id,
        "user_id": row.user_id,
        "type": row.type,
        "title": row.title,
        "body": row.body,
        "entity_type": row.entity_type,
        "entity_id": row.entity_id,
        "is_read": row.is_read,
        "read_at": row.read_at,
        "created_at": row.created_at,
        "updated_at": row.updated_at,
    }


async def _student_user_id(
    session: AsyncSession, organization_id: uuid.UUID, student_id: uuid.UUID
) -> uuid.UUID | None:
    """The login user linked to a student record (Phase 12 student_links)."""
    return (
        await session.execute(
            select(StudentLink.user_id).where(
                StudentLink.organization_id == organization_id,
                StudentLink.student_id == student_id,
            )
        )
    ).scalar_one_or_none()


async def _notify_student_and_parents(
    session: AsyncSession,
    *,
    organization_id: uuid.UUID,
    student_id: uuid.UUID,
    type: str,
    title: str,
    body: str,
    entity_type: str | None = None,
    entity_id: uuid.UUID | None = None,
) -> None:
    """Create one notification row per recipient for a student event:
    the student's own login account (if linked) plus every linked
    parent account, deduplicated. Called inside the domain transaction
    (after flush, before commit), so a rolled-back write never
    notifies. Rows are server-side only — there is no public POST
    endpoint for notifications, so a client can never spoof one."""
    if type not in _NOTIFICATION_TYPES:
        raise ValueError(f"unknown notification type: {type}")
    recipient_ids: set[uuid.UUID] = set()
    student_user = await _student_user_id(session, organization_id, student_id)
    if student_user is not None:
        recipient_ids.add(student_user)
    parent_rows = (
        await session.execute(
            select(GuardianLink.parent_user_id).where(
                GuardianLink.organization_id == organization_id,
                GuardianLink.student_id == student_id,
            )
        )
    ).scalars().all()
    recipient_ids.update(parent_rows)
    for uid in recipient_ids:
        session.add(
            Notification(
                organization_id=organization_id,
                user_id=uid,
                type=type,
                title=title,
                body=body,
                entity_type=entity_type,
                entity_id=entity_id,
                # Phase E: the delivery job needs the student.
                student_id=student_id,
            )
        )


async def get_notification_preference(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    channel: str,
) -> dict:
    """The caller's own WhatsApp opt-in for one org (GET
    /me/notification-preferences). No row = opted OUT. Any org
    member may ask for their own preference."""
    if channel != "whatsapp":
        raise ApiError(422, "validation_error", f"Unknown channel: {channel}")
    await _resolve_role(session, user, organization_id)
    row = (
        await session.execute(
            select(NotificationPreference).where(
                NotificationPreference.organization_id == organization_id,
                NotificationPreference.user_id == user.id,
                NotificationPreference.channel == channel,
            )
        )
    ).scalars().first()
    return {
        "organization_id": organization_id,
        "channel": channel,
        "opted_in": bool(row.opted_in) if row else False,
    }


async def set_notification_preference(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    channel: str,
    opted_in: bool,
) -> dict:
    """Set the caller's own WhatsApp opt-in for one org (PUT
    /me/notification-preferences). Upsert: one row per (user, org,
    channel). The user id always comes from the token — a caller can
    never change anyone else's preference."""
    if channel != "whatsapp":
        raise ApiError(422, "validation_error", f"Unknown channel: {channel}")
    await _resolve_role(session, user, organization_id)
    row = (
        await session.execute(
            select(NotificationPreference).where(
                NotificationPreference.organization_id == organization_id,
                NotificationPreference.user_id == user.id,
                NotificationPreference.channel == channel,
            )
        )
    ).scalars().first()
    if row is None:
        row = NotificationPreference(
            organization_id=organization_id,
            user_id=user.id,
            channel=channel,
            opted_in=opted_in,
        )
        session.add(row)
    else:
        row.opted_in = opted_in
    await session.commit()
    return {
        "organization_id": organization_id,
        "channel": channel,
        "opted_in": bool(row.opted_in),
    }


async def list_notifications(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    unread_only: bool = False,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[dict], int]:
    """The caller's own notifications in this org, newest first. Any
    org member may read their own; nobody sees anyone else's."""
    await _resolve_role(session, user, organization_id)
    base = select(Notification).where(
        Notification.organization_id == organization_id,
        Notification.user_id == user.id,
    )
    if unread_only:
        base = base.where(Notification.is_read.is_(False))
    total = (
        await session.execute(
            select(func.count()).select_from(base.subquery())
        )
    ).scalar_one()
    rows = (
        await session.execute(
            base.order_by(Notification.created_at.desc())
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).scalars().all()
    return [_notification_out(r) for r in rows], total


async def unread_notifications_count(
    session: AsyncSession, *, user: User, organization_id: uuid.UUID
) -> int:
    """How many of the caller's notifications in this org are unread."""
    await _resolve_role(session, user, organization_id)
    return (
        await session.execute(
            select(func.count())
            .select_from(Notification)
            .where(
                Notification.organization_id == organization_id,
                Notification.user_id == user.id,
                Notification.is_read.is_(False),
            )
        )
    ).scalar_one()


async def mark_notification_read(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    notification_id: uuid.UUID,
) -> dict:
    """Mark one of the caller's own notifications read. A notification
    belonging to someone else (or another org) is a 404, never a leak."""
    await _resolve_role(session, user, organization_id)
    row = (
        await session.execute(
            select(Notification).where(
                Notification.id == notification_id,
                Notification.organization_id == organization_id,
                Notification.user_id == user.id,
            )
        )
    ).scalar_one_or_none()
    if row is None:
        raise ApiError(404, "not_found", "Notification not found.")
    if not row.is_read:
        row.is_read = True
        row.read_at = datetime.now(timezone.utc)
        await session.commit()
        await session.refresh(row)
    return _notification_out(row)


async def mark_all_notifications_read(
    session: AsyncSession, *, user: User, organization_id: uuid.UUID
) -> int:
    """Mark all of the caller's unread notifications read. Returns how
    many were marked."""
    await _resolve_role(session, user, organization_id)
    result = await session.execute(
        update(Notification)
        .where(
            Notification.organization_id == organization_id,
            Notification.user_id == user.id,
            Notification.is_read.is_(False),
        )
        .values(is_read=True, read_at=datetime.now(timezone.utc))
    )
    await session.commit()
    return result.rowcount or 0


async def _finance_visible_for_student(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID,
) -> bool:
    """May this caller see this student's money? OWNER/ADMIN yes;
    STUDENT only their own record; PARENT only a linked child;
    teachers/assistants no (Phase 13 rule 4 change). Never raises —
    reports use it to decide whether to include the finance section."""
    role = await _resolve_role(session, user, organization_id)
    if role in _MANAGE_ROLES:
        return True
    if role == "STUDENT":
        return (
            await _linked_student_id(session, organization_id, user.id)
            == student_id
        )
    if role == "PARENT":
        return student_id in await _parent_student_ids(
            session, organization_id, user.id
        )
    return False


async def _student_finance_totals(
    session: AsyncSession,
    *,
    organization_id: uuid.UUID,
    student_ids: set[uuid.UUID],
) -> dict:
    """Fee totals for a set of students: total fees, total paid,
    total outstanding balance — integer piasters."""
    if not student_ids:
        return {"total_fees": 0, "total_paid": 0, "total_outstanding": 0}
    base, paid_col = _fees_paid_query(organization_id)
    base = base.where(Fee.student_id.in_(student_ids))
    sub = base.subquery()
    row = (
        await session.execute(
            select(
                func.coalesce(func.sum(sub.c.amount), 0),
                func.coalesce(func.sum(sub.c.paid), 0),
            )
        )
    ).one()
    total_fees = int(row[0])
    total_paid = int(row[1])
    return {
        "total_fees": total_fees,
        "total_paid": total_paid,
        "total_outstanding": total_fees - total_paid,
    }


async def student_report(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID,
) -> dict:
    """Full report for one student (GET /reports/students/{id},
    API_SPECIFICATION.md §2 Reports & audit). Sections: the student,
    their groups, attendance summary, grade summary, recent attendance
    (last 10), and — only for callers who may see this student's money
    (OWNER/ADMIN, the student themself, or their parent, per the
    Phase 13 rule 4 change) — the finance section (totals + recent
    fees). Scope follows `_student_access` (owner-scope read)."""
    student = await load_org_row(session, Student, student_id, organization_id)
    _check_not_deleted(student, "Student")
    await _student_access(
        session, user=user, organization_id=organization_id, student=student
    )
    att_rows, _ = await attendance_summary(
        session,
        user=user,
        organization_id=organization_id,
        student_id=student.id,
    )
    attendance = att_rows[0] if att_rows else {
        "student_id": student.id,
        "full_name": student.full_name,
        "grade_level": student.grade_level,
        "present": 0,
        "absent": 0,
        "late": 0,
        "total": 0,
        "rate": None,
    }
    grade_rows, _ = await grades_summary(
        session,
        user=user,
        organization_id=organization_id,
        student_id=student.id,
    )
    grades = grade_rows[0] if grade_rows else {
        "student_id": student.id,
        "full_name": student.full_name,
        "grade_level": student.grade_level,
        "exams_taken": 0,
        "total_marks": 0,
        "total_obtained": 0,
        "average_percentage": None,
        "exams": [],
    }
    recent_att, _ = await list_attendance(
        session,
        user=user,
        organization_id=organization_id,
        student_id=student.id,
        page=1,
        per_page=10,
    )
    group_ids = await _student_group_ids(
        session, organization_id, student.id
    )
    groups: list[dict] = []
    if group_ids:
        group_rows = (
            await session.execute(
                select(Group).where(
                    Group.organization_id == organization_id,
                    Group.id.in_(group_ids),
                    Group.deleted_at.is_(None),
                )
            )
        ).scalars().all()
        groups = [
            {
                "id": g.id,
                "name": g.name,
                "grade_level": g.grade_level,
            }
            for g in group_rows
        ]
    finance = None
    if await _finance_visible_for_student(
        session, user=user, organization_id=organization_id,
        student_id=student.id,
    ):
        totals = await _student_finance_totals(
            session, organization_id=organization_id,
            student_ids={student.id},
        )
        fee_items, _ = await list_fees(
            session, user=user, organization_id=organization_id,
            student_id=student.id, page=1, per_page=20,
        )
        finance = {**totals, "fees": fee_items}
    return {
        "student": _student_out(student),
        "groups": groups,
        "attendance": attendance,
        "grades": grades,
        "recent_attendance": recent_att,
        "finance": finance,
    }


async def group_report(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID,
) -> dict:
    """Full report for one group (GET /reports/groups/{id},
    API_SPECIFICATION.md §2 Reports & audit). Sections: the group,
    the roster (per-student attendance rate + grade average), the
    group's exams, and — OWNER/ADMIN only — the finance section
    (totals for the group's students). A STUDENT/PARENT caller sees
    only their own / linked children's roster rows, and no finance
    section. Scope follows `_group_access` (owner-scope read)."""
    group = await load_org_row(session, Group, group_id, organization_id)
    _check_not_deleted(group, "Group")
    await _group_access(
        session, user=user, organization_id=organization_id, group=group
    )
    role = await _resolve_role(session, user, organization_id)
    enrolled = await _enrolled_student_ids(
        session, organization_id, group.id
    )
    if role == "PARENT":
        enrolled &= await _parent_student_ids(
            session, organization_id, user.id
        )
    elif role == "STUDENT":
        linked = await _linked_student_id(session, organization_id, user.id)
        enrolled &= {linked} if linked is not None else set()
    roster: list[dict] = []
    if enrolled:
        att_rows, _ = await attendance_summary(
            session, user=user, organization_id=organization_id,
            group_id=group.id,
        )
        grade_rows, _ = await grades_summary(
            session, user=user, organization_id=organization_id,
            group_id=group.id,
        )
        att_by_student = {r["student_id"]: r for r in att_rows}
        grade_by_student = {r["student_id"]: r for r in grade_rows}
        student_rows = (
            await session.execute(
                select(Student).where(
                    Student.organization_id == organization_id,
                    Student.id.in_(enrolled),
                    Student.deleted_at.is_(None),
                )
            )
        ).scalars().all()
        for s in student_rows:
            att = att_by_student.get(s.id, {})
            grd = grade_by_student.get(s.id, {})
            roster.append(
                {
                    "student_id": s.id,
                    "full_name": s.full_name,
                    "grade_level": s.grade_level,
                    "attendance_rate": att.get("rate"),
                    "attendance_total": att.get("total", 0),
                    "present": att.get("present", 0),
                    "absent": att.get("absent", 0),
                    "late": att.get("late", 0),
                    "exams_taken": grd.get("exams_taken", 0),
                    "average_percentage": grd.get("average_percentage"),
                }
            )
    exam_items, _ = await list_exams(
        session, user=user, organization_id=organization_id,
        group_id=group.id, page=1, per_page=100,
    )
    counts = await _group_student_counts(session, organization_id, [group.id])
    finance = None
    if role in _MANAGE_ROLES:
        all_enrolled = await _enrolled_student_ids(
            session, organization_id, group.id
        )
        finance = await _student_finance_totals(
            session, organization_id=organization_id,
            student_ids=all_enrolled,
        )
    return {
        "group": _group_out(group, counts.get(group.id, 0)),
        "roster": roster,
        "exams": exam_items,
        "finance": finance,
    }


async def list_audit_logs(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    action: str | None = None,
    actor_user_id: uuid.UUID | None = None,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[dict], int]:
    """Audit trail for one organization (GET /audit-logs, API spec §2
    Reports & audit). OWNER/ADMIN of the org, or a SUPER_ADMIN with an
    active time-limited support grant (RBAC rule 5 — `_resolve_role`
    maps that to OWNER). Platform-wide audit (all orgs) is NOT here:
    the spec's SUPER_ADMIN-platform scope needs a separate platform
    endpoint and is a later addition."""
    role = await _resolve_role(session, user, organization_id)
    if role not in _MANAGE_ROLES:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to view the audit log.",
        )
    base = select(AuditLog).where(
        AuditLog.organization_id == organization_id
    )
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
    return (
        [
            {
                "id": r.id,
                "organization_id": r.organization_id,
                "actor_user_id": r.actor_user_id,
                "action": r.action,
                "target_type": r.target_type,
                "target_id": r.target_id,
                "details": r.details,
                "created_at": r.created_at,
            }
            for r in rows
        ],
        total,
    )
