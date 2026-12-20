"""Phase 23B — roadmap step 4, Worker B (POST_PUSH_PLAN §23 items 5-10).

- §23.5 Import students from phone contacts: preview + import of
  contact rows (the browser Contact Picker, or a CSV/vCard file the
  teacher exported — parsing lives in the frontend; this service
  re-validates everything server-side, dedupes by phone/code, and
  only creates on the explicit import call, never on preview).
- §23.6 Scheduled messages: write now, surface at send_at. HONEST
  LIMIT: these are free-form texts with no approved Meta template,
  so they are not auto-sent on WhatsApp even when the org has
  connected its own number (template notifications + OTP do route
  via the org config). The arq worker flips due messages, creates
  in-app notifications, and the teacher taps a ready wa.me link.
- §23.7 Exam cheating signals: fast answers / identical patterns /
  same device, FLAGGED to the teacher only. Never auto-punish,
  never auto-zero, never change marks.
- §23.9 One-tap full org export to Excel (openpyxl, already a
  dependency — no new heavy dependency). OWNER/ADMIN only.
- §23.10 Pre-session alert 30 min before class (group, materials,
  absence-prone students) into in-app notifications, idempotent
  via the pre_session_alerts unique constraint.

(§23.8 model answer lives in core.py's homework serializer, where
every homework read already goes through one place.)

Tenant isolation: every query is organization_id-scoped and roles
are resolved through core._resolve_role (membership or an active
SUPER_ADMIN support grant), exactly like the rest of the platform.
"""

import io
import re
import uuid
from datetime import UTC, datetime, timedelta
from urllib.parse import quote
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app import core as core_service
from app.audit import log_audit
from app.branches import resolve_branch_id
from app.contacts import normalize_phone
from app.errors import ApiError
from app.models import (
    AttendanceRecord,
    Exam,
    ExamAnswer,
    ExamAttempt,
    ExamResult,
    Fee,
    Group,
    GroupEnrollment,
    GroupSchedule,
    GuardianLink,
    LearningMaterial,
    Notification,
    Organization,
    OrganizationMembership,
    Payment,
    PreSessionAlert,
    ScheduledMessage,
    Student,
    StudentLink,
    User,
)
from app.subscriptions import (
    check_limit,
    require_growth_allowed,
    require_writes_allowed,
)
from app.tenancy import find_org_member, load_org_row, scoped_select

CAIRO = ZoneInfo("Africa/Cairo")

_MANAGE_ROLES = {"ORGANIZATION_OWNER", "ADMIN"}
_STAFF_ROLES = {"ORGANIZATION_OWNER", "ADMIN", "TEACHER", "ASSISTANT"}

# Arabic-Indic / Eastern Arabic-Indic digits -> ASCII (Phase 21 fix,
# same mapping as routers/students.normalize_phone_digits).
_ARABIC_INDIC_DIGITS = str.maketrans(
    "٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789"
)


def normalize_phone_digits(value: str | None) -> str | None:
    if value is None:
        return None
    return value.translate(_ARABIC_INDIC_DIGITS)


def _phone_key(raw: str | None) -> str | None:
    """Dedupe key for a phone: E.164 when readable, else bare digits."""
    if not raw:
        return None
    cleaned = normalize_phone_digits(raw).strip()
    e164 = normalize_phone(cleaned)
    if e164:
        return e164
    digits = re.sub(r"\D", "", cleaned)
    return digits or None


def wa_me_link(phone: str | None, message: str) -> str | None:
    """Ready wa.me link, or None when the number is not a readable
    Egyptian/international mobile (never a broken link)."""
    e164 = normalize_phone(normalize_phone_digits(phone) if phone else None)
    if not e164:
        return None
    return f"https://wa.me/{e164[1:]}?text={quote(message)}"


async def _role(session, user, organization_id) -> str:
    return await core_service._resolve_role(session, user, organization_id)


def _forbidden(what: str) -> ApiError:
    return ApiError(403, "forbidden", f"You do not have permission to {what}.")


# --- §23.5 contacts import --------------------------------------------------

MAX_CONTACT_ROWS = 500


async def _existing_student_keys(session, organization_id):
    rows = (
        await session.execute(
            select(Student.phone, Student.parent_phone, Student.code).where(
                Student.organization_id == organization_id,
                Student.deleted_at.is_(None),
            )
        )
    ).all()
    phones: set[str] = set()
    codes: set[str] = set()
    for phone, parent_phone, code in rows:
        for raw in (phone, parent_phone):
            key = _phone_key(raw)
            if key:
                phones.add(key)
        if code:
            codes.add(code.strip())
    return phones, codes


def _clean_contact_row(row: dict, default_grade: str | None) -> dict:
    return {
        "full_name": (row.get("full_name") or "").strip(),
        "grade_level": (row.get("grade_level") or default_grade or "").strip(),
        "phone": normalize_phone_digits((row.get("phone") or "").strip()) or None,
        "parent_phone": normalize_phone_digits(
            (row.get("parent_phone") or "").strip()
        )
        or None,
        "code": (row.get("code") or "").strip() or None,
        "notes": (row.get("notes") or "").strip() or None,
    }


