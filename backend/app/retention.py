"""Retention (owner spec Dec 12): homework month close/archive and
full group deletion.

Homework months
---------------
A homework belongs to one month (Africa/Cairo): the month of its
``due_date``, or of its creation when it has no due date. While a
group exists, ALL its homework stays — nothing here deletes homework.
When a month ends, that month's homework for the group is CLOSED (no
submissions, no edits) and ARCHIVED inside the group, browsable by
month. The state lives on ``homework_month_closures`` (one row per
group+month), never on each homework row:

- no closure row            -> "open"
- closure, archived_at NULL -> "closed"   (manual close; the month
                                           may still be running)
- closure, archived_at set  -> "archived" (month has ended)

The scheduled job (arq cron, daily) closes+archives every elapsed
month that has homework; a manual close action does the same on
demand (archiving too when the month already ended). Grading a
submission is NOT blocked by a close — the teacher still marks work
that was handed in; only student submissions and homework edits are.

Group deletion
--------------
Deleting a group deletes it WITH ALL its details — hard delete, one
transaction, ORGANIZATION_OWNER only, and only when the caller types
the group's exact name as confirmation. Semantics (precise):

CASCADE (group-owned rows are deleted):
  enrollments, schedules, attendance, student invites for the group,
  homework + submissions + their stored files + voice feedback,
  exams owned by the group + questions/answers/results/attempts,
  revision-quiz drafts owned by the group + their questions,
  speaking tasks + submissions + voice feedback,
  learning materials owned by the group + watch segments + file,
  scheduled messages addressed to the group, pre-session alerts,
  substitute delegations, homework month closures, and notifications
  pointing at the group / its homework / its exams.

SURVIVE (student- or org-owned, never group-owned):
  students themselves (account, file, code, photo) — a student in
  other groups keeps everything there; guardian/student links;
  student notes; FEES AND PAYMENTS (fees carry no group_id in the
  schema — they are student-owned money records and cannot be
  attributed to one group, so deleting a group must not erase a
  student's money history); org-wide exams/materials (group_id NULL)
  and their results; audit logs (append-only) — the deletion itself
  is audit-logged with per-table COUNTS, never content.
"""

import re
import uuid
from datetime import UTC, date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit import log_audit
from app.auth import super_admin_has_support
from app.errors import ApiError
from app.models import (
    AttendanceRecord,
    Exam,
    ExamAnswer,
    ExamAttempt,
    ExamQuestion,
    ExamResult,
    Group,
    GroupEnrollment,
    GroupSchedule,
    Homework,
    HomeworkMonthClosure,
    HomeworkSubmission,
    HomeworkSubmissionFile,
    LearningMaterial,
    LessonWatchSegment,
    Notification,
    PreSessionAlert,
    RevisionQuizDraft,
    RevisionQuizDraftQuestion,
    ScheduledMessage,
    SpeakingSubmission,
    SpeakingTask,
    StoredFile,
    StudentInvite,
    SubstituteDelegation,
    User,
    VoiceFeedback,
)
from app.storage import delete_stored_file
from app.subscriptions import require_writes_allowed
from app.tenancy import find_org_member, load_org_row, require_org_member

CAIRO = ZoneInfo("Africa/Cairo")
_MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


async def _resolve_role(
    session: AsyncSession, user: User, organization_id: uuid.UUID
) -> str:
    """Mirror of core._resolve_role (kept local to avoid a core<->
    retention import cycle). A SUPER_ADMIN with a real membership
    in this org acts with that membership's role (the platform
    owner is also an org owner — Dec 15); only a super admin with
    NO membership here needs an active support grant."""
    if user.is_super_admin:
        membership = await find_org_member(
            session, user.id, organization_id
        )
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
            return "ADMIN"  # support grant: ADMIN, never owner (P0)
        raise ApiError(
            403, "forbidden",
            "You do not have permission for this organization.",
        )
    membership = await require_org_member(session, user.id, organization_id)
    return membership.role


# --- homework months -------------------------------------------------------


