"""Background jobs — Phase D (Redis queue).

- Background job (مهمة خلفية): work that runs outside the HTTP
  request that asked for it, so a slow task (a big Excel import, a
  large report) never blocks the user or times out the request.
- Queue (طابور): a Redis list that holds pending jobs; a separate
  worker process pulls jobs off it and runs them. This module uses
  **arq** (a small async job queue for Python — it fits FastAPI
  because both are async) on top of Redis.
- Retry (إعادة المحاولة): a job that fails is retried up to 3 times
  with a growing delay (10s, 20s). After the 3rd failure the job is
  NOT retried again — it becomes a **dead letter** (رسالة ميتة):
  its row is marked ``failed`` with the error kept on it, so an
  operator can see exactly what went wrong instead of the failure
  vanishing silently.
- The queue is single-process Redis for now; a hosted Redis is the
  Phase 16 decision (``REDIS_URL`` env var).

How a job flows:
1. An endpoint creates a ``background_jobs`` row (status ``queued``)
   and enqueues the job in Redis (``enqueue_job``).
2. The worker (``backend/worker.py``, ``arq app.jobs.WorkerSettings``)
   picks it up and runs the job function, which marks the row
   ``running`` → ``succeeded`` (with ``result``) or ``failed``.
3. The caller polls ``GET /api/v1/jobs/{job_id}`` for the outcome.
"""

import asyncio
import json
import logging
import re
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

from arq import Retry, create_pool, cron
from arq.connections import RedisSettings
from fastapi.encoders import jsonable_encoder
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app import core as core_service
from app.config import settings
from app.db import AsyncSessionLocal, engine
from app.messaging import (
    ProviderError,
    get_provider,
    template_for_notification_type,
)
from app.models import (
    BackgroundJob,
    Exam,
    ExamResult,
    Fee,
    Group,
    Notification,
    NotificationDelivery,
    NotificationPreference,
    Student,
    User,
)
from app.rls import (
    PLATFORM_ORG_ID,
    clear_rls_context,
    set_org_context,
)

logger = logging.getLogger("bebrand.jobs")

# A job that fails is retried up to this many attempts in total.
MAX_TRIES = 3
# Base delay (seconds) before a retry; attempt N waits 10 * N seconds.
_RETRY_BASE_SECONDS = 10


class QueueUnavailable(Exception):
    """Redis (the queue) cannot be reached."""


def staging_dir(job_id: uuid.UUID) -> Path:
    """Where an uploaded file for a job waits until the worker runs it."""
    return Path(settings.storage_dir) / "jobs" / str(job_id)


async def create_job_row(
    session: AsyncSession,
    *,
    job_name: str,
    organization_id: uuid.UUID | None,
    requested_by_user_id: uuid.UUID | None,
    payload: dict,
) -> BackgroundJob:
    """Insert a ``background_jobs`` row (status ``queued``). The caller
    commits (the endpoint commits its own transaction)."""
    row = BackgroundJob(
        job_name=job_name,
        organization_id=organization_id,
        requested_by_user_id=requested_by_user_id,
        status="queued",
        payload=payload,
        attempts=0,
    )
    session.add(row)
    await session.flush()
    return row


async def enqueue_job(
    job_name: str, job_id: uuid.UUID, pool=None, **kwargs
) -> None:
    """Put a job on the Redis queue. ``kwargs`` are the job function's
    arguments (all must be JSON/msgpack-serializable — pass strings).
    ``pool`` is for tests (a fake pool); production passes None and a
    real pool is created from ``settings.redis_url``. Raises
    ``QueueUnavailable`` when Redis cannot be reached."""
    own_pool = pool is None
    if own_pool:
        pool = await create_pool(RedisSettings.from_dsn(settings.redis_url))
    try:
        await pool.enqueue_job(job_name, str(job_id), **kwargs)
    except Exception as exc:
        raise QueueUnavailable(f"Redis queue unavailable: {exc}") from exc
    finally:
        if own_pool:
            await pool.aclose()


@asynccontextmanager
async def job_session(organization_id: uuid.UUID | None):
    """A DB session for one job run — same RLS rules as a request:
    one bound connection, the org context set from the job, and a
    COMMITTED clear on close so the pooled connection never carries
    one job's org into the next (Phase 15, B-01)."""
    async with engine.connect() as conn:
        session = AsyncSessionLocal(bind=conn)
        try:
            if organization_id is None:
                await set_org_context(session, PLATFORM_ORG_ID)
            else:
                await set_org_context(session, organization_id)
            yield session
        finally:
            try:
                await session.rollback()
            except Exception:
                pass
            try:
                await clear_rls_context(session)
                await session.commit()
            except Exception:
                pass
            await session.close()


