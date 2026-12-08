"""Core management service (Phase 6): students, groups, enrollments,
guardian links, Excel/CSV import and export.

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
- A TEACHER may create students (matrix allows it); the created student
  is readable by that teacher only once enrolled in one of their groups.
"""

import csv
import io
import uuid
from datetime import datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit import log_audit
from app.auth import super_admin_has_support
from app.errors import ApiError
from app.models import (
    Group,
    GroupEnrollment,
    GuardianLink,
    OrganizationMembership,
    Student,
    User,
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
    assistants may read any group in the org but never write one."""
    role = await _resolve_role(session, user, organization_id)
    if role in _MANAGE_ROLES:
        return
    if role == "TEACHER":
        if group.teacher_user_id == user.id:
            return
    elif role == "ASSISTANT":
        if not write:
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
    linked children; STUDENT role has no resolvable scope (403)."""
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
    else:  # STUDENT role: no user<->student link exists in the schema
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
    sees the org read-only (documented scope clarification); PARENT and
    STUDENT roles have no group scope (403)."""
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
    enrollment date. OWNER/ADMIN, the group's teacher, or an assistant."""
    group = await load_org_row(session, Group, group_id, organization_id)
    _check_not_deleted(group, "Group")
    await _group_access(
        session, user=user, organization_id=organization_id, group=group
    )
    rows = (
        await session.execute(
            select(GroupEnrollment, Student)
            .join(Student, Student.id == GroupEnrollment.student_id)
            .where(
                GroupEnrollment.organization_id == organization_id,
                GroupEnrollment.group_id == group_id,
                Student.deleted_at.is_(None),
            )
            .order_by(GroupEnrollment.enrolled_at)
        )
    ).all()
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
            [s.full_name, s.phone or "", s.parent_phone or "", s.grade_level,
             s.notes or ""]
        )
    return buf.getvalue()
