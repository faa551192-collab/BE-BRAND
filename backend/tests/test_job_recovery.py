"""Phase 17 Step 5 — job recovery / reaper tests.

- Lease (إيجار): a deadline a running worker renews with a
  heartbeat; an expired lease means the worker died.
- Reaper: the sweeper that recovers jobs stuck in ``running``.
- Dead letter (رسالة ميتة): a job that failed all retries — its row
  is ``failed`` with the error kept, never silently lost.
- The recovery logic is tested WITHOUT live Redis: the reaper takes
  a fake pool, and the lease/timeout logic is unit-tested with
  fakes. Live-Redis verification is out of scope here (no Redis
  runs in this environment — see the step doc).
"""

import asyncio
import logging
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app import core as core_service
from app.jobs import (
    JOB_TIMEOUTS,
    MAX_TRIES,
    QueueUnavailable,
    WorkerSettings,
    _run_job,
    create_job_row,
    reap_stuck_jobs,
    staging_dir,
)
from app.models import (
    BackgroundJob,
    Notification,
    NotificationDelivery,
    Student,
)
from tests.helpers import (
    auth_headers,
    client,  # noqa: F401  (fixture)
    org_with_roles,
    _reset_rate_limiter,  # noqa: F401  (autouse fixture)
)
from tests.test_background_jobs import GOOD_CSV, _job_row, _setup_org_owner


class FakePool:
    """Stand-in for an arq Redis pool: records enqueues, never
    touches a real Redis."""

    def __init__(self):
        self.calls: list[tuple] = []

    async def enqueue_job(self, job_name, *args, **kwargs):
        self.calls.append((job_name, args, kwargs))


class FailingPool(FakePool):
    """A pool whose Redis is down — every enqueue fails."""

    async def enqueue_job(self, job_name, *args, **kwargs):
        raise QueueUnavailable("Redis queue unavailable: refused")


async def _make_running_row(
    session,
    org_id,
    owner_id,
    *,
    job_name="import_students_job",
    payload=None,
    attempts=1,
    lease_expired=True,
    lease_none=False,
    updated_ago_seconds=None,
):
    """A job row stuck in ``running`` the way a worker crash leaves
    it: attempts already counted, lease expired (or absent, for
    pre-Step-5 rows)."""
    row = await create_job_row(
        session,
        job_name=job_name,
        organization_id=org_id,
        requested_by_user_id=owner_id,
        payload=payload or {"filename": "students.csv"},
    )
    await session.commit()
    row.status = "running"
    row.attempts = attempts
    now = datetime.now(timezone.utc)
    if lease_none:
        row.lease_expires_at = None
    elif lease_expired:
        row.lease_expires_at = now - timedelta(seconds=60)
    else:
        row.lease_expires_at = now + timedelta(seconds=600)
    row.last_heartbeat_at = now - timedelta(seconds=300)
    if updated_ago_seconds is not None:
        row.updated_at = now - timedelta(seconds=updated_ago_seconds)
    await session.commit()
    return row


def test_worker_settings_poll_delay_and_timeouts():
    """poll_delay=10 (Upstash arithmetic — see app/jobs.py) and the
    per-job-type timeouts are what the worker actually runs with."""
    assert WorkerSettings.poll_delay == 10
    assert WorkerSettings.max_tries == MAX_TRIES
    assert WorkerSettings.job_timeout == 300
    assert JOB_TIMEOUTS == {
        "import_students_job": 300,
        "export_group_report_job": 300,
        "deliver_notification_job": 120,
        "surface_scheduled_message_job": 120,  # Phase 23B
    }
    by_name = {f.name: f for f in WorkerSettings.functions}
    assert set(by_name) == set(JOB_TIMEOUTS)
    for name, timeout in JOB_TIMEOUTS.items():
        assert by_name[name].timeout_s == timeout
    # WhatsApp delivery + reaper + Phase 23B scheduled-message sweep
    # + pre-session alerts (the last three every 5 minutes).
    assert len(WorkerSettings.cron_jobs) == 5  # +close_homework_months (gap wave)