async def _load_job_row(
    session: AsyncSession, job_id: uuid.UUID
) -> BackgroundJob | None:
    return (
        await session.execute(
            select(BackgroundJob).where(BackgroundJob.id == job_id)
        )
    ).scalars().first()


async def _mark(
    session: AsyncSession,
    row: BackgroundJob,
    *,
    status: str,
    result: dict | None = None,
    error: str | None = None,
) -> None:
    row.status = status
    if result is not None:
        row.result = result
    if error is not None:
        row.error = error
    await session.commit()


async def _run_job(
    job_id: uuid.UUID,
    organization_id: uuid.UUID | None,
    work,
) -> dict | None:
    """Shared wrapper for every job function: mark the row running,
    run ``work(session, user)``, mark succeeded with the result — or,
    on error, retry (``arq.Retry``) until ``MAX_TRIES``, then mark the
    row ``failed`` (dead-letter) and stop. Returns the result dict
    on success, None on final failure."""
    async with job_session(organization_id) as session:
        row = await _load_job_row(session, job_id)
        if row is None:
            logger.error("job row missing", extra={"job_id": str(job_id)})
            return None
        row.status = "running"
        row.attempts = (row.attempts or 0) + 1
        await session.commit()
        attempt = row.attempts
        try:
            result = await work(session)
        except Exception as exc:
            logger.error(
                "job failed",
                extra={
                    "job_id": str(job_id),
                    "job_name": row.job_name,
                    "attempt": attempt,
                    "error": str(exc),
                },
            )
            if attempt >= MAX_TRIES:
                # Dead letter: all retries exhausted — keep the error
                # on the row and stop retrying.
                await _mark(
                    session, row, status="failed", error=str(exc)
                )
                return None
            await _mark(session, row, status="queued", error=str(exc))
            raise Retry(defer=_RETRY_BASE_SECONDS * attempt) from exc
        await _mark(session, row, status="succeeded", result=result)
        return result


async def _load_user(
    session: AsyncSession, user_id: uuid.UUID
) -> User | None:
    return (
        await session.execute(select(User).where(User.id == user_id))
    ).scalars().first()


async def import_students_job(
    ctx, job_id: str, organization_id: str, user_id: str, filename: str
) -> dict | None:
    """Run a staged student import (the file was uploaded by the
    endpoint and waits in ``storage/jobs/<job_id>/``). Reuses the
    synchronous import logic (``core.import_students``) — same
    validation, same atomicity, same audit event. The staged file is
    deleted after a successful run."""
    job_uuid = uuid.UUID(job_id)
    org_uuid = uuid.UUID(organization_id)
    user_uuid = uuid.UUID(user_id)
    staged = staging_dir(job_uuid) / filename

    async def work(session: AsyncSession) -> dict:
        user = await _load_user(session, user_uuid)
        if user is None:
            raise ValueError(f"user {user_id} not found")
        data = staged.read_bytes()
        return await core_service.import_students(
            session,
            user=user,
            organization_id=org_uuid,
            filename=filename,
            data=data,
        )

    result = await _run_job(job_uuid, org_uuid, work)
    if result is not None:
        # Success: the staged file is no longer needed.
        try:
            staged.unlink(missing_ok=True)
            staging_dir(job_uuid).rmdir()
        except OSError:
            pass
    return result


async def export_group_report_job(
    ctx, job_id: str, organization_id: str, user_id: str, group_id: str
) -> dict | None:
    """Generate a group report in the background and store it (JSON)
    on the job row, so the caller can fetch it via GET /jobs/{id}
    instead of waiting on a slow synchronous report."""
    job_uuid = uuid.UUID(job_id)
    org_uuid = uuid.UUID(organization_id)
    user_uuid = uuid.UUID(user_id)
    group_uuid = uuid.UUID(group_id)

    async def work(session: AsyncSession) -> dict:
        user = await _load_user(session, user_uuid)
        if user is None:
            raise ValueError(f"user {user_id} not found")
        report = await core_service.group_report(
            session,
            user=user,
            organization_id=org_uuid,
            group_id=group_uuid,
        )
        # jsonable_encoder: datetimes/UUIDs/Decimals → JSON-safe values.
        return jsonable_encoder(report)

    return await _run_job(job_uuid, org_uuid, work)


# --- Phase E: WhatsApp notification delivery --------------------------

# Types that have a WhatsApp template (see app/messaging.py). A
# notification of any other type is never sent — it is marked
# skipped.
_TEMPLATED_TYPES = {"absence", "fee_due", "grade_posted"}