def month_key_of(homework: Homework) -> str:
    """The 'YYYY-MM' (Africa/Cairo) a homework belongs to."""
    if homework.due_date is not None:
        d = homework.due_date
    else:
        created = homework.created_at or datetime.now(UTC)
        if created.tzinfo is None:
            created = created.replace(tzinfo=UTC)
        d = created.astimezone(CAIRO).date()
    return f"{d.year:04d}-{d.month:02d}"


def month_key_for_date(d: date) -> str:
    return f"{d.year:04d}-{d.month:02d}"


def current_month_key(now: datetime | None = None) -> str:
    now = now or datetime.now(UTC)
    return month_key_for_date(now.astimezone(CAIRO).date())


def month_bounds(month_key: str):
    """(first_date, next_month_first_date, start_utc, end_utc) for a
    'YYYY-MM' month in Africa/Cairo — for filtering homework by
    month (due_date, or created_at when due_date is NULL)."""
    year, month = int(month_key[:4]), int(month_key[5:7])
    first = date(year, month, 1)
    nxt = date(year + (month == 12), month % 12 + 1, 1)
    start = datetime(year, month, 1, tzinfo=CAIRO).astimezone(UTC)
    end = datetime(
        nxt.year, nxt.month, 1, tzinfo=CAIRO
    ).astimezone(UTC)
    return first, nxt, start, end


def validate_month_key(month: str) -> str:
    if not _MONTH_RE.match(month or ""):
        raise ApiError(
            422, "validation_error", "month must be YYYY-MM."
        )
    return month


def closure_state(closure: HomeworkMonthClosure | None) -> str:
    if closure is None:
        return "open"
    return "archived" if closure.archived_at is not None else "closed"


async def get_closure(
    session: AsyncSession,
    *,
    organization_id: uuid.UUID,
    group_id: uuid.UUID,
    month_key: str,
) -> HomeworkMonthClosure | None:
    return (
        await session.execute(
            select(HomeworkMonthClosure).where(
                HomeworkMonthClosure.organization_id == organization_id,
                HomeworkMonthClosure.group_id == group_id,
                HomeworkMonthClosure.month_key == month_key,
            )
        )
    ).scalar_one_or_none()


async def homework_month_state(
    session: AsyncSession,
    *,
    organization_id: uuid.UUID,
    homework: Homework,
) -> tuple[str, str]:
    """(month_key, state) for one homework."""
    month = month_key_of(homework)
    closure = await get_closure(
        session,
        organization_id=organization_id,
        group_id=homework.group_id,
        month_key=month,
    )
    return month, closure_state(closure)


async def ensure_homework_month_open(
    session: AsyncSession,
    *,
    organization_id: uuid.UUID,
    group_id: uuid.UUID,
    month_key: str,
) -> None:
    """409 when the (group, month) homework is closed/archived.
    Called before every submission and homework edit/create."""
    closure = await get_closure(
        session,
        organization_id=organization_id,
        group_id=group_id,
        month_key=month_key,
    )
    if closure is not None:
        state = closure_state(closure)
        raise ApiError(
            409,
            "homework_month_closed",
            f"This month's homework is {state} — submissions and "
            "edits are no longer accepted.",
        )


