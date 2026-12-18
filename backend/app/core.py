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
  delete students or groups, and may NOT import. Export is narrower
  than reads (P0, Dec 14 2026): an assistant exports only students
  in their assigned groups (groups they teach or an active substitute
  delegation) and only with an assigned assistant_job.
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

import asyncio
import csv
import hashlib  # Phase 23B: device fingerprint hashing
import io
import logging
import os
import re
import shutil
import uuid
from datetime import UTC, date, datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from pathlib import Path
from urllib.parse import urlparse

import segno
from sqlalchemy import and_, case, delete, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit import log_audit
from app.auth import super_admin_has_support
from app.branches import resolve_branch_id
from app.config import settings
from app.errors import ApiError
from app.finance_privacy import is_supervision, redact_audit_details, redact_money
from app.models import (
    AttendanceRecord,
    AuditLog,
    Branch,
    Exam,
    ExamAnswer,
    ExamAttempt,
    ExamQuestion,
    ExamResult,
    Fee,
    Group,
    GroupEnrollment,
    GroupSchedule,
    GuardianLink,
    Homework,
    HomeworkSubmission,
    HomeworkSubmissionFile,
    LearningMaterial,
    LessonWatchSegment,
    Notification,
    NotificationPreference,
    Organization,
    OrganizationMembership,
    Payment,
    PaymentIntent,
    RevisionQuizDraft,
    RevisionQuizDraftQuestion,
    SpeakingSubmission,
    SpeakingTask,
    Student,
    StudentLink,
    SubscriptionInvoice,
    SubstituteDelegation,
    User,
    WebhookEvent,
)
from app.payment_gateways import (
    GatewayError,
    GatewayMisconfigured,
    get_payment_gateway,
)
from app.signed_urls import sign_watch_token
from app.storage import (
    delete_stored_file,
    get_stored_file,
    put_stored_file,
)
from app.subscriptions import (
    check_limit,
    org_grade_price_piasters,
    require_growth_allowed,
    require_writes_allowed,
)
from app.tenancy import (
    find_org_member,
    load_org_row,
    require_org_member,
    scoped_select,
)
from app.video_helpers import (  # noqa: F401  (re-export shim, Phase C)
    _VIDEO_MIME_TYPES,
    _YOUTUBE_ID_RE,
    _embed_url_for,
    _material_out,
    _parse_drive_url,
    _parse_youtube_url,
    _storage_root,
    _watch_union_seconds,
)

logger = logging.getLogger("bebrand.core")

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
    ADMIN (RBAC rule 5; P0 least privilege, Dec 14 2026) — never as
    ORGANIZATION_OWNER. Support is supervision for finance (status
    only, amounts/destinations redacted, no money writes — see
    _finance_scope) and may not export; owner-only surfaces
    (aggregates, waivers, pricing, destinations, org export) stay
    owner-only even during a grant. Anyone without a membership (and
    without support) gets a generic 403 — whether the org exists or not.
    """
    if user.is_super_admin:
        membership = await find_org_member(session, user.id, organization_id)
        if membership is not None:
            return membership.role
        if await super_admin_has_support(
            session, user=user, organization_id=organization_id
        ):
            # Phase 15 (RLS): scope the session to the granted org,
            # exactly like organizations._require_manage_access —
            # without this the tenant policies fail closed and a
            # support-granted super admin sees empty lists
            # (gap-final full-suite failure).
            from app.rls import set_org_context

            await set_org_context(session, organization_id)
            return "ADMIN"
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission for this organization.",
        )
    membership = await require_org_member(session, user.id, organization_id)
    return membership.role


async def _assistant_job(
    session: AsyncSession, organization_id: uuid.UUID, user_id: uuid.UUID
) -> str | None:
    """Phase 18: the ONE job an assistant account is allowed to do
    ('attendance' / 'grades' / 'fees' / 'all'). Returns None when the
    caller is not an assistant in this org, or when their membership
    has no job assigned yet. Pre-Phase-18 assistants (NULL job) keep
    the old behavior — attendance only — until the teacher assigns
    them a job; the attendance scope treats NULL as 'attendance'."""
    row = (
        await session.execute(
            select(OrganizationMembership.assistant_job).where(
                OrganizationMembership.organization_id == organization_id,
                OrganizationMembership.user_id == user_id,
                OrganizationMembership.role == "ASSISTANT",
            )
        )
    ).scalar_one_or_none()
    return row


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
    # Phase 23A: an active substitute delegation adds that group to
    # the substitute's teacher scope (auto-expires at ends_at).
    from datetime import datetime as _dt
    _now = _dt.now(UTC)
    delegated = (
        await session.execute(
            select(SubstituteDelegation.group_id).where(
                SubstituteDelegation.organization_id == organization_id,
                SubstituteDelegation.substitute_user_id == teacher_id,
                SubstituteDelegation.revoked_at.is_(None),
                SubstituteDelegation.starts_at <= _now,
                SubstituteDelegation.ends_at > _now,
            )
        )
    ).scalars().all()
    return set(rows) | set(delegated)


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
                GroupEnrollment.ended_at.is_(None),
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
                GroupEnrollment.ended_at.is_(None),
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


def _validate_student_code(value: str) -> str:
    """Phase 18: the teacher-assigned student code. Any short token
    without whitespace (usually a number like 42 or 1107), 1-20 chars."""
    code = value.strip()
    if not code or len(code) > 20 or any(ch.isspace() for ch in code):
        raise ApiError(
            422,
            "validation_error",
            "code must be 1-20 characters with no spaces.",
        )
    return code


async def _check_student_code_unique(
    session: AsyncSession,
    organization_id: uuid.UUID,
    code: str,
    exclude_id: uuid.UUID | None = None,
) -> None:
    """Phase 18: one student per code per organization (the partial
    unique index is the backstop; this gives a clean 409 first)."""
    stmt = select(Student.id).where(
        Student.organization_id == organization_id,
        Student.code == code,
    )
    if exclude_id is not None:
        stmt = stmt.where(Student.id != exclude_id)
    row = (await session.execute(stmt)).scalar_one_or_none()
    if row is not None:
        raise ApiError(
            409,
            "conflict",
            "This student code is already in use in this organization.",
        )


# Step 5 (Dec 11 review): students were created codeless unless the
# teacher typed a code, so every QR card failed with "no code yet".
# Auto codes are numeric, start at 1001, and continue after the
# largest numeric code already in the org (a teacher-typed code
# always wins; the partial unique index stays the backstop).
AUTO_STUDENT_CODE_START = 1001


async def generate_student_codes(
    session: AsyncSession,
    organization_id: uuid.UUID,
    count: int = 1,
    *,
    taken: set[str] | None = None,
) -> list[str]:
    """Reserve ``count`` unused auto codes for one org.

    The org row is locked FOR UPDATE for the caller's transaction so
    two concurrent creations in the same org cannot pick the same
    code. ``taken`` covers codes assigned earlier in the same
    transaction but not yet flushed (bulk imports). Caller commits.
    """
    if count <= 0:
        return []
    await session.execute(
        select(Organization.id)
        .where(Organization.id == organization_id)
        .with_for_update()
    )
    existing = set(
        (
            await session.execute(
                select(Student.code).where(
                    Student.organization_id == organization_id,
                    Student.code.is_not(None),
                )
            )
        )
        .scalars()
        .all()
    )
    used = existing | (taken or set())
    numeric = [
        int(code)
        for code in used
        if code.isdigit() and len(code) <= 12
    ]
    nxt = max([AUTO_STUDENT_CODE_START - 1, *numeric]) + 1
    codes: list[str] = []
    while len(codes) < count:
        candidate = str(nxt)
        nxt += 1
        if candidate not in used:
            codes.append(candidate)
            used.add(candidate)
    return codes


async def ensure_student_code(
    session: AsyncSession, student: Student
) -> str:
    """Backfill a codeless student's code in place (no commit —
    the caller owns the transaction). No-op when a code exists, so
    the code/QR card survive group transfers unchanged."""
    if student.code:
        return student.code
    (student.code,) = await generate_student_codes(
        session, student.organization_id
    )
    await session.flush()
    return student.code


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
        if group.id in await _teacher_group_ids(session, organization_id, user.id):
            return  # Phase 23A active substitute delegation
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
    """Active (non-deleted, non-archived) students per group — one
    query for a page."""
    if not group_ids:
        return {}
    rows = (
        await session.execute(
            select(GroupEnrollment.group_id, func.count())
            .join(Student, Student.id == GroupEnrollment.student_id)
            .where(
                GroupEnrollment.organization_id == organization_id,
                GroupEnrollment.group_id.in_(group_ids),
                GroupEnrollment.ended_at.is_(None),
                Student.deleted_at.is_(None),
                # Phase 20A: archived students do not count toward
                # the group's size (or its capacity).
                Student.archived_at.is_(None),
            )
            .group_by(GroupEnrollment.group_id)
        )
    ).all()
    return {group_id: count for group_id, count in rows}


def _photo_url(student: Student) -> str | None:
    """Phase 20A: the authenticated photo endpoint for a student
    with a photo, else None. The frontend resolves it against the
    API origin; the endpoint checks membership + student access."""
    if student.photo_path is None:
        return None
    return f"/students/{student.id}/photo"


_STUDENT_NOTES_STAFF_ROLES = {
    "ORGANIZATION_OWNER", "ADMIN", "TEACHER", "ASSISTANT",
}


def _student_out(
    student: Student, viewer_role: str | None = None
) -> dict:
    # Student.notes is a staff-internal note (like StudentNote):
    # only staff viewers see it. Fail closed — a caller that does
    # not pass its role gets notes=None, never the text.
    return {
        "id": student.id,
        "organization_id": student.organization_id,
        "branch_id": student.branch_id,
        "full_name": student.full_name,
        "phone": student.phone,
        "parent_phone": student.parent_phone,
        # Phase 17 Step 3: consent for WhatsApp to parent_phone.
        "parent_whatsapp_opted_in": student.parent_whatsapp_opted_in,
        "grade_level": student.grade_level,
        "notes": (
            student.notes
            if viewer_role in _STUDENT_NOTES_STAFF_ROLES
            else None
        ),
        # Phase 18: the teacher-assigned student code (unique per org).
        "code": student.code,
        # Phase 20A: photo + archive state.
        "photo_url": _photo_url(student),
        "archived_at": student.archived_at,
        "created_at": student.created_at,
        "updated_at": student.updated_at,
    }


async def _group_effective_price(
    session: AsyncSession,
    organization_id: uuid.UUID,
    group: Group,
) -> int | None:
    """Phase 20A: the per-student price a group actually charges.
    The group's own price wins; otherwise the org's per-grade price
    (Phase 17 Step 1b); grades outside prep1/2/3 have no derived
    price, so the answer is None."""
    if group.price_piasters is not None:
        return group.price_piasters
    if group.grade_level not in GRADE_LEVELS:
        return None
    amount, _source = await org_grade_price_piasters(
        session, organization_id, group.grade_level
    )
    return amount


async def _group_effective_prices(
    session: AsyncSession,
    organization_id: uuid.UUID,
    groups: list[Group],
) -> dict[uuid.UUID, int | None]:
    """One derived-price lookup per distinct grade for a page of
    groups (the org-grade lookup is per grade, not per group)."""
    out: dict[uuid.UUID, int | None] = {}
    by_grade: dict[str, int | None] = {}
    for group in groups:
        if group.price_piasters is not None:
            out[group.id] = group.price_piasters
            continue
        if group.grade_level not in by_grade:
            if group.grade_level not in GRADE_LEVELS:
                by_grade[group.grade_level] = None
            else:
                amount, _source = await org_grade_price_piasters(
                    session, organization_id, group.grade_level
                )
                by_grade[group.grade_level] = amount
        out[group.id] = by_grade[group.grade_level]
    return out


def _group_out(
    group: Group,
    student_count: int = 0,
    schedules: list[dict] | None = None,
    effective_price_piasters: int | None = None,
    *,
    show_price: bool = True,
) -> dict:
    return {
        "id": group.id,
        "organization_id": group.organization_id,
        "branch_id": group.branch_id,
        "teacher_user_id": group.teacher_user_id,
        "name": group.name,
        "grade_level": group.grade_level,
        "schedule_note": group.schedule_note,
        "student_count": student_count,
        # Phase 18: the real weekly schedule (weekday 0=Sunday..6,
        # start/end "HH:MM"); [] when the group has no schedule rows.
        "schedules": schedules or [],
        # Phase 20A: the group's own price override (NULL = org
        # grade price), capacity (NULL = unlimited), and the
        # resolved per-student price the group actually charges.
        # Dec 12 payment privacy: supervision is status-only, so a
        # group's price (which plus paid/unpaid counts reveals the
        # org's income) is owner/student/parent/public only.
        "price_piasters": group.price_piasters if show_price else None,
        "capacity": group.capacity,
        "effective_price_piasters": (
            effective_price_piasters if show_price else None
        ),
        "created_at": group.created_at,
        "updated_at": group.updated_at,
    }


def _validate_schedules(raw: list | None) -> list[tuple[int, time, time | None]]:
    """Phase 18: validate a group's weekly schedule. Each entry is
    {weekday 0-6 (JS getDay: 0=Sunday), start_time "HH:MM",
    end_time "HH:MM" optional}. Returns (weekday, start, end) tuples."""
    if raw is None:
        return []
    if not isinstance(raw, list):
        raise ApiError(422, "validation_error", "schedules must be a list.")
    parsed: list[tuple[int, time, time | None]] = []
    seen: set[tuple[int, time]] = set()
    for entry in raw:
        if not isinstance(entry, dict):
            raise ApiError(
                422, "validation_error", "each schedule must be an object."
            )
        weekday = entry.get("weekday")
        if not isinstance(weekday, int) or weekday < 0 or weekday > 6:
            raise ApiError(
                422, "validation_error", "weekday must be 0-6."
            )
        try:
            start = datetime.strptime(str(entry.get("start_time")), "%H:%M").time()
        except (ValueError, TypeError):
            raise ApiError(
                422,
                "validation_error",
                'start_time must be "HH:MM".',
            )
        end_raw = entry.get("end_time")
        end: time | None = None
        if end_raw is not None:
            try:
                end = datetime.strptime(str(end_raw), "%H:%M").time()
            except (ValueError, TypeError):
                raise ApiError(
                    422,
                    "validation_error",
                    'end_time must be "HH:MM".',
                )
            if end <= start:
                raise ApiError(
                    422,
                    "validation_error",
                    "end_time must be after start_time.",
                )
        if (weekday, start) in seen:
            raise ApiError(
                422,
                "validation_error",
                "duplicate schedule for the same weekday and start time.",
            )
        seen.add((weekday, start))
        parsed.append((weekday, start, end))
    return parsed


def _validate_group_price(value: int | None) -> int | None:
    """Phase 20A: a group's own per-student price in piasters.
    NULL = use the org's per-grade price; a set price must be a
    positive integer."""
    if value is None:
        return None
    if (
        isinstance(value, bool) or not isinstance(value, int)
        or value <= 0 or value > 100_000_000
    ):
        raise ApiError(
            422,
            "validation_error",
            "price_piasters must be a positive integer (piasters).",
        )
    return value


def _validate_group_capacity(value: int | None) -> int | None:
    """Phase 20A: max students in the group. NULL = unlimited; a
    set capacity must be a positive integer."""
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, int) or value <= 0:
        raise ApiError(
            422,
            "validation_error",
            "capacity must be a positive integer.",
        )
    return value


async def _replace_group_schedules(
    session: AsyncSession,
    organization_id: uuid.UUID,
    group_id: uuid.UUID,
    schedules: list[tuple[int, time, time | None]],
) -> None:
    """Phase 18: replace a group's whole weekly schedule (delete +
    insert in one flush). Called inside create/update, before commit."""
    await session.execute(
        delete(GroupSchedule).where(
            GroupSchedule.organization_id == organization_id,
            GroupSchedule.group_id == group_id,
        )
    )
    for weekday, start, end in schedules:
        session.add(
            GroupSchedule(
                organization_id=organization_id,
                group_id=group_id,
                weekday=weekday,
                start_time=start,
                end_time=end,
            )
        )
    await session.flush()


async def _group_schedules_map(
    session: AsyncSession,
    organization_id: uuid.UUID,
    group_ids: list[uuid.UUID],
) -> dict[uuid.UUID, list[dict]]:
    """Phase 18: one query for a page of groups' schedules, ordered
    by weekday then start time. Times come back as "HH:MM" strings."""
    if not group_ids:
        return {}
    rows = (
        await session.execute(
            select(GroupSchedule)
            .where(
                GroupSchedule.organization_id == organization_id,
                GroupSchedule.group_id.in_(group_ids),
            )
            .order_by(GroupSchedule.weekday, GroupSchedule.start_time)
        )
    ).scalars().all()
    out: dict[uuid.UUID, list[dict]] = {gid: [] for gid in group_ids}
    for row in rows:
        out[row.group_id].append(
            {
                "weekday": row.weekday,
                "start_time": row.start_time.strftime("%H:%M"),
                "end_time": (
                    row.end_time.strftime("%H:%M")
                    if row.end_time is not None
                    else None
                ),
            }
        )
    return out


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
    branch_id: uuid.UUID | None = None,
    # Phase 17 Step 3: consent for WhatsApp to parent_phone (the
    # bare number on the student row belongs to no user account).
    parent_whatsapp_opted_in: bool = False,
    # Phase 18: teacher-assigned student code (unique per org).
    code: str | None = None,
    # First-run journey: enroll into this group atomically with the
    # creation (same transaction — a bad/full group creates nothing).
    group_id: uuid.UUID | None = None,
) -> Student:
    """ORG_OWNER / ADMIN / TEACHER (matrix). A teacher's created student is
    readable by them only once enrolled in one of their groups.
    Phase 17 Step 2: `branch_id` defaults to the org's default branch
    (resolve_branch_id); a branch from another org is a 403, a
    deactivated branch a 422. With `group_id`, the student is also
    enrolled in that group in the same transaction (enrollment scope
    + capacity enforced exactly as add_enrollment; branch follows
    the group when branch_id is omitted)."""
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
    # First-run journey: validate the target group BEFORE inserting
    # anything, so a bad group_id never leaves an orphan student.
    group = None
    if group_id is not None:
        group = await load_org_row(session, Group, group_id, organization_id)
        _check_not_deleted(group, "Group")
        await _check_enrollment_scope(
            session, user=user, organization_id=organization_id, group=group
        )
        if group.capacity is not None:
            counts = await _group_student_counts(
                session, organization_id, [group.id]
            )
            if counts.get(group.id, 0) >= group.capacity:
                raise ApiError(
                    409,
                    "conflict",
                    "This group is full (capacity reached).",
                )
        if branch_id is None:
            # The student belongs where their group meets, not
            # silently on the default branch.
            branch_id = group.branch_id
    resolved_branch_id = await resolve_branch_id(
        session, organization_id, branch_id
    )
    # Step 5: no code typed (None/blank) → auto-generate one, so
    # every student has a QR card from day one.
    if code is not None and code.strip():
        validated_code = _validate_student_code(code)
        await _check_student_code_unique(
            session, organization_id, validated_code
        )
    else:
        (validated_code,) = await generate_student_codes(
            session, organization_id
        )
    student = Student(
        organization_id=organization_id,
        branch_id=resolved_branch_id,
        full_name=_validate_name(full_name),
        grade_level=_validate_grade(grade_level),
        phone=phone.strip() if phone else None,
        parent_phone=parent_phone.strip() if parent_phone else None,
        parent_whatsapp_opted_in=bool(parent_whatsapp_opted_in),
        notes=notes.strip() if notes else None,
        code=validated_code,
    )
    session.add(student)
    await session.flush()
    if group is not None:
        session.add(
            GroupEnrollment(
                organization_id=organization_id,
                group_id=group.id,
                student_id=student.id,
            )
        )
        await session.flush()
    await log_audit(
        session,
        action="student.created",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="student",
        target_id=student.id,
        details={
            "grade_level": student.grade_level,
            "group_id": str(group.id) if group is not None else None,
        },
    )
    await session.commit()
    await session.refresh(student)
    return student


async def _student_fee_totals(
    session: AsyncSession,
    organization_id: uuid.UUID,
    student_ids: list[uuid.UUID],
) -> dict[uuid.UUID, dict]:
    """Phase 20A: per-student fee totals for a page of students —
    ONE query (fees grouped by student, joined to their payment
    sums), never one query per student. Returns
    {student_id: {total_fees, total_paid, remaining, status}} where
    status is 'paid' / 'partial' / 'unpaid' / 'none' (no fees at
    all). Overpayment counts as paid with a negative remaining
    (kept, so the UI can show a credit)."""
    if not student_ids:
        return {}
    paid_sub = (
        select(
            Payment.fee_id,
            func.coalesce(
                func.sum(
                    case(
                        (Payment.method != "waiver", Payment.amount),
                        else_=0,
                    )
                ),
                0,
            ).label("paid"),
            func.coalesce(
                func.sum(
                    case(
                        (Payment.method == "waiver", -Payment.amount),
                        else_=0,
                    )
                ),
                0,
            ).label("waived"),
        )
        .where(Payment.organization_id == organization_id)
        .group_by(Payment.fee_id)
        .subquery()
    )
    rows = (
        await session.execute(
            select(
                Fee.student_id,
                func.coalesce(func.sum(Fee.amount), 0),
                func.coalesce(
                    func.sum(func.coalesce(paid_sub.c.paid, 0)), 0
                ),
                func.coalesce(
                    func.sum(func.coalesce(paid_sub.c.waived, 0)), 0
                ),
            )
            .outerjoin(paid_sub, paid_sub.c.fee_id == Fee.id)
            .where(
                Fee.organization_id == organization_id,
                Fee.student_id.in_(student_ids),
            )
            .group_by(Fee.student_id)
        )
    ).all()
    out: dict[uuid.UUID, dict] = {}
    for student_id, total_fees, total_paid, total_waived in rows:
        total_fees = int(total_fees)
        total_paid = int(total_paid)
        total_waived = int(total_waived)
        # Phase 20A: the balance subtracts waivers too — a waived
        # fee is settled, not "more owed".
        remaining = total_fees - total_paid - total_waived
        if total_fees <= 0:
            status = "none"
        elif remaining <= 0:
            status = "paid"
        elif total_paid + total_waived > 0:
            status = "partial"
        else:
            status = "unpaid"
        out[student_id] = {
            "total_fees": total_fees,
            "total_paid": total_paid,
            "waived": total_waived,
            "remaining": remaining,
            "status": status,
        }
    return out


# --- Arabic search normalization (Phase 22C, Small UX batch) --------------
# A name typed with أ must match a name stored with ا, and vice versa —
# same for ة/ه and ى/ي. The Python side normalizes the search query;
# the SQL side normalizes the stored name/code with Postgres
# translate() using the SAME mapping — keep _ARABIC_SEARCH_FROM /
# _ARABIC_SEARCH_TO in sync with _ARABIC_SEARCH_TABLE, and both in
# sync with `normalizeArabicSearch` in admin-dashboard/src/lib/
# studentForm.ts. Unicode escapes, not literal letters.
_ARABIC_SEARCH_FROM = "\u0623\u0625\u0622\u0629\u0649"  # أ إ آ ة ى
_ARABIC_SEARCH_TO = "\u0627\u0627\u0627\u0647\u064a"  # ا ا ا ه ي
_ARABIC_SEARCH_TABLE = str.maketrans(
    {
        "\u0623": "\u0627",  # أ → ا
        "\u0625": "\u0627",  # إ → ا
        "\u0622": "\u0627",  # آ → ا
        "\u0629": "\u0647",  # ة → ه
        "\u0649": "\u064a",  # ى → ي
    }
)


def _escape_like(value: str) -> str:
    """Escape LIKE/ILIKE pattern syntax in user search text: ``%``
    and ``_`` typed in a search box are literal characters, not
    wildcards (otherwise q='%' lists every student in scope).
    Pair with ``ilike(..., escape='\\\\')``. The value itself is
    always a bound parameter, so this is wildcard hygiene, not
    SQL-injection defense."""
    return (
        value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    )


def normalize_arabic_search(value: str) -> str:
    """Normalize Arabic letter variants for student search."""
    return value.translate(_ARABIC_SEARCH_TABLE)


def _arabic_search_column(column):
    """SQL-side twin of normalize_arabic_search: Postgres translate()
    maps the same variants on the stored column value, so the query
    and the compared values are normalized on both sides."""
    return func.translate(column, _ARABIC_SEARCH_FROM, _ARABIC_SEARCH_TO)


FEE_STATUS_FILTERS = {"paid", "partial", "unpaid", "none", "late"}


def _apply_fee_status_filter(stmt, organization_id: uuid.UUID, fee_status: str):
    """Filter a Student select by derived fee status, in SQL (before
    pagination, so ``total`` counts the filtered set).

    ``paid`` / ``partial`` / ``unpaid`` / ``none`` mirror the status
    ``_student_fee_totals`` derives for the list rows. ``late`` (the
    «متأخرين» chip) is stricter and per-fee: at least one fee whose
    due_date is before today (Africa/Cairo) still has a positive
    balance — overpaying a different fee does not hide a late one.
    Status only: this reveals nothing about amounts, so every role
    that may list students may filter by it (amounts in the rows
    stay owner/own-only, as before)."""
    value = (fee_status or "").strip().lower()
    if value not in FEE_STATUS_FILTERS:
        raise ApiError(
            422,
            "validation_error",
            "fee_status must be one of: paid, partial, unpaid, none, late.",
        )
    from zoneinfo import ZoneInfo

    cairo_today = datetime.now(ZoneInfo("Africa/Cairo")).date()
    paid_sub = (
        select(
            Payment.fee_id,
            func.coalesce(
                func.sum(
                    case(
                        (Payment.method != "waiver", Payment.amount),
                        else_=0,
                    )
                ),
                0,
            ).label("paid"),
            func.coalesce(
                func.sum(
                    case(
                        (Payment.method == "waiver", -Payment.amount),
                        else_=0,
                    )
                ),
                0,
            ).label("waived"),
        )
        .where(Payment.organization_id == organization_id)
        .group_by(Payment.fee_id)
        .subquery()
    )
    paid_col = func.coalesce(paid_sub.c.paid, 0)
    waived_col = func.coalesce(paid_sub.c.waived, 0)
    fee_balance = Fee.amount - paid_col - waived_col
    agg = (
        select(
            Fee.student_id.label("student_id"),
            func.coalesce(func.sum(Fee.amount), 0).label("total_fees"),
            func.coalesce(func.sum(paid_col), 0).label("total_paid"),
            func.coalesce(func.sum(waived_col), 0).label("total_waived"),
            func.coalesce(
                func.sum(
                    case(
                        (
                            and_(
                                Fee.due_date.is_not(None),
                                Fee.due_date < cairo_today,
                                fee_balance > 0,
                            ),
                            fee_balance,
                        ),
                        else_=0,
                    )
                ),
                0,
            ).label("late_balance"),
        )
        .outerjoin(paid_sub, paid_sub.c.fee_id == Fee.id)
        .where(Fee.organization_id == organization_id)
        .group_by(Fee.student_id)
        .subquery()
    )
    stmt = stmt.outerjoin(agg, agg.c.student_id == Student.id)
    total_fees = func.coalesce(agg.c.total_fees, 0)
    settled = func.coalesce(agg.c.total_paid, 0) + func.coalesce(
        agg.c.total_waived, 0
    )
    remaining = total_fees - settled
    if value == "none":
        return stmt.where(
            or_(agg.c.student_id.is_(None), total_fees <= 0)
        )
    if value == "paid":
        return stmt.where(total_fees > 0, remaining <= 0)
    if value == "partial":
        return stmt.where(remaining > 0, settled > 0)
    if value == "unpaid":
        return stmt.where(remaining > 0, settled <= 0)
    # late
    return stmt.where(func.coalesce(agg.c.late_balance, 0) > 0)


async def list_students(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    q: str | None = None,
    grade_level: str | None = None,
    group_id: uuid.UUID | None = None,
    branch_id: uuid.UUID | None = None,
    fee_status: str | None = None,
    include_archived: bool = False,
    archived_only: bool = False,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[dict], int]:
    """Search / filter / paginate. The result set is scoped by role:
    OWNER/ADMIN see all; TEACHER sees own-group students; ASSISTANT sees
    the org (documented scope clarification); PARENT sees only their
    linked children; STUDENT sees only their own linked record
    (Phase 12 — a student with no link has no resolvable scope).
    Phase 17 Step 2: `branch_id` filters to one branch of this org
    (a branch from another org is a 403 via load_org_row).
    Mono identity: `fee_status` filters by derived status
    (paid/partial/unpaid/none/late — see _apply_fee_status_filter)."""
    role = await _resolve_role(session, user, organization_id)
    stmt = scoped_select(Student, organization_id)
    if grade_level is not None:
        stmt = stmt.where(Student.grade_level == _validate_grade(grade_level))
    if fee_status is not None:
        stmt = _apply_fee_status_filter(stmt, organization_id, fee_status)
    if q:
        # Phase 18: the search box matches the student name OR the
        # teacher-assigned code, so a code typed in attendance finds
        # the student instantly instead of scrolling names.
        # Phase 22C: normalize Arabic letter variants on BOTH sides —
        # the query (Python) and the stored name/code (SQL translate)
        # — so أ/ا، ة/ه، ى/ي variants match either way.
        needle = f"%{_escape_like(normalize_arabic_search(q.strip()))}%"
        stmt = stmt.where(
            or_(
                _arabic_search_column(Student.full_name).ilike(
                    needle, escape="\\"
                ),
                _arabic_search_column(Student.code).ilike(
                    needle, escape="\\"
                ),
            )
        )
    if branch_id is not None:
        # The filter branch must belong to this org (403 otherwise).
        await load_org_row(session, Branch, branch_id, organization_id)
        stmt = stmt.where(Student.branch_id == branch_id)
    if archived_only:
        # Phase 20A: the "Archived" view lists only archived students.
        stmt = stmt.where(Student.archived_at.is_not(None))
    elif not include_archived:
        # Phase 20A: archived students are hidden from the active
        # list; pass include_archived=true to see (and unarchive)
        # them. The total counts the same filtered set.
        stmt = stmt.where(Student.archived_at.is_(None))
    if group_id is not None:
        # The filter group must belong to this org (403 otherwise).
        await load_org_row(session, Group, group_id, organization_id)
        stmt = stmt.join(
            GroupEnrollment,
            GroupEnrollment.student_id == Student.id,
        ).where(
            GroupEnrollment.group_id == group_id,
            GroupEnrollment.ended_at.is_(None),
        )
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
            stmt.order_by(Student.created_at.desc(), Student.id.desc())
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).scalars().all()
    students = list(rows)
    # Phase 20A fee-status column + Dec 12 payment privacy: every
    # staff role sees the STATUS (paid/partial/unpaid) so supervision
    # knows who paid; amounts only for the OWNER, or a STUDENT /
    # PARENT on their own rows (the list is already scoped to
    # those). ADMIN/TEACHER/ASSISTANT amounts travel as None.
    show_amounts = role == "ORGANIZATION_OWNER" or role in (
        "STUDENT",
        "PARENT",
    )
    fee_totals: dict[uuid.UUID, dict] = {}
    if True:
        fee_totals = await _student_fee_totals(
            session, organization_id, [s.id for s in students]
        )
    items = []
    for student in students:
        row = _student_out(student, viewer_role=role)
        totals = fee_totals.get(student.id)
        if totals is None:
            # No fees at all for this student — "none" status;
            # amounts 0 only for callers who may see amounts.
            row.update(
                {
                    "fee_total_piasters": 0 if show_amounts else None,
                    "fee_paid_piasters": 0 if show_amounts else None,
                    "fee_remaining_piasters": (
                        0 if show_amounts else None
                    ),
                    "fee_status": "none",
                }
            )
        else:
            row.update(
                {
                    "fee_total_piasters": (
                        totals["total_fees"] if show_amounts else None
                    ),
                    "fee_paid_piasters": (
                        totals["total_paid"] if show_amounts else None
                    ),
                    "fee_remaining_piasters": (
                        totals["remaining"] if show_amounts else None
                    ),
                    "fee_status": totals["status"],
                }
            )
        items.append(row)
    return items, total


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
    role = await _resolve_role(session, user, organization_id)
    if role not in _STUDENT_NOTES_STAFF_ROLES:
        # The router serializes this ORM row directly, so redact
        # the staff note on a detached copy — expunge first so the
        # redaction can never flush back over the stored note.
        session.expunge(student)
        student.notes = None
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
    branch_id: uuid.UUID | None = None,
    # Phase 17 Step 3: None = no change (like the other fields).
    parent_whatsapp_opted_in: bool | None = None,
    # Phase 18: None = no change; "" clears the code.
    code: str | None = None,
) -> Student:
    """ORG_OWNER / ADMIN / TEACHER (own groups only). Phase 17 Step 2:
    `branch_id` moves the student to another branch of the same org
    (cross-org branch: 403; deactivated branch: 422). None means
    "no change" — a student always has a branch, it can never be
    cleared."""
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
    if parent_whatsapp_opted_in is not None:
        student.parent_whatsapp_opted_in = bool(
            parent_whatsapp_opted_in
        )
    if grade_level is not None:
        student.grade_level = _validate_grade(grade_level)
    if notes is not None:
        student.notes = notes.strip() or None
    if code is not None:
        # Phase 18: "" clears the code; anything else is validated
        # and must be unique in this org (409 on conflict).
        if code.strip() == "":
            student.code = None
        else:
            validated_code = _validate_student_code(code)
            await _check_student_code_unique(
                session, organization_id, validated_code, exclude_id=student.id
            )
            student.code = validated_code
    if branch_id is not None and branch_id != student.branch_id:
        # Branch moves are OWNER/ADMIN only (same rule as moving a
        # group): a teacher updates a student's details, not which
        # branch they belong to. Sending the student's current branch
        # is a no-op, not a move.
        role = await _resolve_role(session, user, organization_id)
        if role not in _MANAGE_ROLES:
            raise ApiError(
                403,
                "forbidden",
                "Only the organization owner or an admin can move "
                "a student to another branch.",
            )
        student.branch_id = await resolve_branch_id(
            session, organization_id, branch_id
        )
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
    student.deleted_at = datetime.now(UTC)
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


# --- Phase 20A: archive, bulk actions, photos ---------------------------

async def archive_student(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID,
) -> Student:
    """Phase 20A: archive instead of delete (ORG_OWNER / ADMIN
    only). The student disappears from the active list, rosters and
    counts, but every record — attendance, grades, fees, homework —
    stays in the database and the student can be unarchived. An
    already-archived student is a no-op (still 200); a soft-deleted
    student is 404, as everywhere else."""
    role = await _resolve_role(session, user, organization_id)
    if role not in _MANAGE_ROLES:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to archive students.",
        )
    await require_writes_allowed(session, organization_id)
    student = await load_org_row(session, Student, student_id, organization_id)
    _check_not_deleted(student, "Student")
    if student.archived_at is None:
        student.archived_at = datetime.now(UTC)
        await log_audit(
            session,
            action="student.archived",
            actor_user_id=user.id,
            organization_id=organization_id,
            target_type="student",
            target_id=student.id,
            details={},
        )
        await session.commit()
        await session.refresh(student)
    return student


async def unarchive_student(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID,
) -> Student:
    """Phase 20A: restore an archived student to the active list
    (ORG_OWNER / ADMIN only). A student who was never archived is a
    no-op (still 200)."""
    role = await _resolve_role(session, user, organization_id)
    if role not in _MANAGE_ROLES:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to unarchive students.",
        )
    await require_writes_allowed(session, organization_id)
    student = await load_org_row(session, Student, student_id, organization_id)
    _check_not_deleted(student, "Student")
    if student.archived_at is not None:
        student.archived_at = None
        await log_audit(
            session,
            action="student.unarchived",
            actor_user_id=user.id,
            organization_id=organization_id,
            target_type="student",
            target_id=student.id,
            details={},
        )
        await session.commit()
        await session.refresh(student)
    return student


async def bulk_students(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_ids: list[uuid.UUID],
    action: str,
    group_id: uuid.UUID | None = None,
) -> dict:
    """Phase 20A: one action over many students.

    - ``move_group``: OWNER/ADMIN any student; a TEACHER only
      their OWN students (enrolled in their groups / delegations)
      into their own group — checking only the destination group
      let a teacher pull any org student into their group.
      Students already enrolled there, archived, deleted, or (for
      a teacher) not theirs are skipped with a reason.
    - ``archive``: OWNER/ADMIN only, exactly like single-student
      archive_student — a teacher may not bulk-archive (the bulk
      path previously bypassed that owner/admin rule).
    Returns {action, moved/archived: [ids], skipped: [{student_id,
    reason}]} — partial success is normal, never a 500.
    The WhatsApp reminder is NOT a bulk endpoint: WhatsApp is not
    built as a notification channel, so the reminder is a wa.me deep
    link the teacher taps per student in the UI (see
    docs/PHASE20A_DAILY_OPS.md)."""
    if not student_ids:
        raise ApiError(
            422, "validation_error", "student_ids must not be empty."
        )
    if len(student_ids) > 100:
        raise ApiError(
            422,
            "validation_error",
            "At most 100 students per bulk action.",
        )
    if len(set(student_ids)) != len(student_ids):
        raise ApiError(
            422, "validation_error", "student_ids must not repeat."
        )
    if action not in ("move_group", "archive"):
        raise ApiError(
            422,
            "validation_error",
            "action must be 'move_group' or 'archive'.",
        )
    role = await _resolve_role(session, user, organization_id)
    if role not in _MANAGE_ROLES and role != "TEACHER":
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission for bulk student actions.",
        )
    if action == "archive" and role not in _MANAGE_ROLES:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to archive students.",
        )
    await require_writes_allowed(session, organization_id)
    # Teacher move scope: only the teacher's own students may move.
    teacher_student_ids: set[uuid.UUID] | None = None
    if role == "TEACHER":
        teacher_student_ids = await _teacher_student_ids(
            session, organization_id, user.id
        )
    group = None
    if action == "move_group":
        if group_id is None:
            raise ApiError(
                422,
                "validation_error",
                "group_id is required for move_group.",
            )
        group = await load_org_row(session, Group, group_id, organization_id)
        _check_not_deleted(group, "Group")
        if role == "TEACHER":
            await _check_enrollment_scope(
                session, user=user, organization_id=organization_id,
                group=group,
            )
        # Capacity: the move is refused (not partially applied) when
        # the group cannot hold all the new enrollments.
        if group.capacity is not None:
            counts = await _group_student_counts(
                session, organization_id, [group.id]
            )
            already = (
                await session.execute(
                    select(GroupEnrollment.student_id).where(
                        GroupEnrollment.organization_id == organization_id,
                        GroupEnrollment.group_id == group.id,
                        GroupEnrollment.student_id.in_(student_ids),
                        GroupEnrollment.ended_at.is_(None),
                    )
                )
            ).scalars().all()
            movable_ids = (
                student_ids
                if teacher_student_ids is None
                else [
                    sid for sid in student_ids
                    if sid in teacher_student_ids
                ]
            )
            new_count = len(
                [sid for sid in movable_ids if sid not in set(already)]
            )
            if counts.get(group.id, 0) + new_count > group.capacity:
                raise ApiError(
                    409,
                    "conflict",
                    "The group does not have room for all these students.",
                )
    done: list[str] = []
    skipped: list[dict] = []
    for student_id in student_ids:
        student = await session.get(Student, student_id)
        if (
            student is None
            or student.organization_id != organization_id
        ):
            skipped.append(
                {"student_id": str(student_id), "reason": "not_found"}
            )
            continue
        if student.deleted_at is not None:
            skipped.append(
                {"student_id": str(student_id), "reason": "deleted"}
            )
            continue
        if (
            teacher_student_ids is not None
            and student_id not in teacher_student_ids
        ):
            skipped.append(
                {"student_id": str(student_id), "reason": "forbidden"}
            )
            continue
        if action == "archive":
            if student.archived_at is None:
                student.archived_at = datetime.now(UTC)
            done.append(str(student_id))
            continue
        # move_group
        if student.archived_at is not None:
            skipped.append(
                {"student_id": str(student_id), "reason": "archived"}
            )
            continue
        existing = (
            await session.execute(
                select(GroupEnrollment).where(
                    GroupEnrollment.group_id == group.id,
                    GroupEnrollment.student_id == student_id,
                    GroupEnrollment.ended_at.is_(None),
                )
            )
        ).scalar_one_or_none()
        if existing is not None:
            skipped.append(
                {
                    "student_id": str(student_id),
                    "reason": "already_enrolled",
                }
            )
            continue
        session.add(
            GroupEnrollment(
                organization_id=organization_id,
                group_id=group.id,
                student_id=student_id,
            )
        )
        done.append(str(student_id))
    await log_audit(
        session,
        action=(
            "students.bulk_moved"
            if action == "move_group"
            else "students.bulk_archived"
        ),
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="student",
        target_id=None,
        details={
            "student_ids": done,
            "group_id": str(group_id) if group_id else None,
        },
    )
    await session.commit()
    key = "moved" if action == "move_group" else "archived"
    return {"action": action, key: done, "skipped": skipped}


# --- Phase 20A: student photos -------------------------------------------

_PHOTO_MIME_TYPES = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
}
_PHOTO_MAX_BYTES = 2 * 1024 * 1024  # 2 MB — a phone photo, resized by the client
_PHOTO_MAGIC = {
    "image/jpeg": b"\xff\xd8\xff",
    "image/png": b"\x89PNG\r\n\x1a\n",
    "image/webp": b"RIFF",
}




async def upload_student_photo(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID,
    filename: str,
    mime_type: str,
    data: bytes,
) -> Student:
    """Phase 20A: upload a student's photo from the phone gallery or
    camera (student or teacher uploads). OWNER/ADMIN, the student's
    own teacher, or the linked STUDENT themself (their own photo).
    Validated by MIME type AND magic bytes (a renamed .exe is
    rejected); max 2 MB. Replaces any previous photo. Bytes live
    in Postgres (stored_files, gap-audit fix) under the key
    student_photos/<org_id>/<student_id>.<ext> — they survive
    redeploys; photo_path keeps that key."""
    student = await load_org_row(session, Student, student_id, organization_id)
    _check_not_deleted(student, "Student")
    role = await _resolve_role(session, user, organization_id)
    allowed = role in _MANAGE_ROLES
    if not allowed and role == "TEACHER":
        teacher_ids = await _teacher_student_ids(
            session, organization_id, user.id
        )
        allowed = student.id in teacher_ids
    if not allowed and role == "STUDENT":
        linked = await _linked_student_id(session, organization_id, user.id)
        allowed = linked is not None and student.id == linked
    if not allowed:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to upload this student's photo.",
        )
    await require_writes_allowed(session, organization_id)
    mime = (mime_type or "").strip().lower()
    if mime not in _PHOTO_MIME_TYPES:
        raise ApiError(
            422,
            "validation_error",
            "Only JPEG, PNG or WebP photos are accepted.",
        )
    if not data:
        raise ApiError(422, "validation_error", "The photo is empty.")
    if len(data) > _PHOTO_MAX_BYTES:
        raise ApiError(
            422, "validation_error", "Photo is too large (max 2 MB)."
        )
    magic = _PHOTO_MAGIC[mime]
    if mime == "image/webp":
        if not (data[:4] == b"RIFF" and data[8:12] == b"WEBP"):
            raise ApiError(
                422,
                "validation_error",
                "The file is not a valid WebP image.",
            )
    elif not data.startswith(magic):
        raise ApiError(
            422,
            "validation_error",
            "The file does not look like the image type it claims.",
        )
    ext = _PHOTO_MIME_TYPES[mime]
    new_key = f"student_photos/{organization_id}/{student.id}.{ext}"
    old_key = student.photo_path
    # Bytes + reference land in one transaction.
    await put_stored_file(
        session, organization_id=organization_id, kind="student_photo",
        storage_key=new_key, mime_type=mime, data=data,
    )
    student.photo_path = new_key
    await log_audit(
        session,
        action="student.photo_uploaded",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="student",
        target_id=student.id,
        details={"mime_type": mime},
    )
    if old_key is not None and old_key != new_key:
        await delete_stored_file(
            session, organization_id=organization_id, storage_key=old_key
        )
    await session.commit()
    await session.refresh(student)
    return student


async def delete_student_photo(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID,
) -> Student:
    """Phase 20A: remove a student's photo (same writers as upload).
    No photo yet is a no-op (still 200)."""
    student = await load_org_row(session, Student, student_id, organization_id)
    _check_not_deleted(student, "Student")
    role = await _resolve_role(session, user, organization_id)
    allowed = role in _MANAGE_ROLES
    if not allowed and role == "TEACHER":
        teacher_ids = await _teacher_student_ids(
            session, organization_id, user.id
        )
        allowed = student.id in teacher_ids
    if not allowed and role == "STUDENT":
        linked = await _linked_student_id(session, organization_id, user.id)
        allowed = linked is not None and student.id == linked
    if not allowed:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to remove this student's photo.",
        )
    await require_writes_allowed(session, organization_id)
    if student.photo_path is not None:
        old_key = student.photo_path
        student.photo_path = None
        await delete_stored_file(
            session, organization_id=organization_id, storage_key=old_key
        )
        await log_audit(
            session,
            action="student.photo_deleted",
            actor_user_id=user.id,
            organization_id=organization_id,
            target_type="student",
            target_id=student.id,
            details={},
        )
        await session.commit()
        await session.refresh(student)
    return student


async def get_student_photo(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID,
) -> tuple[Student, bytes, str]:
    """Phase 20A: resolve a student's photo for serving. Read scope
    follows _student_access (owner, own teacher, assistant read,
    parent of the student, the student themself). Returns
    (student, bytes, mime type) — bytes from Postgres
    (stored_files); a missing file is a 404, not a 500."""
    student = await load_org_row(session, Student, student_id, organization_id)
    _check_not_deleted(student, "Student")
    await _student_access(
        session, user=user, organization_id=organization_id, student=student
    )
    if student.photo_path is None:
        raise ApiError(404, "not_found", "This student has no photo.")
    ext = student.photo_path.rsplit(".", 1)[-1].lower()
    mime = next(
        (m for m, e in _PHOTO_MIME_TYPES.items() if e == ext),
        "application/octet-stream",
    )
    found = await get_stored_file(
        session, organization_id=organization_id,
        storage_key=student.photo_path, kind="student_photo",
        mime_type=mime,
    )
    if found is None:
        raise ApiError(
            404, "not_found", "The photo file is not available."
        )
    data, mime = found
    return student, data, mime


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
    membership_row = membership.scalar_one_or_none()
    if membership_row is None or membership_row.role != "PARENT":
        raise ApiError(
            422,
            "validation_error",
            "The parent must hold the PARENT role in this organization.",
        )
    if not parent.is_active or parent.is_super_admin:
        raise ApiError(422, "validation_error", "The parent account is not active.")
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
    branch_id: uuid.UUID | None = None,
    # Phase 18: real weekly schedule [{weekday, start_time, end_time}].
    schedules: list | None = None,
    # Phase 20A: the group's own per-student price (NULL = org
    # grade price) and max students (NULL = unlimited).
    price_piasters: int | None = None,
    capacity: int | None = None,
) -> Group:
    """ORG_OWNER / ADMIN / TEACHER. A teacher creates only their own
    groups (teacher_user_id is forced to the caller); OWNER/ADMIN may
    assign any TEACHER member of the org, or leave it unassigned.
    Phase 17 Step 2: `branch_id` defaults to the org's default branch
    (resolve_branch_id); a branch from another org is a 403, a
    deactivated branch a 422."""
    role = await _resolve_role(session, user, organization_id)
    if role not in _CREATE_GROUP_ROLES:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to create groups.",
        )
    if price_piasters is not None and role != "ORGANIZATION_OWNER":
        raise ApiError(
            403,
            "forbidden",
            "Only the organization owner can set group prices.",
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
    resolved_branch_id = await resolve_branch_id(
        session, organization_id, branch_id
    )
    group = Group(
        organization_id=organization_id,
        branch_id=resolved_branch_id,
        teacher_user_id=teacher_user_id,
        name=_validate_name(name, "name"),
        grade_level=_validate_grade(grade_level),
        schedule_note=schedule_note.strip() if schedule_note else None,
        price_piasters=_validate_group_price(price_piasters),
        capacity=_validate_group_capacity(capacity),
    )
    session.add(group)
    await session.flush()
    validated_schedules = _validate_schedules(schedules)
    await _replace_group_schedules(
        session, organization_id, group.id, validated_schedules
    )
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
    schedule_map = await _group_schedules_map(
        session, organization_id, [group.id]
    )
    effective = await _group_effective_price(
        session, organization_id, group
    )
    return _group_out(
        group, 0, schedule_map.get(group.id, []), effective,
        show_price=not is_supervision(role),
    )


async def list_groups(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    q: str | None = None,
    grade_level: str | None = None,
    teacher_user_id: uuid.UUID | None = None,
    branch_id: uuid.UUID | None = None,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[dict], int]:
    """OWNER/ADMIN see all; TEACHER sees only their own groups; ASSISTANT
    sees the org read-only (documented scope clarification); PARENT sees
    groups containing a linked child; STUDENT sees groups they are
    enrolled in (Phase 12). Phase 17 Step 2: `branch_id` filters to
    one branch of this org (a branch from another org is a 403 via
    load_org_row)."""
    role = await _resolve_role(session, user, organization_id)
    stmt = scoped_select(Group, organization_id)
    if grade_level is not None:
        stmt = stmt.where(Group.grade_level == _validate_grade(grade_level))
    if q:
        stmt = stmt.where(
            Group.name.ilike(f"%{_escape_like(q.strip())}%", escape="\\")
        )
    if teacher_user_id is not None:
        stmt = stmt.where(Group.teacher_user_id == teacher_user_id)
    if branch_id is not None:
        # The filter branch must belong to this org (403 otherwise).
        await load_org_row(session, Branch, branch_id, organization_id)
        stmt = stmt.where(Group.branch_id == branch_id)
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
            stmt.order_by(Group.created_at.desc(), Group.id.desc())
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).scalars().all()
    groups = list(rows)
    counts = await _group_student_counts(
        session, organization_id, [g.id for g in groups]
    )
    schedules = await _group_schedules_map(
        session, organization_id, [g.id for g in groups]
    )
    # Phase 20A: the resolved per-student price per group (one
    # derived-price lookup per distinct grade, not per group).
    prices = await _group_effective_prices(
        session, organization_id, groups
    )
    return [
        _group_out(
            g, counts.get(g.id, 0), schedules.get(g.id, []),
            prices.get(g.id), show_price=not is_supervision(role),
        )
        for g in groups
    ], total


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
    role = await _resolve_role(session, user, organization_id)
    counts = await _group_student_counts(session, organization_id, [group.id])
    schedules = await _group_schedules_map(
        session, organization_id, [group.id]
    )
    effective = await _group_effective_price(
        session, organization_id, group
    )
    return _group_out(
        group, counts.get(group.id, 0), schedules.get(group.id, []),
        effective, show_price=not is_supervision(role),
    )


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
    branch_id: uuid.UUID | None = None,
    # Phase 18: None = no change; [] clears the weekly schedule.
    schedules: list | None = None,
    # Phase 20A: None = no change; 0 clears the override/capacity
    # (back to org grade price / unlimited).
    price_piasters: int | None = None,
    capacity: int | None = None,
) -> Group:
    """ORG_OWNER / ADMIN / TEACHER (own groups). Only OWNER/ADMIN may
    reassign the teacher; a teacher updates name/grade/schedule only.
    Phase 17 Step 2: `branch_id` moves the group to another branch of
    the same org (cross-org branch: 403; deactivated branch: 422).
    A teacher may not move a group to another branch — same rule as
    reassigning the teacher: branch moves are OWNER/ADMIN only."""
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
        if branch_id is not None and branch_id != group.branch_id:
            raise ApiError(
                403,
                "forbidden",
                "Teachers cannot move a group to another branch.",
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
    if (
        branch_id is not None
        and role in _MANAGE_ROLES
        and branch_id != group.branch_id
    ):
        group.branch_id = await resolve_branch_id(
            session, organization_id, branch_id
        )
    if schedules is not None:
        # Phase 18: replacing the weekly schedule is part of the same
        # update — the teacher edits the group's days/times in place.
        await _replace_group_schedules(
            session,
            organization_id,
            group.id,
            _validate_schedules(schedules),
        )
    if price_piasters is not None and role != "ORGANIZATION_OWNER":
        raise ApiError(
            403,
            "forbidden",
            "Only the organization owner can set group prices.",
        )
    if price_piasters is not None:
        # Phase 20A: 0 clears the override (back to the org grade
        # price); any other value must be a positive price.
        if price_piasters == 0:
            group.price_piasters = None
        else:
            group.price_piasters = _validate_group_price(price_piasters)
    if capacity is not None:
        # Phase 20A: 0 clears the capacity (unlimited). A capacity
        # below the current enrollment is a 409 — shrinking under
        # the students already in the group would lie about the
        # group being full.
        if capacity == 0:
            group.capacity = None
        else:
            new_capacity = _validate_group_capacity(capacity)
            counts = await _group_student_counts(
                session, organization_id, [group.id]
            )
            if counts.get(group.id, 0) > new_capacity:
                raise ApiError(
                    409,
                    "conflict",
                    "capacity is below the students already enrolled.",
                )
            group.capacity = new_capacity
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
    schedule_map = await _group_schedules_map(
        session, organization_id, [group.id]
    )
    effective = await _group_effective_price(
        session, organization_id, group
    )
    return _group_out(
        group, counts.get(group.id, 0), schedule_map.get(group.id, []),
        effective, show_price=not is_supervision(role),
    )


async def delete_group(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID,
    confirm_name: str | None = None,
) -> dict:
    """Retention (owner spec Dec 12): deleting a group deletes it
    WITH ALL its details — hard delete, ORGANIZATION_OWNER only,
    typed exact-name confirmation. Student-owned records (students,
    fees/payments, links, notes) survive; see app/retention.py for
    the precise cascade semantics."""
    from app.retention import delete_group_cascade

    return await delete_group_cascade(
        session,
        user=user,
        organization_id=organization_id,
        group_id=group_id,
        confirm_name=confirm_name,
    )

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
    page: int = 1,
    per_page: int = 20,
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
            GroupEnrollment.ended_at.is_(None),
            Student.deleted_at.is_(None),
            # Phase 20A: archived students are not on the roster.
            Student.archived_at.is_(None),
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
    rows = (
        await session.execute(
            stmt.order_by(GroupEnrollment.enrolled_at)
            .offset((page - 1) * per_page)
            .limit(per_page)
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
    # Phase 14: a suspended/cancelled subscription blocks every write.
    await require_writes_allowed(session, organization_id)
    student = await load_org_row(session, Student, student_id, organization_id)
    _check_not_deleted(student, "Student")
    existing = (
        await session.execute(
            select(GroupEnrollment).where(
                GroupEnrollment.group_id == group_id,
                GroupEnrollment.student_id == student_id,
                GroupEnrollment.ended_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        raise ApiError(
            409, "conflict", "This student is already enrolled in the group."
        )
    # Phase 20A: capacity is a hard block, not a warning — a full
    # group refuses the enrollment (409) so two concurrent adds can
    # never over-enroll it. (The UI shows the full badge and disables
    # the add button; the server is the real guard.)
    if group.capacity is not None:
        counts = await _group_student_counts(
            session, organization_id, [group.id]
        )
        if counts.get(group.id, 0) >= group.capacity:
            raise ApiError(
                409,
                "conflict",
                "This group is full (capacity reached).",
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


# --- Phase 20A: bulk enroll + group summary ------------------------------

async def bulk_add_enrollments(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID,
    student_ids: list[uuid.UUID],
) -> dict:
    """Phase 20A: add many students to a group in one call (same
    scope as a single enrollment change). Returns
    {added: [student_ids], skipped: [{student_id, reason}]} —
    partial success is normal: already-enrolled, archived, deleted
    or cross-org students are skipped with a reason, and when the
    group fills up mid-batch the rest are skipped as 'group_full'
    (capacity is a hard block, never silently exceeded)."""
    group = await load_org_row(session, Group, group_id, organization_id)
    _check_not_deleted(group, "Group")
    await _check_enrollment_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    await require_writes_allowed(session, organization_id)
    if not student_ids:
        raise ApiError(
            422, "validation_error", "student_ids must not be empty."
        )
    if len(student_ids) > 100:
        raise ApiError(
            422,
            "validation_error",
            "At most 100 students per bulk add.",
        )
    if len(set(student_ids)) != len(student_ids):
        raise ApiError(
            422, "validation_error", "student_ids must not repeat."
        )
    counts = await _group_student_counts(
        session, organization_id, [group.id]
    )
    enrolled_now = counts.get(group.id, 0)
    added: list[str] = []
    skipped: list[dict] = []
    # Dec 13 scale fix: 2 queries for the whole batch (was 2 PER
    # student — enrolling 3,000 students was ~6,000 queries).
    student_rows = (
        await session.execute(
            select(
                Student.id,
                Student.organization_id,
                Student.deleted_at,
                Student.archived_at,
            ).where(Student.id.in_(student_ids))
        )
    ).all()
    students_by_id = {row.id: row for row in student_rows}
    already_enrolled = set(
        (
            await session.execute(
                select(GroupEnrollment.student_id).where(
                    GroupEnrollment.group_id == group.id,
                    GroupEnrollment.student_id.in_(student_ids),
                    GroupEnrollment.ended_at.is_(None),
                )
            )
        ).scalars()
    )
    for student_id in student_ids:
        student = students_by_id.get(student_id)
        if student is None or student.organization_id != organization_id:
            skipped.append(
                {"student_id": str(student_id), "reason": "not_found"}
            )
            continue
        if student.deleted_at is not None:
            skipped.append(
                {"student_id": str(student_id), "reason": "deleted"}
            )
            continue
        if student.archived_at is not None:
            skipped.append(
                {"student_id": str(student_id), "reason": "archived"}
            )
            continue
        if student_id in already_enrolled:
            skipped.append(
                {
                    "student_id": str(student_id),
                    "reason": "already_enrolled",
                }
            )
            continue
        if (
            group.capacity is not None
            and enrolled_now + len(added) >= group.capacity
        ):
            skipped.append(
                {"student_id": str(student_id), "reason": "group_full"}
            )
            continue
        session.add(
            GroupEnrollment(
                organization_id=organization_id,
                group_id=group.id,
                student_id=student_id,
            )
        )
        added.append(str(student_id))
    await log_audit(
        session,
        action="enrollment.bulk_added",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="group",
        target_id=group.id,
        details={"student_ids": added},
    )
    await session.commit()
    return {"added": added, "skipped": skipped}


async def group_summary(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID,
) -> dict:
    """Phase 20A: the group on one click — attendance rate, average
    grade, and money for THIS group only (its currently enrolled
    students), plus who paid and who did not. Scope follows
    _group_access; the money section is OWNER/ADMIN only (Phase 13:
    teachers see no financial data), so a teacher gets the same
    summary with money=null. Per-student money attributes a
    student's fees to the group they are currently enrolled in (the
    same documented rule as the teacher hub's per-group rollup)."""
    group = await load_org_row(session, Group, group_id, organization_id)
    _check_not_deleted(group, "Group")
    await _group_access(
        session, user=user, organization_id=organization_id, group=group
    )
    role = await _resolve_role(session, user, organization_id)
    enrolled = await _enrolled_student_ids(
        session, organization_id, group.id
    )
    counts = await _group_student_counts(session, organization_id, [group.id])
    schedules = await _group_schedules_map(
        session, organization_id, [group.id]
    )
    effective = await _group_effective_price(
        session, organization_id, group
    )
    attendance_rate: float | None = None
    attendance_total = 0
    present = 0
    absent = 0
    late = 0
    average_percentage: float | None = None
    exams_taken = 0
    if enrolled:
        att_rows = await _all_group_summary_rows(
            session, user=user, organization_id=organization_id,
            group_id=group.id, which="attendance",
        )
        # attendance_summary is per student; the group rate is the
        # mean of the per-student rates, weighted by sessions.
        total_sessions = sum(r["total"] for r in att_rows)
        total_present = sum(r["present"] for r in att_rows)
        total_late = sum(r["late"] for r in att_rows)
        total_absent = sum(r["absent"] for r in att_rows)
        if total_sessions > 0:
            attendance_rate = round(
                100 * (total_present + total_late) / total_sessions, 1
            )
        attendance_total = total_sessions
        present = total_present
        absent = total_absent
        late = total_late
        grade_rows = await _all_group_summary_rows(
            session, user=user, organization_id=organization_id,
            group_id=group.id, which="grades",
        )
        obtained = sum(
            float(r["total_obtained"]) for r in grade_rows
        )
        marks = sum(float(r["total_marks"]) for r in grade_rows)
        exams_taken = sum(r["exams_taken"] for r in grade_rows)
        if marks > 0:
            average_percentage = round(100 * obtained / marks, 1)
    money = None
    if role in _MANAGE_ROLES or role in ("TEACHER", "ASSISTANT"):
        totals = await _student_finance_totals(
            session, organization_id=organization_id,
            student_ids=set(enrolled),
        )
        per_student: list[dict] = []
        if enrolled:
            fee_totals = await _student_fee_totals(
                session, organization_id, sorted(enrolled)
            )
            names = await _student_names(
                session, organization_id, set(enrolled)
            )
            for sid in sorted(enrolled):
                ft = fee_totals.get(
                    sid,
                    {
                        "total_fees": 0,
                        "total_paid": 0,
                        "waived": 0,
                        "remaining": 0,
                        "status": "none",
                    },
                )
                per_student.append(
                    {
                        "student_id": sid,
                        "full_name": names.get(sid),
                        "total_fees": ft["total_fees"],
                        "paid": ft["total_paid"],
                        # Phase 21B: waivers travel with the row so
                        # the who-paid list can show a waived student
                        # as waived, not as "paid", and a student with
                        # no fees at all as "no fee recorded".
                        "waived": ft["waived"],
                        "remaining": ft["remaining"],
                        "status": ft["status"],
                    }
                )
        money = {
            "expected_piasters": totals["total_fees"],
            "collected_piasters": totals["total_paid"],
            "remaining_piasters": totals["total_outstanding"],
            "paid_students": sum(
                1 for p in per_student
                if p["total_fees"] > 0 and p["remaining"] <= 0
            ),
            "unpaid_students": sum(
                1 for p in per_student
                if p["status"] in ("partial", "unpaid")
            ),
            "students": per_student,
        }
        if role != "ORGANIZATION_OWNER":
            # Dec 12 payment privacy: supervision keeps the counts
            # and per-student status; every amount becomes None.
            money = redact_money(money)
    return {
        "group": _group_out(
            group, counts.get(group.id, 0), schedules.get(group.id, []),
            effective, show_price=not is_supervision(role),
        ),
        "student_count": counts.get(group.id, 0),
        "attendance_rate_pct": attendance_rate,
        "attendance_total": attendance_total,
        "present": present,
        "absent": absent,
        "late": late,
        "average_percentage": average_percentage,
        "exams_taken": exams_taken,
        "money": money,
    }