async def find_pending_whatsapp_notifications(
    session: AsyncSession,
) -> list[Notification]:
    """Notifications that still need a WhatsApp attempt: a templated
    type with NO delivery row yet for channel 'whatsapp'. Called by
    the cron job (and directly by tests)."""
    delivered = select(NotificationDelivery.notification_id).where(
        NotificationDelivery.channel == "whatsapp"
    )
    rows = (
        await session.execute(
            select(Notification)
            .where(
                Notification.type.in_(_TEMPLATED_TYPES),
                Notification.id.not_in(delivered),
            )
            .order_by(Notification.created_at.asc())
        )
    ).scalars().all()
    return rows


async def _delivery_row(
    session: AsyncSession,
    notification: Notification,
) -> NotificationDelivery:
    row = (
        await session.execute(
            select(NotificationDelivery).where(
                NotificationDelivery.notification_id == notification.id,
                NotificationDelivery.channel == "whatsapp",
            )
        )
    ).scalars().first()
    if row is None:
        row = NotificationDelivery(
            organization_id=notification.organization_id,
            notification_id=notification.id,
            channel="whatsapp",
            status="pending",
        )
        session.add(row)
        await session.flush()
    return row


async def _mark_delivery(
    session: AsyncSession,
    row: NotificationDelivery,
    *,
    status: str,
    provider_message_id: str | None = None,
    error: str | None = None,
) -> None:
    row.status = status
    if provider_message_id is not None:
        row.provider_message_id = provider_message_id
    if error is not None:
        row.error = error
    await session.commit()


async def _template_params(
    session: AsyncSession, notification: Notification, student: Student
) -> dict[str, str]:
    """Build the WhatsApp template placeholders for one notification
    from the real rows (exam/fee/group), never by parsing text. The
    one exception is the absence date: the notification title carries
    it in our own fixed format ('غياب — YYYY-MM-DD'), parsed with a
    regex and falling back to the notification's date."""
    if notification.type == "absence":
        group_name = "المجموعة"
        if notification.entity_id is not None:
            group = (
                await session.execute(
                    select(Group).where(Group.id == notification.entity_id)
                )
            ).scalars().first()
            if group is not None:
                group_name = group.name
        match = re.search(r"(\d{4}-\d{2}-\d{2})", notification.title or "")
        session_date = (
            match.group(1)
            if match
            else notification.created_at.date().isoformat()
        )
        return {
            "student_name": student.full_name,
            "group_name": group_name,
            "session_date": session_date,
        }
    if notification.type == "fee_due":
        fee = None
        if notification.entity_id is not None:
            fee = (
                await session.execute(
                    select(Fee).where(Fee.id == notification.entity_id)
                )
            ).scalars().first()
        amount = f"{(fee.amount if fee else 0) / 100:.2f}"
        due = fee.due_date.isoformat() if fee and fee.due_date else ""
        return {
            "student_name": student.full_name,
            "amount_egp": amount,
            "due_date": due,
        }
    # grade_posted
    exam_title = ""
    total = ""
    marks = ""
    if notification.entity_id is not None:
        exam = (
            await session.execute(
                select(Exam).where(Exam.id == notification.entity_id)
            )
        ).scalars().first()
        if exam is not None:
            exam_title = exam.title
            # NUMERIC(8,2) comes back as Decimal("9.00") — strip the
            # trailing zeros so the message reads "9 من 10", not
            # "9.00 من 10.00".
            total = format(exam.total_marks.normalize(), "f")
            result = (
                await session.execute(
                    select(ExamResult).where(
                        ExamResult.exam_id == exam.id,
                        ExamResult.student_id == student.id,
                    )
                )
            ).scalars().first()
            if result is not None:
                marks = format(result.marks.normalize(), "f")
    return {
        "student_name": student.full_name,
        "exam_title": exam_title,
        "marks": marks,
        "total_marks": total,
    }