async def close_homework_month(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID,
    month_key: str,
) -> dict:
    """Manual close: OWNER/ADMIN or the group's own teacher. Closing
    an already-ended month archives it in the same action; closing
    the running month leaves it 'closed' until the job archives it
    after month-end. Idempotent — re-closing returns the same row
    (and archives it if the month has since ended)."""
    month_key = validate_month_key(month_key)
    group = await load_org_row(session, Group, group_id, organization_id)
    if group.deleted_at is not None:
        raise ApiError(404, "not_found", "Group not found.")
    role = await _resolve_role(session, user, organization_id)
    if role not in ("ORGANIZATION_OWNER", "ADMIN") and not (
        role == "TEACHER" and group.teacher_user_id == user.id
    ):
        raise ApiError(
            403, "forbidden",
            "You do not have permission to close homework months "
            "for this group.",
        )
    await require_writes_allowed(session, organization_id)
    now = datetime.now(UTC)
    ended = month_key < current_month_key(now)
    closure = await get_closure(
        session,
        organization_id=organization_id,
        group_id=group.id,
        month_key=month_key,
    )
    if closure is None:
        closure = HomeworkMonthClosure(
            organization_id=organization_id,
            group_id=group.id,
            month_key=month_key,
            closed_at=now,
            archived_at=now if ended else None,
            closed_by=user.id,
        )
        session.add(closure)
        await session.flush()
        await log_audit(
            session,
            action="homework_month.closed",
            actor_user_id=user.id,
            organization_id=organization_id,
            target_type="group",
            target_id=group.id,
            details={
                "month": month_key,
                "state": closure_state(closure),
            },
        )
    elif ended and closure.archived_at is None:
        closure.archived_at = now
        await log_audit(
            session,
            action="homework_month.archived",
            actor_user_id=user.id,
            organization_id=organization_id,
            target_type="group",
            target_id=group.id,
            details={"month": month_key, "state": "archived"},
        )
    await session.commit()
    await session.refresh(closure)
    return _closure_out(closure)


def _closure_out(closure: HomeworkMonthClosure) -> dict:
    return {
        "group_id": closure.group_id,
        "month": closure.month_key,
        "state": closure_state(closure),
        "closed_at": closure.closed_at,
        "archived_at": closure.archived_at,
    }


async def list_homework_months(
    session: AsyncSession,
    *,
    organization_id: uuid.UUID,
    group_id: uuid.UUID,
    page: int = 1,
    per_page: int = 20,
) -> list[dict]:
    """Browse-by-month index for one group: every month that has
    homework (or a closure), newest first, with its honest state and
    homework count. Read scope is the caller's job (the homework
    list read scope) — this only aggregates."""
    rows = (
        await session.execute(
            select(Homework.due_date, Homework.created_at).where(
                Homework.organization_id == organization_id,
                Homework.group_id == group_id,
            )
        )
    ).all()
    counts: dict[str, int] = {}
    for due, created in rows:
        if due is not None:
            month = month_key_for_date(due)
        else:
            created = created or datetime.now(UTC)
            if created.tzinfo is None:
                created = created.replace(tzinfo=UTC)
            month = month_key_for_date(created.astimezone(CAIRO).date())
        counts[month] = counts.get(month, 0) + 1
    closures = (
        await session.execute(
            select(HomeworkMonthClosure).where(
                HomeworkMonthClosure.organization_id == organization_id,
                HomeworkMonthClosure.group_id == group_id,
            )
        )
    ).scalars().all()
    by_month = {c.month_key: c for c in closures}
    months = sorted(set(counts) | set(by_month), reverse=True)
    start = (page - 1) * per_page
    months = months[start:start + per_page]
    return [
        {
            "group_id": group_id,
            "month": month,
            "state": closure_state(by_month.get(month)),
            "homework_count": counts.get(month, 0),
            "closed_at": (
                by_month[month].closed_at if month in by_month else None
            ),
            "archived_at": (
                by_month[month].archived_at if month in by_month else None
            ),
        }
        for month in months
    ]