async def transfer_student(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID,
    to_group_id: uuid.UUID,
    from_group_id: uuid.UUID | None = None,
) -> dict:
    """Move a student from one group to another in ONE action (Phase 19,
    POST_PUSH_PLAN.md §7). The student code is tied to the STUDENT, not
    the group — the code, the QR card and the file stay exactly the
    same, and all history (attendance, grades, fees/balance) moves with
    them because it is recorded per student, not per enrollment. The
    old enrollment is ENDED (ended_at = now), never deleted: old
    attendance stays recorded under the old group, and from the
    transfer date the student counts in the new group only.

    ``from_group_id`` may be omitted when the student has exactly one
    active enrollment; when they have several, it is required (422).
    Scope: the caller must manage enrollments of the SOURCE group
    (OWNER/ADMIN, the source group's own teacher, or an assistant) —
    a teacher may move their own students out, but may not pull
    students from another teacher's group."""
    student = await load_org_row(session, Student, student_id, organization_id)
    _check_not_deleted(student, "Student")
    target = await load_org_row(session, Group, to_group_id, organization_id)
    _check_not_deleted(target, "Group")
    # Lock the student's active enrollments before changing them.
    active = (
        await session.execute(
            select(GroupEnrollment)
            .where(
                GroupEnrollment.organization_id == organization_id,
                GroupEnrollment.student_id == student.id,
                GroupEnrollment.ended_at.is_(None),
            )
            .with_for_update()
        )
    ).scalars().all()
    source = None
    if from_group_id is not None:
        source_group = await load_org_row(
            session, Group, from_group_id, organization_id
        )
        _check_not_deleted(source_group, "Group")
        for row in active:
            if row.group_id == from_group_id:
                source = row
                break
        if source is None:
            raise ApiError(
                404,
                "not_found",
                "The student has no active enrollment in that group.",
            )
    else:
        if not active:
            raise ApiError(
                422,
                "validation_error",
                "The student is not enrolled in any group.",
            )
        if len(active) > 1:
            raise ApiError(
                422,
                "validation_error",
                "The student is in more than one group. "
                "Specify from_group_id.",
            )
        source = active[0]
        source_group = await load_org_row(
            session, Group, source.group_id, organization_id
        )
    await _check_enrollment_scope(
        session, user=user, organization_id=organization_id, group=source_group
    )
    # Phase 14: a suspended/cancelled subscription blocks every write.
    await require_writes_allowed(session, organization_id)
    if target.id == source.group_id:
        raise ApiError(
            422,
            "validation_error",
            "The student is already in this group.",
        )
    already_there = (
        await session.execute(
            select(GroupEnrollment).where(
                GroupEnrollment.organization_id == organization_id,
                GroupEnrollment.group_id == target.id,
                GroupEnrollment.student_id == student.id,
                GroupEnrollment.ended_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if already_there is not None:
        raise ApiError(
            409,
            "conflict",
            "The student is already enrolled in the target group.",
        )
    now = datetime.now(UTC)
    source.ended_at = now
    new_enrollment = GroupEnrollment(
        organization_id=organization_id,
        group_id=target.id,
        student_id=student.id,
    )
    session.add(new_enrollment)
    await session.flush()
    await log_audit(
        session,
        action="student.transferred",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="student",
        target_id=student.id,
        details={
            "from_group_id": str(source.group_id),
            "to_group_id": str(target.id),
        },
    )
    await session.commit()
    await session.refresh(source)
    await session.refresh(new_enrollment)
    return {
        "student_id": student.id,
        "full_name": student.full_name,
        "code": student.code,
        "from_group_id": source.group_id,
        "to_group_id": target.id,
        "ended_at": source.ended_at,
        "enrolled_at": new_enrollment.enrolled_at,
    }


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
    # Phase 17 Step 2: the import file has no branch column — every
    # imported student lands on the org's default branch.
    default_branch_id = await resolve_branch_id(
        session, organization_id, None
    )
    # Step 5: imported students get auto codes too (QR-ready).
    auto_codes = await generate_student_codes(
        session, organization_id, len(cleaned)
    )
    created: list[Student] = []
    for item, auto_code in zip(cleaned, auto_codes, strict=True):
        student = Student(
            organization_id=organization_id,
            branch_id=default_branch_id,
            full_name=item["full_name"],
            grade_level=item["grade_level"],
            phone=item["phone"],
            parent_phone=item["parent_phone"],
            notes=item["notes"],
            code=auto_code,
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
    """CSV export of the caller's visible students. OWNER/ADMIN
    (org scope), TEACHER (own groups), ASSISTANT (assigned groups
    + assigned job only, P0 Dec 14 2026 — never an org-wide dump);
    PARENT sees only their children. A SUPER_ADMIN support grant
    may not export at all."""
    if user.is_super_admin and await find_org_member(
        session, user.id, organization_id
    ) is None:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to export students.",
        )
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
        # Phase 18: same name-or-code search as the list endpoint.
        # Phase 22C: same Arabic-variant normalization as the list.
        needle = f"%{_escape_like(normalize_arabic_search(q.strip()))}%"
        stmt = stmt.where(
            or_(
                _arabic_search_column(Student.full_name).ilike(
                    needle, escape="\\"
                ),
                _arabic_search_column(Student.code).ilike(
                    needle, escape="\\"
                ),
            )
        )
    if group_id is not None:
        await load_org_row(session, Group, group_id, organization_id)
        stmt = stmt.join(
            GroupEnrollment,
            GroupEnrollment.student_id == Student.id,
        ).where(
            GroupEnrollment.group_id == group_id,
            GroupEnrollment.ended_at.is_(None),
        )
    if role == "TEACHER":
        allowed = await _teacher_student_ids(session, organization_id, user.id)
        if not allowed:
            return "full_name,phone,parent_phone,grade_level,notes\r\n"
        stmt = stmt.where(Student.id.in_(allowed))
    elif role == "ASSISTANT":
        # P0: assigned function AND assigned groups only. Assigned
        # groups = groups this assistant teaches or holds an active
        # substitute delegation for (_teacher_group_ids); there is
        # no other assistant<->group assignment in the schema, so
        # anything else fails closed instead of dumping the org.
        job = await _assistant_job(session, organization_id, user.id)
        assigned_groups = await _teacher_group_ids(
            session, organization_id, user.id
        )
        if job is None or not assigned_groups:
            raise ApiError(
                403,
                "forbidden",
                "You do not have permission to export students.",
            )
        if group_id is not None and group_id not in assigned_groups:
            raise ApiError(
                403,
                "forbidden",
                "You do not have permission to export students.",
            )
        allowed = await _teacher_student_ids(session, organization_id, user.id)
        stmt = stmt.where(Student.id.in_(allowed))
    elif role == "PARENT":
        allowed = await _parent_student_ids(session, organization_id, user.id)
        if not allowed:
            return "full_name,phone,parent_phone,grade_level,notes\r\n"
        stmt = stmt.where(Student.id.in_(allowed))
    # Dec 13 scale fix: column-only + streamed (yield_per) instead of
    # loading every Student ORM row into the identity map.
    stmt = stmt.with_only_columns(
        Student.full_name, Student.phone, Student.parent_phone,
        Student.grade_level, Student.notes,
    ).order_by(Student.created_at.desc(), Student.id.desc())
    rows = []
    result = await session.stream(stmt.execution_options(yield_per=500))
    async for row in result:
        rows.append(row)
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
                # Staff-internal note: a PARENT export of their
                # own children must not carry it.
                _sanitize_csv_cell(
                    (s.notes or "") if role != "PARENT" else ""
                ),
            ]
        )
    return buf.getvalue()


async def assert_group_report_export_scope(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID,
) -> None:
    """Export gate for the group report (P0, Dec 14 2026), stricter
    than the group READ gate (`_group_access`): exporting is bulk
    extraction, so a SUPER_ADMIN support grant may not export, a
    STUDENT/PARENT may not export, and an ASSISTANT may export only
    an assigned group (taught / active delegation) whose report is
    inside their assigned function (attendance/grades/all — the
    report carries attendance + grades, so a fees-only assistant is
    refused). OWNER/ADMIN and the group's TEACHER pass here; the
    caller still runs `_group_access` for the teacher-own check.
    Called when queueing AND again in the worker, so a delegation
    or grant expiring between queue and run fails closed."""
    if user.is_super_admin and await find_org_member(
        session, user.id, organization_id
    ) is None:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to export this report.",
        )
    role = await _resolve_role(session, user, organization_id)
    if role in _MANAGE_ROLES or role == "TEACHER":
        return
    if role == "ASSISTANT":
        job = await _assistant_job(session, organization_id, user.id)
        assigned = await _teacher_group_ids(session, organization_id, user.id)
        if job in ("attendance", "grades", "all") and group_id in assigned:
            return
    raise ApiError(
        403,
        "forbidden",
        "You do not have permission to export this report.",
    )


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
    own teacher, or an assistant whose ONE job is attendance (or all)
    — Phase 18: an assistant with a grades/fees job sees only that
    one thing and may not record attendance. Assistants created
    before Phase 18 (NULL job) keep the old attendance behavior."""
    role = await _resolve_role(session, user, organization_id)
    if role in _MANAGE_ROLES:
        return
    if role == "TEACHER":
        if group.teacher_user_id == user.id:
            return
        if group.id in await _teacher_group_ids(session, organization_id, user.id):
            return  # Phase 23A active substitute delegation
    elif role == "ASSISTANT":
        job = await _assistant_job(session, organization_id, user.id)
        if job is None or job in ("attendance", "all"):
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
    """Non-deleted, non-archived students enrolled in one group."""
    rows = (
        await session.execute(
            select(GroupEnrollment.student_id)
            .join(Student, Student.id == GroupEnrollment.student_id)
            .where(
                GroupEnrollment.organization_id == organization_id,
                GroupEnrollment.group_id == group_id,
                GroupEnrollment.ended_at.is_(None),
                Student.deleted_at.is_(None),
                # Phase 20A: archived students are not in the group.
                Student.archived_at.is_(None),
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
        # Batch recipients (2 queries total, not 2 per absent student).
        await _notify_students_and_parents_batch(
            session,
            organization_id=organization_id,
            type="absence",
            entity_type="group",
            items=[
                (
                    sid,
                    f"غياب — {session_date.isoformat()}",
                    f"تم تسجيل غياب {absent_names.get(sid, 'الطالب')} "
                    f"في مجموعة {group.name} بتاريخ "
                    f"{session_date.isoformat()}.",
                    group.id,
                )
                for sid in newly_absent
            ],
        )
    out_ids = [row.id for row in out_records]
    await session.commit()
    # Reload in ONE query (was session.refresh per row: 50 queries
    # per group, 3,000 on a full-centre day). Re-marked rows have
    # expired updated_at, so the reload is not optional.
    fresh = (
        await session.execute(
            select(AttendanceRecord).where(
                AttendanceRecord.id.in_(out_ids),
                AttendanceRecord.organization_id == organization_id,
            )
        )
    ).scalars().all()
    by_id = {row.id: row for row in fresh}
    out_records = [by_id[row_id] for row_id in out_ids]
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


# --- QR attendance (Phase 19) ----------------------------------------------

# The QR payload printed on a student's card. It carries the org id so
# a card from another organization can never resolve here (a foreign
# org is a 404, never a leak), and the teacher-assigned student code.
QR_PAYLOAD_PREFIX = "BE-BRAND:ATTEND:"


def _qr_payload(organization_id: uuid.UUID, code: str) -> str:
    return f"{QR_PAYLOAD_PREFIX}{organization_id}:{code}"


def _parse_qr_payload(
    payload: str, organization_id: uuid.UUID
) -> str:
    """Extract the student code from a scanned QR payload. Accepts the
    full ``BE-BRAND:ATTEND:<org>:<code>`` payload or a bare code
    (typed by hand). A payload naming another organization, or a
    malformed payload, is a 404 — the card is simply not recognized
    here, and nothing about the other org is revealed."""
    raw = (payload or "").strip()
    if raw.startswith(QR_PAYLOAD_PREFIX):
        rest = raw[len(QR_PAYLOAD_PREFIX):]
        org_part, sep, code = rest.partition(":")
        if not sep or not code.strip():
            raise ApiError(404, "not_found", "QR code not recognized.")
        try:
            payload_org = uuid.UUID(org_part)
        except ValueError:
            raise ApiError(404, "not_found", "QR code not recognized.")
        if payload_org != organization_id:
            raise ApiError(404, "not_found", "QR code not recognized.")
        return _validate_student_code(code.strip())
    if not raw:
        raise ApiError(404, "not_found", "QR code not recognized.")
    return _validate_student_code(raw)


def _qr_svg(payload: str) -> str:
    """The QR code as an SVG string (vector — prints crisp on a card).
    segno is pure Python; no new service or native dependency."""
    qr = segno.make(payload, error="m")
    buf = io.BytesIO()
    qr.save(buf, kind="svg", scale=8)
    return buf.getvalue().decode("utf-8")


async def get_student_qr(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID,
) -> dict:
    """The QR card data for one student: payload + printable SVG.
    Same read scope as the student record itself — a student sees
    their own card, a parent sees a linked child's, a teacher their
    own students'."""
    student = await load_org_row(session, Student, student_id, organization_id)
    _check_not_deleted(student, "Student")
    await _student_access(
        session, user=user, organization_id=organization_id, student=student
    )
    if not student.code:
        # Step 5 backfill: a pre-existing codeless student gets an
        # auto code on first QR request instead of a dead-end 422.
        # This is a system repair, not a user write, so it is not
        # gated on subscription write status.
        await ensure_student_code(session, student)
        await session.commit()
        await session.refresh(student)
    payload = _qr_payload(organization_id, student.code)
    return {
        "student_id": student.id,
        "full_name": student.full_name,
        "code": student.code,
        "payload": payload,
        "qr_svg": _qr_svg(payload),
    }