async def preview_contact_import(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    rows: list[dict],
    default_grade_level: str | None = None,
) -> dict:
    """Validate + dedupe contact rows WITHOUT creating anything.

    Each row comes back ready / duplicate / invalid with reasons, so
    the teacher sees exactly what will happen before importing.
    Dedupe: same phone (student or parent) or same code, against
    existing students AND within the batch itself.
    """
    role = await _role(session, user, organization_id)
    if role not in _MANAGE_ROLES | {"TEACHER"}:
        raise _forbidden("import students from contacts")
    if not isinstance(rows, list) or not rows:
        raise ApiError(422, "validation_error", "rows must not be empty.")
    if len(rows) > MAX_CONTACT_ROWS:
        raise ApiError(
            422,
            "validation_error",
            f"Too many rows: {len(rows)} (max {MAX_CONTACT_ROWS}).",
        )
    existing_phones, existing_codes = await _existing_student_keys(
        session, organization_id
    )
    seen_phones: set[str] = set()
    seen_codes: set[str] = set()
    out = []
    counts = {"ready": 0, "duplicate": 0, "invalid": 0}
    for index, raw in enumerate(rows):
        if not isinstance(raw, dict):
            raw = {}
        row = _clean_contact_row(raw, default_grade_level)
        reasons: list[str] = []
        status = "ready"
        # Same validation as student-create (core validators).
        try:
            core_service._validate_name(row["full_name"])
        except ApiError:
            status = "invalid"
            reasons.append("full_name must not be empty.")
        try:
            core_service._validate_grade(row["grade_level"])
        except ApiError:
            status = "invalid"
            reasons.append("grade_level must be one of: prep1, prep2, prep3.")
        if row["code"] is not None:
            try:
                row["code"] = core_service._validate_student_code(row["code"])
            except ApiError:
                status = "invalid"
                reasons.append("code must be 1-20 characters with no spaces.")
        phone_keys = [
            key
            for key in (_phone_key(row["phone"]), _phone_key(row["parent_phone"]))
            if key
        ]
        if status == "ready":
            if any(k in existing_phones for k in phone_keys):
                status = "duplicate"
                reasons.append("A student with this phone already exists.")
            elif row["code"] and row["code"] in existing_codes:
                status = "duplicate"
                reasons.append("This student code is already in use.")
            elif any(k in seen_phones for k in phone_keys):
                status = "duplicate"
                reasons.append("Duplicate phone within this import.")
            elif row["code"] and row["code"] in seen_codes:
                status = "duplicate"
                reasons.append("Duplicate code within this import.")
        if status == "ready":
            seen_phones.update(phone_keys)
            if row["code"]:
                seen_codes.add(row["code"])
        counts[status] += 1
        out.append({"index": index, "status": status, "reasons": reasons, **row})
    return {"rows": out, "counts": counts}


async def import_contacts(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    rows: list[dict],
    default_grade_level: str | None = None,
    group_id: uuid.UUID | None = None,
) -> dict:
    """Create the ready rows (re-previewed server-side, so a stale or
    tampered client list can never create duplicates). Optionally
    enrolls every created student in one group (capacity-checked).
    A TEACHER may only enroll into their own group."""
    preview = await preview_contact_import(
        session,
        user=user,
        organization_id=organization_id,
        rows=rows,
        default_grade_level=default_grade_level,
    )
    ready = [r for r in preview["rows"] if r["status"] == "ready"]
    group = None
    if group_id is not None:
        group = await load_org_row(session, Group, group_id, organization_id)
        core_service._check_not_deleted(group, "Group")
        role = await _role(session, user, organization_id)
        if role == "TEACHER" and group.teacher_user_id != user.id:
            raise _forbidden("import students into this group")
        if group.capacity is not None:
            enrolled = (
                await session.execute(
                    select(func.count())
                    .select_from(GroupEnrollment)
                    .where(
                        GroupEnrollment.organization_id == organization_id,
                        GroupEnrollment.group_id == group.id,
                        GroupEnrollment.ended_at.is_(None),
                    )
                )
            ).scalar_one()
            if enrolled + len(ready) > group.capacity:
                raise ApiError(
                    409,
                    "conflict",
                    "This group does not have room for all imported students.",
                )
    await require_growth_allowed(session, organization_id)
    if ready:
        await check_limit(session, organization_id, "students", additional=len(ready))
    branch_id = group.branch_id if group else await resolve_branch_id(
        session, organization_id, None
    )
    # Step 5: rows without a typed code get auto codes (typed
    # codes in this same import are reserved via ``taken``).
    auto_codes = iter(
        await core_service.generate_student_codes(
            session,
            organization_id,
            sum(1 for row in ready if not row["code"]),
            taken={row["code"] for row in ready if row["code"]},
        )
    )
    created: list[Student] = []
    for row in ready:
        student = Student(
            organization_id=organization_id,
            branch_id=branch_id,
            full_name=row["full_name"],
            grade_level=row["grade_level"],
            phone=row["phone"],
            parent_phone=row["parent_phone"],
            notes=row["notes"],
            code=row["code"] or next(auto_codes),
        )
        session.add(student)
        created.append(student)
    await session.flush()
    if group is not None:
        for student in created:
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
        action="student.contacts_imported",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="student",
        target_id=None,
        details={
            "created": len(created),
            "skipped": len(preview["rows"]) - len(created),
            "group_id": str(group.id) if group else None,
        },
    )
    await session.commit()
    return {
        "created": len(created),
        "student_ids": [str(s.id) for s in created],
        "counts": preview["counts"],
        "rows": preview["rows"],
    }