async def close_elapsed_homework_months(
    session: AsyncSession, *, now: datetime | None = None
) -> int:
    """Scheduled month-end job body (arq cron, daily): close+archive
    every elapsed month that has homework and no closure yet, and
    archive manual closures whose month has since ended. Idempotent;
    returns how many closures were created or archived. Runs under
    the platform RLS context (all orgs), like the other cron sweeps.
    """
    now = now or datetime.now(UTC)
    current = current_month_key(now)
    changed = 0
    # Archive manual closures whose month ended.
    stale = (
        await session.execute(
            select(HomeworkMonthClosure).where(
                HomeworkMonthClosure.archived_at.is_(None),
                HomeworkMonthClosure.month_key < current,
            )
        )
    ).scalars().all()
    for closure in stale:
        closure.archived_at = now
        changed += 1
        await log_audit(
            session,
            action="homework_month.archived",
            actor_user_id=None,
            organization_id=closure.organization_id,
            target_type="group",
            target_id=closure.group_id,
            details={"month": closure.month_key, "state": "archived"},
        )
    # Close+archive elapsed homework months with no closure row.
    rows = (
        await session.execute(
            select(
                Homework.organization_id,
                Homework.group_id,
                Homework.due_date,
                Homework.created_at,
            )
        )
    ).all()
    wanted: set[tuple[uuid.UUID, uuid.UUID, str]] = set()
    for org_id, group_id, due, created in rows:
        if due is not None:
            month = month_key_for_date(due)
        else:
            created = created or now
            if created.tzinfo is None:
                created = created.replace(tzinfo=UTC)
            month = month_key_for_date(created.astimezone(CAIRO).date())
        if month < current:
            wanted.add((org_id, group_id, month))
    if wanted:
        existing = {
            (c.organization_id, c.group_id, c.month_key)
            for c in (
                await session.execute(select(HomeworkMonthClosure))
            ).scalars().all()
        }
        for org_id, group_id, month in sorted(
            wanted - existing, key=lambda t: (t[2], str(t[0]), str(t[1]))
        ):
            session.add(
                HomeworkMonthClosure(
                    organization_id=org_id,
                    group_id=group_id,
                    month_key=month,
                    closed_at=now,
                    archived_at=now,
                    closed_by=None,
                )
            )
            changed += 1
            await log_audit(
                session,
                action="homework_month.archived",
                actor_user_id=None,
                organization_id=org_id,
                target_type="group",
                target_id=group_id,
                details={"month": month, "state": "archived"},
            )
    await session.commit()
    return changed


# --- group deletion (full cascade) ------------------------------------------


async def _ids(session, stmt) -> list[uuid.UUID]:
    return list((await session.execute(stmt)).scalars().all())


async def _delete_count(session, model, *where) -> int:
    result = await session.execute(delete(model).where(*where))
    return result.rowcount or 0


