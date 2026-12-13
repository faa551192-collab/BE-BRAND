"""Self-service endpoints (Phase 12) — /api/v1/me.

A student or parent signs in with their own account and asks "who am
I?" without knowing any student id in advance:
- GET /me/student — the caller's own linked student record (STUDENT
  role only; 404 when the account has no student link).
- GET /me/children — the caller's linked children (PARENT role only;
  an empty list, not a 403, when nothing is linked yet).

The organization is selected with the same required
`?organization_id=` selector as every other endpoint.
"""

import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app import core as core_service
from app.auth import get_current_user
from app.db import get_session
from app.models import User
from app.routers.students import StudentOut

router = APIRouter(prefix="/me", tags=["me"])


@router.get("/student", response_model=StudentOut)
async def my_student(
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await core_service.my_student(
        session, user=user, organization_id=organization_id
    )


@router.get("/children", response_model=list[StudentOut])
async def my_children(
    organization_id: uuid.UUID = Query(...),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    rows = await core_service.my_children(
        session, user=user, organization_id=organization_id
    )
    start = (page - 1) * per_page
    return rows[start:start + per_page]