async def test_run_job_sets_lease_and_heartbeat_renews_it(
    session, client, monkeypatch
):
    """While work runs, the heartbeat renews the lease (last
    heartbeat moves forward); once the job succeeds the lease is
    cleared."""
    org, _tokens, owner = await _setup_org_owner(session, client)
    org_id, owner_id = org.id, owner.id
    row = await create_job_row(
        session,
        job_name="export_group_report_job",
        organization_id=org_id,
        requested_by_user_id=owner_id,
        payload={},
    )
    await session.commit()
    monkeypatch.setattr(
        "app.jobs.JOB_HEARTBEAT_INTERVAL_SECONDS", 0.05
    )
    monkeypatch.setattr("app.jobs.JOB_LEASE_SECONDS", 120)
    started = datetime.now(timezone.utc)

    async def slow_work(work_session):
        await asyncio.sleep(0.4)
        return {"ok": True}

    result = await _run_job(row.id, org_id, slow_work)

    assert result == {"ok": True}
    after = await _job_row(session, row.id)
    assert after.status == "succeeded"
    # The lease is cleared on success, but the heartbeat ran during
    # the 0.4s of work (interval 0.05s) and moved last_heartbeat_at
    # well past the claim time.
    assert after.lease_expires_at is None
    assert after.last_heartbeat_at is not None
    assert after.last_heartbeat_at > started + timedelta(seconds=0.1)


async def test_reaper_requeues_stuck_running_job(session, client):
    """Simulated worker crash: the row is ``running`` with an
    expired lease → the reaper re-queues it with its original
    arguments and the row goes back to ``queued``."""
    org, _tokens, owner = await _setup_org_owner(session, client)
    org_id, owner_id = org.id, owner.id
    row = await _make_running_row(session, org_id, owner_id)
    directory = staging_dir(row.id)
    directory.mkdir(parents=True, exist_ok=True)
    (directory / "students.csv").write_bytes(GOOD_CSV)
    pool = FakePool()

    recovered = await reap_stuck_jobs(session, pool=pool)

    assert recovered == [
        {
            "job_id": str(row.id),
            "job_name": "import_students_job",
            "action": "requeued",
            "attempts": 1,
        }
    ]
    assert len(pool.calls) == 1
    name, args, kwargs = pool.calls[0]
    assert name == "import_students_job"
    # enqueue_job stringifies the job id for arq.
    assert args == (str(row.id),)
    assert kwargs == {
        "organization_id": str(org_id),
        "user_id": str(owner_id),
        "filename": "students.csv",
    }
    after = await _job_row(session, row.id)
    assert after.status == "queued"


async def test_reaper_skips_healthy_running_and_queued_jobs(
    session, client
):
    """A running job with a live lease is still alive — the reaper
    leaves it alone. So is a job that is merely waiting (queued)."""
    org, _tokens, owner = await _setup_org_owner(session, client)
    org_id, owner_id = org.id, owner.id
    healthy = await _make_running_row(
        session, org_id, owner_id, lease_expired=False
    )
    waiting = await create_job_row(
        session,
        job_name="import_students_job",
        organization_id=org_id,
        requested_by_user_id=owner_id,
        payload={"filename": "students.csv"},
    )
    await session.commit()
    pool = FakePool()

    recovered = await reap_stuck_jobs(session, pool=pool)

    assert recovered == []
    assert pool.calls == []
    # Plain ids NOW: _job_row() expires the whole session, and
    # touching an expired ORM attribute afterwards raises
    # MissingGreenlet.
    healthy_id, waiting_id = healthy.id, waiting.id
    assert (await _job_row(session, healthy_id)).status == "running"
    assert (await _job_row(session, waiting_id)).status == "queued"


async def test_reaper_dead_letters_after_max_tries(session, client):
    """A stuck job whose retries are spent is dead-lettered, not
    re-queued: ``failed`` with the reason kept, and the failure is
    logged with job id/type/attempt."""
    org, _tokens, owner = await _setup_org_owner(session, client)
    org_id, owner_id = org.id, owner.id
    row = await _make_running_row(
        session, org_id, owner_id, attempts=MAX_TRIES
    )
    row.error = "boom"
    await session.commit()
    pool = FakePool()
    # Capture the jobs logger directly: the app's logging setup
    # replaces the root handlers at import time, so pytest's
    # caplog does not reliably see these records.
    messages: list[str] = []

    class _ListHandler(logging.Handler):
        def emit(self, record):
            messages.append(record.getMessage())

    jobs_logger = logging.getLogger("bebrand.jobs")
    # pytest's logging plugin disables loggers created before the
    # test's HTTP logins run (jobs_logger.disabled becomes True) —
    # a harness artifact, not app behaviour. Re-enable it so this
    # test observes the records the reaper actually emits.
    jobs_logger.disabled = False
    handler = _ListHandler(level=logging.INFO)
    jobs_logger.addHandler(handler)
    try:
        recovered = await reap_stuck_jobs(session, pool=pool)
    finally:
        jobs_logger.removeHandler(handler)

    assert recovered == [
        {
            "job_id": str(row.id),
            "job_name": "import_students_job",
            "action": "dead_lettered",
            "attempts": MAX_TRIES,
        }
    ]
    assert pool.calls == []
    after = await _job_row(session, row.id)
    assert after.status == "failed"
    assert "max attempts" in after.error
    assert "boom" in after.error
    assert any("dead-lettered" in m for m in messages)