async def delete_group_cascade(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    group_id: uuid.UUID,
    confirm_name: str | None,
) -> dict:
    """OWNER-only hard delete of a group with ALL its details (see
    module docstring for the precise semantics). ``confirm_name``
    must be the group's exact name, typed by the owner. A group that
    was soft-deleted by the old flow can still be cascade-deleted —
    its data is exactly what this cleans up. Returns per-table
    deleted counts (also audit-logged; counts only, no content)."""
    role = await _resolve_role(session, user, organization_id)
    if role != "ORGANIZATION_OWNER":
        raise ApiError(
            403, "forbidden",
            "Only the organization owner can delete a group with "
            "all its data.",
        )
    await require_writes_allowed(session, organization_id)
    group = await load_org_row(session, Group, group_id, organization_id)
    if (confirm_name or "").strip() != group.name:
        raise ApiError(
            422,
            "confirmation_required",
            "Type the group's exact name to confirm deleting it "
            "with all its data.",
        )
    org = organization_id
    gid = group.id
    counts: dict[str, int] = {}

    homework_ids = await _ids(
        session,
        select(Homework.id).where(
            Homework.organization_id == org, Homework.group_id == gid
        ),
    )
    exam_ids = await _ids(
        session,
        select(Exam.id).where(
            Exam.organization_id == org, Exam.group_id == gid
        ),
    )
    material_rows = (
        await session.execute(
            select(LearningMaterial.id, LearningMaterial.storage_key)
            .where(
                LearningMaterial.organization_id == org,
                LearningMaterial.group_id == gid,
            )
        )
    ).all()
    material_ids = [r[0] for r in material_rows]
    speaking_ids = await _ids(
        session,
        select(SpeakingTask.id).where(
            SpeakingTask.organization_id == org,
            SpeakingTask.group_id == gid,
        ),
    )
    draft_ids = await _ids(
        session,
        select(RevisionQuizDraft.id).where(
            RevisionQuizDraft.organization_id == org,
            RevisionQuizDraft.group_id == gid,
        ),
    )
    hw_submission_ids = (
        await _ids(
            session,
            select(HomeworkSubmission.id).where(
                HomeworkSubmission.organization_id == org,
                HomeworkSubmission.homework_id.in_(homework_ids),
            ),
        )
        if homework_ids
        else []
    )
    speaking_submission_ids = (
        await _ids(
            session,
            select(SpeakingSubmission.id).where(
                SpeakingSubmission.organization_id == org,
                SpeakingSubmission.speaking_task_id.in_(speaking_ids),
            ),
        )
        if speaking_ids
        else []
    )
    file_keys = (
        list(
            (
                await session.execute(
                    select(HomeworkSubmission.file_storage_key).where(
                        HomeworkSubmission.organization_id == org,
                        HomeworkSubmission.homework_id.in_(homework_ids),
                        HomeworkSubmission.file_storage_key.is_not(None),
                    )
                )
            ).scalars().all()
        )
        if homework_ids
        else []
    )
    # Gap wave: multi-file submissions — keys + rows must go too,
    # before the submissions (composite FK, no cascade).
    if hw_submission_ids:
        file_keys += list(
            (
                await session.execute(
                    select(HomeworkSubmissionFile.storage_key).where(
                        HomeworkSubmissionFile.organization_id == org,
                        HomeworkSubmissionFile.submission_id.in_(
                            hw_submission_ids
                        ),
                    )
                )
            ).scalars().all()
        )

    # Children before parents (composite FKs have no ON DELETE).
    if hw_submission_ids or speaking_submission_ids:
        counts["voice_feedback"] = await _delete_count(
            session,
            VoiceFeedback,
            VoiceFeedback.organization_id == org,
            VoiceFeedback.homework_submission_id.in_(
                hw_submission_ids or [uuid.UUID(int=0)]
            )
            | VoiceFeedback.speaking_submission_id.in_(
                speaking_submission_ids or [uuid.UUID(int=0)]
            ),
        )
    if hw_submission_ids:
        counts["homework_submission_files"] = await _delete_count(
            session,
            HomeworkSubmissionFile,
            HomeworkSubmissionFile.organization_id == org,
            HomeworkSubmissionFile.submission_id.in_(hw_submission_ids),
        )
    if homework_ids:
        counts["homework_submissions"] = await _delete_count(
            session,
            HomeworkSubmission,
            HomeworkSubmission.organization_id == org,
            HomeworkSubmission.homework_id.in_(homework_ids),
        )
        counts["homework"] = await _delete_count(
            session,
            Homework,
            Homework.organization_id == org,
            Homework.group_id == gid,
        )
    if exam_ids:
        counts["exam_answers"] = await _delete_count(
            session,
            ExamAnswer,
            ExamAnswer.organization_id == org,
            ExamAnswer.exam_id.in_(exam_ids),
        )
        counts["exam_attempts"] = await _delete_count(
            session,
            ExamAttempt,
            ExamAttempt.organization_id == org,
            ExamAttempt.exam_id.in_(exam_ids),
        )
        counts["exam_results"] = await _delete_count(
            session,
            ExamResult,
            ExamResult.organization_id == org,
            ExamResult.exam_id.in_(exam_ids),
        )
        counts["exam_questions"] = await _delete_count(
            session,
            ExamQuestion,
            ExamQuestion.organization_id == org,
            ExamQuestion.exam_id.in_(exam_ids),
        )
        counts["exams"] = await _delete_count(
            session,
            Exam,
            Exam.organization_id == org,
            Exam.group_id == gid,
        )
    if draft_ids:
        counts["revision_quiz_draft_questions"] = await _delete_count(
            session,
            RevisionQuizDraftQuestion,
            RevisionQuizDraftQuestion.organization_id == org,
            RevisionQuizDraftQuestion.draft_id.in_(draft_ids),
        )
        counts["revision_quiz_drafts"] = await _delete_count(
            session,
            RevisionQuizDraft,
            RevisionQuizDraft.organization_id == org,
            RevisionQuizDraft.group_id == gid,
        )
    if speaking_ids:
        counts["speaking_submissions"] = await _delete_count(
            session,
            SpeakingSubmission,
            SpeakingSubmission.organization_id == org,
            SpeakingSubmission.speaking_task_id.in_(speaking_ids),
        )
        counts["speaking_tasks"] = await _delete_count(
            session,
            SpeakingTask,
            SpeakingTask.organization_id == org,
            SpeakingTask.group_id == gid,
        )
    if material_ids:
        counts["lesson_watch_segments"] = await _delete_count(
            session,
            LessonWatchSegment,
            LessonWatchSegment.organization_id == org,
            LessonWatchSegment.material_id.in_(material_ids),
        )
        counts["learning_materials"] = await _delete_count(
            session,
            LearningMaterial,
            LearningMaterial.organization_id == org,
            LearningMaterial.group_id == gid,
        )
    counts["attendance_records"] = await _delete_count(
        session,
        AttendanceRecord,
        AttendanceRecord.organization_id == org,
        AttendanceRecord.group_id == gid,
    )
    counts["student_invites"] = await _delete_count(
        session,
        StudentInvite,
        StudentInvite.organization_id == org,
        StudentInvite.group_id == gid,
    )
    counts["scheduled_messages"] = await _delete_count(
        session,
        ScheduledMessage,
        ScheduledMessage.organization_id == org,
        ScheduledMessage.group_id == gid,
    )
    counts["pre_session_alerts"] = await _delete_count(
        session,
        PreSessionAlert,
        PreSessionAlert.organization_id == org,
        PreSessionAlert.group_id == gid,
    )
    counts["substitute_delegations"] = await _delete_count(
        session,
        SubstituteDelegation,
        SubstituteDelegation.organization_id == org,
        SubstituteDelegation.group_id == gid,
    )
    counts["homework_month_closures"] = await _delete_count(
        session,
        HomeworkMonthClosure,
        HomeworkMonthClosure.organization_id == org,
        HomeworkMonthClosure.group_id == gid,
    )
    entity_ids = [gid, *homework_ids, *exam_ids]
    counts["notifications"] = await _delete_count(
        session,
        Notification,
        Notification.organization_id == org,
        Notification.entity_id.in_(entity_ids),
    )
    counts["group_schedules"] = await _delete_count(
        session,
        GroupSchedule,
        GroupSchedule.organization_id == org,
        GroupSchedule.group_id == gid,
    )
    counts["group_enrollments"] = await _delete_count(
        session,
        GroupEnrollment,
        GroupEnrollment.organization_id == org,
        GroupEnrollment.group_id == gid,
    )
    # Stored homework file bytes (DB + legacy disk), same transaction.
    stored_deleted = 0
    for key in file_keys:
        before = (
            await session.execute(
                select(func.count())
                .select_from(StoredFile)
                .where(
                    StoredFile.organization_id == org,
                    StoredFile.storage_key == key,
                )
            )
        ).scalar_one()
        await delete_stored_file(
            session, organization_id=org, storage_key=key
        )
        stored_deleted += before
    counts["stored_files"] = stored_deleted

    await session.delete(group)
    await session.flush()
    counts = {k: v for k, v in counts.items() if v}
    await log_audit(
        session,
        action="group.deleted_cascade",
        actor_user_id=user.id,
        organization_id=org,
        target_type="group",
        target_id=gid,
        # Counts only — never names or content of what was deleted.
        details={"deleted_counts": counts},
    )
    await session.commit()

    # Lesson video bytes live on disk (ephemeral); remove best-effort
    # after the transaction commits, mirroring delete_material.
    from app.config import settings

    root = Path(__file__).resolve().parent.parent / settings.storage_dir
    for _mid, key in material_rows:
        if key:
            try:
                (root / key).unlink(missing_ok=True)
            except OSError:
                pass
    return {"status": "ok", "deleted_counts": counts}