# --- §23.6 scheduled messages ------------------------------------------------

_MAX_MESSAGE_TITLE = 200
_MAX_MESSAGE_BODY = 4000


def _scheduled_out(row: ScheduledMessage) -> dict:
    message = f"{row.title}\n{row.body}" if row.title else row.body
    return {
        "id": row.id,
        "organization_id": row.organization_id,
        "created_by": row.created_by,
        "group_id": row.group_id,
        "student_id": row.student_id,
        "recipient_phone": row.recipient_phone,
        "title": row.title,
        "body": row.body,
        "send_at": row.send_at,
        "status": row.status,
        "surfaced_at": row.surfaced_at,
        "sent_at": row.sent_at,
        # Ready-to-tap WhatsApp link (manual send — see module doc).
        "wa_link": wa_me_link(row.recipient_phone, message),
        "created_at": row.created_at,
        "updated_at": row.updated_at,
    }


async def create_scheduled_message(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    title: str,
    body: str,
    send_at: datetime,
    group_id: uuid.UUID | None = None,
    student_id: uuid.UUID | None = None,
    recipient_phone: str | None = None,
) -> dict:
    role = await _role(session, user, organization_id)
    if role not in _STAFF_ROLES:
        raise _forbidden("schedule messages")
    title = (title or "").strip()
    body = (body or "").strip()
    if not title or len(title) > _MAX_MESSAGE_TITLE:
        raise ApiError(422, "validation_error", "title must be 1-200 characters.")
    if not body or len(body) > _MAX_MESSAGE_BODY:
        raise ApiError(422, "validation_error", "body must be 1-4000 characters.")
    if send_at.tzinfo is None:
        # A naive time from the client is read as Africa/Cairo wall
        # time (the teacher's clock), never as UTC.
        send_at = send_at.replace(tzinfo=CAIRO)
    if send_at <= datetime.now(UTC):
        raise ApiError(
            422, "validation_error", "send_at must be in the future."
        )
    group = student = None
    if group_id is not None:
        group = await load_org_row(session, Group, group_id, organization_id)
        core_service._check_not_deleted(group, "Group")
        if role == "TEACHER" and group.teacher_user_id != user.id:
            raise _forbidden("schedule messages for this group")
    if student_id is not None:
        student = await load_org_row(session, Student, student_id, organization_id)
        core_service._check_not_deleted(student, "Student")
    phone = normalize_phone_digits((recipient_phone or "").strip()) or None
    if phone is None and student is not None:
        phone = student.parent_phone or student.phone
    await require_writes_allowed(session, organization_id)
    row = ScheduledMessage(
        organization_id=organization_id,
        created_by=user.id,
        group_id=group.id if group else None,
        student_id=student.id if student else None,
        recipient_phone=phone,
        title=title,
        body=body,
        send_at=send_at,
        status="scheduled",
    )
    session.add(row)
    await session.flush()
    await log_audit(
        session,
        action="scheduled_message.created",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="scheduled_message",
        target_id=row.id,
        details={"send_at": send_at.isoformat()},
    )
    await session.commit()
    await session.refresh(row)
    # Best-effort deferred arq job at the exact due time; the 5-min
    # cron sweep is the backstop if Redis is unreachable right now.
    await _enqueue_scheduled_surface(row)
    return _scheduled_out(row)


async def _enqueue_scheduled_surface(row: ScheduledMessage) -> bool:
    try:
        from arq import create_pool
        from arq.connections import RedisSettings

        from app.config import settings

        redis_settings = RedisSettings.from_dsn(settings.redis_url)
        # Fail fast: this is best-effort, the cron sweep is the
        # backstop — never stall the request on Redis retries.
        redis_settings.conn_retries = 0
        redis_settings.conn_timeout = 1
        pool = await create_pool(redis_settings)
        try:
            await pool.enqueue_job(
                "surface_scheduled_message_job",
                str(row.id),
                _defer_until=row.send_at,
                _job_id=f"scheduled-message-{row.id}",
            )
        finally:
            await pool.aclose()
        return True
    except Exception:
        return False


