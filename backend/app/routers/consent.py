"""Guardian-consent endpoints (launch blocker) — app/consent.py.

- Parent account: GET/POST /me/consents, POST /me/consents/{id}/withdraw
- Staff (student file): GET/POST /students/{id}/consents,
  POST /students/{id}/consents/{consent_id}/withdraw (owner/admin)

The third capture point, public invite registration, lives on the
existing POST /invites/{token}/redeem (consent fields required
there) so consent + enrollment commit in one transaction.
"""

import uuid

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app import consent as consent_service
from app.auth import get_current_user
from app.db import get_session
from app.models import User

me_router = APIRouter(prefix="/me", tags=["consent"])
students_router = APIRouter(prefix="/students", tags=["consent"])


class ParentGrantRequest(BaseModel):
    student_id: uuid.UUID
    guardian_phone: str | None = None
    relationship: str | None = None
    consent_version: str | None = None
    consent_accepted: bool = False
    whatsapp_opt_in: bool = False


class StaffRecordRequest(BaseModel):
    guardian_name: str | None = None
    guardian_phone: str | None = None
    relationship: str | None = None
    consent_version: str | None = None
    # The staff member attesting the guardian agreed to the
    # current text in person / on paper.
    attested: bool = False
    whatsapp_opt_in: bool = False


@me_router.get("/consents")
async def my_consents(
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Consent status for each of the caller's linked children,
    plus the current consent text/version to agree to."""
    return await consent_service.parent_consents(
        session, user=user, organization_id=organization_id
    )


@me_router.post("/consents", status_code=201)
async def grant_my_consent(
    payload: ParentGrantRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await consent_service.grant_by_parent(
        session,
        user=user,
        organization_id=organization_id,
        student_id=payload.student_id,
        guardian_phone=payload.guardian_phone,
        relationship=payload.relationship,
        consent_version=payload.consent_version,
        consent_accepted=payload.consent_accepted,
        whatsapp_opt_in=payload.whatsapp_opt_in,
    )


@me_router.post("/consents/{consent_id}/withdraw")
async def withdraw_my_consent(
    consent_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await consent_service.withdraw_by_parent(
        session,
        user=user,
        organization_id=organization_id,
        consent_id=consent_id,
    )


@students_router.get("/{student_id}/consents")
async def student_consents(
    student_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Staff view: status + full grant/withdrawal history."""
    return await consent_service.staff_list(
        session,
        user=user,
        organization_id=organization_id,
        student_id=student_id,
    )


@students_router.post("/{student_id}/consents", status_code=201)
async def record_student_consent(
    student_id: uuid.UUID,
    payload: StaffRecordRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await consent_service.staff_record(
        session,
        user=user,
        organization_id=organization_id,
        student_id=student_id,
        guardian_name=payload.guardian_name,
        guardian_phone=payload.guardian_phone,
        relationship=payload.relationship,
        consent_version=payload.consent_version,
        attested=payload.attested,
        whatsapp_opt_in=payload.whatsapp_opt_in,
    )


@students_router.post("/{student_id}/consents/{consent_id}/withdraw")
async def withdraw_student_consent(
    student_id: uuid.UUID,
    consent_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await consent_service.staff_withdraw(
        session,
        user=user,
        organization_id=organization_id,
        student_id=student_id,
        consent_id=consent_id,
    )
