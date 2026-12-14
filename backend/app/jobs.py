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
- Recovery (الاسترداد, Phase 17 Step 5): a worker that dies
  mid-run used to leave its job stuck in ``running`` forever. Now
  every run holds a **lease** (إيجار — a deadline the worker
  renews with a **heartbeat** (نبضة — a periodic "I'm still
  alive" update) every 30s; a lease that expires means the worker
  is dead, and the **reaper** (``reap_stuck_jobs`` — a sweeper
  that runs every 5 minutes, plus an admin endpoint) recovers the
  job: it first checks whether the job's effect already happened
  (never blindly re-run work that may have completed), then
  re-queues it, or dead-letters it when its retries are spent.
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
import logging
import re
import uuid
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path

from arq import Retry, create_pool, cron
from arq import func as arq_func
from arq.connections import RedisSettings
from fastapi.encoders import jsonable_encoder
from sqlalchemy import func, or_, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app import core as core_service
from app.config import settings
from app.contacts import (
    ContactResolutionError,
    resolve_whatsapp_contact,
)
from app.core import _parse_csv, _parse_xlsx, _validate_import_rows
from app.db import AsyncSessionLocal, engine
from app.messaging import (
    ProviderError,
    ProviderMisconfigured,
    manual_fallback_payload,
    template_for_notification_type,
)
from app.models import (
    BackgroundJob,
    Exam,
    ExamResult,
    Fee,
    Group,
    GuardianConsent,
    Notification,
    NotificationDelivery,
    NotificationPreference,
    Payment,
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

# --- Phase 17 Step 5: recovery (lease / heartbeat / reaper) --------
# Lease (إيجار): how long a worker's claim on a ``running`` job
# lasts without a heartbeat. The worker renews it every
# JOB_HEARTBEAT_INTERVAL_SECONDS while it runs, so 120s is four
# missed heartbeats — a slow job or one slow heartbeat never trips
# recovery, but a dead worker is detected within ~2 minutes.
JOB_LEASE_SECONDS = 120
# Heartbeat (نبضة): how often a running worker says "I'm still
# alive" by renewing the lease. 30s keeps the write load trivial
# (one tiny UPDATE per job per 30s) while the lease stays fresh.
JOB_HEARTBEAT_INTERVAL_SECONDS = 30
# Legacy rows (created before the Step 5 migration) have no lease.
# A ``running`` row that old, by ``updated_at``, is treated as stuck.
JOB_STUCK_AFTER_SECONDS = 600  # 10 minutes
# Timeout (مهلة): the longest one attempt of a job may run, per job
# type (arq enforces it — the attempt is cancelled past this, which
# the wrapper turns into a retry / dead-letter). Imports and reports
# may legitimately take minutes on big files; a single WhatsApp send
# never should, so its timeout is short and a stuck provider call
# fails fast instead of holding the worker.
JOB_TIMEOUTS = {
    "import_students_job": 300,  # 5 minutes
    "export_group_report_job": 300,  # 5 minutes
    "deliver_notification_job": 120,  # 2 minutes
    "surface_scheduled_message_job": 120,  # Phase 23B
}
# How often the reaper cron runs (arq cron minute set = every 5 min).
_REAPER_CRON_MINUTES = {0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55}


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
    try:
        if own_pool:
            pool = await create_pool(
                RedisSettings.from_dsn(settings.redis_url)
            )
        await pool.enqueue_job(job_name, str(job_id), **kwargs)
    except Exception as exc:
        raise QueueUnavailable("Redis queue unavailable") from exc
    finally:
        if own_pool and pool is not None:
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
    # The lease only matters while the job is running — a job that
    # leaves ``running`` (succeeded, failed, or back to queued for
    # a retry) holds no lease, so the reaper never mistakes it for
    # a stuck run.
    row.lease_expires_at = None
    if result is not None:
        row.result = result
    if error is not None:
        row.error = error
    await session.commit()


def _advisory_lock_key(job_id: uuid.UUID) -> int:
    """One bigint per job row, for the Postgres advisory lock that
    serializes concurrent runs of the SAME job (see ``_run_job``).
    ``uuid.int % 2**63`` is deterministic and always fits a bigint."""
    return job_id.int % (2**63)


async def _acquire_job_lock(session: AsyncSession, job_id: uuid.UUID) -> None:
    await session.execute(
        text("SELECT pg_advisory_lock(:key)"),
        {"key": _advisory_lock_key(job_id)},
    )


async def _release_job_lock(session: AsyncSession, job_id: uuid.UUID) -> None:
    try:
        # A failed transaction aborts every later statement on this
        # session — roll it back first so the unlock itself can run.
        # At this point all real work is already committed (or
        # failed), so the rollback discards nothing.
        await session.rollback()
        await session.execute(
            text("SELECT pg_advisory_unlock(:key)"),
            {"key": _advisory_lock_key(job_id)},
        )
    except Exception:
        # Best-effort: the lock dies with the connection anyway if
        # the process crashes, and never blocks a different job.
        pass


async def _heartbeat_loop(
    job_id: uuid.UUID,
    organization_id: uuid.UUID | None,
    stop: asyncio.Event,
) -> None:
    """Renew the job's lease every ``JOB_HEARTBEAT_INTERVAL_SECONDS``
    until ``stop`` is set or the row is no longer ``running``. Runs
    on its own DB session so it never interferes with the work
    session's transaction. A heartbeat failure is logged, never
    fatal to the job — the worst case is a lease that expires and
    the reaper recovering a job that is actually still alive, which
    the advisory lock + already-applied checks make safe."""
    while not stop.is_set():
        try:
            await asyncio.wait_for(
                stop.wait(), timeout=JOB_HEARTBEAT_INTERVAL_SECONDS
            )
            return
        except TimeoutError:
            pass
        try:
            async with job_session(organization_id) as session:
                row = await _load_job_row(session, job_id)
                if row is None or row.status != "running":
                    return
                now = datetime.now(UTC)
                row.lease_expires_at = now + timedelta(
                    seconds=JOB_LEASE_SECONDS
                )
                row.last_heartbeat_at = now
                await session.commit()
        except Exception as exc:
            logger.warning(
                "job heartbeat failed",
                extra={"job_id": str(job_id), "error": str(exc)},
            )


async def _run_job(
    job_id: uuid.UUID,
    organization_id: uuid.UUID | None,
    work,
) -> dict | None:
    """Shared wrapper for every job function: claim the row (under a
    per-job advisory lock, so two concurrent runs of the SAME job —
    e.g. arq re-picking a job up after a worker death while the
    reaper also re-queued it — are serialized, never run in
    parallel), mark it running with a fresh lease, run
    ``work(session, user)``, mark succeeded with the result — or,
    on error, retry (``arq.Retry``) until ``MAX_TRIES``, then mark
    the row ``failed`` (dead-letter) and stop. Returns the result
    dict on success, None on final failure.

    Idempotency (منع التكرار — a retried job must not apply its
    effect twice): a run that finds the row already ``succeeded``
    returns the stored result without running the work again, and
    a retried run (attempt >= 2) first asks
    ``_effect_already_applied`` whether the previous attempt's
    effect already happened (e.g. the import committed, then the
    worker died before marking the job succeeded) — if it did, the
    stored effect is returned instead of re-applying it. NEVER
    blindly retry an operation that may already have completed.
    """
    async with job_session(organization_id) as session:
        await _acquire_job_lock(session, job_id)
        try:
            row = await _load_job_row(session, job_id)
            if row is None:
                logger.error("job row missing", extra={"job_id": str(job_id)})
                return None
            if row.status == "succeeded" and row.result is not None:
                # A previous attempt finished and recorded its
                # result, but the run was repeated anyway (arq
                # re-pickup / reaper re-queue racing). The effect
                # already happened — return it, do not run again.
                logger.info(
                    "job already succeeded, skipping duplicate run",
                    extra={"job_id": str(job_id), "job_name": row.job_name},
                )
                return row.result
            if row.status == "failed":
                # Dead-lettered already: a retry must never resurrect
                # a job an operator (or the retry cap) killed.
                logger.info(
                    "job already dead-lettered, not rerunning",
                    extra={"job_id": str(job_id), "job_name": row.job_name},
                )
                return None
            now = datetime.now(UTC)
            row.status = "running"
            row.attempts = (row.attempts or 0) + 1
            row.lease_expires_at = now + timedelta(seconds=JOB_LEASE_SECONDS)
            row.last_heartbeat_at = now
            row.error = None
            await session.commit()
            attempt = row.attempts
            stop_heartbeat = asyncio.Event()
            heartbeat_task = asyncio.create_task(
                _heartbeat_loop(job_id, organization_id, stop_heartbeat)
            )
            try:
                if attempt >= 2:
                    # Retry / recovery: the previous attempt may have
                    # applied its effect and then died before marking
                    # the row succeeded. Check FIRST, run second.
                    already = await _effect_already_applied(session, row)
                    if already is not None:
                        await _mark(
                            session, row, status="succeeded", result=already
                        )
                        return already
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
                    # Dead letter: all retries exhausted — keep the
                    # error on the row and stop retrying.
                    logger.error(
                        "job dead-lettered",
                        extra={
                            "job_id": str(job_id),
                            "job_name": row.job_name,
                            "attempt": attempt,
                            "error": str(exc),
                        },
                    )
                    await _mark(
                        session, row, status="failed", error=str(exc)
                    )
                    return None
                await _mark(session, row, status="queued", error=str(exc))
                raise Retry(defer=_RETRY_BASE_SECONDS * attempt) from exc
            finally:
                stop_heartbeat.set()
                try:
                    await asyncio.wait_for(heartbeat_task, timeout=10)
                except (TimeoutError, asyncio.CancelledError):
                    heartbeat_task.cancel()
            await _mark(session, row, status="succeeded", result=result)
            return result
        finally:
            await _release_job_lock(session, job_id)


async def _import_effect_applied(
    session: AsyncSession,
    organization_id: uuid.UUID,
    job_id: uuid.UUID,
    filename: str,
) -> dict | None:
    """Check-before-apply for a retried/recovered student import.
    The import is atomic (one commit in ``core.import_students``),
    so a crashed attempt left either NO rows from the file (it
    never committed — safe to run the import) or ALL of them (it
    committed, then the worker died before marking the job
    succeeded — running it again would duplicate every student).
    Returns the would-be result when every row already exists,
    else None. A missing/unreadable staged file returns None too:
    the import then runs and fails loudly instead of guessing."""
    staged = staging_dir(job_id) / Path(filename or "").name
    try:
        data = staged.read_bytes()
    except OSError:
        return None
    name = (filename or "").strip().lower()
    try:
        if name.endswith(".csv"):
            rows = _parse_csv(data)
        elif name.endswith((".xlsx", ".xls")):
            rows = _parse_xlsx(data)
        else:
            return None
        cleaned = _validate_import_rows(rows)
    except Exception:
        return None
    matched_ids: list[str] = []
    for item in cleaned:
        existing = (
            await session.execute(
                select(Student.id).where(
                    Student.organization_id == organization_id,
                    Student.full_name == item["full_name"],
                    Student.grade_level == item["grade_level"],
                    Student.phone == item["phone"],
                )
            )
        ).scalars().first()
        if existing is None:
            return None
        matched_ids.append(str(existing))
    logger.info(
        "import effect already applied, skipping duplicate run",
        extra={
            "job_id": str(job_id),
            "students": len(matched_ids),
        },
    )
    return {
        "created": len(cleaned),
        "student_ids": matched_ids,
        "already_applied": True,
    }


async def _effect_already_applied(
    session: AsyncSession, row: BackgroundJob
) -> dict | None:
    """Did this job's effect already happen, even though its row
    never reached ``succeeded``? Returns the result to record when
    it did, else None (safe to run the work). Per job type:
    - import: the atomic-import fingerprint above;
    - WhatsApp delivery: the delivery row already ``sent`` (the
      provider was already called — never send twice);
    - report: read-only, no effect to duplicate — always None.
    """
    payload = row.payload or {}
    if row.job_name == "import_students_job":
        filename = payload.get("filename")
        if not filename or row.organization_id is None:
            return None
        return await _import_effect_applied(
            session, row.organization_id, row.id, filename
        )
    if row.job_name == "deliver_notification_job":
        notification_id = payload.get("notification_id")
        if not notification_id:
            return None
        delivery = (
            await session.execute(
                select(NotificationDelivery).where(
                    NotificationDelivery.notification_id
                    == uuid.UUID(notification_id),
                    NotificationDelivery.channel == "whatsapp",
                )
            )
        ).scalars().first()
        if delivery is not None and delivery.status == "sent":
            return {
                "status": "already_sent",
                "provider_message_id": delivery.provider_message_id,
            }
        return None
    return None


def _recovery_enqueue_args(row: BackgroundJob) -> dict | None:
    """The original arq arguments for a job row, rebuilt from the
    row + payload so the reaper can re-queue it. Returns None when
    the row does not carry enough to re-run (unknown job type, or a
    missing user/file/group id) — the reaper dead-letters those
    instead of guessing arguments."""
    payload = row.payload or {}
    org = str(row.organization_id) if row.organization_id else None
    user = (
        str(row.requested_by_user_id)
        if row.requested_by_user_id
        else None
    )
    if row.job_name == "import_students_job":
        if org is None or user is None or not payload.get("filename"):
            return None
        return {
            "organization_id": org,
            "user_id": user,
            "filename": payload["filename"],
        }
    if row.job_name == "export_group_report_job":
        if org is None or user is None or not payload.get("group_id"):
            return None
        return {
            "organization_id": org,
            "user_id": user,
            "group_id": payload["group_id"],
        }
    if row.job_name == "deliver_notification_job":
        if org is None or not payload.get("notification_id"):
            return None
        return {
            "organization_id": org,
            "notification_id": payload["notification_id"],
        }
    return None


def _stuck_condition(now: datetime):
    """Rows the reaper may recover: ``running`` with an expired
    lease, OR ``running`` with no lease at all (pre-Step-5 rows)
    and untouched for ``JOB_STUCK_AFTER_SECONDS``."""
    legacy_cutoff = now - timedelta(seconds=JOB_STUCK_AFTER_SECONDS)
    return or_(
        BackgroundJob.lease_expires_at.is_not(None)
        & (BackgroundJob.lease_expires_at < now),
        BackgroundJob.lease_expires_at.is_(None)
        & (BackgroundJob.updated_at < legacy_cutoff),
    )


async def reap_stuck_jobs(
    session: AsyncSession,
    *,
    pool=None,
    now: datetime | None = None,
) -> list[dict]:
    """Recover jobs stuck in ``running`` (the worker died mid-run
    and its lease expired). For each stuck row, in order:
    1. Claim it atomically (one UPDATE with the stuck condition in
       the WHERE — two reapers racing claim the same row only once;
       ``rowcount`` says who won).
    2. Check whether the effect already happened
       (``_effect_already_applied``) — if it did, mark the row
       ``succeeded`` with that result and never re-run the work.
    3. If its retries are spent (attempts >= ``MAX_TRIES``),
       dead-letter it: ``failed`` with the reason kept on the row.
    4. Otherwise re-queue it in Redis with its original arguments
       (the next run counts as the next attempt and is still
       bounded by ``MAX_TRIES``). If Redis is unreachable the row
       goes back to ``running`` with a fresh lease, so a later
       reaper run retries the recovery instead of losing the job.
    Every outcome is logged with job id/type/attempt, and returned
    as a list of ``{job_id, job_name, action, attempts}`` so the
    admin endpoint and the cron log can show exactly what happened.
    The caller's session decides the scope: the cron runs under the
    platform sentinel (all orgs); the admin endpoint runs under
    one org's context (that org only)."""
    now = now or datetime.now(UTC)
    stuck = (
        await session.execute(
            select(BackgroundJob)
            .where(
                BackgroundJob.status == "running",
                _stuck_condition(now),
            )
            .order_by(BackgroundJob.updated_at.asc())
        )
    ).scalars().all()
    outcomes: list[dict] = []
    for row in stuck:
        job_id, job_name = str(row.id), row.job_name
        # Plain values NOW: session.expire(row) below expires the ORM
        # object, and touching row.id afterwards raises
        # MissingGreenlet (a sync attribute access on an expired
        # async object — the same trap Phase D hit). The previous
        # error is captured for the same reason: the claim below
        # overwrites it, and the dead-letter branch needs the
        # ORIGINAL last error.
        row_uuid = row.id
        previous_error = row.error
        claimed = await session.execute(
            update(BackgroundJob)
            .where(
                BackgroundJob.id == row.id,
                BackgroundJob.status == "running",
                _stuck_condition(now),
            )
            .values(
                status="queued",
                lease_expires_at=None,
                error=f"recovered by reaper at {now.isoformat()}",
            )
        )
        await session.commit()
        if claimed.rowcount != 1:
            # Another reaper claimed it first — skip, it is handled.
            continue
        session.expire(row)
        row = await _load_job_row(session, row_uuid)
        attempts = row.attempts or 0
        already = await _effect_already_applied(session, row)
        if already is not None:
            # The recovery note from the claim is stale now that
            # the job succeeded — clear it.
            row.error = None
            await _mark(session, row, status="succeeded", result=already)
            logger.info(
                "reaper recovered already-applied job",
                extra={
                    "job_id": job_id,
                    "job_name": job_name,
                    "attempt": attempts,
                },
            )
            outcomes.append(
                {
                    "job_id": job_id,
                    "job_name": job_name,
                    "action": "already_applied",
                    "attempts": attempts,
                }
            )
            continue
        if attempts >= MAX_TRIES:
            error = (
                f"recovered after worker crash; max attempts "
                f"({MAX_TRIES}) reached; last error: "
                f"{previous_error or 'unknown'}"
            )
            await _mark(session, row, status="failed", error=error)
            logger.error(
                "reaper dead-lettered stuck job",
                extra={
                    "job_id": job_id,
                    "job_name": job_name,
                    "attempt": attempts,
                    "error": error,
                },
            )
            outcomes.append(
                {
                    "job_id": job_id,
                    "job_name": job_name,
                    "action": "dead_lettered",
                    "attempts": attempts,
                }
            )
            continue
        args = _recovery_enqueue_args(row)
        if args is None:
            error = (
                "recovered after worker crash; cannot re-queue: "
                "unknown job type or missing recovery arguments"
            )
            await _mark(session, row, status="failed", error=error)
            logger.error(
                "reaper dead-lettered unrecoverable job",
                extra={
                    "job_id": job_id,
                    "job_name": job_name,
                    "attempt": attempts,
                    "error": error,
                },
            )
            outcomes.append(
                {
                    "job_id": job_id,
                    "job_name": job_name,
                    "action": "dead_lettered",
                    "attempts": attempts,
                }
            )
            continue
        try:
            await enqueue_job(job_name, row.id, pool=pool, **args)
        except QueueUnavailable as exc:
            # Redis is down: put the row back to ``running`` with a
            # fresh lease so the next reaper run retries — the job
            # is not lost and not marked failed for an outage that
            # is not its fault.
            row.status = "running"
            row.lease_expires_at = now + timedelta(
                seconds=JOB_LEASE_SECONDS
            )
            row.last_heartbeat_at = now
            row.error = f"recovery re-enqueue failed: {exc}"
            await session.commit()
            logger.error(
                "reaper could not re-queue stuck job",
                extra={
                    "job_id": job_id,
                    "job_name": job_name,
                    "attempt": attempts,
                    "error": str(exc),
                },
            )
            outcomes.append(
                {
                    "job_id": job_id,
                    "job_name": job_name,
                    "action": "queue_unavailable",
                    "attempts": attempts,
                }
            )
            continue
        logger.info(
            "reaper re-queued stuck job",
            extra={
                "job_id": job_id,
                "job_name": job_name,
                "attempt": attempts,
            },
        )
        outcomes.append(
            {
                "job_id": job_id,
                "job_name": job_name,
                "action": "requeued",
                "attempts": attempts,
            }
        )
    return outcomes


async def reap_stuck_jobs_job(ctx) -> None:
    """Cron job (every 5 minutes): recover jobs stuck in ``running``
    after a worker crash. Runs under the platform sentinel so it
    sees every org's jobs; enqueueing uses the worker's own Redis
    pool (``ctx['redis']``)."""
    pool = ctx.get("redis")
    async with job_session(None) as session:
        recovered = await reap_stuck_jobs(session, pool=pool)
        if recovered:
            logger.info(
                "reaper recovered stuck jobs",
                extra={"recovered": recovered},
            )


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
    staged = staging_dir(job_uuid) / Path(filename or "").name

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
        # P0: re-check export scope at run time — a grant/delegation
        # that expired after queueing must fail closed, not export.
        await core_service.assert_group_report_export_scope(
            session, user=user, organization_id=org_uuid,
            group_id=group_uuid,
        )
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
_TEMPLATED_TYPES = {"absence", "fee_due", "payment_received", "grade_posted"}

# Phase 17 Step 3: a delivery is attempted at most this many times
# in total (across arq retries AND cron re-enqueues). After the cap
# the delivery stays ``failed`` with the error kept — an operator
# sees it instead of the message being retried forever.
MAX_DELIVERY_ATTEMPTS = 3


def _idempotency_key(notification_id: uuid.UUID) -> str:
    """The idempotency key (مفتاح منع التكرار) for one notification
    on the WhatsApp channel: deterministic, so a retried job finds
    the same key and recognises a send that already happened."""
    return f"whatsapp:{notification_id}"


async def find_pending_whatsapp_notifications(
    session: AsyncSession,
) -> list[Notification]:
    """Notifications that still need a WhatsApp attempt: a templated
    type with NO delivery row yet, OR a delivery row that ``failed``
    with attempts still left (Phase 17 Step 3 — a failed message is
    retried by the cron, with the 15-minute cron spacing as its
    backoff, until ``MAX_DELIVERY_ATTEMPTS``). Already-sent,
    skipped, queued, delivered, and capped-failed notifications are
    never re-enqueued. Called by the cron job (and directly by
    tests)."""
    failed_retryable = select(NotificationDelivery.notification_id).where(
        NotificationDelivery.channel == "whatsapp",
        NotificationDelivery.status == "failed",
        NotificationDelivery.attempts < MAX_DELIVERY_ATTEMPTS,
    )
    delivered = select(NotificationDelivery.notification_id).where(
        NotificationDelivery.channel == "whatsapp",
        NotificationDelivery.notification_id.not_in(failed_retryable),
    )
    rows = (
        await session.execute(
            select(Notification)
            .where(
                Notification.type.in_(_TEMPLATED_TYPES),
                Notification.id.not_in(delivered),
            )
            .order_by(Notification.created_at.asc())
            # Targeted-send guard: cap one cron batch so a bulk
            # event (fee generation for a whole center) cannot
            # burst past a new number's Meta messaging tier and
            # risk a quality ban. Overflow stays pending for the
            # next 15-min run — delayed, never dropped, never a
            # blast. WHATSAPP_MAX_PENDING_PER_CRON tunes it.
            .limit(max(1, settings.whatsapp_max_pending_per_cron))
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
            # Phase 17 Step 3: the idempotency key is fixed at
            # creation, so every later attempt finds the same key.
            idempotency_key=_idempotency_key(notification.id),
            attempts=0,
        )
        session.add(row)
        await session.flush()
    elif row.idempotency_key is None:
        # Rows created before the Step 3 migration.
        row.idempotency_key = _idempotency_key(notification.id)
        await session.flush()
    return row


async def mark_notification_delivered(
    session: AsyncSession,
    notification_id: uuid.UUID,
    *,
    provider_message_id: str | None = None,
) -> NotificationDelivery | None:
    """Mark a ``sent`` delivery as ``delivered`` (Phase 17 Step 3,
    reserved for the future WhatsApp delivery webhook: Meta calls
    back when a message is actually delivered to the phone. The
    webhook itself is NOT built — there is no real WhatsApp setup
    yet — this is the hook it will call. Only a ``sent`` row moves;
    anything else is left untouched and returned as-is)."""
    row = (
        await session.execute(
            select(NotificationDelivery).where(
                NotificationDelivery.notification_id == notification_id,
                NotificationDelivery.channel == "whatsapp",
            )
        )
    ).scalars().first()
    if row is None or row.status != "sent":
        return row
    row.status = "delivered"
    if provider_message_id is not None:
        row.provider_message_id = provider_message_id
    await session.commit()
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
    if notification.type == "payment_received":
        # Digital receipt (be_payment_receipt): amount + date from
        # the payment row, remaining = fee total minus ALL payments
        # on that fee (reversals included, they are negative rows).
        payment = None
        if notification.entity_id is not None:
            payment = (
                await session.execute(
                    select(Payment).where(
                        Payment.id == notification.entity_id
                    )
                )
            ).scalars().first()
        amount = f"{(payment.amount if payment else 0) / 100:.2f}"
        payment_date = (
            payment.received_at.date().isoformat()
            if payment and payment.received_at
            else notification.created_at.date().isoformat()
        )
        remaining = "0.00"
        if payment is not None:
            fee = (
                await session.execute(
                    select(Fee).where(Fee.id == payment.fee_id)
                )
            ).scalars().first()
            paid = (
                await session.execute(
                    select(func.coalesce(func.sum(Payment.amount), 0)).where(
                        Payment.fee_id == payment.fee_id
                    )
                )
            ).scalar_one()
            if fee is not None:
                remaining = f"{max(fee.amount - int(paid), 0) / 100:.2f}"
        return {
            "student_name": student.full_name,
            "amount_egp": amount,
            "payment_date": payment_date,
            "remaining_egp": remaining,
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
    """Deliver ONE in-app notification over WhatsApp (Phase E, with
    Phase 17 Step 3 contact resolution + delivery integrity).
    Directly testable — the arq wrapper (``deliver_notification_job``)
    only adds the job-row bookkeeping. ``provider`` is for tests
    ONLY (a fake that records sends); production resolves the
    provider from the NOTIFICATION'S ORGANIZATION config
    (``app.whatsapp_config.provider_for_organization``) — WhatsApp
    sends from each teacher/org's own connected number, never a
    platform number, and a fake provider is never reachable from
    production config.

    Enforcement, in order:
    1. the type must have a template;
    2. the notification must name a student;
    3. IDEMPOTENCY: a delivery already ``sent`` is returned as
       ``already_sent`` — the provider is NOT called again;
    4. RETRY CAP: a ``failed`` delivery at ``MAX_DELIVERY_ATTEMPTS``
       is not attempted again;
    5. the contact is resolved by the single policy in
       ``app.contacts.resolve_whatsapp_contact`` (parent account
       phone → linked guardian phone → student ``parent_phone``,
       all normalized to E.164; unresolvable/ambiguous = ``skipped``
       with the reason, never guessed);
    6. OPT-IN is checked at send time against the owner of the
       resolved number (that user's preference row, or the student
       row's ``parent_whatsapp_opted_in`` flag for ``parent_phone``)
       — no opt-in = ``skipped`` ("skipped-opt-out"), never sent.
    A provider refusal is recorded as ``failed`` (attempt counted)
    and re-raised so the arq wrapper retries / dead-letters it. A
    misconfigured provider (``ProviderMisconfigured`` — e.g. this
    org has not connected its own WhatsApp outside development)
    is recorded as
    ``failed`` with the loud error and re-raised: sending fails
    loudly, it is never recorded as delivered.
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
    # Idempotency: already sent = return, never send twice.
    if delivery.status == "sent":
        logger.info(
            "notification already sent, skipping duplicate",
            extra={
                "notification_id": str(notification.id),
                "provider_message_id": delivery.provider_message_id,
            },
        )
        return {
            "status": "already_sent",
            "provider_message_id": delivery.provider_message_id,
        }
    # Retry cap: a failed delivery that used all its attempts stays
    # failed — it is not attempted again (the cron never re-enqueues
    # it either; see find_pending_whatsapp_notifications).
    if delivery.status == "failed" and (
        delivery.attempts or 0
    ) >= MAX_DELIVERY_ATTEMPTS:
        await _mark_delivery(
            session,
            delivery,
            status="failed",
            error=(
                f"max delivery attempts ({MAX_DELIVERY_ATTEMPTS}) "
                f"reached; last error: {delivery.error or 'unknown'}"
            ),
        )
        return {"status": "max_attempts_reached"}
    # Contact resolution: the single validated policy (app/contacts).
    try:
        contact = await resolve_whatsapp_contact(
            session, notification, student
        )
    except ContactResolutionError as exc:
        await _mark_delivery(
            session,
            delivery,
            status="skipped",
            error=str(exc),
        )
        return {"status": "skipped"}
    # Opt-in at send time, against the owner of the resolved number.
    if contact.opt_in_via_student_flag:
        # Consent may live in EITHER place for the bare parent
        # number: the student-row flag, or an active guardian
        # consent whose whatsapp_opt_in covers this exact number
        # (guardian_consents, launch consent wave). A withdrawn
        # consent never counts.
        consent_opted_in = student.parent_whatsapp_opted_in
        if not consent_opted_in:
            from app.contacts import normalize_phone

            consents = (
                await session.execute(
                    select(GuardianConsent).where(
                        GuardianConsent.organization_id
                        == notification.organization_id,
                        GuardianConsent.student_id == student.id,
                        GuardianConsent.whatsapp_opt_in.is_(True),
                        GuardianConsent.withdrawn_at.is_(None),
                    )
                )
            ).scalars().all()
            consent_opted_in = any(
                normalize_phone(c.guardian_phone) == contact.phone
                for c in consents
            )
        if not consent_opted_in:
            await _mark_delivery(
                session,
                delivery,
                status="skipped",
                error=(
                    "no WhatsApp opt-in for the parent phone on file "
                    "(parent_whatsapp_opted_in is false) — record the "
                    "parent's consent on the student record first"
                ),
            )
            return {"status": "skipped"}
    else:
        preference = (
            await session.execute(
                select(NotificationPreference).where(
                    NotificationPreference.organization_id
                    == notification.organization_id,
                    NotificationPreference.user_id
                    == contact.opt_in_user_id,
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
    # Automated-send gate (Dec 14 pricing + safe consent): consent
    # was checked above; a priced plan additionally needs the paid
    # automation add-on ACTIVE and message balance left this
    # period (plan-included + add-on pack). Legacy plans
    # (included=None) and the free trial keep the old behaviour —
    # provider_for_organization still enforces the add-on for
    # real sends. Exhausted balance = honest skip, never a send
    # the org did not pay for; manual wa.me stays free.
    from app.subscriptions import whatsapp_message_balance

    balance = await whatsapp_message_balance(
        session, notification.organization_id
    )
    if balance["limit"] is not None:
        from app.addons import whatsapp_automation_active

        if not await whatsapp_automation_active(
            session, notification.organization_id
        ):
            await _mark_delivery(
                session,
                delivery,
                status="skipped",
                error=(
                    "WhatsApp automation add-on is not active for "
                    "this organization — automatic sending needs "
                    "the paid add-on (manual wa.me is included "
                    "free)"
                ),
            )
            return {"status": "skipped"}
        if balance["remaining"] <= 0:
            await _mark_delivery(
                session,
                delivery,
                status="skipped",
                error=(
                    "WhatsApp automation message balance exhausted "
                    f"for this period ({balance['used']}/"
                    f"{balance['limit']} sent) — buy a message "
                    "pack or upgrade the plan; manual wa.me is "
                    "included free"
                ),
            )
            return {"status": "skipped"}
    params = await _template_params(session, notification, student)
    # Count the attempt BEFORE sending, so a crash mid-send still
    # counts toward the cap — and a retried job can see it.
    delivery.attempts = (delivery.attempts or 0) + 1
    delivery.last_attempt_at = datetime.now(UTC)
    await session.commit()
    try:
        # Provider resolution is inside the try on purpose: a
        # disconnected org (ProviderMisconfigured outside
        # development) must be RECORDED as failed, not escape
        # unrecorded. The org is the notification's own
        # organization — its connected number is the sender.
        if provider is not None:
            chosen = provider
        else:
            from app.whatsapp_config import provider_for_organization

            chosen = await provider_for_organization(
                session, notification.organization_id,
                template=template,
            )
        result = await chosen.send(
            to=contact.phone, template=template, params=params
        )
    except ProviderMisconfigured as exc:
        # Loud config failure: record it, then re-raise so the job
        # dead-letters and the admin sees it — never "sent".
        logger.error(
            "WhatsApp provider misconfigured, send refused",
            extra={
                "notification_id": str(notification.id),
                "error": str(exc),
            },
        )
        await _mark_delivery(
            session, delivery, status="failed",
            error=(
                f"{exc} Manual wa.me fallback payload is attached "
                "to this error for staff (not_sent until tapped)."
            ),
        )
        # Opt-in was already verified above, so the fallback link
        # is lawful to hand to staff. It is NOT stored in the
        # delivery row (the URL embeds the message text).
        exc.manual_fallback = manual_fallback_payload(  # type: ignore[attr-defined]
            to=contact.phone, template=template, params=params,
            opted_in=True,
        )
        raise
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
            # Phase 17 Step 3: the delivery row exists from here on
            # and reads "queued" while its job waits in Redis — the
            # finder never re-enqueues a queued delivery, so one
            # notification gets exactly one job.
            delivery = await _delivery_row(session, notification)
            delivery_created = delivery.status == "pending" and (
                delivery.attempts or 0
            ) == 0
            previous_status = delivery.status
            delivery.status = "queued"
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
                if delivery_created:
                    # Never attempted: remove the row so the next
                    # cron run finds this notification pending again.
                    await session.delete(delivery)
                else:
                    # A failed delivery being retried: back to
                    # "failed" so the next cron run can retry it.
                    delivery.status = previous_status
                await session.commit()


# --- Phase 23B (§23.6 scheduled messages + §23.10 pre-session) -------------
# Both run under the platform RLS sentinel (job_session(None)) and are
# idempotent, so the 5-minute cron + a deferred exact-time job can
# safely race. Scheduled messages are NOT auto-sent on WhatsApp
# (free-form text, no approved template): surfacing = in-app
# notifications + a ready wa.me link for the teacher to tap.


async def surface_scheduled_message_job(ctx, message_id: str) -> int:
    """Deferred arq job enqueued at create time for the exact
    send_at; the cron sweep below is the backstop."""
    from app.phase23b import surface_due_scheduled_messages

    async with job_session(None) as session:
        return await surface_due_scheduled_messages(
            session, message_id=uuid.UUID(message_id)
        )


async def surface_due_scheduled_messages_job(ctx) -> None:
    """Cron (every 5 min): surface any due scheduled messages."""
    from app.phase23b import surface_due_scheduled_messages

    async with job_session(None) as session:
        count = await surface_due_scheduled_messages(session)
    if count:
        logger.info("surfaced %d scheduled message(s)", count)


async def pre_session_alerts_job(ctx) -> None:
    """Cron (every 5 min): 30-min pre-session alerts (idempotent)."""
    from app.phase23b import send_pre_session_alerts

    async with job_session(None) as session:
        count = await send_pre_session_alerts(session)
    if count:
        logger.info("sent %d pre-session alert(s)", count)


async def close_homework_months_job(ctx) -> None:
    """Cron (daily): retention — close+archive every elapsed
    homework month (owner spec Dec 12). Idempotent."""
    from app.retention import close_elapsed_homework_months

    async with job_session(None) as session:
        count = await close_elapsed_homework_months(session)
    if count:
        logger.info("closed/archived %d homework month(s)", count)


class WorkerSettings:
    """arq worker settings — run with ``arq app.jobs.WorkerSettings``
    (or ``python -m backend.worker``)."""

    functions = [
        arq_func(
            import_students_job,
            timeout=JOB_TIMEOUTS["import_students_job"],
        ),
        arq_func(
            export_group_report_job,
            timeout=JOB_TIMEOUTS["export_group_report_job"],
        ),
        arq_func(
            deliver_notification_job,
            timeout=JOB_TIMEOUTS["deliver_notification_job"],
        ),
        # Phase 23B: deferred exact-time scheduled-message surfacing.
        arq_func(
            surface_scheduled_message_job,
            timeout=JOB_TIMEOUTS["surface_scheduled_message_job"],
        ),
    ]
    # Every 15 minutes: enqueue WhatsApp deliveries for notifications
    # that still need an attempt.
    # Every 5 minutes: recover jobs stuck in ``running`` after a
    # worker crash (Phase 17 Step 5 — the reaper).
    cron_jobs = [
        cron(deliver_pending_whatsapp_job, minute={0, 15, 30, 45}),
        cron(reap_stuck_jobs_job, minute=_REAPER_CRON_MINUTES),
        # Phase 23B: scheduled-message sweep + pre-session alerts,
        # every 5 minutes (same cadence as the reaper).
        cron(surface_due_scheduled_messages_job, minute=_REAPER_CRON_MINUTES),
        cron(pre_session_alerts_job, minute=_REAPER_CRON_MINUTES),
        # Retention (Dec 12): daily 00:05 UTC (~02:05 Cairo) —
        # close+archive elapsed homework months.
        cron(close_homework_months_job, hour={0}, minute={5}),
    ]
    redis_settings = RedisSettings.from_dsn(settings.redis_url)
    max_tries = MAX_TRIES
    job_timeout = 300  # 5 minutes per job attempt (backstop; the
    # per-function timeouts above are what actually apply)
    # Phase 17 Step 5 — poll_delay=10, NOT arq's 0.5s default.
    # arq polls Redis once per poll_delay even when the queue is
    # idle, so the default burns 2 polls/s = 172,800/day ≈ 5.18M
    # commands/month — over 10x the Upstash free tier (500K
    # commands/month). At 10s it is 0.1 polls/s = 8,640/day ≈
    # 260K/month, inside the free tier with ~240K/month left for
    # real job traffic. Do NOT "fix" this back to 0.5s: the only
    # cost is up to 10s of extra latency before a worker picks a
    # newly enqueued job up.
    poll_delay = 10