async def list_scheduled_messages(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    status: str | None = None,
    page: int = 1,
    per_page: int = 20,
) -> list[dict]:
    role = await _role(session, user, organization_id)
    if role not in _STAFF_ROLES:
        raise _forbidden("read scheduled messages")
    stmt = scoped_select(ScheduledMessage, organization_id)
    if role not in _MANAGE_ROLES:
        # Teachers/assistants see only their own scheduled messages.
        stmt = stmt.where(ScheduledMessage.created_by == user.id)
    if status:
        stmt = stmt.where(ScheduledMessage.status == status)
    rows = (
        await session.execute(
            stmt.order_by(ScheduledMessage.send_at.asc())
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).scalars().all()
    return [_scheduled_out(r) for r in rows]


async def _load_own_scheduled(session, user, organization_id, message_id):
    role = await _role(session, user, organization_id)
    if role not in _STAFF_ROLES:
        raise _forbidden("manage scheduled messages")
    row = await load_org_row(
        session, ScheduledMessage, message_id, organization_id
    )
    if role not in _MANAGE_ROLES and row.created_by != user.id:
        raise _forbidden("manage this scheduled message")
    return row


async def update_scheduled_message(
    session, *, user, organization_id, message_id, fields
):
    """Phase 3.5 Batch C: edit a scheduled message before it is
    due/sent/cancelled. Same ownership scope as cancel/mark-sent;
    a message that already surfaced or was sent is history and
    cannot be rewritten (422)."""
    row = await _load_own_scheduled(
        session, user, organization_id, message_id
    )
    if row.status != "scheduled":
        raise ApiError(
            422, "validation_error",
            "لا يمكن تعديل رسالة حان موعدها أو أُرسلت أو أُلغيت. "
            "أنشئ رسالة جديدة بدلًا من ذلك.",
        )
    role = await _role(session, user, organization_id)
    if fields.get("title") is not None:
        title = fields["title"].strip()
        if not title or len(title) > _MAX_MESSAGE_TITLE:
            raise ApiError(
                422, "validation_error",
                "title must be 1-200 characters.",
            )
        row.title = title
    if fields.get("body") is not None:
        body = fields["body"].strip()
        if not body or len(body) > _MAX_MESSAGE_BODY:
            raise ApiError(
                422, "validation_error",
                "body must be 1-4000 characters.",
            )
        row.body = body
    if fields.get("send_at") is not None:
        send_at = fields["send_at"]
        if send_at.tzinfo is None:
            send_at = send_at.replace(tzinfo=CAIRO)
        if send_at <= datetime.now(UTC):
            raise ApiError(
                422, "validation_error",
                "send_at must be in the future.",
            )
        row.send_at = send_at
    if "group_id" in fields and fields["group_id"] != row.group_id:
        if fields["group_id"] is not None:
            group = await load_org_row(
                session, Group, fields["group_id"], organization_id
            )
            core_service._check_not_deleted(group, "Group")
            if role == "TEACHER" and group.teacher_user_id != user.id:
                raise _forbidden("schedule messages for this group")
        row.group_id = fields["group_id"]
    if "recipient_phone" in fields:
        row.recipient_phone = normalize_phone_digits(
            (fields["recipient_phone"] or "").strip()
        ) or None
    await require_writes_allowed(session, organization_id)
    await session.flush()
    await log_audit(
        session, action="scheduled_message.updated",
        actor_user_id=user.id, organization_id=organization_id,
        target_type="scheduled_message", target_id=row.id,
        details={"send_at": row.send_at.isoformat(),
                 "fields": sorted(fields.keys())},
    )
    await session.commit()
    await session.refresh(row)
    await _enqueue_scheduled_surface(row)
    return _scheduled_out(row)


async def cancel_scheduled_message(session, *, user, organization_id, message_id):
    row = await _load_own_scheduled(session, user, organization_id, message_id)
    if row.status not in ("scheduled", "due"):
        raise ApiError(
            422, "validation_error", "Only a scheduled/due message can be cancelled."
        )
    row.status = "cancelled"
    await session.commit()
    await session.refresh(row)
    return _scheduled_out(row)


async def mark_scheduled_message_sent(session, *, user, organization_id, message_id):
    """The teacher tapped the wa.me link and sent it manually."""
    row = await _load_own_scheduled(session, user, organization_id, message_id)
    if row.status not in ("due", "scheduled"):
        raise ApiError(
            422, "validation_error", "This message is not waiting to be sent."
        )
    row.status = "sent"
    row.sent_at = datetime.now(UTC)
    await session.commit()
    await session.refresh(row)
    return _scheduled_out(row)


async def _recipient_user_ids(session, row: ScheduledMessage) -> set[uuid.UUID]:
    """In-app recipients: the student's account + linked parents, or
    every enrolled student's account + parents for a group."""
    student_ids: set[uuid.UUID] = set()
    if row.student_id is not None:
        student_ids.add(row.student_id)
    if row.group_id is not None:
        student_ids.update(
            await core_service._enrolled_student_ids(
                session, row.organization_id, row.group_id
            )
        )
    if not student_ids:
        return set()
    user_ids: set[uuid.UUID] = set()
    links = (
        await session.execute(
            select(StudentLink.user_id).where(
                StudentLink.organization_id == row.organization_id,
                StudentLink.student_id.in_(student_ids),
            )
        )
    ).scalars().all()
    user_ids.update(links)
    parents = (
        await session.execute(
            select(GuardianLink.parent_user_id).where(
                GuardianLink.organization_id == row.organization_id,
                GuardianLink.student_id.in_(student_ids),
            )
        )
    ).scalars().all()
    user_ids.update(parents)
    return user_ids


async def surface_due_scheduled_messages(
    session: AsyncSession,
    *,
    now: datetime | None = None,
    message_id: uuid.UUID | None = None,
) -> int:
    """Flip due messages and create in-app notifications.

    Runs in the arq worker under the platform RLS sentinel (all
    orgs) or for one message (deferred job). Idempotent: only
    status='scheduled' rows transition, under FOR UPDATE, so a
    re-run / double job surfaces nothing twice. The caller commits
    via this function. Returns how many messages surfaced.
    """
    now = now or datetime.now(UTC)
    stmt = select(ScheduledMessage).where(
        ScheduledMessage.status == "scheduled",
        ScheduledMessage.send_at <= now,
    )
    if message_id is not None:
        stmt = stmt.where(ScheduledMessage.id == message_id)
    rows = (
        await session.execute(stmt.with_for_update(skip_locked=True))
    ).scalars().all()
    surfaced = 0
    for row in rows:
        row.status = "due"
        row.surfaced_at = now
        link = _scheduled_out(row)["wa_link"]
        # The teacher's own reminder, with the ready wa.me link.
        session.add(
            Notification(
                organization_id=row.organization_id,
                user_id=row.created_by,
                type="scheduled_message_due",
                title=f"رسالة مجدولة جاهزة — {row.title}",
                body=(
                    row.body
                    + (
                        f"\nابعتها واتساب من هنا: {link}"
                        if link
                        else "\nافتح الرسايل المجدولة وابعتها يدويًا."
                    )
                ),
                entity_type="scheduled_message",
                entity_id=row.id,
                student_id=row.student_id,
            )
        )
        # In-app copy for the student/parent recipients.
        for uid in await _recipient_user_ids(session, row):
            if uid == row.created_by:
                continue
            session.add(
                Notification(
                    organization_id=row.organization_id,
                    user_id=uid,
                    type="scheduled_message",
                    title=row.title,
                    body=row.body,
                    entity_type="scheduled_message",
                    entity_id=row.id,
                    student_id=row.student_id,
                )
            )
        surfaced += 1
    if surfaced:
        await session.commit()
    # No rollback on the empty path: nothing was written, and a
    # rollback would expire every ORM object in the caller's session.
    return surfaced


# --- §23.7 cheating signals ---------------------------------------------------
# Thresholds (documented constants — tune here, nowhere else):
# - FAST: under 3 seconds per question on an exam of >= 5 questions
#   (reading + answering an MCQ faster than that, sustained, is not
#   plausible). Duration is server-stamped (take-view -> submit);
#   an attempt with no take-view has no duration and is never
#   fast-flagged (honest: we do not know).
# - IDENTICAL: the exact same selected-option pattern as another
#   student on an exam of >= 5 questions.
# - SAME DEVICE: the same hashed device fingerprint submitted for
#   >= 2 different students on this exam.
CHEATING_FAST_SECONDS_PER_QUESTION = 3.0
CHEATING_MIN_QUESTIONS = 5
CHEATING_SAME_DEVICE_MIN_STUDENTS = 2


async def cheating_flags(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    exam_id: uuid.UUID,
) -> dict:
    """Flags for the teacher. Read-only: marks are never touched."""
    exam = await load_org_row(session, Exam, exam_id, organization_id)
    role = await _role(session, user, organization_id)
    if role in _MANAGE_ROLES:
        pass
    elif role == "TEACHER" and exam.group_id is not None:
        group = await load_org_row(session, Group, exam.group_id, organization_id)
        if group.teacher_user_id != user.id:
            raise _forbidden("read cheating flags for this exam")
    else:
        raise _forbidden("read cheating flags")

    answers = (
        await session.execute(
            select(ExamAnswer).where(
                ExamAnswer.organization_id == organization_id,
                ExamAnswer.exam_id == exam.id,
            ).order_by(ExamAnswer.question_id)
        )
    ).scalars().all()
    patterns: dict[uuid.UUID, tuple[int, ...]] = {}
    by_student: dict[uuid.UUID, dict[uuid.UUID, int]] = {}
    for a in answers:
        by_student.setdefault(a.student_id, {})[a.question_id] = a.selected_option
    for sid, per_q in by_student.items():
        patterns[sid] = tuple(per_q[q] for q in sorted(per_q, key=str))
    question_count = max((len(p) for p in patterns.values()), default=0)

    attempts = (
        await session.execute(
            select(ExamAttempt).where(
                ExamAttempt.organization_id == organization_id,
                ExamAttempt.exam_id == exam.id,
            )
        )
    ).scalars().all()
    attempt_by_student = {a.student_id: a for a in attempts}

    student_ids = set(patterns) | set(attempt_by_student)
    names: dict[uuid.UUID, str] = {}
    if student_ids:
        rows = (
            await session.execute(
                select(Student.id, Student.full_name).where(
                    Student.organization_id == organization_id,
                    Student.id.in_(student_ids),
                )
            )
        ).all()
        names = {r[0]: r[1] for r in rows}

    flags: dict[uuid.UUID, list[dict]] = {sid: [] for sid in student_ids}

    # Fast answers.
    if question_count >= CHEATING_MIN_QUESTIONS:
        limit = CHEATING_FAST_SECONDS_PER_QUESTION * question_count
        for sid, attempt in attempt_by_student.items():
            if (
                attempt.duration_seconds is not None
                and attempt.duration_seconds < limit
            ):
                flags[sid].append(
                    {
                        "type": "fast_answers",
                        "duration_seconds": attempt.duration_seconds,
                        "question_count": question_count,
                        "threshold_seconds": limit,
                    }
                )
    # Identical patterns.
    if question_count >= CHEATING_MIN_QUESTIONS:
        by_pattern: dict[tuple[int, ...], list[uuid.UUID]] = {}
        for sid, pattern in patterns.items():
            if len(pattern) == question_count:
                by_pattern.setdefault(pattern, []).append(sid)
        for sids in by_pattern.values():
            if len(sids) >= 2:
                for sid in sids:
                    flags[sid].append(
                        {
                            "type": "identical_answers",
                            "peer_student_ids": [
                                str(s) for s in sids if s != sid
                            ],
                            "peer_names": [
                                names.get(s) for s in sids if s != sid
                            ],
                            "question_count": question_count,
                        }
                    )
    # Same device.
    by_device: dict[str, list[uuid.UUID]] = {}
    for sid, attempt in attempt_by_student.items():
        if attempt.device_hash:
            by_device.setdefault(attempt.device_hash, []).append(sid)
    for sids in by_device.values():
        if len(sids) >= CHEATING_SAME_DEVICE_MIN_STUDENTS:
            for sid in sids:
                flags[sid].append(
                    {
                        "type": "same_device",
                        "peer_student_ids": [str(s) for s in sids if s != sid],
                        "peer_names": [names.get(s) for s in sids if s != sid],
                    }
                )

    flagged = [
        {
            "student_id": str(sid),
            "student_name": names.get(sid),
            "flags": flags[sid],
        }
        for sid in sorted(flags, key=lambda s: names.get(s) or "")
        if flags[sid]
    ]
    return {
        "exam_id": str(exam.id),
        "exam_title": exam.title,
        "question_count": question_count,
        "thresholds": {
            "fast_seconds_per_question": CHEATING_FAST_SECONDS_PER_QUESTION,
            "min_questions": CHEATING_MIN_QUESTIONS,
            "same_device_min_students": CHEATING_SAME_DEVICE_MIN_STUDENTS,
        },
        "flagged": flagged,
        # Explicit in the payload: flags are advisory only.
        "action": "flag_only_never_auto_punish",
    }


# --- §23.9 full org export ----------------------------------------------------


def _excel_cell(value):
    """Neutralize spreadsheet formula injection in text cells."""
    if isinstance(value, str) and (
        value.lstrip(" \t")[:1] in ("=", "+", "-", "@")
        or value[:1] in ("\t", "\r")
    ):
        return "'" + value
    return value


async def export_org_excel(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
) -> tuple[bytes, str]:
    """One-tap full org export. Dec 12 payment privacy: OWNER
    only (the workbook carries fee/payment amounts), org-scoped.
    Money: EGP column (piasters/100) next to the raw piasters."""
    if user.is_super_admin and await find_org_member(
        session, user.id, organization_id
    ) is None:
        # P0: a support grant never exports an org (bulk PII+money).
        raise _forbidden("export the organization data")
    role = await _role(session, user, organization_id)
    if role != "ORGANIZATION_OWNER":
        raise _forbidden("export the organization data")
    org = await session.get(Organization, organization_id)
    if org is None:
        raise ApiError(404, "not_found", "Organization not found.")

    import openpyxl

    # Dec 13 scale fix: write-only workbook + streamed, column-only
    # queries. Was: every sheet loaded all ORM rows into memory AND
    # openpyxl kept every cell object — a 3,000-student org with a
    # year of attendance/fees is tens of thousands of rows per sheet.
    wb = openpyxl.Workbook(write_only=True)

    async def sheet(title, headers, stmt, row_fn, keep=False):
        ws = wb.create_sheet(title)
        ws.append(headers)
        kept = []
        result = await session.stream(
            stmt.execution_options(yield_per=500)
        )
        async for row in result:
            ws.append([_excel_cell(v) for v in row_fn(row)])
            if keep:
                kept.append(row)
        return kept

    students = await sheet(
        "Students",
        ["id", "code", "full_name", "grade_level", "phone", "parent_phone",
         "notes", "archived", "created_at"],
        scoped_select(Student, organization_id)
        .with_only_columns(Student.id, Student.code, Student.full_name,
                           Student.grade_level, Student.phone,
                           Student.parent_phone, Student.notes,
                           Student.archived_at, Student.created_at)
        .order_by(Student.full_name),
        lambda s: [str(s.id), s.code, s.full_name, s.grade_level, s.phone,
                   s.parent_phone, s.notes, bool(s.archived_at),
                   s.created_at.isoformat() if s.created_at else None],
        keep=True,
    )
    student_names = {s.id: s.full_name for s in students}
    groups = await sheet(
        "Groups",
        ["id", "name", "grade_level", "schedule_note", "price_egp",
         "capacity", "created_at"],
        scoped_select(Group, organization_id)
        .with_only_columns(Group.id, Group.name, Group.grade_level,
                           Group.schedule_note, Group.price_piasters,
                           Group.capacity, Group.created_at)
        .order_by(Group.name),
        lambda g: [str(g.id), g.name, g.grade_level, g.schedule_note,
                   (g.price_piasters / 100) if g.price_piasters else None,
                   g.capacity,
                   g.created_at.isoformat() if g.created_at else None],
        keep=True,
    )
    group_names = {g.id: g.name for g in groups}
    await sheet(
        "Attendance",
        ["session_date", "group", "student", "status"],
        scoped_select(AttendanceRecord, organization_id)
        .with_only_columns(AttendanceRecord.session_date,
                           AttendanceRecord.group_id,
                           AttendanceRecord.student_id,
                           AttendanceRecord.status)
        .order_by(AttendanceRecord.session_date.desc()),
        lambda a: [a.session_date.isoformat(), group_names.get(a.group_id),
                   student_names.get(a.student_id), a.status],
    )
    exams = (
        await session.execute(
            scoped_select(Exam, organization_id).with_only_columns(
                Exam.id, Exam.title, Exam.exam_date
            )
        )
    ).all()
    exam_titles = {e.id: e.title for e in exams}
    exam_dates = {e.id: e.exam_date for e in exams}
    await sheet(
        "Grades",
        ["exam", "student", "marks", "exam_date"],
        scoped_select(ExamResult, organization_id)
        .with_only_columns(ExamResult.exam_id, ExamResult.student_id,
                           ExamResult.marks)
        .order_by(ExamResult.created_at.desc()),
        lambda r: [exam_titles.get(r.exam_id), student_names.get(r.student_id),
                   float(r.marks),
                   exam_dates[r.exam_id].isoformat()
                   if exam_dates.get(r.exam_id) else None],
    )
    await sheet(
        "Fees",
        ["student", "amount_egp", "amount_piasters", "status", "due_date",
         "description"],
        scoped_select(Fee, organization_id)
        .with_only_columns(Fee.student_id, Fee.amount, Fee.status,
                           Fee.due_date, Fee.description)
        .order_by(Fee.created_at.desc()),
        lambda f: [student_names.get(f.student_id), f.amount / 100, f.amount,
                   f.status,
                   f.due_date.isoformat() if f.due_date else None,
                   f.description],
    )
    await sheet(
        "Payments",
        ["student", "amount_egp", "amount_piasters", "method", "received_at"],
        scoped_select(Payment, organization_id)
        .with_only_columns(Payment.student_id, Payment.amount,
                           Payment.method, Payment.received_at)
        .order_by(Payment.received_at.desc()),
        lambda p: [student_names.get(p.student_id), p.amount / 100, p.amount,
                   p.method,
                   p.received_at.isoformat() if p.received_at else None],
    )
    buf = io.BytesIO()
    wb.save(buf)
    await log_audit(
        session,
        action="organization.exported_excel",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="organization",
        target_id=organization_id,
        details={"sheets": wb.sheetnames},
    )
    await session.commit()
    safe_slug = re.sub(r"[^A-Za-z0-9_-]+", "-", org.slug or "org")
    return buf.getvalue(), f"{safe_slug}-export.xlsx"


# --- §23.10 pre-session alerts -------------------------------------------------

PRE_SESSION_ALERT_MINUTES = 30
# Absence-prone: absent in >= 40% of the last 30 days' records,
# with at least 3 records (one absence is not a pattern).
ABSENCE_PRONE_MIN_RECORDS = 3
ABSENCE_PRONE_RATE = 0.4
ABSENCE_PRONE_WINDOW_DAYS = 30


async def _absence_prone_names(session, organization_id, group_id, today):
    since = today - timedelta(days=ABSENCE_PRONE_WINDOW_DAYS)
    rows = (
        await session.execute(
            select(
                AttendanceRecord.student_id,
                func.count().label("total"),
            )
            .where(
                AttendanceRecord.organization_id == organization_id,
                AttendanceRecord.group_id == group_id,
                AttendanceRecord.session_date >= since,
            )
            .group_by(AttendanceRecord.student_id)
        )
    ).all()
    absent_rows = (
        await session.execute(
            select(AttendanceRecord.student_id, func.count())
            .where(
                AttendanceRecord.organization_id == organization_id,
                AttendanceRecord.group_id == group_id,
                AttendanceRecord.session_date >= since,
                AttendanceRecord.status == "absent",
            )
            .group_by(AttendanceRecord.student_id)
        )
    ).all()
    absent = {r[0]: r[1] for r in absent_rows}
    prone_ids = [
        sid
        for sid, total in rows
        if total >= ABSENCE_PRONE_MIN_RECORDS
        and absent.get(sid, 0) / total >= ABSENCE_PRONE_RATE
    ]
    if not prone_ids:
        return []
    names = (
        await session.execute(
            select(Student.full_name).where(
                Student.organization_id == organization_id,
                Student.id.in_(prone_ids),
                Student.deleted_at.is_(None),
            )
        )
    ).scalars().all()
    return list(names)[:5]


async def send_pre_session_alerts(
    session: AsyncSession,
    *,
    now: datetime | None = None,
    organization_id: uuid.UUID | None = None,
) -> int:
    """Alert teachers 30 min before each session. Idempotent.

    Runs in the arq worker (platform RLS sentinel, all orgs) every
    5 minutes. A session is due when it starts within the next
    PRE_SESSION_ALERT_MINUTES (and not more than 5 min ago, so a
    briefly-down worker still alerts). The pre_session_alerts
    unique constraint guarantees no duplicate per session+recipient
    however often this runs. Caller commits via this function.
    """
    now = now or datetime.now(UTC)
    cairo_now = now.astimezone(CAIRO)
    created = 0
    for day_offset in (0, 1):
        session_date = cairo_now.date() + timedelta(days=day_offset)
        # JS weekday: 0=Sunday .. 6=Saturday; Python: Mon=0..Sun=6.
        js_weekday = (session_date.weekday() + 1) % 7
        stmt = select(GroupSchedule).where(
            GroupSchedule.weekday == js_weekday
        )
        if organization_id is not None:
            stmt = stmt.where(
                GroupSchedule.organization_id == organization_id
            )
        schedules = (await session.execute(stmt)).scalars().all()
        for schedule in schedules:
            starts = datetime.combine(
                session_date, schedule.start_time, tzinfo=CAIRO
            )
            delta_minutes = (starts - cairo_now).total_seconds() / 60
            if not (-5 <= delta_minutes <= PRE_SESSION_ALERT_MINUTES):
                continue
            group = await session.get(Group, schedule.group_id)
            if group is None or group.deleted_at is not None:
                continue
            org_id = schedule.organization_id
            if group.teacher_user_id is not None:
                recipient_ids = [group.teacher_user_id]
            else:
                recipient_ids = list(
                    (
                        await session.execute(
                            select(OrganizationMembership.user_id).where(
                                OrganizationMembership.organization_id == org_id,
                                OrganizationMembership.role.in_(
                                    ("ORGANIZATION_OWNER", "ADMIN")
                                ),
                            )
                        )
                    ).scalars().all()
                )
            if not recipient_ids:
                continue
            materials = (
                await session.execute(
                    select(LearningMaterial.title)
                    .where(
                        LearningMaterial.organization_id == org_id,
                        (LearningMaterial.group_id == group.id)
                        | (LearningMaterial.group_id.is_(None)),
                    )
                    .order_by(LearningMaterial.created_at.desc())
                    .limit(3)
                )
            ).scalars().all()
            prone = await _absence_prone_names(
                session, org_id, group.id, session_date
            )
            body_parts = [
                f"مجموعة {group.name} — الحصة الساعة "
                f"{schedule.start_time.strftime('%H:%M')}."
            ]
            if materials:
                body_parts.append("المواد: " + "، ".join(materials))
            if prone:
                body_parts.append(
                    "طلاب بيغيبوا كتير: " + "، ".join(prone)
                )
            body = "\n".join(body_parts)
            for uid in recipient_ids:
                inserted = (
                    await session.execute(
                        pg_insert(PreSessionAlert)
                        .values(
                            organization_id=org_id,
                            group_id=group.id,
                            session_date=session_date,
                            start_time=schedule.start_time,
                            recipient_user_id=uid,
                        )
                        .on_conflict_do_nothing(
                            constraint="uq_pre_session_alerts_session_recipient"
                        )
                        .returning(PreSessionAlert.id)
                    )
                ).scalar_one_or_none()
                if inserted is None:
                    continue  # already alerted — idempotent
                notification = Notification(
                    organization_id=org_id,
                    user_id=uid,
                    type="pre_session_alert",
                    title=f"حصتك بعد {PRE_SESSION_ALERT_MINUTES} دقيقة — {group.name}",
                    body=body,
                    entity_type="group",
                    entity_id=group.id,
                )
                session.add(notification)
                await session.flush()
                alert = await session.get(PreSessionAlert, inserted)
                if alert is not None:
                    alert.notification_id = notification.id
                created += 1
    if created:
        await session.commit()
    return created
