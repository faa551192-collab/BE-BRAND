"""Job endpoints (Phase D) — API for background jobs.

- GET /jobs/{job_id}: the status + result of one background job.
  The caller must belong to the job's organization (?organization_id=)
  and be OWNER/ADMIN or the job's own requester (a result can carry
  a full group report — membership alone never suffices).
- GET /jobs: list the org's jobs, optionally filtered by status —
  the auditable dead-letter list is ``?status=failed`` (Phase 17
  Step 5: a failed job is never silently dropped; this list is
  where an operator finds it, with its error, to retry manually).
- POST /jobs/reap: manually trigger the stuck-job reaper for this
  org (OWNER/ADMIN) — the recovery path when the worker process
  itself is dead and its 5-minute cron is not running.
"""

import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.db import get_session
from app.errors import ApiError
from app.jobs import reap_stuck_jobs
from app.finance_privacy import redact_money
from app.models import BackgroundJob, User
from app.tenancy import load_org_row, require_org_member, require_org_role

router = APIRouter(prefix="/jobs", tags=["jobs"])


class JobOut(BaseModel):
    id: uuid.UUID
    job_name: str
    status: str
    organization_id: uuid.UUID | None
    result: dict | None
    error: str | None
    attempts: int
    # Phase 17 Step 5 — the worker's lease on a running job (None
    # when the job is not running) and its last heartbeat.
    lease_expires_at: datetime | None = None
    last_heartbeat_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class ReapOut(BaseModel):
    recovered: list[dict]


@router.get("", response_model=list[JobOut])
async def list_jobs(
    organization_id: uuid.UUID = Query(...),
    status: str | None = Query(
        default=None,
        description="Filter by status: queued, running, succeeded, failed.",
    ),
    page: int = Query(default=1, ge=1, le=10000),
    limit: int = Query(default=20, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """List this org's jobs, newest first — ``?status=failed`` is
    the dead-letter list (Phase 17 Step 5).

    Security gate (IDOR): a job's ``result`` can carry a full group
    report (roster + finance) or import outcome, so membership alone
    is not enough — OWNER/ADMIN see every job, anyone else only jobs
    they requested themselves."""
    membership = await require_org_member(session, user.id, organization_id)
    stmt = (
        select(BackgroundJob)
        .where(BackgroundJob.organization_id == organization_id)
        .order_by(BackgroundJob.updated_at.desc())
        .offset((page - 1) * limit)
        .limit(limit)
    )
    if membership.role not in ("ORGANIZATION_OWNER", "ADMIN"):
        stmt = stmt.where(BackgroundJob.requested_by_user_id == user.id)
    if status is not None:
        if status not in ("queued", "running", "succeeded", "failed"):
            raise ApiError(
                422, "validation_error", f"Unknown job status: {status}"
            )
        stmt = stmt.where(BackgroundJob.status == status)
    rows = (await session.execute(stmt)).scalars().all()
    return [
        JobOut(**_job_fields(row, role=membership.role)) for row in rows
    ]


@router.post("/reap", response_model=ReapOut)
async def reap_jobs(
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Manually recover this org's stuck jobs (OWNER/ADMIN only).
    Same recovery as the worker's 5-minute reaper cron, but runnable
    from the API — the path that works when the worker process
    itself is dead. Returns one entry per recovered job
    (``requeued`` / ``already_applied`` / ``dead_lettered`` /
    ``queue_unavailable``); an empty list means nothing was stuck.
    """
    await require_org_role(
        session,
        user=user,
        organization_id=organization_id,
        roles=("ORGANIZATION_OWNER", "ADMIN"),
    )
    recovered = await reap_stuck_jobs(session)
    return ReapOut(recovered=recovered)


def _job_fields(job: BackgroundJob, *, role: str) -> dict:
    # Dec 12 payment privacy: a job result can carry an owner-
    # generated group report with finance totals. Supervision
    # (ADMIN/TEACHER/ASSISTANT) reads status/counts only, and the
    # raw worker error (paths, provider/Redis details) is never
    # returned to non-owners.
    is_owner = role == "ORGANIZATION_OWNER"
    return {
        "id": job.id,
        "job_name": job.job_name,
        "status": job.status,
        "organization_id": job.organization_id,
        "result": job.result if is_owner else redact_money(job.result),
        "error": (
            job.error
            if is_owner or not job.error
            else "The job failed. Ask the organization owner for details."
        ),
        "attempts": job.attempts,
        "lease_expires_at": job.lease_expires_at,
        "last_heartbeat_at": job.last_heartbeat_at,
        "created_at": job.created_at,
        "updated_at": job.updated_at,
    }


@router.get("/{job_id}", response_model=JobOut)
async def get_job(
    job_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    membership = await require_org_member(session, user.id, organization_id)
    job = await load_org_row(
        session, BackgroundJob, job_id, organization_id
    )
    # Security gate (IDOR): same rule as the list — OWNER/ADMIN or
    # the job's own requester; everyone else gets a generic 403.
    if (
        membership.role not in ("ORGANIZATION_OWNER", "ADMIN")
        and job.requested_by_user_id != user.id
    ):
        raise ApiError(
            403, "forbidden", "You do not have permission for this resource."
        )
    return JobOut(**_job_fields(job, role=membership.role))