async def test_reaper_recovers_already_applied_import(session, client):
    """Crash AFTER the import committed but BEFORE the job was
    marked succeeded: the students already exist, so the reaper
    marks the job ``succeeded`` with the effect's result instead
    of importing the file a second time (still 2 students, not 4)."""
    org, _tokens, owner = await _setup_org_owner(session, client)
    org_id, owner_id = org.id, owner.id
    row = await _make_running_row(session, org_id, owner_id)
    directory = staging_dir(row.id)
    directory.mkdir(parents=True, exist_ok=True)
    (directory / "students.csv").write_bytes(GOOD_CSV)
    # The crashed attempt 1: the import committed, the job row was
    # never marked succeeded.
    await core_service.import_students(
        session,
        user=owner,
        organization_id=org_id,
        filename="students.csv",
        data=GOOD_CSV,
    )
    pool = FakePool()

    recovered = await reap_stuck_jobs(session, pool=pool)

    assert recovered[0]["action"] == "already_applied"
    assert pool.calls == []
    after = await _job_row(session, row.id)
    assert after.status == "succeeded"
    assert after.result["created"] == 2
    assert after.result["already_applied"] is True
    count = (
        await session.execute(
            select(Student).where(Student.organization_id == org_id)
        )
    ).scalars().all()
    assert len(count) == 2


async def test_import_job_retry_after_crash_does_not_double_apply(
    session, client
):
    """The same crash window, seen through the job function itself:
    attempt 1 committed the students and died; the retry (attempt
    2) detects the effect and returns it without creating anyone
    twice."""
    org, _tokens, owner = await _setup_org_owner(session, client)
    org_id, owner_id = org.id, owner.id
    row = await _make_running_row(session, org_id, owner_id)
    directory = staging_dir(row.id)
    directory.mkdir(parents=True, exist_ok=True)
    (directory / "students.csv").write_bytes(GOOD_CSV)
    await core_service.import_students(
        session,
        user=owner,
        organization_id=org_id,
        filename="students.csv",
        data=GOOD_CSV,
    )

    from app.jobs import import_students_job

    result = await import_students_job(
        {}, str(row.id), str(org_id), str(owner_id), "students.csv"
    )

    assert result is not None
    assert result["created"] == 2
    assert result["already_applied"] is True
    after = await _job_row(session, row.id)
    assert after.status == "succeeded"
    assert after.attempts == 2
    count = (
        await session.execute(
            select(Student).where(Student.organization_id == org_id)
        )
    ).scalars().all()
    assert len(count) == 2


async def test_import_job_second_run_returns_stored_result(session, client):
    """A job that already succeeded is never run again: a repeat
    call returns the stored result and the students stay at 2."""
    org, _tokens, owner = await _setup_org_owner(session, client)
    org_id, owner_id = org.id, owner.id
    row = await create_job_row(
        session,
        job_name="import_students_job",
        organization_id=org_id,
        requested_by_user_id=owner_id,
        payload={"filename": "students.csv"},
    )
    await session.commit()
    directory = staging_dir(row.id)
    directory.mkdir(parents=True, exist_ok=True)
    (directory / "students.csv").write_bytes(GOOD_CSV)

    from app.jobs import import_students_job

    args = (str(row.id), str(org_id), str(owner_id), "students.csv")
    first = await import_students_job({}, *args)
    second = await import_students_job({}, *args)

    assert first is not None and first["created"] == 2
    assert second == first
    after = await _job_row(session, row.id)
    assert after.status == "succeeded"
    assert after.attempts == 1  # the repeat run never counted
    count = (
        await session.execute(
            select(Student).where(Student.organization_id == org_id)
        )
    ).scalars().all()
    assert len(count) == 2


async def test_concurrent_runs_of_same_job_apply_once(session, client):
    """Two runs of the SAME import job at the same time (arq
    re-pickup racing the reaper's re-queue): the advisory lock
    serializes them, the second sees the stored result, and the
    students are created exactly once."""
    org, _tokens, owner = await _setup_org_owner(session, client)
    org_id, owner_id = org.id, owner.id
    row = await create_job_row(
        session,
        job_name="import_students_job",
        organization_id=org_id,
        requested_by_user_id=owner_id,
        payload={"filename": "students.csv"},
    )
    await session.commit()
    directory = staging_dir(row.id)
    directory.mkdir(parents=True, exist_ok=True)
    (directory / "students.csv").write_bytes(GOOD_CSV)

    from app.jobs import import_students_job

    args = (str(row.id), str(org_id), str(owner_id), "students.csv")
    first, second = await asyncio.gather(
        import_students_job({}, *args),
        import_students_job({}, *args),
    )

    assert first is not None and first["created"] == 2
    assert second == first
    count = (
        await session.execute(
            select(Student).where(Student.organization_id == org_id)
        )
    ).scalars().all()
    assert len(count) == 2