async def deliver_notification(
    session: AsyncSession,
    notification_id: uuid.UUID,
    *,
    provider=None,
) -> dict:
    """Deliver ONE in-app notification over WhatsApp (Phase E).
    Directly testable — the arq wrapper (``deliver_notification_job``)
    only adds the job-row bookkeeping. ``provider`` is for tests
    (a fake that records sends); production uses ``get_provider()``.

    Enforcement, in order: the type must have a template; the
    recipient must have a phone number; the recipient must have
    opted in to WhatsApp for this org. Any failure to meet those is
    recorded as ``skipped`` on the delivery row — never silently
    dropped. A provider refusal is recorded as ``failed`` and
    re-raised so the arq wrapper retries / dead-letters it.
    """
    notification = (
        await session.execute(
            select(Notification).where(Notification.id == notification_id)
        )
    ).scalars().first()
    if notification is None:
        raise ValueError(f"notification {notification_id} not found")
    delivery = await _delivery_row(session, notification)
    template = template_for_notification_type(notification.type)
    if template is None:
        await _mark_delivery(
            session,
            delivery,
            status="skipped",
            error=f"no WhatsApp template for type {notification.type}",
        )
        return {"status": "skipped"}
    if notification.student_id is None:
        await _mark_delivery(
            session,
            delivery,
            status="skipped",
            error="notification has no student",
        )
        return {"status": "skipped"}
    student = (
        await session.execute(
            select(Student).where(Student.id == notification.student_id)
        )
    ).scalars().first()
    if student is None:
        await _mark_delivery(
            session,
            delivery,
            status="skipped",
            error="student not found",
        )
        return {"status": "skipped"}
    user = await _load_user(session, notification.user_id)
    if user is None or not (user.phone or "").strip():
        await _mark_delivery(
            session,
            delivery,
            status="skipped",
            error="recipient has no phone number",
        )
        return {"status": "skipped"}
    preference = (
        await session.execute(
            select(NotificationPreference).where(
                NotificationPreference.organization_id
                == notification.organization_id,
                NotificationPreference.user_id == notification.user_id,
                NotificationPreference.channel == "whatsapp",
            )
        )
    ).scalars().first()
    if preference is None or not preference.opted_in:
        await _mark_delivery(
            session,
            delivery,
            status="skipped",
            error="no WhatsApp opt-in for this recipient",
        )
        return {"status": "skipped"}
    params = await _template_params(session, notification, student)
    chosen = provider if provider is not None else get_provider()
    try:
        result = await chosen.send(
            to=user.phone, template=template, params=params
        )
    except ProviderError as exc:
        await _mark_delivery(
            session, delivery, status="failed", error=str(exc)
        )
        raise
    await _mark_delivery(
        session,
        delivery,
        status="sent",
        provider_message_id=result.get("provider_message_id"),
    )
    return {"status": "sent", **result}


async def deliver_notification_job(
    ctx, job_id: str, organization_id: str, notification_id: str
) -> dict | None:
    """arq wrapper: deliver one notification over WhatsApp, with the
    shared retry/dead-letter bookkeeping of ``_run_job``."""
    job_uuid = uuid.UUID(job_id)
    org_uuid = uuid.UUID(organization_id)
    notification_uuid = uuid.UUID(notification_id)

    async def work(session: AsyncSession) -> dict:
        return await deliver_notification(session, notification_uuid)

    return await _run_job(job_uuid, org_uuid, work)


async def deliver_pending_whatsapp_job(ctx) -> None:
    """Cron job (every 15 minutes): find notifications that still
    need a WhatsApp attempt and enqueue one delivery job per
    notification. Enqueueing uses the worker's own Redis pool
    (``ctx['redis']``). A notification that is skipped (no opt-in,
    no phone, no template) is recorded by the delivery job itself,
    so the cron never re-enqueues it."""
    pool = ctx.get("redis")
    async with job_session(None) as session:
        pending = await find_pending_whatsapp_notifications(session)
        for notification in pending:
            row = await create_job_row(
                session,
                job_name="deliver_notification_job",
                organization_id=notification.organization_id,
                requested_by_user_id=notification.user_id,
                payload={"notification_id": str(notification.id)},
            )
            await session.commit()
            try:
                await enqueue_job(
                    "deliver_notification_job",
                    row.id,
                    pool=pool,
                    organization_id=str(notification.organization_id),
                    notification_id=str(notification.id),
                )
            except QueueUnavailable:
                logger.error(
                    "could not enqueue WhatsApp delivery",
                    extra={
                        "job_id": str(row.id),
                        "notification_id": str(notification.id),
                    },
                )
                await session.delete(row)
                await session.commit()


class WorkerSettings:
    """arq worker settings — run with ``arq app.jobs.WorkerSettings``
    (or ``python -m backend.worker``)."""

    functions = [
        import_students_job,
        export_group_report_job,
        deliver_notification_job,
    ]
    # Every 15 minutes: enqueue WhatsApp deliveries for notifications
    # that still need an attempt.
    cron_jobs = [cron(deliver_pending_whatsapp_job, minute={0, 15, 30, 45})]
    redis_settings = RedisSettings.from_dsn(settings.redis_url)
    max_tries = MAX_TRIES
    job_timeout = 300  # 5 minutes per job attempt
