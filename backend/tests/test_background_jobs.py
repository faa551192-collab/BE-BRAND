"""Phase D background-job tests — the queue, the workers, the
dead-letter log, and the async endpoints.

- Background job (مهمة خلفية): work that runs outside the HTTP
  request, pulled off a Redis queue by a worker.
- Dead letter (رسالة ميتة): a job that failed all 3 attempts — its
  row is marked ``failed`` with the error kept, never silently lost.
- The job functions are tested by direct calls (no worker needed);
  enqueueing is tested against the real local Redis and skipped
  clearly when Redis is unavailable (same pattern as the backup test).
"""

import uuid

import pytest
from arq import Retry
from sqlalchemy import select

from app.jobs import (
    QueueUnavailable,
    create_job_row,
    enqueue_job,
    export_group_report_job,
    import_students_job,
    staging_dir,
)
from app.models import BackgroundJob, Student
from tests.helpers import (
    auth_headers,
    client,  # noqa: F401  (fixture)
    login,
    make_group_via_api,
    make_member,
    make_org,
    make_user,
    org_with_roles,
    unique_email,
    _reset_rate_limiter,  # noqa: F401  (autouse fixture)
)

GOOD_CSV = (
    "full_name,grade_level,phone,parent_phone,notes\n"
    "Ahmed Ali,prep1,01011111111,01022222222,\n"
    "Sara Mohamed,prep2,01033333333,01044444444,\n"
).encode()

BAD_CSV = (
    "full_name,grade_level,phone,parent_phone,notes\n"
    "Bad Student,prep9,01011111111,01022222222,\n"
).encode()


async def _setup_org_owner(session, client):
    ctx = await org_with_roles(session, client)
    return ctx["org"], ctx["tokens"]["ORGANIZATION_OWNER"], ctx["users"][
        "ORGANIZATION_OWNER"
    ]


async def _job_row(session, job_id):
    # The job function runs in its OWN session (like the real worker),
    # so this session's identity map may hold a stale copy — expire
    # everything first so the re-query reads the committed state.
    # (expire_all is synchronous — do NOT await it.)
    session.expire_all()
    return (
        await session.execute(
            select(BackgroundJob).where(BackgroundJob.id == job_id)
        )
    ).scalars().first()


async def test_import_job_runs_directly_and_creates_students(
    session, client
):
    """The worker function, called directly: 2 students created, the
    job row ends ``succeeded`` with the counts in ``result``."""
    org, _tokens, owner = await _setup_org_owner(session, client)
    # Plain ids NOW: _job_row() expires the session, and touching an
    # expired ORM attribute afterwards raises MissingGreenlet.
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

    result = await import_students_job(
        {}, str(row.id), str(org_id), str(owner_id), "students.csv"
    )

    assert result is not None
    assert result["created"] == 2
    after = await _job_row(session, row.id)
    assert after.status == "succeeded"
    assert after.result["created"] == 2
    assert after.attempts == 1
    count = (
        await session.execute(
            select(Student).where(Student.organization_id == org_id)
        )
    ).scalars().all()
    assert len(count) == 2
    # The staged file is deleted after a successful run.
    assert not (directory / "students.csv").exists()


async def test_import_job_dead_letters_after_max_tries(session, client):
    """A bad file: the first two runs raise Retry, the third marks the
    row ``failed`` (dead-letter) with the error kept — and nothing is
    created."""
    org, _tokens, owner = await _setup_org_owner(session, client)
    org_id, owner_id = org.id, owner.id
    row = await create_job_row(
        session,
        job_name="import_students_job",
        organization_id=org_id,
        requested_by_user_id=owner_id,
        payload={"filename": "bad.csv"},
    )
    await session.commit()
    directory = staging_dir(row.id)
    directory.mkdir(parents=True, exist_ok=True)
    (directory / "bad.csv").write_bytes(BAD_CSV)

    args = (str(row.id), str(org_id), str(owner_id), "bad.csv")
    with pytest.raises(Retry):
        await import_students_job({}, *args)
    with pytest.raises(Retry):
        await import_students_job({}, *args)
    result = await import_students_job({}, *args)
    assert result is None

    after = await _job_row(session, row.id)
    assert after.status == "failed"
    assert after.attempts == 3
    assert after.error is not None
    assert "validation" in after.error
    count = (
        await session.execute(
            select(Student).where(Student.organization_id == org_id)
        )
    ).scalars().all()
    assert len(count) == 0
    # The staged file is kept on failure, for diagnosis.
    assert (directory / "bad.csv").exists()


async def test_export_report_job_runs_directly(session, client):
    """The report job, called directly: the finished report (JSON)
    lands in the job row's ``result``."""
    org, tokens, owner = await _setup_org_owner(session, client)
    group = await make_group_via_api(
        client, {"ORGANIZATION_OWNER": tokens}, org.id
    )
    row = await create_job_row(
        session,
        job_name="export_group_report_job",
        organization_id=org.id,
        requested_by_user_id=owner.id,
        payload={"group_id": group["id"]},
    )
    await session.commit()

    result = await export_group_report_job(
        {}, str(row.id), str(org.id), str(owner.id), group["id"]
    )

    assert result is not None
    assert result["group"]["id"] == group["id"]
    assert "roster" in result
    after = await _job_row(session, row.id)
    assert after.status == "succeeded"
    assert after.result["group"]["id"] == group["id"]