async def test_reaper_queue_unavailable_restores_running(session, client):
    """If Redis is down when the reaper tries to re-queue, the job
    is NOT lost and NOT failed: it goes back to ``running`` with a
    fresh lease, so the next reaper run retries the recovery."""
    org, _tokens, owner = await _setup_org_owner(session, client)
    org_id, owner_id = org.id, owner.id
    row = await _make_running_row(session, org_id, owner_id)
    directory = staging_dir(row.id)
    directory.mkdir(parents=True, exist_ok=True)
    (directory / "students.csv").write_bytes(GOOD_CSV)
    before = datetime.now(timezone.utc)

    recovered = await reap_stuck_jobs(session, pool=FailingPool())

    assert recovered[0]["action"] == "queue_unavailable"
    after = await _job_row(session, row.id)
    assert after.status == "running"
    assert after.lease_expires_at is not None
    assert after.lease_expires_at > before
    assert "recovery re-enqueue failed" in (after.error or "")


async def test_reaper_dead_letters_unknown_job_type(session, client):
    """A stuck row whose job type the reaper does not know cannot
    be re-queued safely — it is dead-lettered with the reason,
    never guessed at."""
    org, _tokens, owner = await _setup_org_owner(session, client)
    org_id, owner_id = org.id, owner.id
    row = await _make_running_row(
        session,
        org_id,
        owner_id,
        job_name="mystery_job",
        payload={},
    )
    pool = FakePool()

    recovered = await reap_stuck_jobs(session, pool=pool)

    assert recovered[0]["action"] == "dead_lettered"
    assert pool.calls == []
    after = await _job_row(session, row.id)
    assert after.status == "failed"
    assert "cannot re-queue" in after.error


async def test_reaper_recovers_legacy_row_without_lease(session, client):
    """Rows from before the Step 5 migration have no lease: a
    ``running`` row untouched for over 10 minutes is still
    recovered, by ``updated_at`` age."""
    org, _tokens, owner = await _setup_org_owner(session, client)
    org_id, owner_id = org.id, owner.id
    row = await _make_running_row(
        session,
        org_id,
        owner_id,
        lease_none=True,
        updated_ago_seconds=20 * 60,
    )
    directory = staging_dir(row.id)
    directory.mkdir(parents=True, exist_ok=True)
    (directory / "students.csv").write_bytes(GOOD_CSV)
    pool = FakePool()

    recovered = await reap_stuck_jobs(session, pool=pool)

    assert recovered[0]["action"] == "requeued"
    assert (await _job_row(session, row.id)).status == "queued"


async def test_reaper_recovers_already_sent_notification(session, client):
    """A WhatsApp delivery whose message was already sent is never
    sent twice: the reaper marks its job ``succeeded`` with
    ``already_sent`` instead of re-queueing it."""
    org, _tokens, owner = await _setup_org_owner(session, client)
    org_id, owner_id = org.id, owner.id
    notification = Notification(
        organization_id=org_id,
        user_id=owner_id,
        type="fee_due",
        title="fee",
        body="",
    )
    session.add(notification)
    await session.flush()
    delivery = NotificationDelivery(
        organization_id=org_id,
        notification_id=notification.id,
        channel="whatsapp",
        status="sent",
        provider_message_id="wamid.123",
        idempotency_key=f"whatsapp:{notification.id}",
        attempts=1,
    )
    session.add(delivery)
    await session.commit()
    row = await _make_running_row(
        session,
        org_id,
        owner_id,
        job_name="deliver_notification_job",
        payload={"notification_id": str(notification.id)},
    )
    pool = FakePool()

    recovered = await reap_stuck_jobs(session, pool=pool)

    assert recovered[0]["action"] == "already_applied"
    assert pool.calls == []
    after = await _job_row(session, row.id)
    assert after.status == "succeeded"
    assert after.result["status"] == "already_sent"
    assert after.result["provider_message_id"] == "wamid.123"