async def scan_attendance(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID,
    qr_payload: str,
    session_date: date | None = None,
) -> dict:
    """Record attendance from one QR scan: the teacher/assistant points
    the phone camera at a student's card and the student is marked
    present instantly. Same write scope as recording attendance
    (OWNER/ADMIN, the group's own teacher, or an attendance-job
    assistant). The scan is idempotent per session: scanning a card
    that is already marked present returns the existing row with
    ``already_recorded`` true instead of duplicating it; scanning a
    card marked absent/late corrects it to present."""
    group = await load_org_row(session, Group, group_id, organization_id)
    _check_not_deleted(group, "Group")
    await _check_record_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    await require_writes_allowed(session, organization_id)
    day = _validate_session_date(session_date or date.today())
    code = _parse_qr_payload(qr_payload, organization_id)
    student_row = (
        await session.execute(
            select(Student).where(
                Student.organization_id == organization_id,
                Student.code == code,
                Student.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if student_row is None:
        raise ApiError(404, "not_found", "QR code not recognized.")
    enrolled = await _enrolled_student_ids(
        session, organization_id, group.id
    )
    if student_row.id not in enrolled:
        raise ApiError(
            422,
            "validation_error",
            "This student is not enrolled in this group.",
        )
    existing = (
        await session.execute(
            select(AttendanceRecord).where(
                AttendanceRecord.organization_id == organization_id,
                AttendanceRecord.group_id == group.id,
                AttendanceRecord.student_id == student_row.id,
                AttendanceRecord.session_date == day,
            )
        )
    ).scalar_one_or_none()
    already_recorded = existing is not None and existing.status == "present"
    rows = await record_attendance(
        session,
        user=user,
        organization_id=organization_id,
        group_id=group.id,
        session_date=day,
        records=[{"student_id": student_row.id, "status": "present"}],
    )
    return {
        "record": rows[0],
        "student_id": student_row.id,
        "full_name": student_row.full_name,
        "code": student_row.code,
        "already_recorded": already_recorded,
    }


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

# Sentinel for "field absent from a PATCH payload" (distinct from an
# explicit null, which clears the field). Used by update_homework.
_UNSET: object = object()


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
                GroupEnrollment.ended_at.is_(None),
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
    teacher. Phase 18: an assistant whose ONE job is grades (or all)
    may enter grades org-wide (no assistant↔group link exists). An
    organization-wide exam (group None) belongs to no teacher, so
    only OWNER/ADMIN — or a grades-job assistant — may create or
    grade it."""
    role = await _resolve_role(session, user, organization_id)
    if role in _MANAGE_ROLES:
        return
    if role == "TEACHER" and group is not None:
        if group.teacher_user_id == user.id:
            return
    if role == "ASSISTANT":
        job = await _assistant_job(session, organization_id, user.id)
        if job in ("grades", "all"):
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


EXAM_STATUSES = ("draft", "published", "scheduled")


def _cairo_today() -> date:
    from zoneinfo import ZoneInfo

    return datetime.now(UTC).astimezone(ZoneInfo("Africa/Cairo")).date()


def _exam_available(exam: Exam) -> bool:
    """Available to students/parents right now: published, or
    scheduled whose exam_date has arrived (read-time check, no job).
    Drafts and future-scheduled exams are staff-only."""
    if exam.status == "draft":
        return False
    # Published/scheduled with a future exam_date opens on that date
    # (preserves the pre-Batch-B future-exam security gate).
    return exam.exam_date is None or exam.exam_date <= _cairo_today()


def _exam_effective_status(exam: Exam) -> str:
    if exam.status == "scheduled" and _exam_available(exam):
        return "published"
    if exam.status == "published" and not _exam_available(exam):
        return "scheduled"
    return exam.status


def _validate_exam_status(status: str | None, exam_date: date | None) -> str:
    value = (status or "published").strip().lower()
    if value not in EXAM_STATUSES:
        raise ApiError(
            422, "validation_error",
            "status must be one of: draft, published, scheduled.",
        )
    if value == "scheduled":
        if exam_date is None:
            raise ApiError(
                422, "validation_error",
                "A scheduled exam needs an exam_date.",
            )
        if exam_date <= _cairo_today():
            raise ApiError(
                422, "validation_error",
                "A scheduled exam_date must be in the future; "
                "publish it instead.",
            )
    return value


async def _notify_exam_announced(
    session, *, organization_id, exam, group, scheduled: bool
) -> None:
    """Announce a published/scheduled exam to its students+parents.
    Drafts never call this."""
    if group is not None:
        student_ids = await _enrolled_student_ids(
            session, organization_id, group.id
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
        student_ids = set(rows)
    when = (
        f" بتاريخ {exam.exam_date.isoformat()}"
        if scheduled and exam.exam_date else ""
    )
    for sid in student_ids:
        await _notify_student_and_parents(
            session,
            organization_id=organization_id,
            student_id=sid,
            type="exam_created",
            title=f"امتحان جديد — {exam.title}",
            body=(
                f"تم تحديد امتحان {exam.title}{when} "
                f"(الدرجة الكلية {exam.total_marks})"
                + (f" لمجموعة {group.name}." if group is not None
                   else " لكل طلاب المنظمة.")
            ),
            entity_type="exam",
            entity_id=exam.id,
        )


def _exam_out(
    exam: Exam,
    group_name: str | None = None,
    question_count: int = 0,
) -> dict:
    return {
        "id": exam.id,
        "organization_id": exam.organization_id,
        "group_id": exam.group_id,
        "group_name": group_name,
        "title": exam.title,
        "total_marks": exam.total_marks,
        "exam_date": exam.exam_date,
        # Phase 19: two modes alongside manual grade entry.
        "mode": exam.mode,
        "forms_url": exam.forms_url,
        # Phase 21C: 'exam' (regular) or 'revision' (revision quiz).
        "kind": exam.kind,
        "status": _exam_effective_status(exam),
        "available": _exam_available(exam),
        "time_limit_minutes": exam.time_limit_minutes,
        "question_count": question_count,
        "created_at": exam.created_at,
        "updated_at": exam.updated_at,
    }


async def _exam_question_counts(
    session: AsyncSession,
    organization_id: uuid.UUID,
    exam_ids: list[uuid.UUID],
) -> dict[uuid.UUID, int]:
    """Question counts for a page of exams — one query."""
    if not exam_ids:
        return {}
    rows = (
        await session.execute(
            select(ExamQuestion.exam_id, func.count())
            .where(
                ExamQuestion.organization_id == organization_id,
                ExamQuestion.exam_id.in_(exam_ids),
            )
            .group_by(ExamQuestion.exam_id)
        )
    ).all()
    return {exam_id: count for exam_id, count in rows}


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


# --- exams two modes (Phase 19) --------------------------------------------

EXAM_MODES = ("manual", "forms", "mcq")

# Phase 21C (student ideas — revision quizzes): 'exam' is a regular
# exam; 'revision' is a revision quiz. Same table, same flows.
EXAM_KINDS = ("exam", "revision")


def _validate_exam_kind(kind: str | None) -> str:
    value = (kind or "exam").strip().lower()
    if value not in EXAM_KINDS:
        raise ApiError(
            422,
            "validation_error",
            "kind must be one of: exam, revision.",
        )
    return value

_FORMS_HOSTS = ("docs.google.com", "forms.gle", "forms.google.com")


def _validate_exam_mode(mode: str | None) -> str:
    value = (mode or "manual").strip().lower()
    if value not in EXAM_MODES:
        raise ApiError(
            422,
            "validation_error",
            "mode must be one of: manual, forms, mcq.",
        )
    return value


def _validate_forms_url(url: str) -> str:
    """A Google Forms link: docs.google.com/forms/…, forms.gle/… or
    forms.google.com/…. Anything else is a 422 — the mode is a Google
    Forms exam, not a generic link."""
    value = (url or "").strip()
    if not value:
        raise ApiError(
            422,
            "validation_error",
            "forms_url is required for a Google Forms exam.",
        )
    try:
        parsed = urlparse(value)
    except ValueError:
        raise ApiError(
            422, "validation_error", "forms_url must be a valid URL."
        )
    host = (parsed.netloc or "").lower().split(":")[0]
    if parsed.scheme not in ("http", "https") or host not in _FORMS_HOSTS:
        raise ApiError(
            422,
            "validation_error",
            "forms_url must be a Google Forms link "
            "(docs.google.com/forms, forms.gle or forms.google.com).",
        )
    if host == "docs.google.com" and not parsed.path.startswith("/forms/"):
        raise ApiError(
            422,
            "validation_error",
            "forms_url must be a Google Forms link "
            "(docs.google.com/forms, forms.gle or forms.google.com).",
        )
    return value


def _validate_questions(raw: list | None) -> list[dict]:
    """Validate the built-in MCQ question list: 1-100 questions; each
    has non-empty text, 2-6 distinct non-empty options, and a
    correct_option index inside the options. Returns cleaned rows
    with 0-based positions."""
    if not isinstance(raw, list) or not raw:
        raise ApiError(
            422,
            "validation_error",
            "questions are required for a built-in MCQ exam.",
        )
    if len(raw) > 100:
        raise ApiError(
            422,
            "validation_error",
            "An exam has at most 100 questions.",
        )
    cleaned: list[dict] = []
    for position, item in enumerate(raw):
        if not isinstance(item, dict):
            raise ApiError(
                422,
                "validation_error",
                f"Question {position + 1} is invalid.",
            )
        text = str(item.get("question_text") or "").strip()
        if not text or len(text) > 1000:
            raise ApiError(
                422,
                "validation_error",
                f"Question {position + 1} needs text (1-1000 chars).",
            )
        options_raw = item.get("options")
        if not isinstance(options_raw, list) or not 2 <= len(options_raw) <= 6:
            raise ApiError(
                422,
                "validation_error",
                f"Question {position + 1} needs 2-6 options.",
            )
        options = [str(o or "").strip() for o in options_raw]
        for opt_index, option in enumerate(options):
            if not option or len(option) > 500:
                # Phase 3.5 B3: name the exact empty option — a blank
                # option must never silently shift the correct answer.
                raise ApiError(
                    422,
                    "validation_error",
                    f"السؤال {position + 1}، الخيار {opt_index + 1} فارغ. "
                    "املأ كل خيار أو احذفه قبل الحفظ.",
                )
        if len(set(options)) != len(options):
            raise ApiError(
                422,
                "validation_error",
                f"Question {position + 1} has duplicate options.",
            )
        correct = item.get("correct_option")
        if (
            not isinstance(correct, int)
            or isinstance(correct, bool)
            or not 0 <= correct < len(options)
        ):
            raise ApiError(
                422,
                "validation_error",
                f"Question {position + 1} needs a valid correct_option.",
            )
        cleaned.append(
            {
                "position": position,
                "question_text": text,
                "options": options,
                "correct_option": correct,
            }
        )
    return cleaned


async def create_exam(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID | None,
    title: str,
    total_marks,
    exam_date: date | None,
    mode: str | None = None,
    forms_url: str | None = None,
    questions: list[dict] | None = None,
    kind: str | None = None,
    time_limit_minutes: int | None = None,
    status: str | None = None,
) -> dict:
    """Create an exam (API_SPECIFICATION.md §2 Exams & grades).
    group_id NULL = organization-wide exam. OWNER/ADMIN or the group's
    own teacher; an org-wide exam may only be created by OWNER/ADMIN.

    Phase 19 modes: 'manual' (teacher enters grades, Phase 8
    behavior), 'forms' (Google Forms link — students take it on
    Google Forms; grades are recorded through the existing bulk
    grade entry), 'mcq' (built-in MCQ builder, auto-graded)."""
    title = _validate_name(title, "title")
    total = _validate_total_marks(total_marks)
    mode = _validate_exam_mode(mode)
    # Phase 21C: 'exam' (default) or 'revision' (revision quiz —
    # same builder, same take + auto-grade flow).
    kind = _validate_exam_kind(kind)
    status = _validate_exam_status(status, exam_date)
    if time_limit_minutes is not None and not (1 <= time_limit_minutes <= 600):
        raise ApiError(422, "validation_error",
                       "time_limit_minutes must be between 1 and 600.")
    clean_questions: list[dict] = []
    clean_forms_url: str | None = None
    if mode == "forms":
        clean_forms_url = _validate_forms_url(forms_url or "")
        if questions:
            raise ApiError(
                422,
                "validation_error",
                "A Google Forms exam takes no questions.",
            )
    elif mode == "mcq":
        if forms_url:
            raise ApiError(
                422,
                "validation_error",
                "A built-in MCQ exam takes no forms_url.",
            )
        clean_questions = _validate_questions(questions)
    else:
        if forms_url or questions:
            raise ApiError(
                422,
                "validation_error",
                "A manual exam takes no forms_url or questions.",
            )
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
        mode=mode,
        forms_url=clean_forms_url,
        kind=kind,
        time_limit_minutes=time_limit_minutes,
        status=status,
    )
    session.add(exam)
    await session.flush()
    for q in clean_questions:
        session.add(
            ExamQuestion(
                organization_id=organization_id,
                exam_id=exam.id,
                position=q["position"],
                question_text=q["question_text"],
                options=q["options"],
                correct_option=q["correct_option"],
            )
        )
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
            "mode": mode,
            "kind": kind,
            "status": status,
        },
    )
    # Phase 13 + Batch B: drafts notify nobody; published/scheduled
    # announce to the group's students (or org-wide).
    if status in ("published", "scheduled"):
        await _notify_exam_announced(
            session, organization_id=organization_id, exam=exam,
            group=group, scheduled=status == "scheduled",
        )
    await session.commit()
    await session.refresh(exam)
    group_names = await _exam_names(session, organization_id, [exam])
    counts = await _exam_question_counts(session, organization_id, [exam.id])
    return _exam_out(
        exam, group_names.get(exam.group_id), counts.get(exam.id, 0)
    )


async def set_exam_status(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    exam_id: uuid.UUID,
    status: str | None,
    exam_date: date | None = None,
) -> dict:
    """Lifecycle transition (Batch B): draft <-> published/scheduled.
    Once any attempt/answer/result exists the exam can no longer go
    back to draft or scheduled — hiding an exam students already sat
    would corrupt their results; it stays published. Entering
    published/scheduled announces to students+parents; entering
    draft announces nothing."""
    exam, group = await _load_mcq_exam(
        session, organization_id=organization_id, exam_id=exam_id
    )
    await _exam_write_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    await require_writes_allowed(session, organization_id)
    new_date = exam_date if exam_date is not None else exam.exam_date
    new_status = _validate_exam_status(status, new_date)
    if new_status in ("draft", "scheduled"):
        activity = 0
        for model in (ExamAttempt, ExamAnswer, ExamResult):
            activity += (
                await session.execute(
                    select(func.count()).select_from(model).where(
                        model.organization_id == organization_id,
                        model.exam_id == exam.id,
                    )
                )
            ).scalar_one()
        if activity > 0:
            raise ApiError(
                422, "validation_error",
                "This exam already has attempts or results and "
                "cannot return to draft or scheduled.",
            )
    changed = new_status != exam.status or new_date != exam.exam_date
    exam.status = new_status
    exam.exam_date = new_date
    await session.flush()
    await log_audit(
        session, action="exams.status_changed", actor_user_id=user.id,
        organization_id=organization_id, target_type="exam",
        target_id=exam.id,
        details={"status": new_status,
                 "exam_date": new_date.isoformat() if new_date else None},
    )
    if changed and new_status in ("published", "scheduled"):
        await _notify_exam_announced(
            session, organization_id=organization_id, exam=exam,
            group=group, scheduled=new_status == "scheduled",
        )
    await session.commit()
    await session.refresh(exam)
    group_names = await _exam_names(session, organization_id, [exam])
    counts = await _exam_question_counts(session, organization_id, [exam.id])
    return _exam_out(
        exam, group_names.get(exam.group_id), counts.get(exam.id, 0)
    )


async def update_exam(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    exam_id: uuid.UUID,
    fields: dict,
) -> dict:
    """Phase 3.5 Batch C: edit an exam's own fields (title, total
    marks, group, date, mode/forms link, time limit). Same write
    scope as creating it. Title/date/time-limit/forms-link may be
    fixed any time (a typo must not need delete+recreate); total
    marks, group and mode lock once any attempt/answer/result
    exists — changing them would corrupt recorded results (422).
    Questions keep their own Batch B lock (PUT .../questions)."""
    exam, group = await _load_mcq_exam(
        session, organization_id=organization_id, exam_id=exam_id
    )
    await _exam_write_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    await require_writes_allowed(session, organization_id)
    new_group = group
    if "group_id" in fields and fields["group_id"] != exam.group_id:
        if fields["group_id"] is None:
            new_group = None
        else:
            new_group = await load_org_row(
                session, Group, fields["group_id"], organization_id
            )
            _check_not_deleted(new_group, "Group")
        # Moving an exam into another teacher's group needs write
        # scope there too (a teacher cannot dump exams elsewhere).
        await _exam_write_scope(
            session, user=user, organization_id=organization_id,
            group=new_group,
        )
    locked = []
    if "total_marks" in fields and fields["total_marks"] is not None \
            and Decimal(str(fields["total_marks"])) != exam.total_marks:
        locked.append("total_marks")
    if "group_id" in fields and fields["group_id"] != exam.group_id:
        locked.append("group_id")
    if "mode" in fields and fields["mode"] and fields["mode"] != exam.mode:
        locked.append("mode")
    if locked:
        activity = 0
        for model in (ExamAttempt, ExamAnswer, ExamResult):
            activity += (
                await session.execute(
                    select(func.count()).select_from(model).where(
                        model.organization_id == organization_id,
                        model.exam_id == exam.id,
                    )
                )
            ).scalar_one()
        if activity > 0:
            raise ApiError(
                422, "validation_error",
                "لا يمكن تعديل الدرجة الكلية أو المجموعة أو نوع "
                "الامتحان بعد بدء محاولات الطلاب أو تسجيل نتائج. "
                "يمكن تعديل العنوان والتاريخ والمدة فقط.",
            )
    if fields.get("title") is not None:
        exam.title = _validate_name(fields["title"], "title")
    if "total_marks" in fields and fields["total_marks"] is not None:
        exam.total_marks = _validate_total_marks(fields["total_marks"])
    if "group_id" in fields:
        exam.group_id = new_group.id if new_group is not None else None
    if "exam_date" in fields:
        # A scheduled exam must keep a future date (Batch B rule).
        if exam.status == "scheduled":
            _validate_exam_status("scheduled", fields["exam_date"])
        exam.exam_date = fields["exam_date"]
    if fields.get("mode"):
        if fields["mode"] not in ("mcq", "forms", "manual"):
            raise ApiError(
                422, "validation_error",
                "mode must be one of: mcq, forms, manual.",
            )
        exam.mode = fields["mode"]
    if "forms_url" in fields:
        exam.forms_url = (fields["forms_url"] or "").strip() or None
    if exam.mode == "forms" and not exam.forms_url:
        raise ApiError(
            422, "validation_error",
            "أدخل رابط Google Forms لامتحان من نوع Forms.",
        )
    if "time_limit_minutes" in fields:
        limit = fields["time_limit_minutes"]
        if limit is not None and not (1 <= int(limit) <= 600):
            raise ApiError(
                422, "validation_error",
                "time_limit_minutes must be between 1 and 600.",
            )
        exam.time_limit_minutes = limit
    await session.flush()
    await log_audit(
        session, action="exams.updated", actor_user_id=user.id,
        organization_id=organization_id, target_type="exam",
        target_id=exam.id,
        details={"fields": sorted(fields.keys()), "title": exam.title},
    )
    await session.commit()
    await session.refresh(exam)
    group_names = await _exam_names(session, organization_id, [exam])
    counts = await _exam_question_counts(session, organization_id, [exam.id])
    return _exam_out(
        exam, group_names.get(exam.group_id), counts.get(exam.id, 0)
    )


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
    if not _exam_available(exam):
        raise ApiError(
            422, "validation_error",
            "Publish the exam before recording results.",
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
    if not _exam_available(exam):
        raise ApiError(
            422, "validation_error",
            "Publish the exam before recording results.",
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
    kind: str | None = None,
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
    if kind is not None:
        # Phase 21C: filter revision quizzes ('revision') vs regular
        # exams ('exam'); an invalid value is a 422, not a silent
        # empty list.
        stmt = stmt.where(Exam.kind == _validate_exam_kind(kind))
    if group_id is not None:
        stmt = stmt.where(Exam.group_id == group_id)
    # Role scope applies IN ADDITION to a pinned group_id, never
    # instead of it: the old elif chain let a STUDENT/PARENT (or
    # teacher) pin any group_id and list that group's exams,
    # because _exam_read_scope's list pattern trusts the query to
    # restrict. Intersection keeps the empty-list contract.
    if role == "TEACHER":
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
    if role in ("STUDENT", "PARENT"):
        # Batch B: drafts and future-scheduled exams are staff-only.
        stmt = stmt.where(
            ((Exam.status == "published")
             & ((Exam.exam_date.is_(None))
                | (Exam.exam_date <= _cairo_today())))
            | ((Exam.status == "scheduled")
               & (Exam.exam_date.is_not(None))
               & (Exam.exam_date <= _cairo_today()))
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
    counts = await _exam_question_counts(
        session, organization_id, [exam.id for exam in exams]
    )
    return [
        _exam_out(
            exam,
            group_names.get(exam.group_id),
            counts.get(exam.id, 0),
        )
        for exam in exams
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
    role = await _resolve_role(session, user, organization_id)
    if role in ("STUDENT", "PARENT") and not _exam_available(exam):
        raise ApiError(403, "forbidden", "This exam is not available yet.")
    group_names = await _exam_names(session, organization_id, [exam])
    counts = await _exam_question_counts(session, organization_id, [exam.id])
    return _exam_out(
        exam, group_names.get(exam.group_id), counts.get(exam.id, 0)
    )


# --- built-in MCQ exams (Phase 19) -----------------------------------------

async def _load_exam_questions(
    session: AsyncSession,
    organization_id: uuid.UUID,
    exam_id: uuid.UUID,
) -> list[ExamQuestion]:
    rows = (
        await session.execute(
            select(ExamQuestion)
            .where(
                ExamQuestion.organization_id == organization_id,
                ExamQuestion.exam_id == exam_id,
            )
            .order_by(ExamQuestion.position)
        )
    ).scalars().all()
    return list(rows)


def _question_out(
    question: ExamQuestion, *, with_answer: bool
) -> dict:
    out: dict = {
        "id": question.id,
        "exam_id": question.exam_id,
        "position": question.position,
        "question_text": question.question_text,
        "options": list(question.options),
    }
    if with_answer:
        out["correct_option"] = question.correct_option
    return out


async def _load_mcq_exam(
    session: AsyncSession,
    *,
    organization_id: uuid.UUID,
    exam_id: uuid.UUID,
) -> tuple[Exam, Group | None]:
    exam = await load_org_row(session, Exam, exam_id, organization_id)
    group = None
    if exam.group_id is not None:
        group = await load_org_row(
            session, Group, exam.group_id, organization_id
        )
        _check_not_deleted(group, "Group")
    return exam, group


async def get_exam_questions(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    exam_id: uuid.UUID,
) -> dict:
    """The teacher's view of a built-in MCQ exam's questions — WITH
    the correct answers, for review. Same write scope as grading
    (OWNER/ADMIN, the group's own teacher, or a grades-job assistant):
    students must never see the answers here."""
    exam, group = await _load_mcq_exam(
        session, organization_id=organization_id, exam_id=exam_id
    )
    if exam.mode != "mcq":
        raise ApiError(
            422,
            "validation_error",
            "Only built-in MCQ exams have questions.",
        )
    await _exam_write_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    questions = await _load_exam_questions(session, organization_id, exam.id)
    return {
        "exam_id": exam.id,
        "title": exam.title,
        "questions": [
            _question_out(q, with_answer=True) for q in questions
        ],
    }


async def replace_exam_questions(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    exam_id: uuid.UUID,
    questions: list[dict] | None,
) -> dict:
    """Replace all questions of a built-in MCQ exam (fix a typo,
    rewrite a question). Locked once any student has submitted an
    answer or any result exists — after that the exam is frozen, so
    a submitted exam can never be quietly rewritten."""
    exam, group = await _load_mcq_exam(
        session, organization_id=organization_id, exam_id=exam_id
    )
    if exam.mode != "mcq":
        raise ApiError(
            422,
            "validation_error",
            "Only built-in MCQ exams have questions.",
        )
    await _exam_write_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    await require_writes_allowed(session, organization_id)
    clean = _validate_questions(questions)
    answers = (
        await session.execute(
            select(func.count())
            .select_from(ExamAnswer)
            .where(
                ExamAnswer.organization_id == organization_id,
                ExamAnswer.exam_id == exam.id,
            )
        )
    ).scalar_one()
    results = (
        await session.execute(
            select(func.count())
            .select_from(ExamResult)
            .where(
                ExamResult.organization_id == organization_id,
                ExamResult.exam_id == exam.id,
            )
        )
    ).scalar_one()
    if answers > 0 or results > 0:
        raise ApiError(
            422,
            "validation_error",
            "Questions are locked once students have submitted "
            "answers or results exist.",
        )
    await session.execute(
        delete(ExamQuestion).where(
            ExamQuestion.organization_id == organization_id,
            ExamQuestion.exam_id == exam.id,
        )
    )
    for q in clean:
        session.add(
            ExamQuestion(
                organization_id=organization_id,
                exam_id=exam.id,
                position=q["position"],
                question_text=q["question_text"],
                options=q["options"],
                correct_option=q["correct_option"],
            )
        )
    await session.flush()
    await log_audit(
        session,
        action="exams.questions_replaced",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="exam",
        target_id=exam.id,
        details={"question_count": len(clean)},
    )
    await session.commit()
    rows = await _load_exam_questions(session, organization_id, exam.id)
    return {
        "exam_id": exam.id,
        "title": exam.title,
        "questions": [_question_out(q, with_answer=True) for q in rows],
    }


async def get_exam_take(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    exam_id: uuid.UUID,
) -> dict:
    """The student's view of a built-in MCQ exam: questions WITHOUT
    the correct answers, plus their own submission state (previous
    answers and marks, if they already submitted). A student sees
    only exams of groups they are enrolled in (or organization-wide
    exams); staff get the same no-answers view as a preview of what
    students see."""
    exam, group = await _load_mcq_exam(
        session, organization_id=organization_id, exam_id=exam_id
    )
    if exam.mode != "mcq":
        raise ApiError(
            422,
            "validation_error",
            "Only built-in MCQ exams can be taken in the app.",
        )
    role = await _resolve_role(session, user, organization_id)
    student_id: uuid.UUID | None = None
    if role == "STUDENT" and not _exam_available(exam):
        # Batch B + security gate C: draft / future-scheduled exam
        # questions must not leak to students (staff preview ok).
        raise ApiError(
            403, "forbidden", "This exam has not started yet."
        )
    if role == "STUDENT":
        linked = await _linked_student_id(session, organization_id, user.id)
        if linked is None:
            raise ApiError(
                403, "forbidden", "You do not have permission to take exams."
            )
        student = await load_org_row(session, Student, linked, organization_id)
        _check_not_deleted(student, "Student")
        if exam.group_id is not None:
            enrolled = await _student_group_ids(
                session, organization_id, linked
            )
            if exam.group_id not in enrolled:
                raise ApiError(
                    403,
                    "forbidden",
                    "You do not have permission to take this exam.",
                )
        student_id = linked
    elif role in _MANAGE_ROLES or role in ("TEACHER", "ASSISTANT"):
        # Staff preview: the same no-answers view students see.
        pass
    else:
        raise ApiError(
            403, "forbidden", "You do not have permission to take exams."
        )
    questions = await _load_exam_questions(session, organization_id, exam.id)
    # Phase 23 merged exam attempt: ONE exam_attempts row carries
    # both 23A exam mode (server deadline_at for timed exams) and
    # 23B cheating-signal timing (started_at stamp). First take-view
    # stamps started_at; a timed exam also gets deadline_at =
    # start + limit. Re-opening never resets either; an attempt row
    # created earlier without a deadline (e.g. submit-first) gains
    # one from its original start, never from a later re-open.
    deadline_at = None
    attempt = None
    if student_id is not None:
        attempt = (
            await session.execute(
                select(ExamAttempt).where(
                    ExamAttempt.organization_id == organization_id,
                    ExamAttempt.exam_id == exam.id,
                    ExamAttempt.student_id == student_id,
                )
            )
        ).scalar_one_or_none()
        _now = datetime.now(UTC)
        if attempt is None:
            attempt = ExamAttempt(
                organization_id=organization_id,
                exam_id=exam.id,
                student_id=student_id,
                started_at=_now,
                deadline_at=(
                    _now + timedelta(minutes=exam.time_limit_minutes)
                    if exam.time_limit_minutes
                    else None
                ),
            )
            session.add(attempt)
            await session.commit()
            await session.refresh(attempt)
        else:
            _changed = False
            if attempt.started_at is None and attempt.submitted_at is None:
                attempt.started_at = _now
                _changed = True
            if (
                exam.time_limit_minutes
                and attempt.deadline_at is None
                and attempt.submitted_at is None
            ):
                _start = attempt.started_at or _now
                if _start.tzinfo is None:
                    _start = _start.replace(tzinfo=UTC)
                attempt.deadline_at = _start + timedelta(
                    minutes=exam.time_limit_minutes
                )
                _changed = True
            if _changed:
                await session.commit()
        deadline_at = attempt.deadline_at
    previous_answers: dict[str, int] = {}
    marks: Decimal | None = None
    percentage: float | None = None
    if student_id is not None:
        answer_rows = (
            await session.execute(
                select(ExamAnswer).where(
                    ExamAnswer.organization_id == organization_id,
                    ExamAnswer.exam_id == exam.id,
                    ExamAnswer.student_id == student_id,
                )
            )
        ).scalars().all()
        previous_answers = {
            str(a.question_id): a.selected_option for a in answer_rows
        }
        result = (
            await session.execute(
                select(ExamResult).where(
                    ExamResult.organization_id == organization_id,
                    ExamResult.exam_id == exam.id,
                    ExamResult.student_id == student_id,
                )
            )
        ).scalar_one_or_none()
        if result is not None:
            marks = result.marks
            percentage = (
                float(round((result.marks / exam.total_marks) * 100, 2))
                if exam.total_marks > 0
                else None
            )
    # Explicit attempt state: an expired or already-submitted timed
    # attempt must never be presented as an active exam. The old
    # response only carried a past deadline_at, so the client showed
    # 0:00, tried an impossible auto-submit, and locked the dialog.
    _submitted_at = attempt.submitted_at if attempt is not None else None
    if _submitted_at is not None and _submitted_at.tzinfo is None:
        _submitted_at = _submitted_at.replace(tzinfo=UTC)
    _deadline = deadline_at
    if _deadline is not None and _deadline.tzinfo is None:
        _deadline = _deadline.replace(tzinfo=UTC)
    if _submitted_at is not None:
        attempt_status = "submitted"
    elif _deadline is not None and datetime.now(UTC) >= _deadline:
        attempt_status = "expired"
    elif attempt is not None:
        attempt_status = "active"
    else:
        attempt_status = "not_started"
    return {
        "exam_id": exam.id,
        "title": exam.title,
        "total_marks": exam.total_marks,
        "group_id": exam.group_id,
        "group_name": group.name if group else None,
        "questions": [
            _question_out(q, with_answer=False) for q in questions
        ],
        "time_limit_minutes": exam.time_limit_minutes,
        "deadline_at": deadline_at,
        "attempt_status": attempt_status,
        "submitted_at": _submitted_at,
        "submitted": bool(previous_answers) or _submitted_at is not None,
        "previous_answers": previous_answers,
        "marks": marks,
        "percentage": percentage,
    }


async def submit_exam(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    exam_id: uuid.UUID,
    answers: list[dict] | None,
    device_fingerprint: str | None = None,
) -> dict:
    """A student submits their answers to a built-in MCQ exam. The
    exam is auto-graded immediately: marks = correct/total *
    exam.total_marks (2 decimals, half-up), stored on the existing
    ``exam_results`` row. Every question must be answered — a missing
    answer is a 422 listing how many are missing. A regular exam
    (kind='exam', timed or untimed) is single graded submit: the
    response carries marks/percentage/correct_count, so allowing
    re-submits turned it into an answer-iteration oracle (flip one
    answer, watch the score). Only a revision quiz
    (kind='revision', practice by design) may be re-submitted and
    recomputed. A new or changed result notifies the student and
    their parents, like manual grade entry (Phase 13)."""
    exam, group = await _load_mcq_exam(
        session, organization_id=organization_id, exam_id=exam_id
    )
    if exam.mode != "mcq":
        raise ApiError(
            422,
            "validation_error",
            "Only built-in MCQ exams can be taken in the app.",
        )
    role = await _resolve_role(session, user, organization_id)
    if role != "STUDENT":
        raise ApiError(
            403,
            "forbidden",
            "Only students submit exam answers.",
        )
    linked = await _linked_student_id(session, organization_id, user.id)
    if linked is None:
        raise ApiError(
            403, "forbidden", "You do not have permission to take exams."
        )
    student = await load_org_row(session, Student, linked, organization_id)
    _check_not_deleted(student, "Student")
    if exam.group_id is not None:
        enrolled = await _student_group_ids(
            session, organization_id, linked
        )
        if exam.group_id not in enrolled:
            raise ApiError(
                403,
                "forbidden",
                "You do not have permission to take this exam.",
            )
    if not _exam_available(exam):
        raise ApiError(
            403, "forbidden", "This exam has not started yet."
        )
    # Phase 14: a suspended/cancelled subscription blocks every write.
    await require_writes_allowed(session, organization_id)
    # Phase 23A exam mode: server deadline is authoritative.
    if exam.time_limit_minutes:
        from datetime import datetime as _dt
        from datetime import timedelta as _td
        attempt = (await session.execute(select(ExamAttempt).where(
            ExamAttempt.organization_id == organization_id,
            ExamAttempt.exam_id == exam.id,
            ExamAttempt.student_id == student.id))).scalar_one_or_none()
        # Security gate C: submit-first never started the clock, so
        # there was no deadline at all; and a timed exam is
        # single-submit (re-submit + correct_count = brute force).
        if attempt is None or attempt.deadline_at is None:
            raise ApiError(422, "exam_not_started",
                           "Open the exam first; the timer starts then.")
        if attempt.submitted_at is not None:
            raise ApiError(422, "exam_already_submitted",
                           "This timed exam was already submitted.")
        if _dt.now(UTC) > attempt.deadline_at + _td(seconds=60):
            raise ApiError(422, "exam_time_expired",
                           "Exam time has ended; submission is closed.")
    elif exam.kind != "revision":
        # Untimed regular exam: same single-submit rule as timed.
        # correct_count/marks in the response made re-submission an
        # oracle for iterating to the answer key, and the stored
        # result could be raised to full marks by trial. A prior
        # graded submission is evidenced by the attempt stamp, any
        # stored answer, or an existing result row (incl. a manual
        # grade — that grade is final against student overwrite).
        # Revision quizzes keep practice re-submits (see docstring).
        prior_attempt = (
            await session.execute(
                select(ExamAttempt.submitted_at).where(
                    ExamAttempt.organization_id == organization_id,
                    ExamAttempt.exam_id == exam.id,
                    ExamAttempt.student_id == student.id,
                    ExamAttempt.submitted_at.is_not(None),
                )
            )
        ).scalar_one_or_none()
        prior_answer = (
            await session.execute(
                select(ExamAnswer.id).where(
                    ExamAnswer.organization_id == organization_id,
                    ExamAnswer.exam_id == exam.id,
                    ExamAnswer.student_id == student.id,
                ).limit(1)
            )
        ).scalar_one_or_none()
        prior_result = (
            await session.execute(
                select(ExamResult.id).where(
                    ExamResult.organization_id == organization_id,
                    ExamResult.exam_id == exam.id,
                    ExamResult.student_id == student.id,
                )
            )
        ).scalar_one_or_none()
        if (
            prior_attempt is not None
            or prior_answer is not None
            or prior_result is not None
        ):
            raise ApiError(422, "exam_already_submitted",
                           "This exam was already submitted.")
    questions = await _load_exam_questions(session, organization_id, exam.id)
    if not questions:
        raise ApiError(
            422,
            "validation_error",
            "This exam has no questions yet.",
        )
    if not isinstance(answers, list) or not answers:
        raise ApiError(
            422,
            "validation_error",
            "answers must contain one answer per question.",
        )
    by_question = {q.id: q for q in questions}
    seen: set[uuid.UUID] = set()
    selected: dict[uuid.UUID, int] = {}
    for item in answers:
        if not isinstance(item, dict):
            raise ApiError(
                422, "validation_error", "Each answer must be an object."
            )
        try:
            question_id = uuid.UUID(str(item.get("question_id") or ""))
        except ValueError:
            raise ApiError(
                422, "validation_error", "Each answer needs a question_id."
            )
        question = by_question.get(question_id)
        if question is None:
            raise ApiError(
                422,
                "validation_error",
                "An answer refers to a question of another exam.",
            )
        if question_id in seen:
            raise ApiError(
                422,
                "validation_error",
                "Duplicate answer for a question.",
            )
        seen.add(question_id)
        choice = item.get("selected_option")
        if choice == -1:
            continue  # Phase 23A auto-submit: unanswered, counts wrong
        if (
            not isinstance(choice, int)
            or isinstance(choice, bool)
            or not 0 <= choice < len(question.options)
        ):
            raise ApiError(
                422,
                "validation_error",
                "Each answer needs a valid selected_option.",
            )
        selected[question_id] = choice
    missing = len(questions) - len(seen)
    if missing > 0:
        raise ApiError(
            422,
            "validation_error",
            f"Answer all questions first ({missing} unanswered).",
        )
    correct = sum(
        1
        for q in questions
        if selected.get(q.id) == q.correct_option
    )
    marks = (
        Decimal(correct) / Decimal(len(questions)) * exam.total_marks
    ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    # Lock the student's existing result row before changing it.
    result = (
        await session.execute(
            select(ExamResult)
            .where(
                ExamResult.organization_id == organization_id,
                ExamResult.exam_id == exam.id,
                ExamResult.student_id == student.id,
            )
            .with_for_update()
        )
    ).scalar_one_or_none()
    changed = result is None or result.marks != marks
    if result is None:
        result = ExamResult(
            organization_id=organization_id,
            exam_id=exam.id,
            student_id=student.id,
            marks=marks,
        )
        session.add(result)
    else:
        result.marks = marks
    await session.execute(
        delete(ExamAnswer).where(
            ExamAnswer.organization_id == organization_id,
            ExamAnswer.exam_id == exam.id,
            ExamAnswer.student_id == student.id,
        )
    )
    for q in questions:
        if q.id not in selected:
            continue  # unanswered (auto-submit)
        session.add(
            ExamAnswer(
                organization_id=organization_id,
                exam_id=exam.id,
                student_id=student.id,
                question_id=q.id,
                selected_option=selected[q.id],
                is_correct=selected[q.id] == q.correct_option,
            )
        )
    if exam.time_limit_minutes:
        from datetime import datetime as _dt
        _attempt = (await session.execute(select(ExamAttempt).where(
            ExamAttempt.organization_id == organization_id,
            ExamAttempt.exam_id == exam.id,
            ExamAttempt.student_id == student.id))).scalar_one_or_none()
        if _attempt is not None:
            _attempt.submitted_at = _dt.now(UTC)
    await session.flush()
    # Phase 23B (§23.7): record submit timing + hashed device.
    # Flags only — marks above are never changed by this.
    _now = datetime.now(UTC)
    _attempt = (
        await session.execute(
            select(ExamAttempt).where(
                ExamAttempt.organization_id == organization_id,
                ExamAttempt.exam_id == exam.id,
                ExamAttempt.student_id == student.id,
            )
        )
    ).scalar_one_or_none()
    _device_hash = (
        hashlib.sha256(device_fingerprint.strip().encode()).hexdigest()
        if device_fingerprint and device_fingerprint.strip()
        else None
    )
    if _attempt is None:
        _attempt = ExamAttempt(
            organization_id=organization_id,
            exam_id=exam.id,
            student_id=student.id,
        )
        session.add(_attempt)
    _attempt.submitted_at = _now
    if _attempt.started_at is not None:
        _started = _attempt.started_at
        if _started.tzinfo is None:
            _started = _started.replace(tzinfo=UTC)
        _attempt.duration_seconds = max(
            0, int((_now - _started).total_seconds())
        )
    if _device_hash is not None:
        _attempt.device_hash = _device_hash
    await session.flush()
    await log_audit(
        session,
        action="exam.submitted",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="exam",
        target_id=exam.id,
        details={
            "student_id": str(student.id),
            "correct": correct,
            "total": len(questions),
            "marks": str(marks),
        },
    )
    if changed:
        pct = (
            float(marks) / float(exam.total_marks) * 100
            if exam.total_marks
            else None
        )
        await _notify_student_and_parents(
            session,
            organization_id=organization_id,
            student_id=student.id,
            type="grade_posted",
            title=f"نتيجة جديدة — {exam.title}",
            body=(
                f"درجة {student.full_name} في "
                f"{exam.title}: {marks} من {exam.total_marks}"
                + (f" ({pct:.1f}%)." if pct is not None else ".")
            ),
            entity_type="exam",
            entity_id=exam.id,
        )
    await session.commit()
    await session.refresh(result)
    percentage = (
        float(round((marks / exam.total_marks) * 100, 2))
        if exam.total_marks > 0
        else None
    )
    return {
        "exam_id": exam.id,
        "student_id": student.id,
        "marks": marks,
        "total_marks": exam.total_marks,
        "percentage": percentage,
        "correct_count": correct,
        "total_questions": len(questions),
    }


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
    if role in ("STUDENT", "PARENT") and not _exam_available(exam):
        raise ApiError(403, "forbidden", "This exam is not available yet.")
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
    role = await _resolve_role(session, user, organization_id)
    if role in ("STUDENT", "PARENT"):
        stmt = stmt.where(
            ((Exam.status == "published")
             & ((Exam.exam_date.is_(None))
                | (Exam.exam_date <= _cairo_today())))
            | ((Exam.status == "scheduled")
               & (Exam.exam_date.is_not(None))
               & (Exam.exam_date <= _cairo_today()))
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
    if role in ("STUDENT", "PARENT"):
        results_stmt = results_stmt.where(
            ((Exam.status == "published")
             & ((Exam.exam_date.is_(None))
                | (Exam.exam_date <= _cairo_today())))
            | ((Exam.status == "scheduled")
               & (Exam.exam_date.is_not(None))
               & (Exam.exam_date <= _cairo_today()))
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



# --- homework (Phase 17 Step 7, D-06) ---------------------------------------

_HOMEWORK_STATUSES = {"pending", "submitted", "graded"}
# Gap wave (owner spec Dec 12): exactly two teacher mark states —
# 'pass' (ناجح ويعدي) / 'fail' (فاشل). Derived roster states add
# 'submitted_pending' (sent, not marked) and 'missing' (never sent).
_HOMEWORK_MARKS = {"pass", "fail"}
_HOMEWORK_MARK_LABELS = {"pass": "ناجح ويعدي", "fail": "فاشل"}
# A student may attach at most this many photos/PDFs to one homework
# (each file already capped at 10 MB by settings/storage).
_HW_MAX_FILES_PER_SUBMISSION = 10
_MAX_HOMEWORK_TEXT = 10000
_MAX_HOMEWORK_DESCRIPTION = 5000

# Phase 20C: homework file uploads — photos of handwritten homework
# (JPEG/PNG/WebP) and PDF only, max 10 MB (settings).
_HW_FILE_MIME_TYPES = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "application/pdf": ".pdf",
}
# Security gate C: magic bytes, same pattern as student photo/logo —
# the declared content-type alone let HTML/SVG/exe bytes be stored
# and later served inline to the teacher.
_HW_FILE_MAGIC = {
    "image/jpeg": b"\xff\xd8\xff",
    "image/png": b"\x89PNG\r\n\x1a\n",
    "image/webp": b"RIFF",
    "application/pdf": b"%PDF-",
}
# Watch tracking (Phase 20C): playback above this rate is flagged.
_HIGH_SPEED_RATE = 1.5
# A single reported segment may cover at most 1 hour of play, and a
# single report at most 200 segments — the player heartbeats every
# few seconds, so a larger batch is a broken or abusive client.
_MAX_WATCH_SEGMENTS_PER_REPORT = 200
_MAX_WATCH_SEGMENT_SECONDS = 3600.0




def _validate_homework_due_date(due_date: date | None) -> date | None:
    """A due date, when given, must be today or later — a homework
    that is already overdue at creation is a data-entry mistake, not
    a real assignment. (Exams carry no such rule; homework does,
    because the due date drives the student's submit window.)"""
    if due_date is None:
        return None
    if due_date < date.today():
        raise ApiError(
            422,
            "validation_error",
            "due_date must be today or in the future.",
        )
    return due_date


def _validate_homework_text(value: str, field: str, max_len: int) -> str:
    text = value.strip()
    if not text:
        raise ApiError(
            422, "validation_error", f"{field} must not be empty."
        )
    if len(text) > max_len:
        raise ApiError(
            422,
            "validation_error",
            f"{field} must be at most {max_len} characters.",
        )
    return text


async def _homework_write_scope(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group: Group,
) -> None:
    """Who may create homework (API_SPECIFICATION.md §2 Homework):
    OWNER/ADMIN, the group's own teacher, or an assistant. The spec
    grants assistants creation for their "own groups"; the schema has
    no assistant↔group link (Phase 6 scope clarification), so an
    assistant creates org-wide — the same reading as attendance
    recording. Assistants may NOT update, delete or grade homework
    (see _homework_manage_scope — the exam pattern: assistants record
    but never correct or grade)."""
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
        "You do not have permission to create homework for this group.",
    )


async def _homework_manage_scope(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group: Group,
) -> None:
    """Who may update/delete a homework or grade a submission:
    OWNER/ADMIN or the group's own teacher. Assistants may create
    homework but never change it or grade it (exam pattern)."""
    role = await _resolve_role(session, user, organization_id)
    if role in _MANAGE_ROLES:
        return
    if role == "TEACHER" and group.teacher_user_id == user.id:
        return
    raise ApiError(
        403,
        "forbidden",
        "You do not have permission to manage homework for this group.",
    )


async def _homework_read_scope(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group: Group | None = None,
    student: Student | None = None,
    strict_group: bool = False,
) -> None:
    """Role check for reading homework and submissions. Mirrors
    _exam_read_scope, minus the organization-wide case: a homework
    always belongs to exactly one group (group_id NOT NULL), so there
    is no org-wide homework to fall back to. Branch scoping needs no
    extra logic — a homework belongs to a group, the group carries
    branch_id (Phase 17 Step 2), and the group check below is the
    branch check: a teacher of branch A's group cannot touch branch
    B's homework because they cannot touch branch B's group."""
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
            # No filter pinned: the list query restricts to the
            # teacher's own groups itself.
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
            return
    elif role == "STUDENT":
        linked = await _linked_student_id(session, organization_id, user.id)
        if student is not None:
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
                return
        else:
            return
    raise ApiError(
        403,
        "forbidden",
        "You do not have permission to read homework.",
    )


# Phase 23B (§23.8): model-answer reveal. Staff always see it;
# students/parents only after the deadline. The deadline is
# model_answer_visible_at when set, else the end of due_date in
# Africa/Cairo (the platform's timezone). No due date and no
# visible_at = never revealed to students. Enforced HERE, in the
# serializer every homework read goes through — the answer text is
# simply absent (None) before the deadline, so no client can leak it.
_HOMEWORK_STAFF_ROLES = {"ORGANIZATION_OWNER", "ADMIN", "TEACHER", "ASSISTANT"}


def model_answer_available(homework: Homework, now: datetime | None = None) -> bool:
    """True when the model answer may be shown to students now."""
    if not homework.model_answer:
        return False
    now = now or datetime.now(UTC)
    if homework.model_answer_visible_at is not None:
        visible_at = homework.model_answer_visible_at
        if visible_at.tzinfo is None:
            visible_at = visible_at.replace(tzinfo=UTC)
        return now >= visible_at
    if homework.due_date is None:
        return False
    from zoneinfo import ZoneInfo

    cairo_today = now.astimezone(ZoneInfo("Africa/Cairo")).date()
    return cairo_today > homework.due_date


def _homework_out(
    homework: Homework,
    group_name: str | None = None,
    viewer_role: str | None = None,
    month_state: str = "open",
) -> dict:
    # Retention (Dec 12): the homework's month + honest state
    # (open/closed/archived). Read paths pass the real state from
    # homework_month_closures; write paths just proved it open.
    from app.retention import month_key_of
    available = model_answer_available(homework)
    show_answer = bool(homework.model_answer) and (
        viewer_role in _HOMEWORK_STAFF_ROLES or available
    )
    return {
        "id": homework.id,
        "organization_id": homework.organization_id,
        "group_id": homework.group_id,
        "group_name": group_name,
        "title": homework.title,
        "description": homework.description,
        "due_date": homework.due_date,
        "total_marks": homework.total_marks,
        # Phase 23B (§23.8): text only when staff or past deadline.
        "model_answer": homework.model_answer if show_answer else None,
        "has_model_answer": bool(homework.model_answer),
        "model_answer_available": available,
        "model_answer_visible_at": homework.model_answer_visible_at,
        "created_by": homework.created_by,
        "created_at": homework.created_at,
        "updated_at": homework.updated_at,
        "month": month_key_of(homework),
        "month_state": month_state,
    }


def _homework_state(
    row: HomeworkSubmission | None, has_files: bool = False
) -> str:
    """Derived per-student state for one homework (gap wave):
    pass / fail (teacher mark) / submitted_pending (sent, unmarked)
    / missing (never submitted — automatic, never stored). A row
    created only by a fail mark for a non-submitter reads 'fail';
    a row with neither content nor files and no mark is 'missing'."""
    if row is None:
        return "missing"
    if row.mark in _HOMEWORK_MARKS:
        return row.mark
    if row.content or has_files or row.file_storage_key:
        return "submitted_pending"
    return "missing"


def _submission_file_out(row: HomeworkSubmissionFile) -> dict:
    return {
        "id": row.id,
        "mime_type": row.mime_type,
        "original_name": row.original_name,
        "size_bytes": row.size_bytes,
        "created_at": row.created_at,
    }


async def _submission_files(
    session: AsyncSession,
    organization_id: uuid.UUID,
    submission_ids: list[uuid.UUID],
) -> dict[uuid.UUID, list[HomeworkSubmissionFile]]:
    """Batch-load submission files (oldest first — page order)."""
    if not submission_ids:
        return {}
    rows = (
        await session.execute(
            select(HomeworkSubmissionFile)
            .where(
                HomeworkSubmissionFile.organization_id == organization_id,
                HomeworkSubmissionFile.submission_id.in_(submission_ids),
            )
            .order_by(HomeworkSubmissionFile.created_at.asc())
        )
    ).scalars().all()
    by_submission: dict[uuid.UUID, list[HomeworkSubmissionFile]] = {}
    for row in rows:
        by_submission.setdefault(row.submission_id, []).append(row)
    return by_submission


def _submission_out(
    row: HomeworkSubmission,
    student_name: str | None = None,
    files: list[HomeworkSubmissionFile] | None = None,
) -> dict:
    files = files or []
    return {
        "id": row.id,
        "organization_id": row.organization_id,
        "homework_id": row.homework_id,
        "student_id": row.student_id,
        "student_name": student_name,
        "status": row.status,
        "content": row.content,
        "grade": row.grade,
        "feedback": row.feedback,
        "graded_by": row.graded_by,
        "graded_at": row.graded_at,
        # Gap wave: the two-state teacher mark + derived state.
        "mark": row.mark,
        "marked_by": row.marked_by,
        "marked_at": row.marked_at,
        "state": _homework_state(row, bool(files)),
        # Gap wave: every submitted photo/PDF (storage keys never
        # exposed; the per-file download endpoint serves bytes).
        "files": [_submission_file_out(f) for f in files],
        # Phase 20C legacy single-file fields, kept for old clients:
        # file_available now means "at least one file".
        "file_available": bool(files) or row.file_storage_key is not None,
        "file_mime_type": (
            files[0].mime_type if files else row.file_mime_type
        ),
        "file_original_name": (
            files[0].original_name if files else row.file_original_name
        ),
        "file_size_bytes": (
            files[0].size_bytes if files else row.file_size_bytes
        ),
        "created_at": row.created_at,
        "updated_at": row.updated_at,
    }


async def _homework_month_states(
    session: AsyncSession,
    organization_id: uuid.UUID,
    homeworks: list[Homework],
) -> dict:
    """Batch (month, state) per homework id from the closures table
    (retention Dec 12) — one query for the page."""
    from app.models import HomeworkMonthClosure
    from app.retention import closure_state, month_key_of

    if not homeworks:
        return {}
    closures = (
        await session.execute(
            select(HomeworkMonthClosure).where(
                HomeworkMonthClosure.organization_id == organization_id,
                HomeworkMonthClosure.group_id.in_(
                    {h.group_id for h in homeworks}
                ),
            )
        )
    ).scalars().all()
    by_key = {(c.group_id, c.month_key): c for c in closures}
    return {
        h.id: closure_state(by_key.get((h.group_id, month_key_of(h))))
        for h in homeworks
    }


async def _homework_names(
    session: AsyncSession,
    organization_id: uuid.UUID,
    homeworks: list[Homework],
) -> dict:
    """Batch-load group display names for a page of homework."""
    group_ids = {h.group_id for h in homeworks}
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


async def _homework_group(
    session: AsyncSession, organization_id: uuid.UUID, homework: Homework
) -> Group:
    group = await load_org_row(
        session, Group, homework.group_id, organization_id
    )
    _check_not_deleted(group, "Group")
    return group


def _validate_model_answer(value: str | None) -> str | None:
    """Phase 23B (§23.8): optional model answer, same text cap as a
    submission. Empty string clears it (None)."""
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    if len(cleaned) > _MAX_HOMEWORK_TEXT:
        raise ApiError(
            422,
            "validation_error",
            f"model_answer must be at most {_MAX_HOMEWORK_TEXT} characters.",
        )
    return cleaned


async def create_homework(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID,
    title: str,
    description: str | None,
    due_date: date | None,
    total_marks,
    model_answer: str | None = None,
    model_answer_visible_at: datetime | None = None,
) -> dict:
    """Create a homework for one group (POST /homework,
    API_SPECIFICATION.md §2 Homework). OWNER/ADMIN, the group's own
    teacher, or an assistant. The group's enrolled students (and
    their parents) are notified, as with exam creation."""
    title = _validate_name(title, "title")
    if description is not None:
        description = description.strip() or None
        if description is not None and len(description) > _MAX_HOMEWORK_DESCRIPTION:
            raise ApiError(
                422,
                "validation_error",
                "description must be at most "
                f"{_MAX_HOMEWORK_DESCRIPTION} characters.",
            )
    due = _validate_homework_due_date(due_date)
    total = _validate_total_marks(total_marks)
    # Phase 23B (§23.8)
    clean_model_answer = _validate_model_answer(model_answer)
    group = await load_org_row(session, Group, group_id, organization_id)
    _check_not_deleted(group, "Group")
    await _homework_write_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    await require_writes_allowed(session, organization_id)
    # Retention (Dec 12): no new homework into a closed month.
    from app.retention import (
        current_month_key,
        ensure_homework_month_open,
        month_key_for_date,
    )

    await ensure_homework_month_open(
        session,
        organization_id=organization_id,
        group_id=group.id,
        month_key=(
            month_key_for_date(due) if due is not None
            else current_month_key()
        ),
    )
    homework = Homework(
        organization_id=organization_id,
        group_id=group.id,
        title=title,
        description=description,
        due_date=due,
        total_marks=total,
        model_answer=clean_model_answer,
        model_answer_visible_at=model_answer_visible_at,
        created_by=user.id,
    )
    session.add(homework)
    await session.flush()
    await log_audit(
        session,
        action="homework.created",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="homework",
        target_id=homework.id,
        details={
            "group_id": str(group.id),
            "title": title,
            "total_marks": str(total),
        },
    )
    for sid in await _enrolled_student_ids(
        session, organization_id, group.id
    ):
        await _notify_student_and_parents(
            session,
            organization_id=organization_id,
            student_id=sid,
            type="homework_created",
            title=f"واجب جديد — {title}",
            body=(
                f"تم تحديد واجب {title}"
                f" لمجموعة {group.name}"
                + (f" — التسليم قبل {due}." if due is not None else ".")
            ),
            entity_type="homework",
            entity_id=homework.id,
        )
    await session.commit()
    await session.refresh(homework)
    group_names = await _homework_names(session, organization_id, [homework])
    return _homework_out(
        homework, group_names.get(homework.group_id),
        viewer_role="ORGANIZATION_OWNER",
    )


async def list_homework(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID | None = None,
    page: int = 1,
    per_page: int = 20,
    month: str | None = None,
) -> tuple[list[dict], int]:
    """Owner-scope read (GET /homework). TEACHER sees their own
    groups' homework; ASSISTANT reads org-wide; PARENT sees homework
    of groups containing a linked child; STUDENT sees homework of
    groups they are enrolled in (Phase 12)."""
    role = await _resolve_role(session, user, organization_id)
    group = None
    if group_id is not None:
        group = await load_org_row(session, Group, group_id, organization_id)
        _check_not_deleted(group, "Group")
    await _homework_read_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    stmt = scoped_select(Homework, organization_id)
    if month is not None:
        # Retention (Dec 12): browse one month inside the group.
        from app.retention import month_bounds, validate_month_key

        first, nxt, start_utc, end_utc = month_bounds(
            validate_month_key(month)
        )
        stmt = stmt.where(
            or_(
                (Homework.due_date >= first)
                & (Homework.due_date < nxt),
                Homework.due_date.is_(None)
                & (Homework.created_at >= start_utc)
                & (Homework.created_at < end_utc),
            )
        )
    if group_id is not None:
        stmt = stmt.where(Homework.group_id == group_id)
    # Same pinned-group rule as list_exams: role scope intersects
    # with the pin (a foreign group_id yields an empty list for
    # STUDENT/PARENT/TEACHER, never that group's homework).
    if role == "TEACHER":
        own_groups = await _teacher_group_ids(
            session, organization_id, user.id
        )
        if not own_groups:
            return [], 0
        stmt = stmt.where(Homework.group_id.in_(own_groups))
    elif role == "PARENT":
        allowed_groups = await _parent_group_ids(
            session, organization_id, user.id
        )
        if not allowed_groups:
            return [], 0
        stmt = stmt.where(Homework.group_id.in_(allowed_groups))
    elif role == "STUDENT":
        linked = await _linked_student_id(session, organization_id, user.id)
        if linked is None:
            return [], 0
        own_groups = await _student_group_ids(
            session, organization_id, linked
        )
        if not own_groups:
            return [], 0
        stmt = stmt.where(Homework.group_id.in_(own_groups))
    total = (
        await session.execute(
            select(func.count()).select_from(stmt.subquery())
        )
    ).scalar_one()
    rows = (
        await session.execute(
            stmt.order_by(
                Homework.due_date.asc().nulls_last(),
                Homework.created_at.desc(),
            )
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).scalars().all()
    homeworks = list(rows)
    group_names = await _homework_names(session, organization_id, homeworks)
    states = await _homework_month_states(
        session, organization_id, homeworks
    )
    return [
        _homework_out(
            h, group_names.get(h.group_id), viewer_role=role,
            month_state=states.get(h.id, "open"),
        )
        for h in homeworks
    ], total


async def get_homework(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    homework_id: uuid.UUID,
) -> dict:
    homework = await load_org_row(
        session, Homework, homework_id, organization_id
    )
    group = await _homework_group(session, organization_id, homework)
    await _homework_read_scope(
        session,
        user=user,
        organization_id=organization_id,
        group=group,
        strict_group=True,
    )
    role = await _resolve_role(session, user, organization_id)
    group_names = await _homework_names(session, organization_id, [homework])
    states = await _homework_month_states(
        session, organization_id, [homework]
    )
    return _homework_out(
        homework, group_names.get(homework.group_id), viewer_role=role,
        month_state=states.get(homework.id, "open"),
    )


async def update_homework(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    homework_id: uuid.UUID,
    title=_UNSET,
    description=_UNSET,
    due_date=_UNSET,
    total_marks=_UNSET,
    model_answer=_UNSET,
    model_answer_visible_at=_UNSET,
) -> dict:
    """Update a homework (PATCH /homework/{id}). OWNER/ADMIN or the
    group's own teacher. Only the fields present in the payload
    change; an explicit null clears description/due_date. (Fields
    default to the _UNSET sentinel so "absent" and "null" stay
    distinct — the router passes only the keys the client sent.)"""
    homework = await load_org_row(
        session, Homework, homework_id, organization_id
    )
    group = await _homework_group(session, organization_id, homework)
    await _homework_manage_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    await require_writes_allowed(session, organization_id)
    # Retention (Dec 12): closed/archived month = no edits.
    from app.retention import ensure_homework_month_open, month_key_of

    await ensure_homework_month_open(
        session,
        organization_id=organization_id,
        group_id=group.id,
        month_key=month_key_of(homework),
    )
    if title is not _UNSET:
        if title is None:
            raise ApiError(
                422, "validation_error", "title must not be empty."
            )
        homework.title = _validate_name(title, "title")
    if description is not _UNSET:
        cleaned = description.strip() or None if description is not None else None
        if cleaned is not None and len(cleaned) > _MAX_HOMEWORK_DESCRIPTION:
            raise ApiError(
                422,
                "validation_error",
                "description must be at most "
                f"{_MAX_HOMEWORK_DESCRIPTION} characters.",
            )
        homework.description = cleaned
    if due_date is not _UNSET:
        homework.due_date = _validate_homework_due_date(due_date)
    if total_marks is not _UNSET:
        homework.total_marks = _validate_total_marks(total_marks)
    # Phase 23B (§23.8): explicit null/empty clears the model answer.
    if model_answer is not _UNSET:
        homework.model_answer = _validate_model_answer(model_answer)
    if model_answer_visible_at is not _UNSET:
        homework.model_answer_visible_at = model_answer_visible_at
    # Retention (Dec 12): an edit may not move homework INTO a
    # closed month either.
    await ensure_homework_month_open(
        session,
        organization_id=organization_id,
        group_id=group.id,
        month_key=month_key_of(homework),
    )
    await log_audit(
        session,
        action="homework.updated",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="homework",
        target_id=homework.id,
        details={"title": homework.title},
    )
    await session.commit()
    await session.refresh(homework)
    group_names = await _homework_names(session, organization_id, [homework])
    return _homework_out(
        homework, group_names.get(homework.group_id),
        viewer_role="ORGANIZATION_OWNER",
    )


async def delete_homework(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    homework_id: uuid.UUID,
) -> None:
    """Delete a homework (DELETE /homework/{id}). OWNER/ADMIN or the
    group's own teacher. The homework's submissions go with it in
    the same transaction (the schema has no ON DELETE CASCADE on the
    submission FK); the audit row records the delete."""
    homework = await load_org_row(
        session, Homework, homework_id, organization_id
    )
    group = await _homework_group(session, organization_id, homework)
    await _homework_manage_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    await require_writes_allowed(session, organization_id)
    submissions = (
        await session.execute(
            select(HomeworkSubmission).where(
                HomeworkSubmission.organization_id == organization_id,
                HomeworkSubmission.homework_id == homework.id,
            )
        )
    ).scalars().all()
    # Uploaded file bytes (stored_files) go in the same transaction.
    file_rows = (
        await session.execute(
            select(HomeworkSubmissionFile).where(
                HomeworkSubmissionFile.organization_id == organization_id,
                HomeworkSubmissionFile.submission_id.in_(
                    [row.id for row in submissions]
                ),
            )
        )
    ).scalars().all() if submissions else []
    file_keys = [row.storage_key for row in file_rows] + [
        row.file_storage_key
        for row in submissions
        if row.file_storage_key is not None
    ]
    for file_row in file_rows:
        await session.delete(file_row)
    if file_rows:
        await session.flush()
    for key in file_keys:
        await delete_stored_file(
            session, organization_id=organization_id, storage_key=key
        )
    for row in submissions:
        await session.delete(row)
    # Flush the submission deletes before deleting the homework: the
    # models declare no ORM relationship between the two tables, so
    # the unit of work cannot order the DELETEs itself and the
    # homework delete would otherwise hit the submission FK first.
    await session.flush()
    await log_audit(
        session,
        action="homework.deleted",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="homework",
        target_id=homework.id,
        details={
            "title": homework.title,
            "submissions_deleted": len(submissions),
        },
    )
    await session.delete(homework)
    await session.commit()


async def submit_homework(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    homework_id: uuid.UUID,
    content: str,
) -> dict:
    """Submit (or re-submit) a homework answer (POST
    /homework/{id}/submissions). STUDENT only, own linked record,
    enrolled in the homework's group. Re-submitting replaces the
    answer while the submission is not yet graded; a graded
    submission is final (422). First submission creates the row
    (status submitted); the UNIQUE (homework_id, student_id) keeps
    one row per student."""
    role = await _resolve_role(session, user, organization_id)
    if role != "STUDENT":
        raise ApiError(
            403,
            "forbidden",
            "Only students submit homework.",
        )
    linked = await _linked_student_id(session, organization_id, user.id)
    if linked is None:
        raise ApiError(
            403,
            "forbidden",
            "Your account is not linked to a student record.",
        )
    text = _validate_homework_text(content, "content", _MAX_HOMEWORK_TEXT)
    homework = await load_org_row(
        session, Homework, homework_id, organization_id
    )
    group = await _homework_group(session, organization_id, homework)
    await _homework_read_scope(
        session,
        user=user,
        organization_id=organization_id,
        group=group,
        strict_group=True,
    )
    await require_writes_allowed(session, organization_id)
    # Retention (Dec 12): closed/archived month = no submissions.
    from app.retention import ensure_homework_month_open, month_key_of

    await ensure_homework_month_open(
        session,
        organization_id=organization_id,
        group_id=group.id,
        month_key=month_key_of(homework),
    )
    row = (
        await session.execute(
            select(HomeworkSubmission).where(
                HomeworkSubmission.organization_id == organization_id,
                HomeworkSubmission.homework_id == homework.id,
                HomeworkSubmission.student_id == linked,
            )
            .with_for_update()
        )
    ).scalar_one_or_none()
    if row is not None and (row.status == "graded" or row.mark is not None):
        raise ApiError(
            422,
            "validation_error",
            "This homework has already been graded and cannot be resubmitted.",
        )
    if row is None:
        row = HomeworkSubmission(
            organization_id=organization_id,
            homework_id=homework.id,
            student_id=linked,
            status="submitted",
            content=text,
        )
        session.add(row)
    else:
        row.content = text
        row.status = "submitted"
    await session.flush()
    await log_audit(
        session,
        action="homework.submitted",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="homework_submission",
        target_id=row.id,
        details={"homework_id": str(homework.id)},
    )
    await session.commit()
    await session.refresh(row)
    student = await load_org_row(session, Student, linked, organization_id)
    files = await _submission_files(session, organization_id, [row.id])
    return _submission_out(row, student.full_name, files.get(row.id, []))


async def submit_homework_file(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    homework_id: uuid.UUID,
    filename: str,
    mime_type: str,
    data: bytes,
) -> dict:
    """Submit (or re-submit) a homework FILE — a photo of handwritten
    homework (JPEG/PNG/WebP) or a PDF (POST
    /homework/{id}/submissions/file). Same rules as the text submit:
    STUDENT only, own linked record, enrolled in the homework's
    group; a graded submission is final (422). The text answer is
    kept if one was already submitted — a file ADDS to the
    submission, it does not erase the text. Gap wave: each upload
    APPENDS one more photo/PDF (max _HW_MAX_FILES_PER_SUBMISSION) —
    a student photographs every page; deleting one file is its own
    endpoint. Type and size
    are validated before anything is stored; the bytes live in
    Postgres (stored_files, gap-audit fix) under <org>/<uuid><ext>
    and the row stores only that internal key — the file survives
    redeploys.
    """
    role = await _resolve_role(session, user, organization_id)
    if role != "STUDENT":
        raise ApiError(
            403,
            "forbidden",
            "Only students submit homework.",
        )
    linked = await _linked_student_id(session, organization_id, user.id)
    if linked is None:
        raise ApiError(
            403,
            "forbidden",
            "Your account is not linked to a student record.",
        )
    ext = _HW_FILE_MIME_TYPES.get((mime_type or "").lower())
    if ext is None:
        raise ApiError(
            422,
            "validation_error",
            "Only photos (JPEG, PNG, WebP) and PDF files are accepted.",
        )
    if not data:
        raise ApiError(422, "validation_error", "The file is empty.")
    _mime = (mime_type or "").lower()
    _magic = _HW_FILE_MAGIC[_mime]
    _magic_ok = (
        data[:4] == b"RIFF" and data[8:12] == b"WEBP"
        if _mime == "image/webp"
        else data.startswith(_magic)
    )
    if not _magic_ok:
        raise ApiError(
            422, "validation_error",
            "File content does not match its declared type.",
        )
    if len(data) > settings.homework_max_upload_bytes:
        raise ApiError(
            422,
            "validation_error",
            "File is too large (max 10 MB).",
        )
    homework = await load_org_row(
        session, Homework, homework_id, organization_id
    )
    group = await _homework_group(session, organization_id, homework)
    await _homework_read_scope(
        session,
        user=user,
        organization_id=organization_id,
        group=group,
        strict_group=True,
    )
    await require_writes_allowed(session, organization_id)
    # Retention (Dec 12): closed/archived month = no submissions.
    from app.retention import ensure_homework_month_open, month_key_of

    await ensure_homework_month_open(
        session,
        organization_id=organization_id,
        group_id=group.id,
        month_key=month_key_of(homework),
    )
    row = (
        await session.execute(
            select(HomeworkSubmission).where(
                HomeworkSubmission.organization_id == organization_id,
                HomeworkSubmission.homework_id == homework.id,
                HomeworkSubmission.student_id == linked,
            )
            .with_for_update()
        )
    ).scalar_one_or_none()
    if row is not None and (row.status == "graded" or row.mark is not None):
        raise ApiError(
            422,
            "validation_error",
            "This homework has already been graded and cannot be resubmitted.",
        )
    existing_files = (
        await _submission_files(session, organization_id, [row.id])
    ).get(row.id, []) if row is not None else []
    if len(existing_files) >= _HW_MAX_FILES_PER_SUBMISSION:
        raise ApiError(
            422,
            "validation_error",
            f"At most {_HW_MAX_FILES_PER_SUBMISSION} files per homework.",
        )
    file_id = uuid.uuid4()
    storage_key = f"{organization_id}/{file_id}{ext}"
    # Bare name only, and no quote/CRLF (Content-Disposition).
    original_name = (
        Path(filename or "homework").name
        .replace('"', "").replace("\r", "").replace("\n", "")[:200]
        or "homework"
    )
    try:
        await put_stored_file(
            session, organization_id=organization_id, kind="homework",
            storage_key=storage_key, mime_type=mime_type.lower(),
            data=data,
        )
        if row is None:
            row = HomeworkSubmission(
                organization_id=organization_id,
                homework_id=homework.id,
                student_id=linked,
                status="submitted",
            )
            session.add(row)
            await session.flush()
        session.add(
            HomeworkSubmissionFile(
                organization_id=organization_id,
                submission_id=row.id,
                storage_key=storage_key,
                mime_type=mime_type.lower(),
                original_name=original_name,
                size_bytes=len(data),
            )
        )
        row.status = "submitted"
        await session.flush()
        await log_audit(
            session,
            action="homework.submitted",
            actor_user_id=user.id,
            organization_id=organization_id,
            target_type="homework_submission",
            target_id=row.id,
            details={
                "homework_id": str(homework.id),
                "file_mime_type": mime_type.lower(),
            },
        )
        await session.commit()
    except Exception:
        await session.rollback()
        raise
    await session.refresh(row)
    student = await load_org_row(session, Student, linked, organization_id)
    files = await _submission_files(session, organization_id, [row.id])
    return _submission_out(row, student.full_name, files.get(row.id, []))

async def get_submission_file(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    homework_id: uuid.UUID,
    student_id: uuid.UUID,
) -> tuple[HomeworkSubmission, bytes]:
    """Resolve one submission's uploaded file for download (GET
    /homework/{id}/submissions/{student_id}/file). The teacher opens
    the image/PDF and grades it from the same submission row — the
    grade is still recorded by PATCH .../submissions/{student_id}
    and is final. Scope: staff read any submission in the group;
    a parent reads only a linked child's file; a student reads only
    their own. The file bytes are never served from a public path.
    """
    homework = await load_org_row(
        session, Homework, homework_id, organization_id
    )
    group = await _homework_group(session, organization_id, homework)
    await _homework_read_scope(
        session,
        user=user,
        organization_id=organization_id,
        group=group,
        strict_group=True,
    )
    role = await _resolve_role(session, user, organization_id)
    if role == "PARENT":
        allowed = await _parent_student_ids(
            session, organization_id, user.id
        )
        if student_id not in allowed:
            raise ApiError(
                403,
                "forbidden",
                "You do not have permission to read homework.",
            )
    elif role == "STUDENT":
        linked = await _linked_student_id(session, organization_id, user.id)
        if linked is None or linked != student_id:
            raise ApiError(
                403,
                "forbidden",
                "You do not have permission to read homework.",
            )
    row = (
        await session.execute(
            select(HomeworkSubmission).where(
                HomeworkSubmission.organization_id == organization_id,
                HomeworkSubmission.homework_id == homework.id,
                HomeworkSubmission.student_id == student_id,
            )
        )
    ).scalar_one_or_none()
    if row is None:
        raise ApiError(404, "not_found", "No file submitted.")
    # Gap wave: files live in homework_submission_files; this legacy
    # endpoint serves the LATEST one (pre-gap rows were backfilled,
    # and the legacy columns are the fallback if a row predates it).
    from types import SimpleNamespace

    files = (
        await _submission_files(session, organization_id, [row.id])
    ).get(row.id, [])
    if files:
        latest = files[-1]
        storage_key, mime, name = (
            latest.storage_key, latest.mime_type, latest.original_name,
        )
    elif row.file_storage_key is not None:
        storage_key, mime, name = (
            row.file_storage_key, row.file_mime_type,
            row.file_original_name,
        )
    else:
        raise ApiError(404, "not_found", "No file submitted.")
    found = await get_stored_file(
        session, organization_id=organization_id,
        storage_key=storage_key, kind="homework",
        mime_type=mime,
    )
    if found is None:
        raise ApiError(404, "not_found", "The file is not available.")
    return SimpleNamespace(
        file_mime_type=mime, file_original_name=name
    ), found[0]


async def list_submissions(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    homework_id: uuid.UUID,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[dict], int]:
    """Owner-scope read of one homework's submissions (GET
    /homework/{id}/submissions). TEACHER/OWNER/ADMIN/ASSISTANT see
    every submission; PARENT only linked children; STUDENT only
    their own row (Phase 12)."""
    homework = await load_org_row(
        session, Homework, homework_id, organization_id
    )
    group = await _homework_group(session, organization_id, homework)
    await _homework_read_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    role = await _resolve_role(session, user, organization_id)
    stmt = scoped_select(HomeworkSubmission, organization_id).where(
        HomeworkSubmission.homework_id == homework.id
    )
    if role == "PARENT":
        allowed = await _parent_student_ids(
            session, organization_id, user.id
        )
        if not allowed:
            return [], 0
        stmt = stmt.where(HomeworkSubmission.student_id.in_(allowed))
    elif role == "STUDENT":
        linked = await _linked_student_id(session, organization_id, user.id)
        if linked is None:
            return [], 0
        stmt = stmt.where(HomeworkSubmission.student_id == linked)
    total = (
        await session.execute(
            select(func.count()).select_from(stmt.subquery())
        )
    ).scalar_one()
    rows = (
        await session.execute(
            stmt.order_by(HomeworkSubmission.created_at.desc())
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).scalars().all()
    submissions = list(rows)
    student_names: dict = {}
    student_ids = {r.student_id for r in submissions}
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
    files = await _submission_files(
        session, organization_id, [row.id for row in submissions]
    )
    return [
        _submission_out(
            row, student_names.get(row.student_id), files.get(row.id, [])
        )
        for row in submissions
    ], total


async def grade_submission(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    homework_id: uuid.UUID,
    student_id: uuid.UUID,
    grade,
    feedback: str | None = None,
) -> dict:
    """Grade one submission (PATCH
    /homework/{id}/submissions/{student_id}). OWNER/ADMIN or the
    homework group's own teacher — assistants may not grade (RBAC
    matrix, exam pattern). The submission must already exist (the
    student submits first); a missing submission is 404, not an
    upsert. The row is locked (SELECT ... FOR UPDATE) before
    changing it. The student and their parents are notified."""
    homework = await load_org_row(
        session, Homework, homework_id, organization_id
    )
    grade_value = _validate_marks(grade, homework.total_marks)
    if feedback is not None:
        feedback = feedback.strip() or None
        if feedback is not None and len(feedback) > _MAX_HOMEWORK_TEXT:
            raise ApiError(
                422,
                "validation_error",
                "feedback must be at most "
                f"{_MAX_HOMEWORK_TEXT} characters.",
            )
    group = await _homework_group(session, organization_id, homework)
    await _homework_manage_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    await require_writes_allowed(session, organization_id)
    row = (
        await session.execute(
            select(HomeworkSubmission).where(
                HomeworkSubmission.organization_id == organization_id,
                HomeworkSubmission.homework_id == homework.id,
                HomeworkSubmission.student_id == student_id,
            )
        )
    ).scalar_one_or_none()
    if row is None:
        raise ApiError(404, "not_found", "Submission not found.")
    locked = (
        await session.execute(
            select(HomeworkSubmission)
            .where(HomeworkSubmission.id == row.id)
            .with_for_update()
        )
    ).scalar_one()
    locked.grade = grade_value
    locked.feedback = feedback
    locked.graded_by = user.id
    locked.graded_at = datetime.now(UTC)
    locked.status = "graded"
    await log_audit(
        session,
        action="homework.graded",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="homework_submission",
        target_id=row.id,
        details={
            "homework_id": str(homework.id),
            "student_id": str(student_id),
            "grade": str(grade_value),
        },
    )
    await _notify_student_and_parents(
        session,
        organization_id=organization_id,
        student_id=student_id,
        type="homework_graded",
        title=f"تم تصحيح واجب — {homework.title}",
        body=(
            f"درجة الواجب {homework.title}: {grade_value}"
            f" من {homework.total_marks}."
        ),
        entity_type="homework",
        entity_id=homework.id,
    )
    await session.commit()
    await session.refresh(locked)
    student = await load_org_row(session, Student, student_id, organization_id)
    files = await _submission_files(session, organization_id, [locked.id])
    return _submission_out(
        locked, student.full_name, files.get(locked.id, [])
    )



# --- gap wave: mark / roster / notify parent / per-file access --------------
# Owner spec Dec 12: multiple photos/PDF per submission (append in
# submit_homework_file above), teacher mark exactly pass/fail,
# never-submitted = missing automatically, one-tap «بلّغ ولي الأمر»
# beside each fail/missing student, group glance counts.


async def _submission_file_scope(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    homework_id: uuid.UUID,
    student_id: uuid.UUID,
) -> Homework:
    """Shared read scope for one student's submission files: staff
    read any submission in the group; a parent only a linked
    child's; a student only their own (same as get_submission_file)."""
    homework = await load_org_row(
        session, Homework, homework_id, organization_id
    )
    group = await _homework_group(session, organization_id, homework)
    await _homework_read_scope(
        session,
        user=user,
        organization_id=organization_id,
        group=group,
        strict_group=True,
    )
    role = await _resolve_role(session, user, organization_id)
    if role == "PARENT":
        allowed = await _parent_student_ids(
            session, organization_id, user.id
        )
        if student_id not in allowed:
            raise ApiError(
                403,
                "forbidden",
                "You do not have permission to read homework.",
            )
    elif role == "STUDENT":
        linked = await _linked_student_id(session, organization_id, user.id)
        if linked is None or linked != student_id:
            raise ApiError(
                403,
                "forbidden",
                "You do not have permission to read homework.",
            )
    return homework


async def get_submission_file_by_id(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    homework_id: uuid.UUID,
    student_id: uuid.UUID,
    file_id: uuid.UUID,
) -> tuple[HomeworkSubmissionFile, bytes]:
    """One submitted photo/PDF by id (inline view or download)."""
    await _submission_file_scope(
        session,
        user=user,
        organization_id=organization_id,
        homework_id=homework_id,
        student_id=student_id,
    )
    row = (
        await session.execute(
            select(HomeworkSubmissionFile)
            .join(
                HomeworkSubmission,
                HomeworkSubmission.id
                == HomeworkSubmissionFile.submission_id,
            )
            .where(
                HomeworkSubmissionFile.organization_id == organization_id,
                HomeworkSubmissionFile.id == file_id,
                HomeworkSubmission.organization_id == organization_id,
                HomeworkSubmission.homework_id == homework_id,
                HomeworkSubmission.student_id == student_id,
            )
        )
    ).scalar_one_or_none()
    if row is None:
        raise ApiError(404, "not_found", "No such file.")
    found = await get_stored_file(
        session, organization_id=organization_id,
        storage_key=row.storage_key, kind="homework",
        mime_type=row.mime_type,
    )
    if found is None:
        raise ApiError(404, "not_found", "The file is not available.")
    return row, found[0]


async def delete_submission_file(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    homework_id: uuid.UUID,
    file_id: uuid.UUID,
) -> dict:
    """Student removes ONE of their own submitted files (wrong page
    photographed) — only before marking/grading, which is final.
    Bytes and row go in one transaction."""
    role = await _resolve_role(session, user, organization_id)
    if role != "STUDENT":
        raise ApiError(403, "forbidden", "Only students edit submissions.")
    linked = await _linked_student_id(session, organization_id, user.id)
    if linked is None:
        raise ApiError(
            403, "forbidden",
            "Your account is not linked to a student record.",
        )
    homework = await load_org_row(
        session, Homework, homework_id, organization_id
    )
    group = await _homework_group(session, organization_id, homework)
    await _homework_read_scope(
        session, user=user, organization_id=organization_id,
        group=group, strict_group=True,
    )
    await require_writes_allowed(session, organization_id)
    row = (
        await session.execute(
            select(HomeworkSubmission).where(
                HomeworkSubmission.organization_id == organization_id,
                HomeworkSubmission.homework_id == homework.id,
                HomeworkSubmission.student_id == linked,
            ).with_for_update()
        )
    ).scalar_one_or_none()
    if row is None:
        raise ApiError(404, "not_found", "No submission.")
    if row.status == "graded" or row.mark is not None:
        raise ApiError(
            422, "validation_error",
            "This homework has already been graded and cannot be changed.",
        )
    file_row = (
        await session.execute(
            select(HomeworkSubmissionFile).where(
                HomeworkSubmissionFile.organization_id == organization_id,
                HomeworkSubmissionFile.submission_id == row.id,
                HomeworkSubmissionFile.id == file_id,
            )
        )
    ).scalar_one_or_none()
    if file_row is None:
        raise ApiError(404, "not_found", "No such file.")
    await delete_stored_file(
        session, organization_id=organization_id,
        storage_key=file_row.storage_key,
    )
    await session.delete(file_row)
    await session.flush()
    remaining = (
        await _submission_files(session, organization_id, [row.id])
    ).get(row.id, [])
    if not remaining and not row.content:
        row.status = "pending"
    await log_audit(
        session,
        action="homework.file_deleted",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="homework_submission",
        target_id=row.id,
        details={"homework_id": str(homework.id)},
    )
    await session.commit()
    await session.refresh(row)
    student = await load_org_row(session, Student, linked, organization_id)
    return _submission_out(row, student.full_name, remaining)


async def mark_submission(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    homework_id: uuid.UUID,
    student_id: uuid.UUID,
    mark: str,
    feedback: str | None = None,
) -> dict:
    """Teacher mark: exactly 'pass' (ناجح ويعدي) or 'fail' (فاشل —
    solved poorly, anything wrong, or not solved). OWNER/ADMIN or
    the group's own teacher. Works for a student who never
    submitted (fail = not solved): the submission row is created
    holding only the mark, so 'missing' stays derived for everyone
    the teacher has not touched. Re-marking corrects pass<->fail.
    Student + parents are notified in-app."""
    if mark not in _HOMEWORK_MARKS:
        raise ApiError(
            422, "validation_error", "mark must be 'pass' or 'fail'."
        )
    if feedback is not None:
        feedback = feedback.strip() or None
        if feedback is not None and len(feedback) > _MAX_HOMEWORK_TEXT:
            raise ApiError(
                422, "validation_error",
                f"feedback must be at most {_MAX_HOMEWORK_TEXT} characters.",
            )
    homework = await load_org_row(
        session, Homework, homework_id, organization_id
    )
    group = await _homework_group(session, organization_id, homework)
    await _homework_manage_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    await require_writes_allowed(session, organization_id)
    student = await load_org_row(session, Student, student_id, organization_id)
    _check_not_deleted(student, "Student")
    row = (
        await session.execute(
            select(HomeworkSubmission).where(
                HomeworkSubmission.organization_id == organization_id,
                HomeworkSubmission.homework_id == homework.id,
                HomeworkSubmission.student_id == student_id,
            ).with_for_update()
        )
    ).scalar_one_or_none()
    if row is None:
        enrolled = (
            await session.execute(
                select(GroupEnrollment.id).where(
                    GroupEnrollment.organization_id == organization_id,
                    GroupEnrollment.group_id == group.id,
                    GroupEnrollment.student_id == student_id,
                    GroupEnrollment.ended_at.is_(None),
                )
            )
        ).scalar_one_or_none()
        if enrolled is None:
            raise ApiError(
                404, "not_found",
                "Student is not enrolled in this homework's group.",
            )
        row = HomeworkSubmission(
            organization_id=organization_id,
            homework_id=homework.id,
            student_id=student_id,
            status="pending",
        )
        session.add(row)
        await session.flush()
    row.mark = mark
    row.marked_by = user.id
    row.marked_at = datetime.now(UTC)
    if feedback is not None:
        row.feedback = feedback
    files = (
        await _submission_files(session, organization_id, [row.id])
    ).get(row.id, [])
    if row.content or files or row.file_storage_key:
        row.status = "graded"
    await log_audit(
        session,
        action="homework.marked",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="homework_submission",
        target_id=row.id,
        details={
            "homework_id": str(homework.id),
            "student_id": str(student_id),
            "mark": mark,
        },
    )
    await _notify_student_and_parents(
        session,
        organization_id=organization_id,
        student_id=student_id,
        type="homework_graded",
        title=f"نتيجة واجب — {homework.title}",
        body=(
            f"نتيجة واجب {homework.title}: "
            f"{_HOMEWORK_MARK_LABELS[mark]}."
        ),
        entity_type="homework",
        entity_id=homework.id,
    )
    await session.commit()
    await session.refresh(row)
    return _submission_out(row, student.full_name, files)


async def homework_roster(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    homework_id: uuid.UUID,
) -> dict:
    """Teacher file-system view of one assignment: the WHOLE group,
    student -> files, each with derived state, plus glance counts
    (submitted_pending / pass / fail / missing). Staff only —
    students/parents read their own row via list_submissions.
    Includes students who submitted then left the group, so their
    files are never orphaned from the teacher's view."""
    homework = await load_org_row(
        session, Homework, homework_id, organization_id
    )
    group = await _homework_group(session, organization_id, homework)
    role = await _resolve_role(session, user, organization_id)
    if role in ("STUDENT", "PARENT"):
        raise ApiError(
            403, "forbidden",
            "You do not have permission to read homework.",
        )
    await _homework_read_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    enrolled_ids = (
        await session.execute(
            select(GroupEnrollment.student_id).where(
                GroupEnrollment.organization_id == organization_id,
                GroupEnrollment.group_id == group.id,
                GroupEnrollment.ended_at.is_(None),
            )
        )
    ).scalars().all()
    submissions = (
        await session.execute(
            select(HomeworkSubmission).where(
                HomeworkSubmission.organization_id == organization_id,
                HomeworkSubmission.homework_id == homework.id,
            )
        )
    ).scalars().all()
    by_student = {row.student_id: row for row in submissions}
    student_ids = list(dict.fromkeys([*enrolled_ids, *by_student]))
    students = {}
    if student_ids:
        rows = (
            await session.execute(
                select(Student).where(
                    Student.organization_id == organization_id,
                    Student.id.in_(student_ids),
                    Student.deleted_at.is_(None),
                )
            )
        ).scalars().all()
        students = {row.id: row for row in rows}
    files = await _submission_files(
        session, organization_id, [row.id for row in submissions]
    )
    counts = {
        "submitted_pending": 0, "pass": 0, "fail": 0, "missing": 0,
        "total": 0,
    }
    entries = []
    for student_id in student_ids:
        student = students.get(student_id)
        if student is None:
            continue
        # Archived students leave the roster unless they submitted.
        if student.archived_at is not None and student_id not in by_student:
            continue
        row = by_student.get(student_id)
        student_files = files.get(row.id, []) if row else []
        state = _homework_state(row, bool(student_files))
        counts[state] += 1
        counts["total"] += 1
        entries.append(
            {
                "student_id": student.id,
                "student_name": student.full_name,
                "student_code": student.code,
                "parent_phone": student.parent_phone,
                "state": state,
                "submission": (
                    _submission_out(
                        row, student.full_name, student_files
                    )
                    if row is not None
                    else None
                ),
            }
        )
    entries.sort(key=lambda e: e["student_name"])
    return {
        "homework_id": homework.id,
        "group_id": group.id,
        "group_name": group.name,
        "counts": counts,
        "students": entries,
    }


def _normalize_egyptian_phone(raw: str | None) -> str | None:
    """wa.me form 20xxxxxxxxxx, or None — server mirror of
    admin-dashboard/src/lib/whatsapp.ts normalizeEgyptianPhone."""
    if not raw:
        return None
    digits = re.sub(r"[\s\-().]", "", raw)
    if digits.startswith("+"):
        digits = digits[1:]
    if digits.startswith("0020"):
        digits = digits[4:]
    elif digits.startswith("20") and len(digits) == 12:
        digits = digits[2:]
    elif digits.startswith("0"):
        digits = digits[1:]
    if not re.fullmatch(r"1\d{9}", digits):
        return None
    return f"20{digits}"


async def notify_parent_homework(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    homework_id: uuid.UUID,
    student_id: uuid.UUID,
) -> dict:
    """One-tap «بلّغ ولي الأمر» beside a fail/missing student:
    in-app notification to every linked parent account + a wa.me
    link (prefilled message with homework name + result) for the
    parent_phone on the student record. WhatsApp Business API
    auto-send is step 7; until then the teacher taps the link.
    Only fail/missing may be reported (422 otherwise)."""
    from urllib.parse import quote

    homework = await load_org_row(
        session, Homework, homework_id, organization_id
    )
    group = await _homework_group(session, organization_id, homework)
    await _homework_manage_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    await require_writes_allowed(session, organization_id)
    student = await load_org_row(session, Student, student_id, organization_id)
    _check_not_deleted(student, "Student")
    row = (
        await session.execute(
            select(HomeworkSubmission).where(
                HomeworkSubmission.organization_id == organization_id,
                HomeworkSubmission.homework_id == homework.id,
                HomeworkSubmission.student_id == student_id,
            )
        )
    ).scalar_one_or_none()
    files = (
        await _submission_files(session, organization_id, [row.id])
    ).get(row.id, []) if row is not None else []
    state = _homework_state(row, bool(files))
    if state not in ("fail", "missing"):
        raise ApiError(
            422, "validation_error",
            "Only a fail or missing homework is reported to the parent.",
        )
    result_label = (
        "فاشل" if state == "fail" else "لم يسلّم الواجب"
    )
    message = (
        f"السلام عليكم، بخصوص الطالب {student.full_name}: "
        f"نتيجة واجب «{homework.title}» — {result_label}. "
        f"برجاء المتابعة معه."
    )
    parent_ids = (
        await session.execute(
            select(GuardianLink.parent_user_id).where(
                GuardianLink.organization_id == organization_id,
                GuardianLink.student_id == student_id,
            )
        )
    ).scalars().all()
    for parent_id in set(parent_ids):
        session.add(
            Notification(
                organization_id=organization_id,
                user_id=parent_id,
                type="homework_result",
                title=f"نتيجة واجب — {homework.title}",
                body=message,
                entity_type="homework",
                entity_id=homework.id,
                student_id=student_id,
            )
        )
    await log_audit(
        session,
        action="homework.parent_notified",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="homework",
        target_id=homework.id,
        details={"student_id": str(student_id), "state": state},
    )
    await session.commit()
    phone = _normalize_egyptian_phone(student.parent_phone)
    # Opt-in enforcement: the wa.me link is handed out ONLY when
    # WhatsApp consent for parent_phone is recorded on the student
    # row — a manual fallback must not bypass opt-in (the in-app
    # notification above is unaffected). Without consent the
    # teacher records it first, then taps again.
    opted_in = bool(student.parent_whatsapp_opted_in)
    return {
        "student_id": student_id,
        "state": state,
        "message": message,
        "in_app_recipients": len(set(parent_ids)),
        "whatsapp_url": (
            f"https://wa.me/{phone}?text={quote(message)}"
            if phone and opted_in
            else None
        ),
        "whatsapp_opted_in": opted_in,
        "parent_phone_present": bool(student.parent_phone),
    }


# --- fees & payments (Phase 9) ----------------------------------------------

_FINANCE_METHODS = {"cash", "transfer", "other", "online", "vodafone_cash"}
_FEE_STATUSES = {"unpaid", "partial", "paid"}


async def _finance_scope(
    session: AsyncSession, *, user: User, organization_id: uuid.UUID
) -> str:
    """Finance WRITES that handle cash in hand (create fee / record
    payment) stay OWNER/ADMIN, plus a fees/all assistant (Phase 18)
    — supervision physically collects cash. Dec 12 payment privacy:
    a non-owner writer's RESPONSE is amount-redacted (they typed
    the amount, but the system never shows them totals/balances).
    Returns the caller's role. Reads use `_finance_read_scope`;
    money decisions (waive, aggregates, exports) use
    `_owner_only_scope`. A SUPER_ADMIN support grant is refused
    outright (P0): support troubleshoots, it never creates fees or
    records payments in someone else's org."""
    if user.is_super_admin and await find_org_member(
        session, user.id, organization_id
    ) is None:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to access financial data.",
        )
    role = await _resolve_role(session, user, organization_id)
    if role in _MANAGE_ROLES:
        return role
    if role == "ASSISTANT":
        job = await _assistant_job(session, organization_id, user.id)
        if job in ("fees", "all"):
            return role
    raise ApiError(
        403,
        "forbidden",
        "You do not have permission to access financial data.",
    )


async def _owner_only_scope(
    session: AsyncSession, *, user: User, organization_id: uuid.UUID
) -> str:
    """Dec 12 payment privacy: amounts in aggregate (income,
    totals), money exports and waivers are ORGANIZATION_OWNER
    only. Supervision (ADMIN/TEACHER/ASSISTANT) gets a generic
    403 here — they keep status-only reads elsewhere."""
    role = await _resolve_role(session, user, organization_id)
    if role != "ORGANIZATION_OWNER":
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to access financial data.",
        )
    return role


async def _finance_read_scope(
    session: AsyncSession, *, user: User, organization_id: uuid.UUID
) -> tuple[set[uuid.UUID] | None, bool]:
    """Read scope for financial data — Dec 12 payment privacy.

    Returns (allowed_student_ids, show_amounts):
    - OWNER: (None = org-wide, True) — full money.
    - ADMIN / ASSISTANT (supervision): (None, False) — org-wide
      STATUS (paid/partial/unpaid + due date), amounts None.
    - TEACHER: (own students, False) — status for their students.
    - STUDENT / PARENT: (own / linked children, True) — own
      amounts only; an empty set means 'sees nothing' (lists come
      back empty, single reads of others' fees are 403)."""
    role = await _resolve_role(session, user, organization_id)
    if role == "ORGANIZATION_OWNER":
        return None, True
    if role in ("ADMIN", "ASSISTANT"):
        return None, False
    if role == "TEACHER":
        return (
            await _teacher_student_ids(session, organization_id, user.id),
            False,
        )
    if role == "STUDENT":
        linked = await _linked_student_id(session, organization_id, user.id)
        return ({linked} if linked is not None else set()), True
    if role == "PARENT":
        return (
            await _parent_student_ids(session, organization_id, user.id),
            True,
        )
    raise ApiError(
        403,
        "forbidden",
        "You do not have permission to access financial data.",
    )


def _derive_fee_status(amount: int, paid: int, waived: int = 0) -> str:
    """A fee's status is derived from the sum of its payments, never
    stored as a mutable field (DATABASE_SCHEMA.md, fees/payments).
    Phase 20A: a waiver (method='waiver') reduces what is OWED, not
    what was paid — so the settled amount is paid + waived. A fee
    fully waived is 'paid'; partly waived or partly paid is
    'partial'."""
    if amount <= 0:
        return "paid"  # a free (0-piastre) fee owes nothing
    settled = paid + waived
    if settled <= 0:
        return "unpaid"
    if settled < amount:
        return "partial"
    return "paid"


# Security gate C: sanity ceiling for any single money amount
# (1,000,000 EGP). Above this is a typo/attack, and values past
# int32 would 500 at the DB instead of a clean 422.
MAX_PIASTERS = 100_000_000


def _validate_fee_amount(value) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise ApiError(
            422,
            "validation_error",
            "amount must be an integer number of piasters.",
        )
    if value <= 0 or value > MAX_PIASTERS:
        raise ApiError(
            422, "validation_error",
            f"amount must be between 1 and {MAX_PIASTERS} piasters.",
        )
    return value


def _validate_payment_amount(value) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise ApiError(
            422,
            "validation_error",
            "amount must be an integer number of piasters.",
        )
    if value == 0 or abs(value) > MAX_PIASTERS:
        raise ApiError(
            422, "validation_error",
            f"amount must be non-zero and at most {MAX_PIASTERS} piasters.",
        )
    return value


def _validate_method(value: str) -> str:
    method = value.strip().lower()
    if method not in _FINANCE_METHODS:
        raise ApiError(
            422,
            "validation_error",
            "method must be one of: cash, transfer, other, vodafone_cash.",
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
) -> dict[uuid.UUID, dict]:
    """{fee_id: {"paid": int, "waived": int}} — one query for a page.
    ``paid`` is the sum of real money rows (reversals count negative);
    ``waived`` is the sum of waiver rows (method='waiver', stored
    negative, returned positive) — a waiver reduces what is owed,
    never what was paid (Phase 20A)."""
    if not fee_ids:
        return {}
    rows = (
        await session.execute(
            select(
                Payment.fee_id,
                func.coalesce(
                    func.sum(
                        case(
                            (Payment.method != "waiver", Payment.amount),
                            else_=0,
                        )
                    ),
                    0,
                ),
                func.coalesce(
                    func.sum(
                        case(
                            (Payment.method == "waiver", -Payment.amount),
                            else_=0,
                        )
                    ),
                    0,
                ),
            )
            .where(
                Payment.organization_id == organization_id,
                Payment.fee_id.in_(fee_ids),
            )
            .group_by(Payment.fee_id)
        )
    ).all()
    return {
        fee_id: {"paid": int(paid), "waived": int(waived)}
        for fee_id, paid, waived in rows
    }


def _fees_paid_query(organization_id: uuid.UUID):
    """Base select of fees joined with their payment sums.

    Returns (query, paid_col, waived_col) where paid_col is the
    per-fee sum of real money rows (0 when a fee has no payments)
    and waived_col is the per-fee waived amount (0 when nothing was
    waived). Shared by list_fees (status filter), arrears
    (balance > 0) and the teacher hub. A waiver is NOT part of
    ``paid``: it reduces the balance, it is not money collected
    (Phase 20A)."""
    paid_sub = (
        select(
            Payment.fee_id,
            func.coalesce(
                func.sum(
                    case(
                        (Payment.method != "waiver", Payment.amount),
                        else_=0,
                    )
                ),
                0,
            ).label("paid"),
            func.coalesce(
                func.sum(
                    case(
                        (Payment.method == "waiver", -Payment.amount),
                        else_=0,
                    )
                ),
                0,
            ).label("waived"),
        )
        .where(Payment.organization_id == organization_id)
        .group_by(Payment.fee_id)
        .subquery()
    )
    paid_col = func.coalesce(paid_sub.c.paid, 0)
    waived_col = func.coalesce(paid_sub.c.waived, 0)
    base = (
        select(
            Fee,
            paid_col.label("paid"),
            waived_col.label("waived"),
        )
        .outerjoin(paid_sub, paid_sub.c.fee_id == Fee.id)
        .where(Fee.organization_id == organization_id)
    )
    return base, paid_col, waived_col


def _fee_out(
    fee: Fee,
    paid: int,
    student_name: str | None = None,
    waived: int = 0,
    show_amounts: bool = True,
) -> dict:
    row = {
        "id": fee.id,
        "organization_id": fee.organization_id,
        "student_id": fee.student_id,
        "student_name": student_name,
        "amount": fee.amount,
        "currency": fee.currency,
        "due_date": fee.due_date,
        "description": fee.description,
        "status": _derive_fee_status(fee.amount, paid, waived),
        "paid": paid,
        # Phase 20A: what was forgiven (waiver rows). The balance is
        # what is still owed: amount - paid - waived.
        "waived": waived,
        "balance": fee.amount - paid - waived,
        "created_at": fee.created_at,
        "updated_at": fee.updated_at,
    }
    # Dec 12: supervision sees status + due date, never amounts.
    return row if show_amounts else redact_money(row)


def _payment_out(
    payment: Payment,
    student_name: str | None = None,
    show_amounts: bool = True,
) -> dict:
    row = {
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
    return row if show_amounts else redact_money(row)


async def update_fee(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    fee_id: uuid.UUID,
    fields: dict,
) -> dict:
    """Phase 3.5 Batch C: edit a fee (invoice) row — amount, due
    date, description. Payment rows stay append-only and are never
    edited (a wrong payment is fixed by a reversal row). The amount
    may never drop below what is already settled (paid + waived):
    that would make the balance negative and break receipts (422).
    Same finance write scope as creating a fee; amounts in the
    response stay owner-only. Every edit writes an audit entry."""
    role = await _finance_scope(
        session, user=user, organization_id=organization_id
    )
    await require_writes_allowed(session, organization_id)
    fee = await load_org_row(session, Fee, fee_id, organization_id)
    await session.execute(
        select(Fee)
        .where(Fee.id == fee.id, Fee.organization_id == organization_id)
        .with_for_update()
    )
    await session.refresh(fee)
    paid_map = await _fee_paid_map(session, organization_id, [fee.id])
    sums = paid_map.get(fee.id, {"paid": 0, "waived": 0})
    settled = sums["paid"] + sums["waived"]
    old = {"amount": fee.amount, "due_date": fee.due_date,
           "description": fee.description}
    if fields.get("amount") is not None:
        amount = _validate_fee_amount(fields["amount"])
        if amount < settled:
            raise ApiError(
                422, "validation_error",
                "لا يمكن أن يقل مبلغ الفاتورة عن المبلغ المسدد "
                "بالفعل. صحّح الدفعة بسجل عكسي أولًا.",
            )
        fee.amount = amount
    if "due_date" in fields:
        fee.due_date = fields["due_date"]
    if "description" in fields:
        fee.description = (fields["description"] or "").strip() or None
    await session.flush()
    await log_audit(
        session, action="fees.updated", actor_user_id=user.id,
        organization_id=organization_id, target_type="fee",
        target_id=fee.id,
        details={
            "student_id": str(fee.student_id),
            "old_amount": old["amount"], "new_amount": fee.amount,
            "old_due_date": old["due_date"].isoformat()
            if old["due_date"] else None,
            "new_due_date": fee.due_date.isoformat()
            if fee.due_date else None,
            "description": fee.description,
        },
    )
    await session.commit()
    await session.refresh(fee)
    names = await _student_names(session, organization_id, {fee.student_id})
    return _fee_out(
        fee, sums["paid"], names.get(fee.student_id),
        waived=sums["waived"],
        show_amounts=role == "ORGANIZATION_OWNER",
    )


async def create_fee(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID,
    amount: int | None = None,
    currency: str | None = None,
    due_date: date | None = None,
    description: str | None = None,
) -> dict:
    """Record a fee for a student (POST /fees). OWNER/ADMIN only.

    Money is integer piasters (15000 = 150.00 EGP), never floats or
    NUMERIC (Phase 2 merged decision D-007). The stored `status`
    column is not written — status is derived from payments on read.

    Amount (Phase 17 Step 1b — owner decision Dec 9, 22:03):
    - an explicit ``amount`` is used as-is (staff may still set a
      custom amount for one student);
    - when ``amount`` is omitted, it is DERIVED from the student's
      grade price in THEIR org: the org's own override when set,
      else the platform default grade-plan price (130 EGP Prep 1/2,
      150 EGP Prep 3) — see
      ``subscriptions.org_grade_price_piasters``. The audit event
      records which source the amount came from (``amount_source``:
      explicit / org_override / platform_default). Everything
      downstream — balance, online checkout, the Paymob webhook and
      its verification — reads only the stored Fee.amount, so a
      derived fee is charged and verified exactly like an explicit
      one.
    """
    role = await _finance_scope(
        session, user=user, organization_id=organization_id
    )
    # Phase 14: a suspended/cancelled subscription blocks every write.
    await require_writes_allowed(session, organization_id)
    student = await load_org_row(session, Student, student_id, organization_id)
    _check_not_deleted(student, "Student")
    if amount is None:
        amount, amount_source = await org_grade_price_piasters(
            session, organization_id, student.grade_level
        )
    else:
        amount = _validate_fee_amount(amount)
        amount_source = "explicit"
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
            "amount_source": amount_source,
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
    return _fee_out(
        fee, 0, student.full_name,
        show_amounts=role == "ORGANIZATION_OWNER",
    )


async def bulk_create_fees(session, *, user, organization_id, group_id=None, due_date=None, description=None) -> dict:
    """Monthly fee generation for a whole org/group in ONE call
    (simulation-200 finding: 200 one-by-one fee creations is not a
    real teacher workflow). Idempotent per (student, description,
    due_date): re-running the same month skips existing fees."""
    role = await _finance_scope(session, user=user, organization_id=organization_id)
    if role != "ORGANIZATION_OWNER":
        raise ApiError(403, "forbidden", "Only the organization owner can generate fees.")
    await require_writes_allowed(session, organization_id)
    description = description.strip() if description else None
    if not description:
        raise ApiError(422, "validation_error", "description is required for bulk fees.")
    stmt = select(Student).where(Student.organization_id == organization_id, Student.deleted_at.is_(None), Student.archived_at.is_(None))
    if group_id is not None:
        stmt = stmt.join(GroupEnrollment, GroupEnrollment.student_id == Student.id).where(GroupEnrollment.group_id == group_id, GroupEnrollment.organization_id == organization_id)
    # Column-only select: 3,000 full ORM rows are not needed here.
    students = (await session.execute(stmt.with_only_columns(Student.id, Student.full_name, Student.grade_level))).unique().all()
    existing = set((await session.execute(select(Fee.student_id).where(Fee.organization_id == organization_id, Fee.description == description, Fee.due_date == due_date))).scalars())
    # Dec 13 scale fix: resolve each grade's price ONCE (was one
    # org+plan lookup per student), insert all fees with ONE flush
    # (was a flush per fee), notify in ONE batch (was 2 recipient
    # queries per student). 3,000 students: ~9,000 queries -> ~10.
    prices: dict[str, int] = {}
    for grade in {row.grade_level for row in students}:
        prices[grade], _src = await org_grade_price_piasters(session, organization_id, grade)
    created = skipped = 0
    notify_items = []
    for student in students:
        if student.id in existing:
            skipped += 1
            continue
        amount = prices[student.grade_level]
        fee = Fee(organization_id=organization_id, student_id=student.id, amount=amount, currency="EGP", due_date=due_date, description=description)
        session.add(fee)
        notify_items.append((student.id, f"رسوم جديدة — {_format_egp(amount)}", f"تم تسجيل رسوم {_format_egp(amount)} على {student.full_name}", fee.id))
        created += 1
    await session.flush()
    await _notify_students_and_parents_batch(session, organization_id=organization_id, type="fee_due", entity_type="fee", items=notify_items)
    await log_audit(session, action="fees.bulk_created", actor_user_id=user.id, organization_id=organization_id, target_type="fee", target_id=None, details={"created": created, "skipped": skipped, "description": description})
    await session.commit()
    return {"created": created, "skipped": skipped, "total_students": len(students)}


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
    allowed, show_amounts = await _finance_read_scope(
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
    base, paid_col, waived_col = _fees_paid_query(organization_id)
    if allowed is not None:
        base = base.where(Fee.student_id.in_(allowed))
    if student_id is not None:
        base = base.where(Fee.student_id == student_id)
    if status is not None:
        # Phase 20A: settled = paid + waived (a waived fee is paid).
        settled_col = paid_col + waived_col
        status_expr = case(
            (settled_col >= Fee.amount, "paid"),
            (settled_col > 0, "partial"),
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
            base.order_by(Fee.created_at.desc(), Fee.id.desc())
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
            _fee_out(
                fee, int(paid), names.get(fee.student_id), int(waived),
                show_amounts=show_amounts,
            )
            for fee, paid, waived in rows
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
    allowed, show_amounts = await _finance_read_scope(
        session, user=user, organization_id=organization_id
    )
    fee = await load_org_row(session, Fee, fee_id, organization_id)
    if allowed is not None and fee.student_id not in allowed:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to access financial data.",
        )
    # Lock the fee row BEFORE reading the balance (gap-audit fix):
    # computing the balance first let two concurrent waivers both
    # pass the <= balance check and waive more than was owed.
    await session.execute(
        select(Fee)
        .where(Fee.id == fee.id, Fee.organization_id == organization_id)
        .with_for_update()
    )
    paid_map = await _fee_paid_map(session, organization_id, [fee.id])
    names = await _student_names(session, organization_id, {fee.student_id})
    sums = paid_map.get(fee.id, {"paid": 0, "waived": 0})
    return _fee_out(
        fee, sums["paid"], names.get(fee.student_id), sums["waived"],
        show_amounts=show_amounts,
    )


async def create_online_checkout(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    fee_id: uuid.UUID,
    gateway=None,
    idempotency_key: str | None = None,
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
    if idempotency_key:
        # Dec 13 audit: a retried checkout POST (double tap, network
        # retry) replays the original intent/URL; the same key on a
        # different fee/org is a 409, never a second payable checkout.
        existing_intent = (
            await session.execute(
                select(PaymentIntent).where(
                    PaymentIntent.idempotency_key == idempotency_key
                )
            )
        ).scalar_one_or_none()
        if existing_intent is not None:
            if (
                existing_intent.organization_id != organization_id
                or existing_intent.fee_id != fee_id
            ):
                raise ApiError(
                    409,
                    "conflict",
                    "Idempotency-Key was already used for a "
                    "different checkout.",
                )
            return {
                "payment_intent_id": existing_intent.id,
                "fee_id": existing_intent.fee_id,
                "amount": existing_intent.amount,
                "currency": existing_intent.currency,
                "gateway": existing_intent.gateway,
                "payment_url": existing_intent.payment_url,
                "gateway_order_id": existing_intent.gateway_order_id,
            }
    remaining = fee_out["balance"]
    if remaining is None:
        # Dec 12: supervision is status-only — checkout carries the
        # amount, so only owner / student / parent may start one.
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to access financial data.",
        )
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
    except GatewayMisconfigured as exc:
        # No real gateway configured: honest 503, no fake link,
        # no intent row (the gateway is called before it is made).
        # Provider/config details stay server-side.
        logger.warning("payment gateway not configured: %s", type(exc).__name__)
        raise ApiError(
            503,
            "payment_gateway_not_configured",
            "Online payments are not configured.",
        ) from exc
    except GatewayError as exc:
        logger.warning("payment gateway failed: %s", type(exc).__name__)
        raise ApiError(
            502, "gateway_error", "Payment gateway failed. Try again later."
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
        idempotency_key=idempotency_key or None,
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


# --- Paymob webhook state machine (Phase 17 Step 4) -----------------------

# Payment-intent status machine. A payment intent is one online
# checkout attempt; its status is bookkeeping, never money. The
# money itself lives only in append-only Payment rows.
# - pending: checkout created, no final answer from the gateway yet.
# - succeeded: a VERIFIED successful payment was recorded (terminal).
# - failed: the gateway said the payment failed (retryable — the
#   customer may try again with a NEW transaction on the same order,
#   which is why failed is not terminal).
# - needs_review: the money's state is unclear (amount mismatch, or
#   Paymob's own records disagree with the webhook). A human must
#   look before anything is recorded; a retry with a matching amount
#   can still succeed it, but a failure never clears the hold.
# - cancelled: the checkout was abandoned (terminal).
# Out of a terminal state (succeeded / cancelled) there is NO
# transition — a later webhook for the same order is recorded in
# webhook_events and held for manual review, never auto-applied.
_PAYMENT_INTENT_TRANSITIONS: dict[str, set[str]] = {
    "pending": {"succeeded", "failed", "needs_review", "cancelled"},
    "failed": {"succeeded", "needs_review", "cancelled"},
    "needs_review": {"succeeded", "cancelled"},
    "succeeded": set(),
    "cancelled": set(),
}

# Webhook-event outcomes that are final: a redelivery of the same
# transaction in the same state is a duplicate and is answered
# already_processed without re-applying anything. The non-terminal
# outcomes (received / pending / verification_failed) mean "not
# decided yet" — a redelivery must be processed again.
_WEBHOOK_TERMINAL_OUTCOMES = {
    "succeeded",
    "already_processed",
    "failed",
    "amount_mismatch",
    "verification_mismatch",
    "verification_not_found",
    "refunded",
    "voided",
    "needs_review",
    "unknown_order",
    "malformed",
    "unsupported_type",
    "rejected_invalid_signature",
}


def _can_transition_intent(intent: PaymentIntent, new_status: str) -> bool:
    """True when the intent may move to `new_status` (same status is
    a no-op, always allowed; terminal states allow nothing)."""
    if intent.status == new_status:
        return True
    return new_status in _PAYMENT_INTENT_TRANSITIONS.get(
        intent.status, set()
    )


def _transition_intent(intent: PaymentIntent, new_status: str) -> None:
    """Move an intent to `new_status` or raise 409 (illegal
    transition out of a terminal state, or out of a review hold).
    Same-status is a no-op."""
    if intent.status == new_status:
        return
    if not _can_transition_intent(intent, new_status):
        raise ApiError(
            409,
            "conflict",
            f"Payment intent cannot move from {intent.status} "
            f"to {new_status}.",
        )
    intent.status = new_status


def _webhook_state(event: dict) -> tuple[bool, bool, bool, bool]:
    """The transaction state one webhook delivery reports, as a
    comparable tuple: (success, pending, is_refunded, is_voided)."""
    return (
        bool(event.get("success")),
        bool(event.get("pending")),
        bool(event.get("is_refunded")),
        bool(event.get("is_voided")),
    )


async def _record_webhook_event(
    session: AsyncSession,
    *,
    gateway: str,
    organization_id: uuid.UUID | None,
    transaction_id: str | None,
    order_id: str | None,
    raw_payload: dict,
    signature_valid: bool,
    outcome: str,
    error: str | None = None,
) -> WebhookEvent | None:
    """Insert one webhook_events row (best-effort). A duplicate
    (same gateway + transaction id, signature valid) is ignored —
    the first row wins — so concurrent redeliveries can never
    create a second event row. Returns the row, or None when a
    duplicate already existed. The row is FLUSHED (savepoint) but
    NOT committed: the caller owns the commit, so the event lands
    in the same transaction as the payment it describes — except
    on the reject paths (bad signature, unknown order), where the
    caller commits immediately so the audit survives the 4xx."""
    row = WebhookEvent(
        organization_id=organization_id,
        gateway=gateway,
        gateway_transaction_id=transaction_id,
        gateway_order_id=order_id,
        raw_payload=raw_payload,
        signature_valid=signature_valid,
        outcome=outcome,
        error=error,
    )
    session.add(row)
    try:
        async with session.begin_nested():
            await session.flush()
    except IntegrityError:
        # A concurrent delivery stored this transaction first.
        session.expunge(row)
        return None
    return row


async def _find_webhook_event(
    session: AsyncSession, *, gateway: str, transaction_id: str
) -> WebhookEvent | None:
    """The verified event row for one gateway transaction id, if a
    previous delivery stored one."""
    return (
        await session.execute(
            select(WebhookEvent).where(
                WebhookEvent.gateway == gateway,
                WebhookEvent.gateway_transaction_id == transaction_id,
                WebhookEvent.signature_valid.is_(True),
            )
        )
    ).scalar_one_or_none()


async def _handle_invoice_webhook(
    session: AsyncSession,
    *,
    chosen,
    payload: dict,
    event: dict,
    invoice: SubscriptionInvoice,
) -> dict:
    """Settle a subscription invoice from a VERIFIED Paymob webhook
    (Dec 13 money audit). Same trust chain as the fee path — HMAC
    already verified by the caller, then server-to-server inquiry,
    amount/currency must match the invoice snapshot — then
    billing.settle_invoice_paid renews (stacking) in the SAME commit
    as the webhook event + audit. Refund/void/failed/pending never
    renew and never auto-reverse; a paid invoice replayed with the
    same transaction is already_processed, with a NEW transaction it
    is held needs_review (possible double charge, human decides)."""
    from app import billing as billing_service

    incoming_state = _webhook_state(event)
    stored = await _find_webhook_event(
        session,
        gateway=chosen.name,
        transaction_id=event["gateway_transaction_id"],
    )
    if stored is not None and stored.outcome in _WEBHOOK_TERMINAL_OUTCOMES:
        stored_state = (
            stored.last_success,
            stored.last_pending,
            stored.last_is_refunded,
            stored.last_is_voided,
        )
        if stored_state == incoming_state:
            await session.commit()
            result: dict = {"status": "already_processed"}
            if invoice.status == "paid":
                result["invoice_id"] = invoice.id
            return result
    if stored is None:
        stored = await _record_webhook_event(
            session,
            gateway=chosen.name,
            organization_id=invoice.organization_id,
            transaction_id=event["gateway_transaction_id"],
            order_id=event["gateway_order_id"],
            raw_payload=payload,
            signature_valid=True,
            outcome="received",
        )
        if stored is None:
            stored = await _find_webhook_event(
                session,
                gateway=chosen.name,
                transaction_id=event["gateway_transaction_id"],
            )
    if stored is not None:
        stored.last_success, stored.last_pending = (
            incoming_state[0],
            incoming_state[1],
        )
        stored.last_is_refunded, stored.last_is_voided = (
            incoming_state[2],
            incoming_state[3],
        )
        stored.raw_payload = payload
        stored.organization_id = invoice.organization_id
    try:
        verified = await chosen.verify_transaction(
            event["gateway_transaction_id"]
        )
    except GatewayError as exc:
        if stored is not None:
            stored.outcome = "verification_failed"
            stored.error = str(exc)[:500]
        await session.commit()
        raise ApiError(
            502,
            "gateway_error",
            "Could not verify the transaction with Paymob; "
            "the webhook will be retried.",
        ) from exc
    if verified is None or (
        verified["success"] != event["success"]
        or verified["pending"] != event["pending"]
        or verified["amount_piasters"] != event["amount_piasters"]
        or verified["currency"] != event["currency"]
        or verified["gateway_order_id"] != event["gateway_order_id"]
        or verified["is_refunded"] != event["is_refunded"]
        or verified["is_voided"] != event["is_voided"]
    ):
        if stored is not None:
            stored.outcome = (
                "verification_not_found"
                if verified is None
                else "verification_mismatch"
            )
        await session.commit()
        return {"status": "verification_mismatch"}
    if event["is_refunded"] or event["is_voided"]:
        outcome = "refunded" if event["is_refunded"] else "voided"
        if stored is not None:
            stored.outcome = outcome
        await session.commit()
        return {"status": outcome}
    if event["pending"]:
        if stored is not None:
            stored.outcome = "pending"
        await session.commit()
        return {"status": "pending"}
    if not event["success"]:
        if stored is not None:
            stored.outcome = "failed"
        await session.commit()
        return {"status": "failed"}
    if (
        event["amount_piasters"] != invoice.amount_piasters
        or event["currency"] != invoice.currency
    ):
        if stored is not None:
            stored.outcome = "amount_mismatch"
        await session.commit()
        return {"status": "amount_mismatch"}
    if invoice.status == "paid":
        # New transaction paying an already-paid invoice: possible
        # double charge. Hold for a human; never extend twice.
        if stored is not None:
            stored.outcome = "needs_review"
        await session.commit()
        return {"status": "needs_review", "invoice_id": invoice.id}
    if invoice.status == "void":
        if stored is not None:
            stored.outcome = "needs_review"
        await session.commit()
        return {"status": "needs_review", "invoice_id": invoice.id}
    if getattr(invoice, "kind", "subscription") == "whatsapp_addon":
        # Add-on invoices have no gateway checkout by design; a
        # gateway payment naming one is held for a human, never
        # auto-activated (owner rule: admin-confirmed manual rail).
        if stored is not None:
            stored.outcome = "needs_review"
        await session.commit()
        return {"status": "needs_review", "invoice_id": invoice.id}
    result = await billing_service.settle_invoice_paid(
        session,
        invoice=invoice,
        provider=chosen.name,
        gateway_transaction_id=event["gateway_transaction_id"],
    )
    if stored is not None:
        stored.outcome = (
            "succeeded"
            if result["status"] == "succeeded"
            else "already_processed"
        )
    await session.commit()
    return result


async def handle_paymob_webhook(
    session: AsyncSession,
    payload: dict,
    *,
    gateway=None,
    signature: str | None = None,
) -> dict:
    """Handle one Paymob transaction webhook (POST
    /payments/webhooks/paymob). The callback is trusted ONLY after
    its HMAC signature verifies — otherwise anyone could forge a
    "payment succeeded" message. The signature arrives as the
    ``hmac`` QUERY PARAMETER (``?hmac=<hex>``, Paymob's documented
    scheme); `signature` is that value, falling back to a "hmac"
    key in the JSON body for backwards compatibility.

    Steps: verify HMAC (401 on mismatch, audited) → reject
    non-TRANSACTION callbacks (422) → parse (422 on malformed) →
    find the intent by the gateway order id (locked FOR UPDATE, so
    concurrent duplicate webhooks serialize) → if this transaction
    id was already processed in the same state, return
    already_processed (idempotent replay) → ask Paymob itself what
    happened to the transaction (server-to-server verification;
    a failure to check is a 502 and the intent stays pending so
    Paymob's redelivery can retry) → if Paymob's records disagree
    with the webhook, hold for manual review (needs_review, never
    auto-activate) → otherwise apply the transaction state:
    pending stays pending, failed marks failed, refunded/voided is
    recorded for a human (never auto-reversed), amount mismatch is
    held, and a verified success records the money as an append-only
    Payment row (method "online", idempotency key
    ``paymob:<transaction id>``) with an audit log entry and the
    payment-received notification, and marks the intent succeeded —
    payment row + audit + notification + intent + webhook event in
    ONE commit, so a crash mid-processing is recoverable: either
    nothing persisted (Paymob redelivers) or everything did (the
    redelivery finds the event row and answers already_processed).

    The money was already taken by Paymob, so it MUST be recorded
    even if the org's subscription would block a manual write (a
    gateway payment is an external settlement, not a user write) —
    the Payment row is therefore created directly here, with the
    same guards as ``record_payment`` (fee locked FOR UPDATE,
    append-only, audit log, notification). The org's SaaS
    subscription is NEVER changed by a webhook: fee payments are
    student→teacher money, while subscription activation is a
    SUPER_ADMIN decision (``change_subscription``). ``gateway`` is
    for tests (a fake); production uses ``get_payment_gateway()``."""
    chosen = gateway if gateway is not None else get_payment_gateway()
    if not isinstance(payload, dict):
        raise ApiError(
            422, "validation_error", "Webhook payload must be an object."
        )
    obj = payload.get("obj")
    obj = obj if isinstance(obj, dict) else {}
    transaction_id = (
        str(obj["id"]) if obj.get("id") is not None else None
    )
    order = obj.get("order")
    order_id = (
        str(order["id"])
        if isinstance(order, dict) and order.get("id") is not None
        else None
    )
    # A card-token callback (type TOKEN) is not a payment: reject it
    # explicitly instead of misreading it as a forged transaction.
    if payload.get("type") not in (None, "TRANSACTION"):
        await _record_webhook_event(
            session,
            gateway=chosen.name,
            organization_id=None,
            transaction_id=transaction_id,
            order_id=order_id,
            raw_payload=payload,
            signature_valid=False,
            outcome="unsupported_type",
            error=f"unsupported webhook type: {payload.get('type')!r}",
        )
        await session.commit()
        raise ApiError(
            422,
            "validation_error",
            "Unsupported webhook type (only TRANSACTION is handled).",
        )
    effective_signature = (
        signature if signature is not None else payload.get("hmac")
    )
    if not chosen.verify_webhook_signature(payload, effective_signature):
        await _record_webhook_event(
            session,
            gateway=chosen.name,
            organization_id=None,
            transaction_id=transaction_id,
            order_id=order_id,
            raw_payload=payload,
            signature_valid=False,
            outcome="rejected_invalid_signature",
        )
        await session.commit()
        logger.warning(
            "paymob webhook rejected: invalid signature",
            extra={
                "gateway_order_id": order_id,
                "gateway_transaction_id": transaction_id,
            },
        )
        raise ApiError(
            401, "unauthorized", "Invalid webhook signature."
        )
    try:
        event = chosen.parse_webhook(payload)
    except GatewayError as exc:
        await _record_webhook_event(
            session,
            gateway=chosen.name,
            organization_id=None,
            transaction_id=transaction_id,
            order_id=order_id,
            raw_payload=payload,
            signature_valid=True,
            outcome="malformed",
            error=str(exc)[:500],
        )
        await session.commit()
        raise ApiError(
            422, "validation_error", f"Malformed webhook: {exc}"
        ) from exc
    if not event["gateway_order_id"]:
        await _record_webhook_event(
            session,
            gateway=chosen.name,
            organization_id=None,
            transaction_id=transaction_id,
            order_id=order_id,
            raw_payload=payload,
            signature_valid=True,
            outcome="malformed",
            error="webhook has no order id",
        )
        await session.commit()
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
            # Exact gateway match wins if two gateways ever reuse an
            # order id (Dec 13 audit); order-id-only fallback keeps
            # legacy/fake-gateway intents routable.
            .order_by(
                (PaymentIntent.gateway == chosen.name).desc()
            )
            .with_for_update()
        )
    ).scalars().first()
    if intent is None:
        # Dec 13 audit: the same Paymob integration also settles
        # subscription invoices (teacher->platform money). Route by
        # gateway order id to exactly one of fee intent / invoice.
        invoice = (
            await session.execute(
                select(SubscriptionInvoice)
                .where(
                    SubscriptionInvoice.gateway_order_id
                    == event["gateway_order_id"]
                )
                .order_by(
                    (
                        SubscriptionInvoice.gateway == chosen.name
                    ).desc()
                )
                .with_for_update()
            )
        ).scalars().first()
        if invoice is not None:
            return await _handle_invoice_webhook(
                session,
                chosen=chosen,
                payload=payload,
                event=event,
                invoice=invoice,
            )
        await _record_webhook_event(
            session,
            gateway=chosen.name,
            organization_id=None,
            transaction_id=transaction_id,
            order_id=event["gateway_order_id"],
            raw_payload=payload,
            signature_valid=True,
            outcome="unknown_order",
        )
        await session.commit()
        raise ApiError(404, "not_found", "Unknown gateway order.")
    incoming_state = _webhook_state(event)
    stored = await _find_webhook_event(
        session,
        gateway=chosen.name,
        transaction_id=event["gateway_transaction_id"],
    )
    if stored is not None and stored.outcome in _WEBHOOK_TERMINAL_OUTCOMES:
        stored_state = (
            stored.last_success,
            stored.last_pending,
            stored.last_is_refunded,
            stored.last_is_voided,
        )
        if stored_state == incoming_state:
            # Same transaction, same state, already decided: a
            # duplicate delivery. Answer without re-applying.
            await session.commit()
            result: dict = {"status": "already_processed"}
            if stored.outcome == "succeeded":
                existing_payment = (
                    await session.execute(
                        select(Payment).where(
                            Payment.idempotency_key
                            == f"paymob:{event['gateway_transaction_id']}"
                        )
                    )
                ).scalar_one_or_none()
                if existing_payment is not None:
                    result["payment_id"] = existing_payment.id
            return result
        # Same transaction id, CHANGED state (Paymob reuses the id
        # when a transaction is later refunded or voided): fall
        # through and handle the new state below, reusing the row.
    if stored is None:
        stored = await _record_webhook_event(
            session,
            gateway=chosen.name,
            organization_id=intent.organization_id,
            transaction_id=event["gateway_transaction_id"],
            order_id=event["gateway_order_id"],
            raw_payload=payload,
            signature_valid=True,
            outcome="received",
        )
        if stored is None:
            # Lost a race with a concurrent delivery: re-read it.
            stored = await _find_webhook_event(
                session,
                gateway=chosen.name,
                transaction_id=event["gateway_transaction_id"],
            )
    if stored is not None:
        stored.last_success, stored.last_pending = incoming_state[0], incoming_state[1]
        stored.last_is_refunded, stored.last_is_voided = (
            incoming_state[2],
            incoming_state[3],
        )
        stored.raw_payload = payload
    # Keep the last webhook on the intent too (after the event row
    # is stored, so a savepoint rollback on a duplicate insert
    # cannot silently drop this update).
    intent.webhook_payload = payload
    # Server-to-server verification: never record money on the
    # webhook's claim alone — re-ask Paymob for the transaction.
    try:
        verified = await chosen.verify_transaction(
            event["gateway_transaction_id"]
        )
    except GatewayError as exc:
        if stored is not None:
            stored.outcome = "verification_failed"
            stored.error = str(exc)[:500]
        await session.commit()
        raise ApiError(
            502,
            "gateway_error",
            "Could not verify the transaction with Paymob; "
            "the webhook will be retried.",
        ) from exc
    if verified is None:
        # Paymob has no such transaction. The HMAC proves the
        # webhook came from Paymob, so this is a discrepancy to
        # hold — not a retryable error and never an activation.
        if stored is not None:
            stored.outcome = "verification_not_found"
        if _can_transition_intent(intent, "needs_review"):
            _transition_intent(intent, "needs_review")
        await session.commit()
        return {"status": "verification_mismatch"}
    if (
        verified["success"] != event["success"]
        or verified["pending"] != event["pending"]
        or verified["amount_piasters"] != event["amount_piasters"]
        or verified["currency"] != event["currency"]
        or verified["gateway_order_id"] != event["gateway_order_id"]
        or verified["is_refunded"] != event["is_refunded"]
        or verified["is_voided"] != event["is_voided"]
    ):
        # Paymob's own records disagree with the webhook. Hold for
        # a human; never record money on a disputed claim.
        if stored is not None:
            stored.outcome = "verification_mismatch"
        if _can_transition_intent(intent, "needs_review"):
            _transition_intent(intent, "needs_review")
        await session.commit()
        return {"status": "verification_mismatch"}
    # Webhook and Paymob agree. Apply the transaction state.
    if event["is_refunded"] or event["is_voided"]:
        # The money was taken back at Paymob. This is a SIGNAL for
        # the owner to record a reversal row (append-only, manual
        # decision) — the handler never auto-reverses money.
        outcome = "refunded" if event["is_refunded"] else "voided"
        if stored is not None:
            stored.outcome = outcome
        if intent.status not in ("succeeded", "cancelled", "needs_review"):
            # Nothing was recorded for this checkout yet, so the
            # refund/void simply fails it. A review hold stays a hold.
            _transition_intent(intent, "failed")
        await session.commit()
        return {"status": outcome}
    if event["pending"]:
        # Still processing at Paymob: leave the intent pending.
        # Paymob will send the final state later.
        if stored is not None:
            stored.outcome = "pending"
        await session.commit()
        return {"status": "pending"}
    if not event["success"]:
        if stored is not None:
            stored.outcome = "failed"
        if _can_transition_intent(intent, "failed"):
            _transition_intent(intent, "failed")
        await session.commit()
        return {"status": "failed"}
    if (
        event["amount_piasters"] != intent.amount
        or event["currency"] != intent.currency
    ):
        # The customer paid a different amount than the checkout
        # asked for. The money is NOT recorded — the payload is
        # kept on the intent and in webhook_events for the owner
        # to investigate.
        if stored is not None:
            stored.outcome = "amount_mismatch"
        if _can_transition_intent(intent, "needs_review"):
            _transition_intent(intent, "needs_review")
        await session.commit()
        return {"status": "amount_mismatch"}
    if intent.status in ("succeeded", "cancelled"):
        # This order already reached a terminal state, but a NEW
        # transaction claims to have paid it. Never record a second
        # payment automatically — hold for manual review.
        if stored is not None:
            stored.outcome = "needs_review"
        await session.commit()
        return {"status": "needs_review"}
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
        _transition_intent(intent, "succeeded")
        intent.gateway_transaction_id = event["gateway_transaction_id"]
        if stored is not None:
            stored.outcome = "already_processed"
        await session.commit()
        return {"status": "already_processed", "payment_id": existing.id}
    try:
        fee = await load_org_row(
            session, Fee, intent.fee_id, intent.organization_id
        )
    except ApiError:
        # Fee gone (deleted org data): hold, never 500-loop Paymob.
        if stored is not None:
            stored.outcome = "needs_review"
        if _can_transition_intent(intent, "needs_review"):
            _transition_intent(intent, "needs_review")
        await session.commit()
        return {"status": "needs_review"}
    await session.execute(
        select(Fee)
        .where(
            Fee.id == fee.id,
            Fee.organization_id == intent.organization_id,
        )
        .with_for_update()
    )
    # Dec 13 audit: two checkouts for one fee (double tap without an
    # idempotency key, manual payment landing first) must not
    # overpay it. Money was taken, so hold for a human refund/
    # reversal decision instead of recording past the fee total.
    already_paid = (
        await session.execute(
            select(func.coalesce(func.sum(Payment.amount), 0)).where(
                Payment.organization_id == intent.organization_id,
                Payment.fee_id == fee.id,
            )
        )
    ).scalar_one()
    if int(already_paid) + event["amount_piasters"] > fee.amount:
        if stored is not None:
            stored.outcome = "needs_review"
            stored.error = "settlement would overpay the fee"
        if _can_transition_intent(intent, "needs_review"):
            _transition_intent(intent, "needs_review")
        await session.commit()
        return {"status": "needs_review"}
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
    if received_by is None:
        # Payment.received_by is NOT NULL; crashing here would make
        # Paymob retry forever. Hold for a human instead.
        if stored is not None:
            stored.outcome = "needs_review"
            stored.error = "no owner/requester to attribute payment"
        if _can_transition_intent(intent, "needs_review"):
            _transition_intent(intent, "needs_review")
        await session.commit()
        return {"status": "needs_review"}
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
    _transition_intent(intent, "succeeded")
    intent.gateway_transaction_id = event["gateway_transaction_id"]
    if stored is not None:
        stored.outcome = "succeeded"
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
    role = await _finance_scope(
        session, user=user, organization_id=organization_id
    )
    # Phase 14: a suspended/cancelled subscription blocks every write.
    await require_writes_allowed(session, organization_id)
    fee = await load_org_row(session, Fee, fee_id, organization_id)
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
    # Idempotency check AFTER the fee lock: a concurrent identical
    # replay (double-tap/retry racing the original) then sees the
    # winner's committed row and returns it, instead of both
    # missing a pre-lock check and the loser hitting the UNIQUE
    # constraint as a 409.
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
            # Gap-audit fix: a replay must be the SAME payment. The
            # same key with a different fee/amount/method/currency/
            # reversal is a client bug — 409, never silently return
            # the first payment as if the second one landed.
            if (
                existing.fee_id != fee.id
                or existing.amount != amount
                or existing.method != method
                or existing.currency != currency
                or existing.reversal_of != reversal_of
            ):
                raise ApiError(
                    409, "conflict",
                    "idempotency_key was already used for a "
                    "different payment.",
                )
            names = await _student_names(
                session, organization_id, {existing.student_id}
            )
            return (
                _payment_out(
                    existing, names.get(existing.student_id),
                    show_amounts=role == "ORGANIZATION_OWNER",
                ),
                False,
            )
    if original is not None:
        await session.execute(
            select(Payment).where(Payment.id == original.id).with_for_update()
        )
        # Security gate C: a reversal may only undo real money that
        # actually arrived — never a waiver/reversal row, and the
        # cumulative reversed total may not exceed the original.
        if original.amount <= 0 or original.method == "waiver":
            raise ApiError(
                422, "validation_error",
                "reversal_of must reference a positive payment.",
            )
        already_reversed = (
            await session.execute(
                select(func.coalesce(func.sum(-Payment.amount), 0)).where(
                    Payment.organization_id == organization_id,
                    Payment.reversal_of == original.id,
                )
            )
        ).scalar_one()
        if int(already_reversed) + (-amount) > original.amount:
            raise ApiError(
                422, "validation_error",
                "Reversal exceeds the original payment amount.",
            )
    if currency != fee.currency:
        raise ApiError(
            422, "validation_error",
            "Payment currency must match the fee currency.",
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
    return _payment_out(
        payment, names.get(payment.student_id),
        show_amounts=role == "ORGANIZATION_OWNER",
    ), True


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
    allowed, show_amounts = await _finance_read_scope(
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
                Payment.received_at.desc(),
                Payment.created_at.desc(),
                Payment.id.desc(),
            )
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).scalars().all()
    names = await _student_names(
        session, organization_id, {p.student_id for p in rows}
    )
    return (
        [
            _payment_out(
                p, names.get(p.student_id), show_amounts=show_amounts
            )
            for p in rows
        ],
        total,
    )


async def arrears(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    sort: str = "due",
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
    allowed, show_amounts = await _finance_read_scope(
        session, user=user, organization_id=organization_id
    )
    if allowed is not None and not allowed:
        return [], 0, 0 if show_amounts else None
    base, paid_col, waived_col = _fees_paid_query(organization_id)
    if allowed is not None:
        base = base.where(Fee.student_id.in_(allowed))
    balance_col = Fee.amount - paid_col - waived_col
    base = base.where(balance_col > 0)
    # One aggregate pass for count + outstanding (was two full
    # scans of the fees/payments join).
    sub = base.subquery()
    total, total_outstanding = (
        await session.execute(
            select(
                func.count(),
                func.coalesce(
                    func.sum(sub.c.amount - sub.c.paid - sub.c.waived), 0
                ),
            ).select_from(sub)
        )
    ).one()
    order = (
        (balance_col.desc(), Fee.due_date.asc().nulls_last())
        if sort == "amount"
        else (Fee.due_date.asc().nulls_last(), balance_col.desc())
    )
    rows = (
        await session.execute(
            base.order_by(*order, Fee.created_at.desc(), Fee.id.desc())
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).all()
    fees = [row[0] for row in rows]
    names = await _student_names(
        session, organization_id, {f.student_id for f in fees}
    )
    # Phase 20A: the parent's number + WhatsApp opt-in, so the
    # arrears list can offer a one-tap WhatsApp reminder per late
    # payer (a wa.me deep link — WhatsApp is not built as a
    # notification channel, so the reminder is a manual tap).
    contacts = await _student_parent_contacts(
        session, organization_id, {f.student_id for f in fees}
    )
    today = date.today()
    items = []
    for fee, paid, waived in rows:
        paid = int(paid)
        waived = int(waived)
        days_overdue = None
        if fee.due_date is not None:
            days_overdue = max(0, (today - fee.due_date).days)
        parent_phone, opted_in = contacts.get(
            fee.student_id, (None, False)
        )
        row = {
                "fee_id": fee.id,
                "student_id": fee.student_id,
                "student_name": names.get(fee.student_id),
                "parent_phone": parent_phone,
                "parent_whatsapp_opted_in": opted_in,
                "amount": fee.amount,
                "paid": paid,
                "waived": waived,
                "balance": fee.amount - paid - waived,
                "due_date": fee.due_date,
                "days_overdue": days_overdue,
                # Wave 2c: arrears distinguishes unpaid / partial /
                # overdue (past due date with a balance) — same
                # vocabulary as the fee status enum.
                "status": (
                    "overdue"
                    if fee.due_date is not None and fee.due_date < today
                    else _derive_fee_status(fee.amount, paid, waived)
                ),
            }
        items.append(row if show_amounts else redact_money(row))
    return (
        items,
        total,
        int(total_outstanding) if show_amounts else None,
    )


async def _student_parent_contacts(
    session: AsyncSession,
    organization_id: uuid.UUID,
    student_ids: set[uuid.UUID],
) -> dict[uuid.UUID, tuple[str | None, bool]]:
    """Phase 20A: (parent_phone, parent_whatsapp_opted_in) per
    student — one query for a page of arrears rows."""
    if not student_ids:
        return {}
    rows = (
        await session.execute(
            select(
                Student.id,
                Student.parent_phone,
                Student.parent_whatsapp_opted_in,
            ).where(
                Student.organization_id == organization_id,
                Student.id.in_(student_ids),
            )
        )
    ).all()
    return {row[0]: (row[1], bool(row[2])) for row in rows}


async def collection_history(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID | None = None,
    group_id: uuid.UUID | None = None,
    method: str | None = None,
    status: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[dict], int, int]:
    """All payments in the organization, newest first
    (GET /finance/collection-history). OWNER/ADMIN see all; STUDENT
    sees only their own payments, PARENT only their linked children's
    (Phase 13 rule 4 change). Returns (items, total, total_collected)
    where total_collected is the sum of real-money payment amounts
    (piasters) in the filtered set — reversals count negative, so it
    is the net collected amount, scoped to the caller; waiver rows
    are excluded (a waiver is not money in — Phase 20A)."""
    allowed, show_amounts = await _finance_read_scope(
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
        return [], 0, 0 if show_amounts else None
    if method is not None:
        method = _validate_method(method)
    base = scoped_select(Payment, organization_id)
    if allowed is not None:
        base = base.where(Payment.student_id.in_(allowed))
    if student_id is not None:
        base = base.where(Payment.student_id == student_id)
    if method is not None:
        base = base.where(Payment.method == method)
    if group_id is not None:
        base = base.where(
            Payment.student_id.in_(
                select(GroupEnrollment.student_id).where(
                    GroupEnrollment.organization_id == organization_id,
                    GroupEnrollment.group_id == group_id,
                )
            )
        )
    if status is not None:
        if status == "waiver":
            base = base.where(Payment.method == "waiver")
        elif status == "reversed":
            base = base.where(Payment.reversal_of.is_not(None))
        elif status == "recorded":
            base = base.where(
                Payment.method != "waiver",
                Payment.reversal_of.is_(None),
            )
        else:
            raise ApiError(
                422, "validation_error",
                "status must be recorded, reversed or waiver.",
            )
    if date_from is not None:
        base = base.where(
            Payment.received_at
            >= datetime.combine(date_from, time.min, tzinfo=UTC)
        )
    if date_to is not None:
        base = base.where(
            Payment.received_at
            < datetime.combine(
                date_to + timedelta(days=1), time.min, tzinfo=UTC
            )
        )
    total = (
        await session.execute(
            select(func.count()).select_from(base.subquery())
        )
    ).scalar_one()
    # Phase 20A: the net collected amount counts real money only —
    # waiver rows are not money in (they reduce what is owed, they
    # are not collected). The items list still shows them.
    collected_base = base.where(Payment.method != "waiver")
    sub = collected_base.subquery()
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
        [
            _payment_out(
                p, names.get(p.student_id), show_amounts=show_amounts
            )
            for p in rows
        ],
        total,
        int(total_collected) if show_amounts else None,
    )


# --- Phase 20A: waive, receipt, monthly summary --------------------------

async def waive_fee(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    fee_id: uuid.UUID,
    amount: int | None = None,
    reason: str,
) -> dict:
    """Phase 20A: discount / waive a fee (e.g. a free month).
    Append-only, like every other money correction: the waiver is a
    NEGATIVE payment row (method='waiver', amount=-waived) — the fee
    row is never edited and never deleted. A waiver is NOT a
    reversal: it does not point at an earlier payment
    (reversal_of stays NULL), so record_payment's "negative needs
    reversal_of" rule does not apply here; this function writes the
    row directly and validates its own rules instead.

    - ``amount`` omitted = waive the whole remaining balance.
    - ``amount`` must be > 0 and <= the fee's remaining balance
      (waiving more than is owed is a 422).
    - ``reason`` is required (a free month needs a reason on the
      record) and is kept in the audit log.
    Returns the waiver payment row (via _payment_out).
    Dec 12: waiving is a money decision — OWNER only."""
    await _owner_only_scope(
        session, user=user, organization_id=organization_id
    )
    await require_writes_allowed(session, organization_id)
    fee = await load_org_row(session, Fee, fee_id, organization_id)
    # Lock BEFORE reading the balance: without this, two concurrent
    # waivers (or a waiver racing a payment confirmation) could both
    # pass the <= balance check and waive more than was owed.
    await session.execute(
        select(Fee)
        .where(Fee.id == fee.id, Fee.organization_id == organization_id)
        .with_for_update()
    )
    await session.refresh(fee)
    clean_reason = (reason or "").strip()
    if not clean_reason:
        raise ApiError(
            422, "validation_error", "reason is required for a waiver."
        )
    if len(clean_reason) > 200:
        raise ApiError(
            422,
            "validation_error",
            "reason must be at most 200 characters.",
        )
    paid_map = await _fee_paid_map(session, organization_id, [fee.id])
    sums = paid_map.get(fee.id, {"paid": 0, "waived": 0})
    paid = sums["paid"]
    waived = sums["waived"]
    balance = fee.amount - paid - waived
    if balance <= 0:
        raise ApiError(
            422,
            "validation_error",
            "This fee has no remaining balance to waive.",
        )
    waive_amount = balance if amount is None else amount
    if isinstance(waive_amount, bool) or not isinstance(waive_amount, int):
        raise ApiError(
            422,
            "validation_error",
            "amount must be an integer number of piasters.",
        )
    if waive_amount <= 0 or waive_amount > balance:
        raise ApiError(
            422,
            "validation_error",
            "amount must be greater than 0 and at most the remaining balance.",
        )
    waiver = Payment(
        organization_id=organization_id,
        fee_id=fee.id,
        student_id=fee.student_id,
        amount=-waive_amount,
        currency=fee.currency,
        method="waiver",
        received_by=user.id,
        reversal_of=None,
    )
    session.add(waiver)
    await session.flush()
    await log_audit(
        session,
        action="fees.waived",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="fee",
        target_id=fee.id,
        details={
            "student_id": str(fee.student_id),
            "amount": waive_amount,
            "reason": clean_reason,
            "payment_id": str(waiver.id),
        },
    )
    await session.commit()
    await session.refresh(waiver)
    names = await _student_names(
        session, organization_id, {waiver.student_id}
    )
    return _payment_out(waiver, names.get(waiver.student_id))


async def fee_receipt(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    fee_id: uuid.UUID,
) -> dict:
    """Phase 20A: the data for a payment receipt (printable in the
    UI, or sent to the parent on WhatsApp as text). The receipt
    lists the fee, every payment on it (waivers included, shown by
    method), and the remaining balance. Read scope follows the
    finance reads (OWNER/ADMIN, fees assistant, or the student /
    parent the fee belongs to)."""
    allowed, show_amounts = await _finance_read_scope(
        session, user=user, organization_id=organization_id
    )
    if not show_amounts:
        # A receipt IS amounts — owner / the student / their parent
        # only, never supervision (Dec 12 payment privacy).
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to access financial data.",
        )
    fee = await load_org_row(session, Fee, fee_id, organization_id)
    if allowed is not None and fee.student_id not in allowed:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to access financial data.",
        )
    org = await session.get(Organization, organization_id)
    student = await load_org_row(
        session, Student, fee.student_id, organization_id
    )
    paid_map = await _fee_paid_map(session, organization_id, [fee.id])
    sums = paid_map.get(fee.id, {"paid": 0, "waived": 0})
    paid = sums["paid"]
    waived = sums["waived"]
    payments = []
    _page = 1
    while True:
        _batch, _total = await list_payments(
            session, user=user, organization_id=organization_id,
            fee_id=fee.id, page=_page, per_page=50,
        )
        payments.extend(_batch)
        if len(payments) >= _total or not _batch:
            break
        _page += 1
    return {
        "organization_name": org.name if org else None,
        "organization_phone": org.phone if org else None,
        "student_id": student.id,
        "student_name": student.full_name,
        "parent_phone": student.parent_phone,
        "parent_whatsapp_opted_in": student.parent_whatsapp_opted_in,
        "fee": _fee_out(fee, paid, student.full_name, waived),
        "payments": payments,
        "issued_at": datetime.now(UTC),
    }


async def monthly_summary(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    year: int,
    month: int,
) -> dict:
    """Phase 20A: income this month + per-group money. OWNER/ADMIN
    (or a fees/all assistant) only — org-level aggregates have no
    per-student scope, so students/parents/teachers get 403.

    - ``income_piasters``: NET payments received in the month
      (reversals and waivers count negative, so it is the real
      money in, not the gross).
    - per group: collected in the month + the group's overall
      expected / collected / remaining (its currently enrolled
      students, same attribution rule as the teacher hub).
    - ``year``/``month`` are validated (month 1-12); the month is
      the calendar month in UTC.
    Dec 12: income aggregates are OWNER only."""
    await _owner_only_scope(
        session, user=user, organization_id=organization_id
    )
    if month < 1 or month > 12:
        raise ApiError(
            422, "validation_error", "month must be between 1 and 12."
        )
    if year < 2000 or year > 2100:
        raise ApiError(
            422, "validation_error", "year must be between 2000 and 2100."
        )
    start = datetime(year, month, 1, tzinfo=UTC)
    if month == 12:
        end = datetime(year + 1, 1, 1, tzinfo=UTC)
    else:
        end = datetime(year, month + 1, 1, tzinfo=UTC)
    # Phase 20A: income is real money in — waiver rows are not
    # money, so they are excluded (a waived month is not income).
    income = (
        await session.execute(
            select(func.coalesce(func.sum(Payment.amount), 0)).where(
                Payment.organization_id == organization_id,
                Payment.method != "waiver",
                Payment.received_at >= start,
                Payment.received_at < end,
            )
        )
    ).scalar_one()
    # Per-group: fees of currently-enrolled students, attributed to
    # every group they are in (same rule as the teacher hub).
    groups = (
        await session.execute(
            scoped_select(Group, organization_id).where(
                Group.deleted_at.is_(None)
            )
        )
    ).scalars().all()
    base, paid_col, waived_col = _fees_paid_query(organization_id)
    # Column-only: monthly summary needs student_id/amount per fee.
    from types import SimpleNamespace

    fee_rows = (
        await session.execute(
            base.with_only_columns(
                Fee.student_id,
                Fee.amount,
                paid_col.label("paid"),
                waived_col.label("waived"),
            )
        )
    ).all()
    balances = [
        (
            SimpleNamespace(student_id=row.student_id, amount=row.amount),
            int(row.paid),
            int(row.waived),
        )
        for row in fee_rows
    ]
    # Dec 13 scale fix: aggregate per student ONCE and load the
    # group->students map in ONE query. Was: 2 queries per group
    # (enrolled + collected-this-month) plus a full fees scan per
    # group in Python — 60 groups x 3,000 fees.
    per_student: dict[uuid.UUID, list[int]] = {}
    for fee, paid, waived in balances:
        agg = per_student.setdefault(fee.student_id, [0, 0, 0])
        agg[0] += fee.amount
        agg[1] += paid
        agg[2] += max(fee.amount - paid - waived, 0)
    collected_rows = (
        await session.execute(
            select(Payment.student_id, func.coalesce(func.sum(Payment.amount), 0))
            .where(
                Payment.organization_id == organization_id,
                Payment.method != "waiver",
                Payment.received_at >= start,
                Payment.received_at < end,
            )
            .group_by(Payment.student_id)
        )
    ).all()
    collected_by_student = {row[0]: int(row[1]) for row in collected_rows}
    enrollment_rows = (
        await session.execute(
            select(GroupEnrollment.group_id, GroupEnrollment.student_id)
            .join(Student, Student.id == GroupEnrollment.student_id)
            .where(
                GroupEnrollment.organization_id == organization_id,
                GroupEnrollment.ended_at.is_(None),
                Student.deleted_at.is_(None),
                Student.archived_at.is_(None),
            )
        )
    ).all()
    enrolled_by_group: dict[uuid.UUID, set[uuid.UUID]] = {}
    for gid, sid in enrollment_rows:
        enrolled_by_group.setdefault(gid, set()).add(sid)
    per_group: list[dict] = []
    for group in groups:
        enrolled = enrolled_by_group.get(group.id, set())
        per_group.append(
            {
                "group_id": group.id,
                "group_name": group.name,
                "collected_this_month_piasters": sum(
                    collected_by_student.get(sid, 0) for sid in enrolled
                ),
                "expected_piasters": sum(
                    per_student.get(sid, [0, 0, 0])[0] for sid in enrolled
                ),
                "collected_piasters": sum(
                    per_student.get(sid, [0, 0, 0])[1] for sid in enrolled
                ),
                "remaining_piasters": sum(
                    per_student.get(sid, [0, 0, 0])[2] for sid in enrolled
                ),
            }
        )
    total_expected = sum(g["expected_piasters"] for g in per_group)
    total_collected = sum(g["collected_piasters"] for g in per_group)
    total_remaining = sum(g["remaining_piasters"] for g in per_group)
    return {
        "year": year,
        "month": month,
        "income_piasters": int(income),
        "total_expected_piasters": total_expected,
        "total_collected_piasters": total_collected,
        "total_remaining_piasters": total_remaining,
        "per_group": per_group,
    }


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
                StudentLink.organization_id == organization_id,
                (StudentLink.user_id == student_user_id)
                | (StudentLink.student_id == student_id),
            )
        )
    ).scalars().first()
    if existing is not None:
        raise ApiError(
            409,
            "conflict",
            "This student account or student record is already linked.",
        )
    if not linked_user.is_active or linked_user.is_super_admin:
        raise ApiError(422, "validation_error", "The student account is not active.")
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
    return _student_out(student, viewer_role=role)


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
    # Wave 2b W2.7: fee_status (+ own-child amounts) on /me/children,
    # same one-query totals as the students list. Scope is already
    # the caller's linked children in this org, so amounts are the
    # parent's own child's only — never another family's.
    totals = await _student_fee_totals(
        session, organization_id, [s.id for s in rows]
    )
    items = []
    for student in rows:
        row = _student_out(student, viewer_role=role)
        t = totals.get(student.id)
        if t is None:
            row.update({
                "fee_total_piasters": 0,
                "fee_paid_piasters": 0,
                "fee_remaining_piasters": 0,
                "fee_status": "none",
            })
        else:
            row.update({
                "fee_total_piasters": t["total_fees"],
                "fee_paid_piasters": t["total_paid"],
                "fee_remaining_piasters": t["remaining"],
                "fee_status": t["status"],
            })
        items.append(row)
    return items


# --- learning materials / video protection (Phase 12) -----------------------
# Video/storage helpers (_storage_root, URL parsers, _material_out,
# _watch_union_seconds) live in app.video_helpers since the Phase C
# core split; they are re-exported above so app.core.<name> works.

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


async def authorize_material_upload(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID | None,
) -> tuple[str, Group | None]:
    """Role/group gate for video upload, callable BEFORE the request
    body is consumed so an unauthorized caller cannot make the
    server spool a 500 MB upload first."""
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
    return role, group


async def upload_material(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID | None,
    title: str,
    filename: str,
    mime_type: str,
    data: bytes | None = None,
    source_path: Path | None = None,
) -> dict:
    """OWNER/ADMIN, or the group's own teacher. The upload is
    watermarked inline, in this request (Phase 17 Step 6, D-05):
    the bytes are probed with ffprobe, transcoded with ffmpeg to
    burn ``BE BRAND | <org-slug>`` into the pixels, and ONLY the
    watermarked file is stored under
    backend/storage/<organization_id>/<material_id>.mp4 — the
    original bytes are never stored and can never be served. A
    file ffmpeg cannot process is rejected (422) and nothing is
    stored; a missing/timed-out ffmpeg fails loudly (503). The
    row and the file are created in one transaction: a failed
    write rolls the row back, and a failed row leaves no orphan
    file on disk.

    Inline, not a background job, on purpose: no worker process
    exists in production (the Railway deployment runs API +
    Postgres + frontend only), so a queued transcode job would
    sit unprocessed forever and the video would never become
    watchable. When a worker service exists, this step can move
    to a job — the watermark function itself
    (app/video_watermark.py) is already worker-ready.
    """
    role, group = await authorize_material_upload(
        session, user=user, organization_id=organization_id,
        group_id=group_id,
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
    if source_path is not None:
        size = source_path.stat().st_size
    elif data is not None:
        size = len(data)
    else:
        raise ApiError(422, "validation_error", "The file is empty.")
    if size > settings.video_max_upload_bytes:
        raise ApiError(422, "validation_error", "File is too large (max 500 MB).")
    if size == 0:
        raise ApiError(422, "validation_error", "The file is empty.")
    from app.video_watermark import (
        WatermarkError,
        build_watermark_text,
        burn_watermark,
        probe_video,
    )

    org = await session.get(Organization, organization_id)
    if org is None:
        raise ApiError(404, "not_found", "Organization not found.")
    material_id = uuid.uuid4()
    storage_key = f"{organization_id}/{material_id}.mp4"
    path = _storage_root() / storage_key
    path.parent.mkdir(parents=True, exist_ok=True)
    # Transcode in a scratch directory next to storage (never in
    # the served location): the original bytes live only here, and
    # the directory is removed again whatever happens.
    scratch = _storage_root() / ".tmp" / str(material_id)
    scratch.mkdir(parents=True, exist_ok=True)
    src = scratch / "input"
    watermarked = scratch / "watermarked.mp4"
    duration_seconds = None
    try:
        if source_path is not None:
            shutil.copyfile(source_path, src)
        else:
            src.write_bytes(data or b"")
        info = await asyncio.to_thread(probe_video, src)
        duration_seconds = info.get("duration_seconds")
        if (
            duration_seconds is not None
            and duration_seconds > settings.video_max_duration_seconds
        ):
            raise ApiError(
                422,
                "validation_error",
                "Video is too long (max 1 hour).",
            )
        await asyncio.to_thread(
            burn_watermark,
            src,
            watermarked,
            build_watermark_text(org.slug),
        )
        shutil.move(str(watermarked), str(path))
    except WatermarkError as exc:
        raise ApiError(
            exc.http_status,
            "video_processing_error",
            exc.message,
        ) from exc
    except ApiError:
        raise
    except OSError as exc:
        raise ApiError(
            500, "storage_error", "Could not store the video file."
        ) from exc
    finally:
        shutil.rmtree(scratch, ignore_errors=True)
    material = LearningMaterial(
        id=material_id,
        organization_id=organization_id,
        group_id=group_id,
        title=clean_title,
        storage_key=storage_key,
        # The stored file is always the ffmpeg output: MP4/H.264,
        # whatever the upload's container was.
        mime_type="video/mp4",
        file_size_bytes=path.stat().st_size,
        duration_seconds=duration_seconds,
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


async def create_material_link(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID | None,
    title: str,
    source_type: str,
    source_url: str,
) -> dict:
    """Create a lesson from a Google Drive or YouTube link (Phase
    20C, sources 2 and 3). Same writers as uploads: OWNER/ADMIN or
    the group's own teacher; the link counts against the plan's
    video-lesson limit like an upload. The URL is parsed and
    validated (a Drive file id / an 11-char YouTube id must be
    extractable) and the canonical embed URL is derived at read
    time — the raw pasted URL is stored as-is for the teacher to
    see. No file is stored, so there is nothing to watermark: the
    student-name overlay in the player is the only traceability
    for link lessons, and the honest limits (YouTube click-through
    cannot be fully blocked; screenshots/screen recording cannot
    be fully blocked) are stated in the docs and the UI copy.
    """
    if source_type not in ("drive", "youtube"):
        raise ApiError(
            422,
            "validation_error",
            "source_type must be 'drive' or 'youtube'.",
        )
    role = await _resolve_role(session, user, organization_id)
    if role not in _MANAGE_ROLES and role != "TEACHER":
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to add learning materials.",
        )
    group = None
    if group_id is not None:
        group = await load_org_row(session, Group, group_id, organization_id)
        _check_not_deleted(group, "Group")
        if role == "TEACHER" and group.teacher_user_id != user.id:
            raise ApiError(
                403,
                "forbidden",
                "Teachers can only add lessons to their own groups.",
            )
    await require_growth_allowed(session, organization_id)
    await check_limit(session, organization_id, "video_lessons")
    clean_title = title.strip()
    if not clean_title:
        raise ApiError(422, "validation_error", "title must not be empty.")
    clean_url = (source_url or "").strip()
    if source_type == "drive":
        if _parse_drive_url(clean_url) is None:
            raise ApiError(
                422,
                "validation_error",
                "That is not a Google Drive file link "
                "(expected drive.google.com/file/d/<id>/… or open?id=<id>).",
            )
    else:
        if _parse_youtube_url(clean_url) is None:
            raise ApiError(
                422,
                "validation_error",
                "That is not a YouTube video link "
                "(expected youtube.com/watch?v=<id> or youtu.be/<id>).",
            )
    material = LearningMaterial(
        organization_id=organization_id,
        group_id=group_id,
        title=clean_title,
        source_type=source_type,
        source_url=clean_url,
        storage_key=None,
        mime_type=None,
        file_size_bytes=None,
        duration_seconds=None,
        created_by=user.id,
    )
    session.add(material)
    await session.flush()
    await log_audit(
        session,
        action="material.link_created",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="learning_material",
        target_id=material.id,
        details={
            "title": clean_title,
            "source_type": source_type,
            "group_id": str(group_id),
        },
    )
    await session.commit()
    await session.refresh(material)
    group_names = {group.id: group.name} if group is not None else {}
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


async def update_material(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    material_id: uuid.UUID,
    fields: dict,
) -> dict:
    """Phase 3.5 Batch C: edit a lesson — title, group, and (for
    link lessons) the external URL, re-validated like creation.
    Uploaded lessons keep their file; only title/group change.
    Same write scope as upload/delete."""
    material = await load_org_row(
        session, LearningMaterial, material_id, organization_id
    )
    await _material_access(
        session, user=user, organization_id=organization_id,
        material=material, write=True,
    )
    await require_writes_allowed(session, organization_id)
    if "group_id" in fields and fields["group_id"] != material.group_id:
        if fields["group_id"] is not None:
            group = await load_org_row(
                session, Group, fields["group_id"], organization_id
            )
            _check_not_deleted(group, "Group")
            probe = LearningMaterial(
                organization_id=organization_id, group_id=group.id
            )
            await _material_access(
                session, user=user, organization_id=organization_id,
                material=probe, write=True,
            )
        material.group_id = fields["group_id"]
    if fields.get("title") is not None:
        clean = fields["title"].strip()
        if not clean:
            raise ApiError(
                422, "validation_error", "title must not be empty."
            )
        material.title = clean
    if fields.get("external_url"):
        if material.source_type not in ("drive", "youtube"):
            raise ApiError(
                422, "validation_error",
                "هذا الدرس مرفوع كملف؛ لا يمكن تغيير رابطه. "
                "يمكن تعديل العنوان والمجموعة فقط.",
            )
        url = fields["external_url"].strip()
        ok = (
            _parse_drive_url(url) is not None
            if material.source_type == "drive"
            else _parse_youtube_url(url) is not None
        )
        # Allow switching provider when the new link is the other
        # kind (teacher pasted the wrong host first time).
        if not ok:
            if _parse_youtube_url(url) is not None:
                material.source_type = "youtube"
            elif _parse_drive_url(url) is not None:
                material.source_type = "drive"
            else:
                raise ApiError(
                    422, "validation_error",
                    "That is not a YouTube or Google Drive lesson link.",
                )
        material.source_url = url
    await session.flush()
    await log_audit(
        session, action="material.updated", actor_user_id=user.id,
        organization_id=organization_id, target_type="learning_material",
        target_id=material.id,
        details={"title": material.title,
                 "group_id": str(material.group_id)},
    )
    await session.commit()
    await session.refresh(material)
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
    # Phase 20C: link lessons have no file on disk. Also delete the
    # lesson's watch segments in the same transaction (they reference
    # the material via a composite FK).
    await session.execute(
        delete(LessonWatchSegment).where(
            LessonWatchSegment.organization_id == organization_id,
            LessonWatchSegment.material_id == material.id,
        )
    )
    path = (
        _storage_root() / material.storage_key
        if material.storage_key is not None
        else None
    )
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
    if path is not None:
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
    # Phase 20C: link lessons have no file to sign — the player uses
    # the embed URL from the material itself. Minting a watch URL
    # for one is a client bug, not a stream.
    if material.source_type != "upload":
        raise ApiError(
            422,
            "validation_error",
            "This lesson is a link, not an upload — "
            "watch it through its embed URL.",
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
    if material.source_type != "upload" or material.storage_key is None:
        raise ApiError(404, "not_found", "Video not found.")
    path = _storage_root() / material.storage_key
    if not path.is_file():
        raise ApiError(404, "not_found", "Video not found.")
    return material, path


async def report_watch_segments(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    material_id: uuid.UUID,
    segments: list[dict],
) -> dict:
    """Record actually-played intervals for the caller's own student
    record (POST /learning-materials/{id}/watch-segments). STUDENT
    only — a teacher or parent never accrues watch time for a
    student. Each segment is validated (0 <= start < end, at most
    one hour, playback rate 0.25–4); playbackRate > 1.5 is flagged
    high speed. Segments are stored raw; watch % is computed
    server-side from their union, so a client cannot claim time it
    did not play. The duration cap uses the lesson's known duration
    when the material has one (uploads); link lessons have no known
    duration, so segments are capped at 24 h instead.
    """
    role = await _resolve_role(session, user, organization_id)
    if role != "STUDENT":
        raise ApiError(
            403,
            "forbidden",
            "Only students report watch progress.",
        )
    linked = await _linked_student_id(session, organization_id, user.id)
    if linked is None:
        raise ApiError(
            403,
            "forbidden",
            "Your account is not linked to a student record.",
        )
    material = await load_org_row(
        session, LearningMaterial, material_id, organization_id
    )
    await _material_access(
        session, user=user, organization_id=organization_id, material=material
    )
    if not segments:
        raise ApiError(
            422, "validation_error", "segments must not be empty."
        )
    if len(segments) > _MAX_WATCH_SEGMENTS_PER_REPORT:
        raise ApiError(
            422,
            "validation_error",
            f"At most {_MAX_WATCH_SEGMENTS_PER_REPORT} segments per report.",
        )
    cap = (
        float(material.duration_seconds)
        if material.duration_seconds
        else 24 * 3600.0
    )
    cleaned: list[tuple[float, float, float, bool]] = []
    for seg in segments:
        try:
            start = float(seg["start"])
            end = float(seg["end"])
            rate = float(seg.get("playback_rate", 1.0))
        except (KeyError, TypeError, ValueError):
            raise ApiError(
                422,
                "validation_error",
                "Each segment needs numeric start, end and playback_rate.",
            ) from None
        if not (0 <= start < end):
            raise ApiError(
                422,
                "validation_error",
                "Each segment needs 0 <= start < end.",
            )
        if end - start > _MAX_WATCH_SEGMENT_SECONDS:
            raise ApiError(
                422,
                "validation_error",
                "A segment covers at most one hour of play.",
            )
        if end > cap:
            raise ApiError(
                422,
                "validation_error",
                "A segment ends after the lesson ends.",
            )
        if not (0.25 <= rate <= 4.0):
            raise ApiError(
                422,
                "validation_error",
                "playback_rate must be between 0.25 and 4.",
            )
        cleaned.append((start, end, rate, rate > _HIGH_SPEED_RATE))
    for start, end, rate, high_speed in cleaned:
        session.add(
            LessonWatchSegment(
                organization_id=organization_id,
                material_id=material.id,
                student_id=linked,
                segment_start_seconds=start,
                segment_end_seconds=end,
                playback_rate=rate,
                high_speed=high_speed,
            )
        )
    await session.flush()
    await session.commit()
    return await get_watch_progress(
        session,
        user=user,
        organization_id=organization_id,
        material_id=material.id,
        student_id=linked,
    )


async def get_watch_progress(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    material_id: uuid.UUID,
    student_id: uuid.UUID | None = None,
) -> dict:
    """Watch progress for one student on one lesson (GET
    /learning-materials/{id}/watch-progress). A student sees only
    their own progress; a parent only a linked child's; staff see
    any student in the org. ``watch_pct`` is NULL when the lesson
    has no known duration (Drive/YouTube links) — watched seconds
    are still real. ``high_speed`` is true when any reported
    segment was played above 1.5x."""
    role = await _resolve_role(session, user, organization_id)
    material = await load_org_row(
        session, LearningMaterial, material_id, organization_id
    )
    await _material_access(
        session, user=user, organization_id=organization_id, material=material
    )
    if student_id is None:
        if role == "STUDENT":
            student_id = await _linked_student_id(
                session, organization_id, user.id
            )
            if student_id is None:
                raise ApiError(
                    403,
                    "forbidden",
                    "Your account is not linked to a student record.",
                )
        else:
            raise ApiError(
                422,
                "validation_error",
                "student_id is required.",
            )
    else:
        if role == "STUDENT":
            linked = await _linked_student_id(
                session, organization_id, user.id
            )
            if linked is None or linked != student_id:
                raise ApiError(
                    403,
                    "forbidden",
                    "You can only see your own watch progress.",
                )
        elif role == "PARENT":
            allowed = await _parent_student_ids(
                session, organization_id, user.id
            )
            if student_id not in allowed:
                raise ApiError(
                    403,
                    "forbidden",
                    "You do not have permission for this student.",
                )
    student = await load_org_row(
        session, Student, student_id, organization_id
    )
    rows = (
        await session.execute(
            select(
                LessonWatchSegment.segment_start_seconds,
                LessonWatchSegment.segment_end_seconds,
                LessonWatchSegment.high_speed,
            ).where(
                LessonWatchSegment.organization_id == organization_id,
                LessonWatchSegment.material_id == material.id,
                LessonWatchSegment.student_id == student.id,
            )
        )
    ).all()
    intervals = [(float(r[0]), float(r[1])) for r in rows]
    watched = _watch_union_seconds(intervals)
    duration = material.duration_seconds
    pct = (
        round(100.0 * watched / duration, 1)
        if duration and duration > 0
        else None
    )
    return {
        "material_id": material.id,
        "student_id": student.id,
        "student_name": student.full_name,
        "duration_seconds": duration,
        "watched_seconds": round(watched, 1),
        "watch_pct": pct,
        "segments_count": len(rows),
        "high_speed": any(bool(r[2]) for r in rows),
    }


# --- notifications & reports (Phase 13) -------------------------------------

_NOTIFICATION_TYPES = {
    "grade_posted",
    "exam_created",
    "absence",
    "fee_due",
    "payment_received",
    "payment_reversed",
    # Vodafone Cash claims (Dec 12)
    "payment_claim_submitted",
    "payment_claim_confirmed",
    "payment_claim_rejected",
    "homework_created",
    "homework_graded",
    # Gap wave: «بلّغ ولي الأمر» fail/missing alert to parents.
    "homework_result",
    # Phase 23B (§23.6/§23.10)
    "scheduled_message",
    "scheduled_message_due",
    "pre_session_alert",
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



async def _notify_students_and_parents_batch(
    session: AsyncSession,
    *,
    organization_id: uuid.UUID,
    type: str,
    entity_type: str | None,
    items: list[tuple[uuid.UUID, str, str, uuid.UUID | None]],
) -> None:
    """Batch version of _notify_student_and_parents for bulk paths
    (3,000-student simulation Dec 13): items are
    (student_id, title, body, entity_id). Recipients for ALL students
    resolve in 2 queries total (student_links + guardian_links)
    instead of 2 queries PER student — bulk fee generation for a
    3,000-student centre was 6,000 recipient queries + 3,000 flushes.
    Same semantics: one Notification row per (student, recipient),
    deduplicated; push mirrored best-effort per student with
    recipients. Called inside the domain transaction."""
    if type not in _NOTIFICATION_TYPES:
        raise ValueError(f"unknown notification type: {type}")
    if not items:
        return
    student_ids = [item[0] for item in items]
    recipients: dict[uuid.UUID, set[uuid.UUID]] = {
        sid: set() for sid in student_ids
    }
    link_rows = (
        await session.execute(
            select(StudentLink.student_id, StudentLink.user_id).where(
                StudentLink.organization_id == organization_id,
                StudentLink.student_id.in_(student_ids),
            )
        )
    ).all()
    for sid, uid in link_rows:
        recipients[sid].add(uid)
    parent_rows = (
        await session.execute(
            select(GuardianLink.student_id, GuardianLink.parent_user_id).where(
                GuardianLink.organization_id == organization_id,
                GuardianLink.student_id.in_(student_ids),
            )
        )
    ).all()
    for sid, uid in parent_rows:
        recipients[sid].add(uid)
    for sid, title, body, entity_id in items:
        for uid in recipients[sid]:
            session.add(
                Notification(
                    organization_id=organization_id,
                    user_id=uid,
                    type=type,
                    title=title,
                    body=body,
                    entity_type=entity_type,
                    entity_id=entity_id,
                    student_id=sid,
                )
            )
    try:
        from app.smart import send_push_to_users

        for sid, title, body, _entity_id in items:
            if recipients[sid]:
                await send_push_to_users(
                    session,
                    organization_id=organization_id,
                    user_ids=recipients[sid],
                    title=title,
                    body=body,
                )
    except Exception:  # noqa: BLE001 - push never breaks domain writes
        pass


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
    # Phase 23A: mirror to Web Push (grade/lesson/payment events).
    # No-op without VAPID keys; never raises into the transaction.
    try:
        from app.smart import send_push_to_users

        await send_push_to_users(
            session,
            organization_id=organization_id,
            user_ids=recipient_ids,
            title=title,
            body=body,
        )
    except Exception:  # noqa: BLE001
        pass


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
    role = await _resolve_role(session, user, organization_id)
    # WhatsApp safe consent (Dec 14): consent is recorded at
    # enrollment and activated by the teacher/staff. A STUDENT can
    # never change it (study/class reminders are not theirs to
    # switch off), and a PARENT cannot self-disable either — the
    # parent asks the teacher/staff, who record the explicit
    # request (staff consent withdrawal). Opting IN stays open to
    # the parent. Guardian/data consent withdrawal is separate
    # and remains the parent's own right (app/consent.py).
    if role == "STUDENT" or (role == "PARENT" and not opted_in):
        raise ApiError(
            403,
            "whatsapp_consent_staff_managed",
            "WhatsApp reminders are managed by the teacher/center. "
            "A parent who wants them stopped asks the teacher or "
            "center staff, who record the request.",
        )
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
    role = await _resolve_role(session, user, organization_id)
    base = select(Notification).where(
        Notification.organization_id == organization_id,
        Notification.user_id == user.id,
    )
    # C1 (Wave 1 closure): financial notification types are owner /
    # own-family only — admin/assistant/teacher never receive them,
    # even if a row was mis-addressed to them.
    if role in ("ADMIN", "ASSISTANT", "TEACHER"):
        base = base.where(
            Notification.type.notin_(
                ("fee_due", "payment_received", "payment_reversed")),
            or_(Notification.entity_type.is_(None),
                Notification.entity_type.notin_(("fee", "payment"))),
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
    role = await _resolve_role(session, user, organization_id)
    stmt = select(func.count()).select_from(Notification).where(
        Notification.organization_id == organization_id,
        Notification.user_id == user.id,
        Notification.is_read.is_(False),
    )
    if role in ("ADMIN", "ASSISTANT", "TEACHER"):
        stmt = stmt.where(
            Notification.type.notin_(
                ("fee_due", "payment_received", "payment_reversed")),
            or_(Notification.entity_type.is_(None),
                Notification.entity_type.notin_(("fee", "payment"))),
        )
    return (await session.execute(stmt)).scalar_one()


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
        row.read_at = datetime.now(UTC)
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
        .values(is_read=True, read_at=datetime.now(UTC))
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
    """May this caller see this student's AMOUNTS? Dec 12 payment
    privacy: OWNER yes; STUDENT only their own record; PARENT only
    a linked child; supervision (ADMIN/TEACHER/ASSISTANT) never —
    they get status-only sections. Never raises."""
    role = await _resolve_role(session, user, organization_id)
    if role == "ORGANIZATION_OWNER":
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
    base, paid_col, waived_col = _fees_paid_query(organization_id)
    base = base.where(Fee.student_id.in_(student_ids))
    sub = base.subquery()
    row = (
        await session.execute(
            select(
                func.coalesce(func.sum(sub.c.amount), 0),
                func.coalesce(func.sum(sub.c.paid), 0),
                # Phase 20A: what is still owed subtracts waivers too.
                func.coalesce(
                    func.sum(
                        sub.c.amount - sub.c.paid - sub.c.waived
                    ),
                    0,
                ),
            )
        )
    ).one()
    total_fees = int(row[0])
    total_paid = int(row[1])
    total_outstanding = int(row[2])
    return {
        "total_fees": total_fees,
        "total_paid": total_paid,
        "total_outstanding": total_outstanding,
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
    show_amounts = await _finance_visible_for_student(
        session, user=user, organization_id=organization_id,
        student_id=student.id,
    )
    role = await _resolve_role(session, user, organization_id)
    if show_amounts or role in ("ADMIN", "TEACHER", "ASSISTANT"):
        # Supervision: same section, status only — totals and fee
        # amounts are None (list_fees redacts for staff already).
        totals = await _student_finance_totals(
            session, organization_id=organization_id,
            student_ids={student.id},
        )
        fee_items, _ = await list_fees(
            session, user=user, organization_id=organization_id,
            student_id=student.id, page=1, per_page=20,
        )
        if not show_amounts:
            totals = redact_money(totals)
        finance = {**totals, "fees": fee_items}
    return {
        "student": _student_out(student, viewer_role=role),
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
        att_rows = await _all_group_summary_rows(
            session, user=user, organization_id=organization_id,
            group_id=group.id, which="attendance",
        )
        grade_rows = await _all_group_summary_rows(
            session, user=user, organization_id=organization_id,
            group_id=group.id, which="grades",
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
        group_id=group.id, page=1, per_page=50,
    )
    counts = await _group_student_counts(session, organization_id, [group.id])
    finance = None
    if role == "ORGANIZATION_OWNER":
        all_enrolled = await _enrolled_student_ids(
            session, organization_id, group.id
        )
        finance = await _student_finance_totals(
            session, organization_id=organization_id,
            student_ids=all_enrolled,
        )
    return {
        "group": _group_out(
            group, counts.get(group.id, 0),
            show_price=not is_supervision(role),
        ),
        "roster": roster,
        "exams": exam_items,
        "finance": finance,
    }


# --- Phase 21B: reports improvements + dashboard data -----------------------
#
# At-risk thresholds (owner-approved Dec 10, 2026, roadmap step 2):
# a student is flagged when their attendance rate is below 75% OR
# their grade average is below 50%. Both thresholds are constants
# here so the Reports page and the tests share one definition.

AT_RISK_ATTENDANCE_RATE = 0.75
AT_RISK_AVERAGE_PCT = 50.0


def _egyptian_week_bounds(today: date) -> tuple[date, date]:
    """The Egyptian week (Saturday..Friday) containing `today` —
    same rule as teacher._week_bounds, duplicated here because
    teacher.py imports this module (importing it back would be a
    cycle)."""
    start = today - timedelta(days=(today.weekday() + 2) % 7)
    return start, start + timedelta(days=6)


async def _all_summary_rows(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    which: str,
) -> list[dict]:
    """Every row of attendance_summary / grades_summary for the
    caller's scope, paging through in 100s (one page is not enough
    for a real org). The summary functions do their own scoping
    (OWNER/ADMIN org-wide, TEACHER their own students)."""
    fn = attendance_summary if which == "attendance" else grades_summary
    rows: list[dict] = []
    page = 1
    while True:
        batch, total = await fn(
            session, user=user, organization_id=organization_id,
            page=page, per_page=50,
        )
        rows.extend(batch)
        if len(rows) >= total or not batch:
            break
        page += 1
    return rows


async def _all_group_summary_rows(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID,
    which: str,
) -> list[dict]:
    """All summary rows for ONE group, paging at 50 (a group can
    hold more than one page of students; aggregates must not
    silently truncate)."""
    fn = attendance_summary if which == "attendance" else grades_summary
    rows: list[dict] = []
    page = 1
    while True:
        batch, total = await fn(
            session, user=user, organization_id=organization_id,
            group_id=group_id, page=page, per_page=50,
        )
        rows.extend(batch)
        if len(rows) >= total or not batch:
            break
        page += 1
    return rows


async def at_risk_students(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    page: int = 1,
    per_page: int = 20,
) -> list[dict]:
    """Phase 21B: students who need follow-up — attendance rate
    below AT_RISK_ATTENDANCE_RATE (75%) and/or grade average below
    AT_RISK_AVERAGE_PCT (50%), with the reason(s) shown. A student
    with no attendance and no grades is NOT flagged (nothing to
    judge yet). Scope: OWNER/ADMIN org-wide, TEACHER their own
    students; students/parents/assistants get 403 (they have no
    org-wide student list to flag from)."""
    role = await _resolve_role(session, user, organization_id)
    if role not in _MANAGE_ROLES and role != "TEACHER":
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to view at-risk students.",
        )
    att_rows = await _all_summary_rows(
        session, user=user, organization_id=organization_id,
        which="attendance",
    )
    grade_rows = await _all_summary_rows(
        session, user=user, organization_id=organization_id,
        which="grades",
    )
    att_by_id = {r["student_id"]: r for r in att_rows}
    grade_by_id = {r["student_id"]: r for r in grade_rows}
    flagged: list[dict] = []
    for student_id, att in att_by_id.items():
        grd = grade_by_id.get(student_id, {})
        reasons: list[str] = []
        rate = att.get("rate")
        if rate is not None and rate < AT_RISK_ATTENDANCE_RATE:
            reasons.append("low_attendance")
        avg = grd.get("average_percentage")
        if avg is not None and float(avg) < AT_RISK_AVERAGE_PCT:
            reasons.append("low_grades")
        if not reasons:
            continue
        flagged.append(
            {
                "student_id": student_id,
                "full_name": att.get("full_name"),
                "grade_level": att.get("grade_level"),
                "attendance_rate": rate,
                "attendance_total": att.get("total", 0),
                "present": att.get("present", 0),
                "absent": att.get("absent", 0),
                "exams_taken": grd.get("exams_taken", 0),
                "average_percentage": avg,
                "reasons": reasons,
            }
        )
    flagged.sort(key=lambda r: (r["full_name"] or "").lower())
    start = (page - 1) * per_page
    return flagged[start:start + per_page]


async def groups_compare(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    page: int = 1,
    per_page: int = 20,
) -> list[dict]:
    """Phase 21B: group-vs-group comparison — attendance rate,
    average grade, and money (expected / collected / remaining)
    side by side for the org's groups. Scope: OWNER/ADMIN see all
    groups; a TEACHER sees only their own groups (and no money —
    the Phase 13 rule); students/parents/assistants get 403."""
    role = await _resolve_role(session, user, organization_id)
    if role not in _MANAGE_ROLES and role != "TEACHER":
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to compare groups.",
        )
    groups_stmt = scoped_select(Group, organization_id).where(
        Group.deleted_at.is_(None)
    )
    if role == "TEACHER":
        mine = await _teacher_group_ids(session, organization_id, user.id)
        if not mine:
            return []
        groups_stmt = groups_stmt.where(Group.id.in_(mine))
    groups = (
        await session.execute(
            groups_stmt.order_by(Group.created_at)
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).scalars().all()
    rows: list[dict] = []
    for group in groups:
        att_rows = await _all_group_summary_rows(
            session, user=user, organization_id=organization_id,
            group_id=group.id, which="attendance",
        )
        total_sessions = sum(r["total"] for r in att_rows)
        total_present = sum(r["present"] + r["late"] for r in att_rows)
        rate = (
            round(100 * total_present / total_sessions, 1)
            if total_sessions > 0
            else None
        )
        grade_rows = await _all_group_summary_rows(
            session, user=user, organization_id=organization_id,
            group_id=group.id, which="grades",
        )
        obtained = sum(float(r["total_obtained"]) for r in grade_rows)
        marks = sum(float(r["total_marks"]) for r in grade_rows)
        average = round(100 * obtained / marks, 1) if marks > 0 else None
        enrolled = await _enrolled_student_ids(
            session, organization_id, group.id
        )
        money = None
        if role == "ORGANIZATION_OWNER":
            totals = await _student_finance_totals(
                session, organization_id=organization_id,
                student_ids=set(enrolled),
            )
            money = {
                "total_fees": totals["total_fees"],
                "total_paid": totals["total_paid"],
                "total_outstanding": totals["total_outstanding"],
            }
        counts = await _group_student_counts(
            session, organization_id, [group.id]
        )
        rows.append(
            {
                "group_id": group.id,
                "group_name": group.name,
                "grade_level": group.grade_level,
                "student_count": counts.get(group.id, 0),
                "attendance_rate_pct": rate,
                "average_percentage": average,
                "exams_taken": sum(r["exams_taken"] for r in grade_rows),
                "finance": money,
            }
        )
    return rows


async def weekly_trend(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
) -> dict:
    """Phase 21B: the dashboard's 4-week chart — attendance rate +
    income (net payments received, waiver rows excluded, same rule
    as monthly_summary) for the current Egyptian week and the 3
    before it — plus the top 3 students of the current week (best
    attendance rate this week, at least 1 session, ties broken by
    overall grade average, then name). Dec 12: OWNER sees income;
    ADMIN/ASSISTANT supervision sees attendance + top students
    with collected_piasters=None; others 403.
    """
    role = await _resolve_role(session, user, organization_id)
    if role not in ("ORGANIZATION_OWNER", "ADMIN", "ASSISTANT"):
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to view this report.",
        )
    today = date.today()
    week_starts: list[date] = []
    start, _ = _egyptian_week_bounds(today)
    for i in range(3, -1, -1):
        week_starts.append(start - timedelta(days=7 * i))
    weeks: list[dict] = []
    for w_start in week_starts:
        w_end = w_start + timedelta(days=6)
        att_rows = (
            await session.execute(
                select(AttendanceRecord.status, func.count()).where(
                    AttendanceRecord.organization_id == organization_id,
                    AttendanceRecord.session_date >= w_start,
                    AttendanceRecord.session_date <= w_end,
                ).group_by(AttendanceRecord.status)
            )
        ).all()
        counts = {status: int(n) for status, n in att_rows}
        total = sum(counts.values())
        rate = (
            round(
                100.0 * (counts.get("present", 0) + counts.get("late", 0)) / total,
                1,
            )
            if total
            else None
        )
        collected = (
            await session.execute(
                select(func.coalesce(func.sum(Payment.amount), 0)).where(
                    Payment.organization_id == organization_id,
                    Payment.method != "waiver",
                    Payment.received_at
                    >= datetime(w_start.year, w_start.month, w_start.day, tzinfo=UTC),
                    Payment.received_at
                    < datetime(w_end.year, w_end.month, w_end.day, tzinfo=UTC)
                    + timedelta(days=1),
                )
            )
        ).scalar_one()
        weeks.append(
            {
                "week_start": w_start,
                "week_end": w_end,
                "attendance_rate_pct": rate,
                "sessions": total,
                "collected_piasters": (
                    int(collected)
                    if role == "ORGANIZATION_OWNER"
                    else None
                ),
            }
        )
    # Top 3 of the current week.
    cur_start, cur_end = week_starts[-1], week_starts[-1] + timedelta(days=6)
    per_student = (
        await session.execute(
            select(
                AttendanceRecord.student_id,
                AttendanceRecord.status,
                func.count(),
            ).where(
                AttendanceRecord.organization_id == organization_id,
                AttendanceRecord.session_date >= cur_start,
                AttendanceRecord.session_date <= cur_end,
            ).group_by(AttendanceRecord.student_id, AttendanceRecord.status)
        )
    ).all()
    by_student: dict[uuid.UUID, dict[str, int]] = {}
    for sid, status, n in per_student:
        by_student.setdefault(sid, {})[status] = int(n)
    grade_rows = await _all_summary_rows(
        session, user=user, organization_id=organization_id,
        which="grades",
    )
    avg_by_id = {
        r["student_id"]: r.get("average_percentage") for r in grade_rows
    }
    names = await _student_names(
        session, organization_id, set(by_student.keys())
    )
    ranked = []
    for sid, counts in by_student.items():
        total = sum(counts.values())
        if total == 0:
            continue
        rate = (counts.get("present", 0) + counts.get("late", 0)) / total
        # A "top student" attended at least once — a student absent
        # every session this week never tops the list.
        if rate == 0:
            continue
        ranked.append(
            {
                "student_id": sid,
                "full_name": names.get(sid),
                "attendance_rate_pct": round(100 * rate, 1),
                "sessions": total,
                "average_percentage": avg_by_id.get(sid),
            }
        )
    ranked.sort(
        key=lambda r: (
            -r["attendance_rate_pct"],
            -r["sessions"],
            -(r["average_percentage"] if r["average_percentage"] is not None else -1),
            (r["full_name"] or "").lower(),
        )
    )
    return {"weeks": weeks, "top_students": ranked[:3]}


async def attention_items(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
) -> dict:
    """Phase 21B: the dashboard's "needs your attention" list.
    OWNER/ADMIN only (org-level aggregates, same rule as the weekly
    trend).
    - groups_without_video: groups with no learning material of
      their own and no org-wide (group_id NULL) material.
    - students_without_fees: active students with no fee row at all.
    - ungraded_exams: group exams where at least one currently
      enrolled student has no result yet (org-wide exams have no
      group to attribute, so they are not listed).
    Each list is capped at 50 rows (a dashboard list, not a report).
    No amounts in this payload, so supervision may read it (Dec 12).
    """
    role = await _resolve_role(session, user, organization_id)
    if role not in ("ORGANIZATION_OWNER", "ADMIN", "ASSISTANT"):
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission to view this report.",
        )
    groups = (
        await session.execute(
            scoped_select(Group, organization_id).where(
                Group.deleted_at.is_(None)
            ).order_by(Group.created_at)
        )
    ).scalars().all()
    material_group_ids = set(
        (
            await session.execute(
                select(LearningMaterial.group_id).where(
                    LearningMaterial.organization_id == organization_id,
                    LearningMaterial.group_id.is_not(None),
                )
            )
        ).scalars().all()
    )
    has_org_wide_material = (
        await session.execute(
            select(func.count()).select_from(LearningMaterial).where(
                LearningMaterial.organization_id == organization_id,
                LearningMaterial.group_id.is_(None),
            )
        )
    ).scalar_one() > 0
    groups_without_video = [
        {
            "group_id": g.id,
            "group_name": g.name,
            "grade_level": g.grade_level,
        }
        for g in groups
        if g.id not in material_group_ids and not has_org_wide_material
    ][:50]
    students = (
        await session.execute(
            scoped_select(Student, organization_id).where(
                Student.deleted_at.is_(None),
                Student.archived_at.is_(None),
            )
        )
    ).scalars().all()
    fee_student_ids = set(
        (
            await session.execute(
                select(Fee.student_id).where(
                    Fee.organization_id == organization_id
                ).distinct()
            )
        ).scalars().all()
    )
    students_without_fees = [
        {
            "student_id": s.id,
            "full_name": s.full_name,
            "grade_level": s.grade_level,
        }
        for s in students
        if s.id not in fee_student_ids
    ][:50]
    exams = (
        await session.execute(
            scoped_select(Exam, organization_id).where(
                Exam.group_id.is_not(None)
            ).order_by(Exam.created_at.desc())
        )
    ).scalars().all()
    group_names = {g.id: g.name for g in groups}
    ungraded: list[dict] = []
    for exam in exams:
        enrolled = await _enrolled_student_ids(
            session, organization_id, exam.group_id
        )
        if not enrolled:
            continue
        graded_ids = set(
            (
                await session.execute(
                    select(ExamResult.student_id).where(
                        ExamResult.organization_id == organization_id,
                        ExamResult.exam_id == exam.id,
                    )
                )
            ).scalars().all()
        )
        missing = len(enrolled - graded_ids)
        if missing > 0:
            ungraded.append(
                {
                    "exam_id": exam.id,
                    "title": exam.title,
                    "group_id": exam.group_id,
                    "group_name": group_names.get(exam.group_id),
                    "missing_count": missing,
                }
            )
    return {
        "groups_without_video": groups_without_video,
        "students_without_fees": students_without_fees,
        "ungraded_exams": ungraded[:50],
    }


async def list_audit_logs(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    action: str | None = None,
    actor_user_id: uuid.UUID | None = None,
    target_type: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[dict], int]:
    """Audit trail for one organization (GET /audit-logs, API spec §2
    Reports & audit). OWNER/ADMIN of the org, or a SUPER_ADMIN with an
    active time-limited support grant (RBAC rule 5 — `_resolve_role`
    maps that to ADMIN, never owner). Platform-wide audit (all orgs) is NOT here:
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
    if target_type is not None:
        base = base.where(AuditLog.target_type == target_type)
    if date_from is not None:
        base = base.where(
            AuditLog.created_at
            >= datetime.combine(date_from, time.min, tzinfo=UTC)
        )
    if date_to is not None:
        base = base.where(
            AuditLog.created_at
            < datetime.combine(date_to + timedelta(days=1), time.min, tzinfo=UTC)
        )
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
    actor_ids = {r.actor_user_id for r in rows if r.actor_user_id}
    actor_names = {}
    if actor_ids:
        actor_names = dict(
            (
                await session.execute(
                    select(User.id, User.full_name).where(
                        User.id.in_(actor_ids)
                    )
                )
            ).all()
        )
    return (
        [
            {
                "id": r.id,
                "organization_id": r.organization_id,
                "actor_user_id": r.actor_user_id,
                "actor_name": actor_names.get(r.actor_user_id),
                "action": r.action,
                "target_type": r.target_type,
                "target_id": r.target_id,
                "details": (
                    r.details
                    if role == "ORGANIZATION_OWNER"
                    else redact_audit_details(r.details or {})
                ),
                "created_at": r.created_at,
            }
            for r in rows
        ],
        total,
    )


# --- Phase 21C: student ideas ----------------------------------------------
# Revision quizzes (three authoring options, all MCQ only, all stored
# in OUR system), speaking tasks (text only — voice recording is
# PARKED by the owner), and the leaderboard (points computed from
# real records on every read — never stored, never awarded by hand).
#
# REVISION QUIZZES
#   (a) Teacher-built MCQ: NO new builder. A revision quiz IS an
#       exam row with kind='revision' (see _validate_exam_kind) —
#       created through the existing Phase 19 MCQ builder, taken
#       through the existing /take + /submit flow, auto-graded into
#       the student file like any exam.
#   (b) AI-generated from lesson text: the teacher pastes lesson
#       text into a draft; the generate step needs an LLM provider
#       key, which the platform does NOT have (no OPENAI_API_KEY /
#       ANTHROPIC_API_KEY / GEMINI_API_KEY in the environment), so
#       generate returns an honest 501 and the draft waits in
#       'awaiting_generation'. The teacher then writes/edits the
#       questions by hand in the MCQ editor and publishes — publish
#       is an explicit teacher action that creates a real
#       'revision'/'mcq' exam. NOTHING is ever auto-published and
#       no question is ever faked.
#   (c) Google Forms link: NO new flow. A revision quiz with
#       mode='forms' reuses the Phase 19 Forms exam (link field,
#       students take it on Google Forms, grades entered afterwards).
#
# LEADERBOARD POINTS (computed, never stored):
#   attendance: present = 2, late = 1, absent = 0 (per record)
#   homework: submitted on time = 3, late = 1 (per submission;
#       on time = submitted on/before the due date, or no due date)
#   exam/quiz result: round(percentage / 10) per result (0-10)
#   speaking task: submitted (or reviewed) = 3 per task
# Students see only the top 3 (or top 10 when the teacher turns the
# top-3-only toggle off) plus their own points/rank — never a full
# ranking with low scorers shamed.

_MAX_LESSON_TEXT = 20000
_MAX_SPEAKING_TEXT = 10000
_MAX_SPEAKING_INSTRUCTIONS = 5000

# Leaderboard: how many rows a student may ever see.
LEADERBOARD_TOP_ONLY_N = 3
LEADERBOARD_TOP_EXTENDED_N = 10

# Points per real action (see the header above).
_POINTS_ATTENDANCE_PRESENT = 2
_POINTS_ATTENDANCE_LATE = 1
_POINTS_HOMEWORK_ON_TIME = 3
_POINTS_HOMEWORK_LATE = 1
_POINTS_SPEAKING_SUBMITTED = 3

# Env var NAMES only — the values are never read into logs or
# responses. No LLM provider key exists in this environment, so the
# generate step returns an honest 501 (see generate_revision_draft).
_LLM_KEY_ENV_VARS = ("OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY")


def _llm_provider_configured() -> bool:
    """True when ANY supported LLM provider key is present in the
    environment. Only the presence is checked — the value is never
    read, logged or sent anywhere."""
    return any(os.environ.get(name) for name in _LLM_KEY_ENV_VARS)


# --- revision-quiz drafts ---------------------------------------------------

def _draft_out(
    draft: RevisionQuizDraft,
    group_name: str | None = None,
    question_count: int = 0,
) -> dict:
    return {
        "id": draft.id,
        "organization_id": draft.organization_id,
        "group_id": draft.group_id,
        "group_name": group_name,
        "title": draft.title,
        "lesson_text": draft.lesson_text,
        "status": draft.status,
        "total_marks": draft.total_marks,
        "published_exam_id": draft.published_exam_id,
        "question_count": question_count,
        "created_by": draft.created_by,
        "created_at": draft.created_at,
        "updated_at": draft.updated_at,
    }


def _draft_question_out(question: RevisionQuizDraftQuestion) -> dict:
    # Drafts are teacher-only, so the correct answer is included —
    # the teacher is reviewing/editing it. Students never see drafts.
    return {
        "id": question.id,
        "draft_id": question.draft_id,
        "position": question.position,
        "question_text": question.question_text,
        "options": list(question.options),
        "correct_option": question.correct_option,
    }


async def _load_draft_questions(
    session: AsyncSession,
    organization_id: uuid.UUID,
    draft_id: uuid.UUID,
) -> list[RevisionQuizDraftQuestion]:
    rows = (
        await session.execute(
            select(RevisionQuizDraftQuestion)
            .where(
                RevisionQuizDraftQuestion.organization_id == organization_id,
                RevisionQuizDraftQuestion.draft_id == draft_id,
            )
            .order_by(RevisionQuizDraftQuestion.position)
        )
    ).scalars().all()
    return list(rows)


async def _draft_question_counts(
    session: AsyncSession,
    organization_id: uuid.UUID,
    draft_ids: list[uuid.UUID],
) -> dict[uuid.UUID, int]:
    if not draft_ids:
        return {}
    rows = (
        await session.execute(
            select(RevisionQuizDraftQuestion.draft_id, func.count())
            .where(
                RevisionQuizDraftQuestion.organization_id == organization_id,
                RevisionQuizDraftQuestion.draft_id.in_(draft_ids),
            )
            .group_by(RevisionQuizDraftQuestion.draft_id)
        )
    ).all()
    return {draft_id: count for draft_id, count in rows}


async def _load_draft_group(
    session: AsyncSession,
    organization_id: uuid.UUID,
    draft: RevisionQuizDraft,
) -> Group | None:
    if draft.group_id is None:
        return None
    group = await load_org_row(
        session, Group, draft.group_id, organization_id
    )
    _check_not_deleted(group, "Group")
    return group


async def create_revision_draft(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID | None,
    title: str,
    lesson_text: str,
    total_marks,
) -> dict:
    """Create an AI-revision-quiz draft: the teacher pastes lesson
    text (and a title). Same write scope as creating an exam
    (OWNER/ADMIN, the group's own teacher, or a grades-job
    assistant). The draft holds the lesson text only — questions
    come from the generate step (501 without a provider key) or
    from the teacher's own hand in the MCQ editor."""
    title = _validate_name(title, "title")
    text = (lesson_text or "").strip()
    if not text:
        raise ApiError(
            422, "validation_error", "lesson_text must not be empty."
        )
    if len(text) > _MAX_LESSON_TEXT:
        raise ApiError(
            422,
            "validation_error",
            f"lesson_text must be at most {_MAX_LESSON_TEXT} characters.",
        )
    total = _validate_total_marks(total_marks)
    group = None
    if group_id is not None:
        group = await load_org_row(session, Group, group_id, organization_id)
        _check_not_deleted(group, "Group")
    await _exam_write_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    await require_writes_allowed(session, organization_id)
    draft = RevisionQuizDraft(
        organization_id=organization_id,
        group_id=group.id if group is not None else None,
        title=title,
        lesson_text=text,
        status="draft",
        total_marks=total,
        created_by=user.id,
    )
    session.add(draft)
    await session.flush()
    await log_audit(
        session,
        action="revision_drafts.created",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="revision_quiz_draft",
        target_id=draft.id,
        details={"title": title},
    )
    await session.commit()
    await session.refresh(draft)
    return _draft_out(draft, group.name if group else None, 0)


async def list_revision_drafts(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID | None = None,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[dict], int]:
    """Teacher-only list of revision-quiz drafts. Students and
    parents get a 403 — drafts hold lesson text and draft answers
    that must never reach a student view. A teacher sees only their
    own groups' drafts (plus org-wide ones); OWNER/ADMIN and a
    grades-job assistant see org-wide."""
    role = await _resolve_role(session, user, organization_id)
    if role in ("STUDENT", "PARENT"):
        raise ApiError(
            403,
            "forbidden",
            "Revision quiz drafts are for teachers only.",
        )
    group = None
    if group_id is not None:
        group = await load_org_row(session, Group, group_id, organization_id)
        _check_not_deleted(group, "Group")
    if role == "TEACHER" and group is not None:
        if group.teacher_user_id != user.id:
            raise ApiError(
                403,
                "forbidden",
                "You do not have permission for this group.",
            )
    elif role == "ASSISTANT":
        job = await _assistant_job(session, organization_id, user.id)
        if job not in ("grades", "all"):
            raise ApiError(
                403,
                "forbidden",
                "Revision quiz drafts are for teachers only.",
            )
    stmt = scoped_select(RevisionQuizDraft, organization_id)
    if group_id is not None:
        stmt = stmt.where(RevisionQuizDraft.group_id == group_id)
    elif role == "TEACHER":
        own_groups = await _teacher_group_ids(
            session, organization_id, user.id
        )
        stmt = stmt.where(
            (RevisionQuizDraft.group_id.is_(None))
            | (RevisionQuizDraft.group_id.in_(own_groups))
            if own_groups
            else (RevisionQuizDraft.group_id.is_(None))
        )
    total = (
        await session.execute(
            select(func.count()).select_from(stmt.subquery())
        )
    ).scalar_one()
    rows = (
        await session.execute(
            stmt.order_by(RevisionQuizDraft.created_at.desc())
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).scalars().all()
    drafts = list(rows)
    group_ids = {d.group_id for d in drafts if d.group_id is not None}
    group_names: dict = {}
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
    counts = await _draft_question_counts(
        session, organization_id, [d.id for d in drafts]
    )
    return [
        _draft_out(
            d,
            group_names.get(d.group_id),
            counts.get(d.id, 0),
        )
        for d in drafts
    ], total


async def get_revision_draft(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    draft_id: uuid.UUID,
) -> dict:
    """One draft WITH its questions (teacher-only, with answers —
    the teacher is reviewing them)."""
    draft = await load_org_row(
        session, RevisionQuizDraft, draft_id, organization_id
    )
    group = await _load_draft_group(session, organization_id, draft)
    await _exam_write_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    questions = await _load_draft_questions(session, organization_id, draft.id)
    out = _draft_out(
        draft, group.name if group else None, len(questions)
    )
    out["questions"] = [_draft_question_out(q) for q in questions]
    return out


async def generate_revision_draft(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    draft_id: uuid.UUID,
) -> dict:
    """Ask the AI to generate MCQ questions from the draft's lesson
    text. HONEST LIMIT: no LLM provider key is configured in this
    environment (no OPENAI_API_KEY / ANTHROPIC_API_KEY /
    GEMINI_API_KEY), so generation is UNAVAILABLE — the endpoint
    records the attempt (status 'awaiting_generation') and returns
    a clear 501 telling the teacher to ask the owner to connect a
    provider key. It NEVER returns faked questions, and NOTHING is
    auto-published: the teacher writes/edits the questions by hand
    and publishes explicitly. If a key is ever present, the provider
    call plugs in here (server-side only — the key never reaches
    the frontend); until then this stays a 501."""
    draft = await load_org_row(
        session, RevisionQuizDraft, draft_id, organization_id
    )
    group = await _load_draft_group(session, organization_id, draft)
    await _exam_write_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    if draft.status == "published":
        raise ApiError(
            422,
            "validation_error",
            "This draft is already published as a revision quiz.",
        )
    await require_writes_allowed(session, organization_id)
    if not _llm_provider_configured():
        draft.status = "awaiting_generation"
        await session.commit()
        await session.refresh(draft)
        raise ApiError(
            501,
            "ai_generation_unavailable",
            "AI generation needs an LLM provider key — ask the owner "
            "to connect one. You can still write the questions by "
            "hand in the MCQ editor and publish the quiz.",
        )
    # A key is present but no provider client is wired yet: say so
    # plainly instead of pretending generation worked.
    draft.status = "awaiting_generation"
    await session.commit()
    await session.refresh(draft)
    raise ApiError(
        501,
        "ai_generation_unavailable",
        "An LLM provider key is present, but AI generation is not "
        "wired to a provider yet — ask the owner to finish the "
        "connection. You can still write the questions by hand in "
        "the MCQ editor and publish the quiz.",
    )


async def replace_draft_questions(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    draft_id: uuid.UUID,
    questions: list[dict] | None,
) -> dict:
    """Replace all questions of a draft (the teacher's review/edit
    step, in the same MCQ editor as Phase 19 exams). Locked once
    the draft is published — the published exam is then edited
    through the exam's own question flow, if at all."""
    draft = await load_org_row(
        session, RevisionQuizDraft, draft_id, organization_id
    )
    group = await _load_draft_group(session, organization_id, draft)
    await _exam_write_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    if draft.status == "published":
        raise ApiError(
            422,
            "validation_error",
            "This draft is already published and its questions are locked.",
        )
    await require_writes_allowed(session, organization_id)
    clean = _validate_questions(questions)
    await session.execute(
        delete(RevisionQuizDraftQuestion).where(
            RevisionQuizDraftQuestion.organization_id == organization_id,
            RevisionQuizDraftQuestion.draft_id == draft.id,
        )
    )
    for q in clean:
        session.add(
            RevisionQuizDraftQuestion(
                organization_id=organization_id,
                draft_id=draft.id,
                position=q["position"],
                question_text=q["question_text"],
                options=q["options"],
                correct_option=q["correct_option"],
            )
        )
    draft.status = "ready"
    await session.flush()
    await log_audit(
        session,
        action="revision_drafts.questions_replaced",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="revision_quiz_draft",
        target_id=draft.id,
        details={"question_count": len(clean)},
    )
    await session.commit()
    # The status change expired the draft's server-side updated_at
    # (onupdate=func.now()): refresh it async BEFORE touching any
    # attribute — a plain re-load would leave the expired column to
    # a sync lazy load, which an async session cannot do
    # (MissingGreenlet). The group was not mutated, so its name is
    # still loaded.
    await session.refresh(draft)
    questions = await _load_draft_questions(session, organization_id, draft.id)
    out = _draft_out(
        draft, group.name if group else None, len(questions)
    )
    out["questions"] = [_draft_question_out(q) for q in questions]
    return out


async def publish_revision_draft(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    draft_id: uuid.UUID,
) -> dict:
    """Publish a draft: the teacher has reviewed the questions, so
    they become a real 'revision'/'mcq' exam — takeable in-app,
    auto-graded, results in the student file. The draft is marked
    published and points at the exam; students are notified like
    any new exam."""
    draft = await load_org_row(
        session, RevisionQuizDraft, draft_id, organization_id
    )
    group = await _load_draft_group(session, organization_id, draft)
    await _exam_write_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    if draft.status == "published":
        raise ApiError(
            422,
            "validation_error",
            "This draft is already published as a revision quiz.",
        )
    await require_writes_allowed(session, organization_id)
    questions = await _load_draft_questions(session, organization_id, draft.id)
    if not questions:
        raise ApiError(
            422,
            "validation_error",
            "Add at least one question before publishing.",
        )
    exam = Exam(
        organization_id=organization_id,
        group_id=group.id if group is not None else None,
        title=draft.title,
        total_marks=draft.total_marks,
        exam_date=None,
        mode="mcq",
        forms_url=None,
        kind="revision",
    )
    session.add(exam)
    await session.flush()
    for q in questions:
        session.add(
            ExamQuestion(
                organization_id=organization_id,
                exam_id=exam.id,
                position=q.position,
                question_text=q.question_text,
                options=list(q.options),
                correct_option=q.correct_option,
            )
        )
    draft.status = "published"
    draft.published_exam_id = exam.id
    await session.flush()
    await log_audit(
        session,
        action="revision_drafts.published",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="revision_quiz_draft",
        target_id=draft.id,
        details={
            "exam_id": str(exam.id),
            "question_count": len(questions),
        },
    )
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
            title=f"مراجعة جديدة — {draft.title}",
            body=(
                f"تم نشر مراجعة {draft.title} "
                + (
                    f"لمجموعة {group.name}."
                    if group is not None
                    else " لكل طلاب المنظمة."
                )
            ),
            entity_type="exam",
            entity_id=exam.id,
        )
    await session.commit()
    await session.refresh(exam)
    return _exam_out(exam, group.name if group else None, len(questions))


async def update_revision_draft(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    draft_id: uuid.UUID,
    fields: dict,
) -> dict:
    """Phase 3.5 Batch C: edit a revision draft's own fields
    (title, lesson text, group, total marks) while it is still a
    draft. A published draft is locked — the exam it became is
    edited through the exam editor instead (422). Same write scope
    as creating/deleting a draft."""
    draft = await load_org_row(
        session, RevisionQuizDraft, draft_id, organization_id
    )
    group = await _load_draft_group(session, organization_id, draft)
    await _exam_write_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    if draft.status == "published":
        raise ApiError(
            422, "validation_error",
            "نُشرت هذه المراجعة بالفعل؛ عدّل الامتحان المنشور "
            "من محرر الامتحانات.",
        )
    await require_writes_allowed(session, organization_id)
    if "group_id" in fields and fields["group_id"] != draft.group_id:
        if fields["group_id"] is None:
            group = None
        else:
            group = await load_org_row(
                session, Group, fields["group_id"], organization_id
            )
            _check_not_deleted(group, "Group")
        await _exam_write_scope(
            session, user=user, organization_id=organization_id,
            group=group,
        )
        draft.group_id = group.id if group is not None else None
    if fields.get("title") is not None:
        draft.title = _validate_name(fields["title"], "title")
    if fields.get("lesson_text") is not None:
        text = fields["lesson_text"].strip()
        if not text:
            raise ApiError(
                422, "validation_error",
                "lesson_text must not be empty.",
            )
        if len(text) > _MAX_LESSON_TEXT:
            raise ApiError(
                422, "validation_error",
                f"lesson_text must be at most {_MAX_LESSON_TEXT} "
                "characters.",
            )
        draft.lesson_text = text
    if fields.get("total_marks") is not None:
        draft.total_marks = _validate_total_marks(fields["total_marks"])
    await session.flush()
    await log_audit(
        session, action="revision_drafts.updated",
        actor_user_id=user.id, organization_id=organization_id,
        target_type="revision_quiz_draft", target_id=draft.id,
        details={"title": draft.title,
                 "fields": sorted(fields.keys())},
    )
    await session.commit()
    await session.refresh(draft)
    counts = await _draft_question_counts(
        session, organization_id, [draft.id]
    )
    return _draft_out(
        draft, group.name if group else None, counts.get(draft.id, 0)
    )


async def delete_revision_draft(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    draft_id: uuid.UUID,
) -> None:
    """Delete an unpublished draft (with its draft questions). A
    published draft cannot be deleted — the exam it became stands
    on its own."""
    draft = await load_org_row(
        session, RevisionQuizDraft, draft_id, organization_id
    )
    group = await _load_draft_group(session, organization_id, draft)
    await _exam_write_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    if draft.status == "published":
        raise ApiError(
            422,
            "validation_error",
            "A published draft cannot be deleted — the revision quiz "
            "it became stands on its own.",
        )
    await require_writes_allowed(session, organization_id)
    await session.execute(
        delete(RevisionQuizDraftQuestion).where(
            RevisionQuizDraftQuestion.organization_id == organization_id,
            RevisionQuizDraftQuestion.draft_id == draft.id,
        )
    )
    await session.delete(draft)
    await log_audit(
        session,
        action="revision_drafts.deleted",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="revision_quiz_draft",
        target_id=draft.id,
        details={"title": draft.title},
    )
    await session.commit()


# --- speaking tasks (Phase 21C) ---------------------------------------------
# The teacher defines the task (title, instructions, optional time
# limit) and can change it each time by creating a new one — creating
# a task deactivates the previous active task in the same group, so
# students always see exactly one current task per group. Voice
# recording is PARKED by the owner (Dec 10): submissions are TEXT
# responses only. The teacher reviews each submission (feedback +
# reviewed status); a reviewed submission is final.

async def _speaking_write_scope(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group: Group,
) -> None:
    """Who may create a speaking task: OWNER/ADMIN, the group's own
    teacher, or an assistant (same reading as homework creation —
    no assistant↔group link exists, so an assistant creates
    org-wide)."""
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
        "You do not have permission to create speaking tasks for this group.",
    )


async def _speaking_manage_scope(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group: Group,
) -> None:
    """Who may review a speaking submission: OWNER/ADMIN or the
    group's own teacher. Assistants may create tasks but never
    review submissions (the exam/homework pattern)."""
    role = await _resolve_role(session, user, organization_id)
    if role in _MANAGE_ROLES:
        return
    if role == "TEACHER" and group.teacher_user_id == user.id:
        return
    raise ApiError(
        403,
        "forbidden",
        "You do not have permission to review speaking tasks for this group.",
    )


async def _speaking_read_scope(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group: Group | None = None,
    student: Student | None = None,
    strict_group: bool = False,
) -> None:
    """Role check for reading speaking tasks and submissions.
    Mirrors _homework_read_scope: a task always belongs to exactly
    one group, so the group check IS the branch check."""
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
                return
        else:
            return
    elif role == "STUDENT":
        linked = await _linked_student_id(session, organization_id, user.id)
        if student is not None:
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
                return
        else:
            return
    raise ApiError(
        403,
        "forbidden",
        "You do not have permission to read speaking tasks.",
    )


def _speaking_task_out(
    task: SpeakingTask, group_name: str | None = None
) -> dict:
    return {
        "id": task.id,
        "organization_id": task.organization_id,
        "group_id": task.group_id,
        "group_name": group_name,
        "title": task.title,
        "instructions": task.instructions,
        "time_limit_minutes": task.time_limit_minutes,
        "is_active": task.is_active,
        "created_by": task.created_by,
        "created_at": task.created_at,
        "updated_at": task.updated_at,
    }


def _speaking_submission_out(
    row: SpeakingSubmission,
    student_name: str | None = None,
    task_title: str | None = None,
) -> dict:
    return {
        "id": row.id,
        "organization_id": row.organization_id,
        "speaking_task_id": row.speaking_task_id,
        "task_title": task_title,
        "student_id": row.student_id,
        "student_name": student_name,
        "content": row.content,
        "status": row.status,
        "feedback": row.feedback,
        "reviewed_by": row.reviewed_by,
        "reviewed_at": row.reviewed_at,
        "created_at": row.created_at,
        "updated_at": row.updated_at,
    }


async def _speaking_task_group(
    session: AsyncSession, organization_id: uuid.UUID, task: SpeakingTask
) -> Group:
    group = await load_org_row(
        session, Group, task.group_id, organization_id
    )
    _check_not_deleted(group, "Group")
    return group


async def create_speaking_task(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID,
    title: str,
    instructions: str | None,
    time_limit_minutes: int | None,
) -> dict:
    """Create a speaking task for one group. Creating a new task
    deactivates the previous active task in the same group — the
    teacher changes the task each time by creating a new one, and
    students always see exactly one current task per group."""
    title = _validate_name(title, "title")
    clean_instructions: str | None = None
    if instructions is not None:
        clean_instructions = instructions.strip() or None
        if (
            clean_instructions is not None
            and len(clean_instructions) > _MAX_SPEAKING_INSTRUCTIONS
        ):
            raise ApiError(
                422,
                "validation_error",
                "instructions must be at most "
                f"{_MAX_SPEAKING_INSTRUCTIONS} characters.",
            )
    if time_limit_minutes is not None and time_limit_minutes <= 0:
        raise ApiError(
            422,
            "validation_error",
            "time_limit_minutes must be positive.",
        )
    group = await load_org_row(session, Group, group_id, organization_id)
    _check_not_deleted(group, "Group")
    await _speaking_write_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    await require_writes_allowed(session, organization_id)
    # The new task replaces the current one in this group.
    await session.execute(
        update(SpeakingTask)
        .where(
            SpeakingTask.organization_id == organization_id,
            SpeakingTask.group_id == group.id,
            SpeakingTask.is_active.is_(True),
        )
        .values(is_active=False)
    )
    task = SpeakingTask(
        organization_id=organization_id,
        group_id=group.id,
        title=title,
        instructions=clean_instructions,
        time_limit_minutes=time_limit_minutes,
        is_active=True,
        created_by=user.id,
    )
    session.add(task)
    await session.flush()
    await log_audit(
        session,
        action="speaking_tasks.created",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="speaking_task",
        target_id=task.id,
        details={"group_id": str(group.id), "title": title},
    )
    await session.commit()
    await session.refresh(task)
    return _speaking_task_out(task, group.name)


async def list_speaking_tasks(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID | None = None,
    active_only: bool = False,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[dict], int]:
    """List speaking tasks. Staff see all in scope; students and
    parents see only ACTIVE tasks of their own groups (the current
    task — old ones are history the teacher keeps, not something
    a student still answers)."""
    role = await _resolve_role(session, user, organization_id)
    group = None
    if group_id is not None:
        group = await load_org_row(session, Group, group_id, organization_id)
        _check_not_deleted(group, "Group")
    await _speaking_read_scope(
        session,
        user=user,
        organization_id=organization_id,
        group=group,
    )
    stmt = scoped_select(SpeakingTask, organization_id)
    if group_id is not None:
        stmt = stmt.where(SpeakingTask.group_id == group_id)
    if role == "TEACHER":
        own_groups = await _teacher_group_ids(
            session, organization_id, user.id
        )
        stmt = stmt.where(
            SpeakingTask.group_id.in_(own_groups) if own_groups else False
        )
    elif role == "PARENT":
        allowed_groups = await _parent_group_ids(
            session, organization_id, user.id
        )
        stmt = stmt.where(
            SpeakingTask.group_id.in_(allowed_groups)
            if allowed_groups
            else False
        )
    elif role == "STUDENT":
        linked = await _linked_student_id(session, organization_id, user.id)
        if linked is None:
            return [], 0
        own_groups = await _student_group_ids(
            session, organization_id, linked
        )
        stmt = stmt.where(
            SpeakingTask.group_id.in_(own_groups) if own_groups else False
        )
    if active_only or role in ("STUDENT", "PARENT"):
        stmt = stmt.where(SpeakingTask.is_active.is_(True))
    total = (
        await session.execute(
            select(func.count()).select_from(stmt.subquery())
        )
    ).scalar_one()
    rows = (
        await session.execute(
            stmt.order_by(SpeakingTask.created_at.desc())
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).scalars().all()
    tasks = list(rows)
    group_ids = {t.group_id for t in tasks}
    group_names: dict = {}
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
        _speaking_task_out(t, group_names.get(t.group_id)) for t in tasks
    ], total


async def get_speaking_task(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    task_id: uuid.UUID,
) -> dict:
    task = await load_org_row(
        session, SpeakingTask, task_id, organization_id
    )
    group = await _speaking_task_group(session, organization_id, task)
    await _speaking_read_scope(
        session,
        user=user,
        organization_id=organization_id,
        group=group,
        strict_group=True,
    )
    return _speaking_task_out(task, group.name)


async def submit_speaking(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    task_id: uuid.UUID,
    content: str,
) -> dict:
    """Submit (or re-submit) a TEXT response to a speaking task.
    STUDENT only, own linked record, enrolled in the task's group.
    Re-submitting replaces the answer while the submission is not
    yet reviewed; a reviewed submission is final. Voice recording
    is PARKED — this is a written response, not audio."""
    role = await _resolve_role(session, user, organization_id)
    if role != "STUDENT":
        raise ApiError(
            403,
            "forbidden",
            "Only students submit speaking tasks.",
        )
    linked = await _linked_student_id(session, organization_id, user.id)
    if linked is None:
        raise ApiError(
            403,
            "forbidden",
            "Your account is not linked to a student record.",
        )
    text = _validate_homework_text(content, "content", _MAX_SPEAKING_TEXT)
    task = await load_org_row(
        session, SpeakingTask, task_id, organization_id
    )
    group = await _speaking_task_group(session, organization_id, task)
    await _speaking_read_scope(
        session,
        user=user,
        organization_id=organization_id,
        group=group,
        strict_group=True,
    )
    if not task.is_active:
        raise ApiError(
            422,
            "validation_error",
            "This speaking task is no longer active.",
        )
    await require_writes_allowed(session, organization_id)
    row = (
        await session.execute(
            select(SpeakingSubmission).where(
                SpeakingSubmission.organization_id == organization_id,
                SpeakingSubmission.speaking_task_id == task.id,
                SpeakingSubmission.student_id == linked,
            )
            .with_for_update()
        )
    ).scalar_one_or_none()
    if row is not None and row.status == "reviewed":
        raise ApiError(
            422,
            "validation_error",
            "This speaking task has already been reviewed and cannot "
            "be resubmitted.",
        )
    if row is None:
        row = SpeakingSubmission(
            organization_id=organization_id,
            speaking_task_id=task.id,
            student_id=linked,
            status="submitted",
            content=text,
        )
        session.add(row)
    else:
        row.content = text
        row.status = "submitted"
    await session.flush()
    await log_audit(
        session,
        action="speaking_submissions.submitted",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="speaking_submission",
        target_id=row.id,
        details={"speaking_task_id": str(task.id)},
    )
    await session.commit()
    await session.refresh(row)
    student = await load_org_row(session, Student, linked, organization_id)
    return _speaking_submission_out(row, student.full_name, task.title)


async def list_speaking_submissions(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    task_id: uuid.UUID,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[dict], int]:
    """Read one task's submissions. Staff see every submission;
    PARENT only linked children; STUDENT only their own row."""
    task = await load_org_row(
        session, SpeakingTask, task_id, organization_id
    )
    group = await _speaking_task_group(session, organization_id, task)
    await _speaking_read_scope(
        session,
        user=user,
        organization_id=organization_id,
        group=group,
    )
    role = await _resolve_role(session, user, organization_id)
    stmt = scoped_select(SpeakingSubmission, organization_id).where(
        SpeakingSubmission.speaking_task_id == task.id
    )
    if role == "PARENT":
        allowed = await _parent_student_ids(
            session, organization_id, user.id
        )
        if not allowed:
            return [], 0
        stmt = stmt.where(SpeakingSubmission.student_id.in_(allowed))
    elif role == "STUDENT":
        linked = await _linked_student_id(session, organization_id, user.id)
        if linked is None:
            return [], 0
        stmt = stmt.where(SpeakingSubmission.student_id == linked)
    total = (
        await session.execute(
            select(func.count()).select_from(stmt.subquery())
        )
    ).scalar_one()
    rows = (
        await session.execute(
            stmt.order_by(SpeakingSubmission.created_at.desc())
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).scalars().all()
    submissions = list(rows)
    student_names: dict = {}
    student_ids = {r.student_id for r in submissions}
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
        _speaking_submission_out(
            r, student_names.get(r.student_id), task.title
        )
        for r in submissions
    ], total


async def review_speaking_submission(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    task_id: uuid.UUID,
    student_id: uuid.UUID,
    feedback: str | None,
) -> dict:
    """Review one submission: optional written feedback + reviewed
    status. OWNER/ADMIN or the group's own teacher; the submission
    must already exist (404, not an upsert — the exam-result
    pattern). A reviewed submission is final."""
    task = await load_org_row(
        session, SpeakingTask, task_id, organization_id
    )
    group = await _speaking_task_group(session, organization_id, task)
    await _speaking_manage_scope(
        session, user=user, organization_id=organization_id, group=group
    )
    await require_writes_allowed(session, organization_id)
    row = (
        await session.execute(
            select(SpeakingSubmission).where(
                SpeakingSubmission.organization_id == organization_id,
                SpeakingSubmission.speaking_task_id == task.id,
                SpeakingSubmission.student_id == student_id,
            )
        )
    ).scalar_one_or_none()
    if row is None:
        raise ApiError(
            404, "not_found", "Speaking submission not found."
        )
    clean_feedback: str | None = None
    if feedback is not None:
        clean_feedback = feedback.strip() or None
        if (
            clean_feedback is not None
            and len(clean_feedback) > _MAX_SPEAKING_INSTRUCTIONS
        ):
            raise ApiError(
                422,
                "validation_error",
                "feedback must be at most "
                f"{_MAX_SPEAKING_INSTRUCTIONS} characters.",
            )
    row.feedback = clean_feedback
    row.status = "reviewed"
    row.reviewed_by = user.id
    row.reviewed_at = datetime.now(UTC)
    await log_audit(
        session,
        action="speaking_submissions.reviewed",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="speaking_submission",
        target_id=row.id,
        details={"speaking_task_id": str(task.id)},
    )
    await session.commit()
    await session.refresh(row)
    student = await load_org_row(session, Student, student_id, organization_id)
    return _speaking_submission_out(row, student.full_name, task.title)


# --- leaderboard (Phase 21C) ------------------------------------------------
# Points are computed from the source records on every read — there
# is NO stored points column anywhere, so points can never be
# awarded by hand, gamed, or go stale. The rules live in the module
# header (attendance 2/1/0, homework 3/1, exam round(pct/10),
# speaking 3).

async def _load_org(
    session: AsyncSession, organization_id: uuid.UUID
) -> Organization:
    """Load the organization row itself. load_org_row() cannot be
    used here — Organization has no organization_id column (it IS
    the org). Membership is already verified by _resolve_role()
    before this is called, so a missing row is a plain 404."""
    org = await session.get(Organization, organization_id)
    if org is None:
        raise ApiError(404, "not_found", "Organization not found.")
    return org


async def get_leaderboard_settings(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
) -> dict:
    """Any org member may read the leaderboard settings (students
    need them to know whether the board is shown at all)."""
    await _resolve_role(session, user, organization_id)
    org = await _load_org(session, organization_id)
    return {
        "organization_id": org.id,
        "leaderboard_visible": org.leaderboard_visible,
        "leaderboard_top_only": org.leaderboard_top_only,
    }


async def update_leaderboard_settings(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    leaderboard_visible: bool | None = None,
    leaderboard_top_only: bool | None = None,
) -> dict:
    """The teacher controls the leaderboard: show/hide it, and top-3
    only vs a longer (still capped) list. OWNER/ADMIN or any teacher
    of the org; the setting is org-wide, not per group."""
    role = await _resolve_role(session, user, organization_id)
    if role not in _MANAGE_ROLES and role != "TEACHER":
        raise ApiError(
            403,
            "forbidden",
            "Only the organization owner, an admin or a teacher "
            "controls the leaderboard.",
        )
    await require_writes_allowed(session, organization_id)
    org = await _load_org(session, organization_id)
    if leaderboard_visible is not None:
        org.leaderboard_visible = bool(leaderboard_visible)
    if leaderboard_top_only is not None:
        org.leaderboard_top_only = bool(leaderboard_top_only)
    await log_audit(
        session,
        action="leaderboard.settings_updated",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="organization",
        target_id=org.id,
        details={
            "leaderboard_visible": org.leaderboard_visible,
            "leaderboard_top_only": org.leaderboard_top_only,
        },
    )
    await session.commit()
    await session.refresh(org)
    return {
        "organization_id": org.id,
        "leaderboard_visible": org.leaderboard_visible,
        "leaderboard_top_only": org.leaderboard_top_only,
    }


async def get_leaderboard(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID | None = None,
    days: int = 7,
) -> dict:
    """Compute the leaderboard from the real records. Window: the
    last ``days`` days (default 7 — "hero of the week"), 1-90.
    Students and parents get a 403 when the teacher hid the board;
    staff still see it (with visible=false) so they can manage it.
    The response carries only the top N rows (3 when top-3-only is
    on, else 10) plus — for a student caller — their own points and
    rank, so a student can see where they stand without a full
    ranking ever being shown."""
    if days < 1 or days > 90:
        raise ApiError(
            422, "validation_error", "days must be between 1 and 90."
        )
    role = await _resolve_role(session, user, organization_id)
    org = await _load_org(session, organization_id)
    if not org.leaderboard_visible and role in ("STUDENT", "PARENT"):
        raise ApiError(
            403,
            "forbidden",
            "The leaderboard is hidden by the teacher.",
        )
    group = None
    if group_id is not None:
        group = await load_org_row(session, Group, group_id, organization_id)
        _check_not_deleted(group, "Group")
        if role == "STUDENT":
            linked = await _linked_student_id(
                session, organization_id, user.id
            )
            if linked is None:
                return _leaderboard_out(
                    org, group, days, entries=[], me=None
                )
            enrolled = await _student_group_ids(
                session, organization_id, linked
            )
            if group.id not in enrolled:
                raise ApiError(
                    403,
                    "forbidden",
                    "You do not have permission for this group.",
                )
        elif role == "TEACHER":
            if group.teacher_user_id != user.id:
                raise ApiError(
                    403,
                    "forbidden",
                    "You do not have permission for this group.",
                )
        elif role == "PARENT":
            allowed = await _parent_group_ids(
                session, organization_id, user.id
            )
            if group.id not in allowed:
                raise ApiError(
                    403,
                    "forbidden",
                    "You do not have permission for this group.",
                )
    scope_group_ids: set[uuid.UUID]
    if group is not None:
        scope_group_ids = {group.id}
    elif role == "TEACHER":
        scope_group_ids = await _teacher_group_ids(
            session, organization_id, user.id
        )
    elif role == "PARENT":
        scope_group_ids = await _parent_group_ids(
            session, organization_id, user.id
        )
    elif role == "STUDENT":
        linked = await _linked_student_id(session, organization_id, user.id)
        if linked is None:
            return _leaderboard_out(org, group, days, entries=[], me=None)
        scope_group_ids = await _student_group_ids(
            session, organization_id, linked
        )
    else:
        rows = (
            await session.execute(
                select(Group.id).where(
                    Group.organization_id == organization_id,
                    Group.deleted_at.is_(None),
                )
            )
        ).scalars().all()
        scope_group_ids = set(rows)
    if not scope_group_ids:
        return _leaderboard_out(org, group, days, entries=[], me=None)
    # The scoped students: active enrollments in the scope groups.
    student_rows = (
        await session.execute(
            select(Student.id, Student.full_name)
            .join(
                GroupEnrollment,
                GroupEnrollment.student_id == Student.id,
            )
            .where(
                Student.organization_id == organization_id,
                Student.deleted_at.is_(None),
                GroupEnrollment.organization_id == organization_id,
                GroupEnrollment.group_id.in_(scope_group_ids),
                GroupEnrollment.ended_at.is_(None),
            )
            .distinct()
        )
    ).all()
    names = {row[0]: row[1] for row in student_rows}
    student_ids = set(names)
    points: dict[uuid.UUID, dict[str, int]] = {
        sid: {
            "attendance": 0,
            "homework": 0,
            "exams": 0,
            "speaking": 0,
            "total": 0,
        }
        for sid in student_ids
    }
    window_start_date = date.today() - timedelta(days=days - 1)
    window_start = datetime.combine(
        window_start_date, time.min, tzinfo=UTC
    )
    # 1) Attendance: present = 2, late = 1, absent = 0.
    att_rows = (
        await session.execute(
            select(AttendanceRecord.student_id, AttendanceRecord.status)
            .where(
                AttendanceRecord.organization_id == organization_id,
                AttendanceRecord.group_id.in_(scope_group_ids),
                AttendanceRecord.session_date >= window_start_date,
                AttendanceRecord.student_id.in_(student_ids)
                if student_ids
                else False,
            )
        )
    ).all()
    for sid, status in att_rows:
        if sid not in points:
            continue
        if status == "present":
            points[sid]["attendance"] += _POINTS_ATTENDANCE_PRESENT
        elif status == "late":
            points[sid]["attendance"] += _POINTS_ATTENDANCE_LATE
    # 2) Homework: submitted on time = 3, late = 1. A submission
    #    counts once (the row is unique per homework+student).
    hw_rows = (
        await session.execute(
            select(
                HomeworkSubmission.student_id,
                HomeworkSubmission.created_at,
                Homework.due_date,
            )
            .join(
                Homework,
                Homework.id == HomeworkSubmission.homework_id,
            )
            .where(
                HomeworkSubmission.organization_id == organization_id,
                HomeworkSubmission.status.in_(("submitted", "graded")),
                HomeworkSubmission.created_at >= window_start,
                Homework.group_id.in_(scope_group_ids),
                HomeworkSubmission.student_id.in_(student_ids)
                if student_ids
                else False,
            )
        )
    ).all()
    for sid, submitted_at, due_date in hw_rows:
        if sid not in points:
            continue
        on_time = due_date is None or submitted_at.date() <= due_date
        points[sid]["homework"] += (
            _POINTS_HOMEWORK_ON_TIME if on_time else _POINTS_HOMEWORK_LATE
        )
    # 3) Exam/quiz results: round(percentage / 10) per result (0-10).
    exam_rows = (
        await session.execute(
            select(
                ExamResult.student_id,
                ExamResult.marks,
                Exam.total_marks,
            )
            .join(Exam, Exam.id == ExamResult.exam_id)
            .where(
                ExamResult.organization_id == organization_id,
                ExamResult.created_at >= window_start,
                Exam.group_id.in_(scope_group_ids)
                | Exam.group_id.is_(None)
                if group_id is None
                else Exam.group_id.in_(scope_group_ids),
                ExamResult.student_id.in_(student_ids)
                if student_ids
                else False,
            )
        )
    ).all()
    for sid, marks, total_marks in exam_rows:
        if sid not in points:
            continue
        if total_marks and total_marks > 0:
            pct = float(marks) / float(total_marks) * 100
            points[sid]["exams"] += round(pct / 10)
    # 4) Speaking: 3 per submitted (or reviewed) task response.
    sp_rows = (
        await session.execute(
            select(SpeakingSubmission.student_id)
            .join(
                SpeakingTask,
                SpeakingTask.id == SpeakingSubmission.speaking_task_id,
            )
            .where(
                SpeakingSubmission.organization_id == organization_id,
                SpeakingSubmission.status.in_(("submitted", "reviewed")),
                SpeakingSubmission.created_at >= window_start,
                SpeakingTask.group_id.in_(scope_group_ids),
                SpeakingSubmission.student_id.in_(student_ids)
                if student_ids
                else False,
            )
        )
    ).all()
    for (sid,) in sp_rows:
        if sid in points:
            points[sid]["speaking"] += _POINTS_SPEAKING_SUBMITTED
    for sid in points:
        row = points[sid]
        row["total"] = (
            row["attendance"] + row["homework"] + row["exams"] + row["speaking"]
        )
    ranked = sorted(
        points.items(),
        key=lambda item: (-item[1]["total"], names[item[0]]),
    )
    top_n = (
        LEADERBOARD_TOP_ONLY_N
        if org.leaderboard_top_only
        else LEADERBOARD_TOP_EXTENDED_N
    )
    entries = []
    for rank, (sid, row) in enumerate(ranked[:top_n], start=1):
        entries.append(
            {
                "rank": rank,
                "student_id": sid,
                "full_name": names[sid],
                "points": row["total"],
                "attendance_points": row["attendance"],
                "homework_points": row["homework"],
                "exam_points": row["exams"],
                "speaking_points": row["speaking"],
            }
        )
    me = None
    if role == "STUDENT":
        linked = await _linked_student_id(session, organization_id, user.id)
        if linked is not None and linked in points:
            rank = next(
                (
                    i + 1
                    for i, (sid, _row) in enumerate(ranked)
                    if sid == linked
                ),
                None,
            )
            me = {
                "student_id": linked,
                "points": points[linked]["total"],
                "rank": rank,
            }
    return _leaderboard_out(org, group, days, entries=entries, me=me)


def _leaderboard_out(
    org: Organization,
    group: Group | None,
    days: int,
    *,
    entries: list[dict],
    me: dict | None,
) -> dict:
    return {
        "organization_id": org.id,
        "group_id": group.id if group is not None else None,
        "group_name": group.name if group is not None else None,
        "days": days,
        "visible": org.leaderboard_visible,
        "top_only": org.leaderboard_top_only,
        "entries": entries,
        "me": me,
    }
