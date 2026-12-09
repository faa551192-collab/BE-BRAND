"""Job endpoints (Phase D) — API for background jobs.

- GET /jobs/{job_id}: the status + result of one background job.
  The caller must belong to the job's organization (?organization_id=).
"""

import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.db import get_session
from app.models import BackgroundJob, User
from app.tenancy import load_org_row, require_org_member

router = APIRouter(prefix="/jobs", tags=["jobs"])


class JobOut(BaseModel):
    id: uuid.UUID
    job_name: str
    status: str
    organization_id: uuid.UUID | None
    result: dict | None
    error: str | None
    attempts: int
    created_at: datetime
    updated_at: datetime


@router.get("/{job_id}", response_model=JobOut)
async def get_job(
    job_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    await require_org_member(session, user.id, organization_id)
    job = await load_org_row(
        session, BackgroundJob, job_id, organization_id
    )
    return JobOut(
        id=job.id,
        job_name=job.job_name,
        status=job.status,
        organization_id=job.organization_id,
        result=job.result,
        error=job.error,
        attempts=job.attempts,
        created_at=job.created_at,
        updated_at=job.updated_at,
    )