async def test_import_async_endpoint_202_and_status_flow(
    session, client, monkeypatch
):
    """POST /students/import-async → 202 + job_id; GET /jobs/{id}
    shows ``queued``; after the worker function runs it shows
    ``succeeded`` with the counts. (The queue is stubbed here; the
    real Redis enqueue is tested below.)"""
    org, tokens, owner = await _setup_org_owner(session, client)
    calls = []

    async def fake_enqueue(job_name, job_id, pool=None, **kwargs):
        calls.append((job_name, job_id, kwargs))

    monkeypatch.setattr(
        "app.routers.students.enqueue_job", fake_enqueue
    )
    response = await client.post(
        f"/api/v1/students/import-async?organization_id={org.id}",
        files={"file": ("students.csv", GOOD_CSV, "text/csv")},
        headers=auth_headers(tokens),
    )
    assert response.status_code == 202, response.text
    job_id = response.json()["job_id"]
    assert response.json()["status"] == "queued"
    assert len(calls) == 1
    assert calls[0][0] == "import_students_job"

    status = await client.get(
        f"/api/v1/jobs/{job_id}?organization_id={org.id}",
        headers=auth_headers(tokens),
    )
    assert status.status_code == 200, status.text
    assert status.json()["status"] == "queued"

    # Simulate the worker picking the job up. (The owner id comes
    # from the setup — reading it off the row would fail: _job_row
    # expires the session, and a sync attribute access on an expired
    # async object raises MissingGreenlet.)
    await import_students_job(
        {}, job_id, str(org.id), str(owner.id), "students.csv"
    )
    status = await client.get(
        f"/api/v1/jobs/{job_id}?organization_id={org.id}",
        headers=auth_headers(tokens),
    )
    assert status.json()["status"] == "succeeded"
    assert status.json()["result"]["created"] == 2


async def test_import_async_endpoint_503_when_queue_down(
    session, client, monkeypatch
):
    """When Redis is unreachable the endpoint fails with 503 and no
    orphan job row is left behind."""
    org, tokens, _owner = await _setup_org_owner(session, client)

    async def failing_enqueue(job_name, job_id, pool=None, **kwargs):
        raise QueueUnavailable("Redis queue unavailable: refused")

    monkeypatch.setattr(
        "app.routers.students.enqueue_job", failing_enqueue
    )
    response = await client.post(
        f"/api/v1/students/import-async?organization_id={org.id}",
        files={"file": ("students.csv", GOOD_CSV, "text/csv")},
        headers=auth_headers(tokens),
    )
    assert response.status_code == 503, response.text
    assert response.json()["error"]["code"] == "queue_unavailable"
    # No orphan job row for THIS org (other tests' rows live in the
    # same shared test DB, so the check must be org-scoped).
    # (expire_all is synchronous — do NOT await it; and the plain id
    # is captured before expiring, or touching org.id would raise
    # MissingGreenlet.)
    org_id = org.id
    session.expire_all()
    rows = (
        await session.execute(
            select(BackgroundJob).where(
                BackgroundJob.organization_id == org_id
            )
        )
    ).scalars().all()
    assert rows == []


async def test_report_export_endpoint_202(session, client, monkeypatch):
    """POST /reports/groups/{id}/export → 202 + job_id."""
    org, tokens, _owner = await _setup_org_owner(session, client)
    group = await make_group_via_api(
        client, {"ORGANIZATION_OWNER": tokens}, org.id
    )

    async def fake_enqueue(job_name, job_id, pool=None, **kwargs):
        return None

    monkeypatch.setattr(
        "app.routers.reports.enqueue_job", fake_enqueue
    )
    response = await client.post(
        f"/api/v1/reports/groups/{group['id']}/export"
        f"?organization_id={org.id}",
        headers=auth_headers(tokens),
    )
    assert response.status_code == 202, response.text
    job_id = response.json()["job_id"]
    status = await client.get(
        f"/api/v1/jobs/{job_id}?organization_id={org.id}",
        headers=auth_headers(tokens),
    )
    assert status.status_code == 200
    assert status.json()["status"] == "queued"
    assert status.json()["job_name"] == "export_group_report_job"


async def test_enqueue_job_real_redis(session, client):
    """Enqueueing against the real local Redis works; skipped clearly
    when Redis is not running (e.g. in CI, which has no Redis)."""
    from redis.asyncio import Redis as AsyncRedis
    from redis.exceptions import RedisError

    from app.config import settings

    try:
        probe = AsyncRedis.from_url(settings.redis_url)
        await probe.ping()
    except (RedisError, OSError):
        pytest.skip("Redis not running (local dev only)")
    row = await create_job_row(
        session,
        job_name="import_students_job",
        organization_id=None,
        requested_by_user_id=None,
        payload={"filename": "x.csv"},
    )
    await session.commit()
    try:
        await enqueue_job("import_students_job", row.id)
    except QueueUnavailable:
        pytest.skip("Redis not reachable for enqueue")
    # The job is really on the queue — arq keeps it in a sorted set
    # ("arq:queue", scored by enqueue time).
    try:
        queued = await probe.zcard("arq:queue")
        assert queued >= 1
    finally:
        await probe.delete("arq:queue")
    await probe.aclose()
