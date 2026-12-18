"""Teacher trial-application endpoints (owner decision Dec 13).

Public (no login):
  POST /trial-applications            submit an application
  POST /trial-applications/status     check status with the token

SUPER_ADMIN only (the owner's review queue):
  GET  /platform/trial-applications
  POST /platform/trial-applications/{id}/approve
  POST /platform/trial-applications/{id}/reject

The free trial month is never self-service: approval is the only
path that creates the organization + owner + trial.
"""

import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app import trial_applications as service
from app.auth import require_super_admin
from app.db import get_session
from app.models import TrialApplication, User
from app.security import client_ip

public_router = APIRouter(
    prefix="/trial-applications", tags=["trial-applications"]
)
admin_router = APIRouter(
    prefix="/platform/trial-applications",
    tags=["platform", "trial-applications"],
)


class SubmitApplicationRequest(BaseModel):
    full_name: str = Field(min_length=1, max_length=120)
    phone: str = Field(min_length=5, max_length=32)
    email: str | None = Field(default=None, max_length=254)
    password: str = Field(min_length=1, max_length=256)
    subject: str = Field(min_length=1, max_length=80)
    grades: list[str] = Field(min_length=1, max_length=12)
    area: str = Field(min_length=1, max_length=120)
    student_count: int = Field(default=0, ge=0, le=100000)
    identity_note: str = Field(min_length=1, max_length=1000)
    org_name: str | None = Field(default=None, max_length=120)
    # Honeypot: real applicants never fill this (hidden in the UI).
    website: str | None = Field(default=None, max_length=200)


class SubmitApplicationOut(BaseModel):
    id: uuid.UUID
    status: str
    # Shown once: the applicant's status-check token. Only its hash
    # is stored server-side.
    status_token: str


class StatusCheckRequest(BaseModel):
    id: uuid.UUID
    status_token: str = Field(min_length=1, max_length=256)


class StatusOut(BaseModel):
    id: uuid.UUID
    status: str
    submitted_at: datetime
    reviewed_at: datetime | None
    rejection_reason: str | None
    login_email: str | None
    login_phone: str | None = None
    organization_name: str | None
    organization_slug: str | None


class ApplicationOut(BaseModel):
    """Queue row for the owner. Never carries password_hash or the
    status-token hash."""

    id: uuid.UUID
    full_name: str
    phone: str
    email: str | None = None
    subject: str
    grades: list
    area: str
    student_count: int
    identity_note: str
    org_name: str | None
    status: str
    rejection_reason: str | None
    reviewed_at: datetime | None
    organization_id: uuid.UUID | None
    created_at: datetime


class ApplicationsPage(BaseModel):
    items: list[ApplicationOut]
    total: int
    page: int
    per_page: int
    pending_count: int


class ApproveRequest(BaseModel):
    org_name: str | None = Field(default=None, max_length=160)
    slug: str | None = Field(default=None, max_length=100)


class RejectRequest(BaseModel):
    reason: str = Field(min_length=1, max_length=500)


def _out(row: TrialApplication) -> ApplicationOut:
    return ApplicationOut(
        id=row.id,
        full_name=row.full_name,
        phone=row.phone,
        email=row.email,
        subject=row.subject,
        grades=row.grades or [],
        area=row.area,
        student_count=row.student_count,
        identity_note=row.identity_note,
        org_name=row.org_name,
        status=row.status,
        rejection_reason=row.rejection_reason,
        reviewed_at=row.reviewed_at,
        organization_id=row.organization_id,
        created_at=row.created_at,
    )


@public_router.post("", response_model=SubmitApplicationOut, status_code=201)
async def submit_application(
    payload: SubmitApplicationRequest,
    request: Request,
    session: AsyncSession = Depends(get_session),
):
    row, raw_token = await service.submit_application(
        session,
        full_name=payload.full_name,
        phone=payload.phone,
        email=payload.email,
        password=payload.password,
        subject=payload.subject,
        grades=payload.grades,
        area=payload.area,
        student_count=payload.student_count,
        identity_note=payload.identity_note,
        org_name=payload.org_name,
        honeypot=payload.website,
        submitter_ip=client_ip(request),
    )
    return SubmitApplicationOut(
        id=row.id, status=row.status, status_token=raw_token
    )


@public_router.post("/status", response_model=StatusOut)
async def check_status(
    payload: StatusCheckRequest,
    session: AsyncSession = Depends(get_session),
):
    return await service.check_status(
        session, application_id=payload.id, token=payload.status_token
    )


@admin_router.get("", response_model=ApplicationsPage)
async def list_applications(
    status: str | None = Query(default="pending"),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    super_admin: User = Depends(require_super_admin),
    session: AsyncSession = Depends(get_session),
):
    rows, total = await service.list_applications(
        session, status=status, page=page, per_page=per_page
    )
    _, pending_count = await service.list_applications(
        session, status="pending", page=1, per_page=1
    )
    return ApplicationsPage(
        items=[_out(r) for r in rows],
        total=total,
        page=page,
        per_page=per_page,
        pending_count=pending_count,
    )


@admin_router.post("/{application_id}/approve", response_model=ApplicationOut)
async def approve_application(
    application_id: uuid.UUID,
    payload: ApproveRequest,
    super_admin: User = Depends(require_super_admin),
    session: AsyncSession = Depends(get_session),
):
    row = await service.approve_application(
        session,
        super_admin=super_admin,
        application_id=application_id,
        org_name=payload.org_name,
        slug=payload.slug,
    )
    return _out(row)


@admin_router.post("/{application_id}/reject", response_model=ApplicationOut)
async def reject_application(
    application_id: uuid.UUID,
    payload: RejectRequest,
    super_admin: User = Depends(require_super_admin),
    session: AsyncSession = Depends(get_session),
):
    row = await service.reject_application(
        session,
        super_admin=super_admin,
        application_id=application_id,
        reason=payload.reason,
    )
    return _out(row)