async def test_jobs_list_endpoint_shows_dead_letters(
    session, client, monkeypatch
):
    """GET /jobs?status=failed is the auditable dead-letter list;
    an unknown status is a 422."""
    org, tokens, owner = await _setup_org_owner(session, client)
    org_id, owner_id = org.id, owner.id
    failed = await create_job_row(
        session,
        job_name="import_students_job",
        organization_id=org_id,
        requested_by_user_id=owner_id,
        payload={"filename": "students.csv"},
    )
    await session.commit()
    failed.status = "failed"
    failed.error = "boom"
    failed.attempts = 3
    await session.commit()

    response = await client.get(
        f"/api/v1/jobs?organization_id={org_id}&status=failed",
        headers=auth_headers(tokens),
    )
    assert response.status_code == 200, response.text
    listed = response.json()
    assert len(listed) == 1
    assert listed[0]["id"] == str(failed.id)
    assert listed[0]["error"] == "boom"
    assert listed[0]["attempts"] == 3

    bad = await client.get(
        f"/api/v1/jobs?organization_id={org_id}&status=nope",
        headers=auth_headers(tokens),
    )
    assert bad.status_code == 422


async def test_real_worker_processes_job_via_fake_redis(
    session, client, monkeypatch
):
    """End-to-end without live Redis: a real arq ``Worker`` against
    fakeredis picks the enqueued import job up and the row ends
    ``succeeded`` with 2 students created. This is the closest
    this environment gets to the Phase D live-worker evidence
    (no Redis server is installed here). arq's startup Redis-info
    logging (``INFO Server`` in a pipeline) is stubbed out:
    fakeredis does not implement INFO in pipelines, and the info
    log is not what this test verifies."""
    from arq.connections import ArqRedis
    from arq.worker import Worker
    from fakeredis.aioredis import FakeRedis

    from app.jobs import enqueue_job, import_students_job  # noqa: F401

    async def _no_redis_info(*args, **kwargs):
        return None

    monkeypatch.setattr("arq.worker.log_redis_info", _no_redis_info)

    org, _tokens, owner = await _setup_org_owner(session, client)
    org_id, owner_id = org.id, owner.id
    row = await create_job_row(
        session,
        job_name="import_students_job",
        organization_id=org_id,
        requested_by_user_id=owner_id,
        payload={"filename": "students.csv"},
    )
    await session.commit()
    directory = staging_dir(row.id)
    directory.mkdir(parents=True, exist_ok=True)
    (directory / "students.csv").write_bytes(GOOD_CSV)
    fake = FakeRedis()
    pool = ArqRedis(connection_pool=fake.connection_pool)
    await enqueue_job(
        "import_students_job",
        row.id,
        pool=pool,
        organization_id=str(org_id),
        user_id=str(owner_id),
        filename="students.csv",
    )
    worker = Worker(
        functions=WorkerSettings.functions,
        cron_jobs=[],
        redis_pool=pool,
        burst=True,
        poll_delay=0.05,
        max_tries=MAX_TRIES,
        job_timeout=300,
    )
    try:
        completed = await worker.run_check()
    finally:
        await worker.close()
        await pool.aclose()

    assert completed == 1
    after = await _job_row(session, row.id)
    assert after.status == "succeeded"
    assert after.result["created"] == 2
    count = (
        await session.execute(
            select(Student).where(Student.organization_id == org_id)
        )
    ).scalars().all()
    assert len(count) == 2


async def test_reap_endpoint_recovers_org_stuck_job(
    session, client, monkeypatch
):
    """POST /jobs/reap (OWNER) recovers the org's stuck job; a
    TEACHER may not trigger it (403)."""
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]["ORGANIZATION_OWNER"]
    owner = ctx["users"]["ORGANIZATION_OWNER"]
    org_id, owner_id = org.id, owner.id
    row = await _make_running_row(session, org_id, owner_id)
    directory = staging_dir(row.id)
    directory.mkdir(parents=True, exist_ok=True)
    (directory / "students.csv").write_bytes(GOOD_CSV)
    calls = []

    async def fake_enqueue(job_name, job_id, pool=None, **kwargs):
        calls.append((job_name, job_id, kwargs))

    monkeypatch.setattr("app.jobs.enqueue_job", fake_enqueue)

    response = await client.post(
        f"/api/v1/jobs/reap?organization_id={org_id}",
        headers=auth_headers(tokens),
    )
    assert response.status_code == 200, response.text
    assert response.json()["recovered"][0]["action"] == "requeued"
    assert len(calls) == 1
    assert (await _job_row(session, row.id)).status == "queued"

    # A teacher of the same org cannot trigger a reap.
    teacher_tokens = ctx["tokens"]["TEACHER"]
    denied = await client.post(
        f"/api/v1/jobs/reap?organization_id={org_id}",
        headers=auth_headers(teacher_tokens),
    )
    assert denied.status_code == 403
