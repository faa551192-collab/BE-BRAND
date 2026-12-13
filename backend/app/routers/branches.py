"""Branch endpoints (Phase 17 Step 2).

Base path /api/v1/organizations/{organization_id}/branches. The
organization comes from the path; membership is verified on every
call (SEC-AUTHZ-03) and a non-member gets a generic 403. A branch
from another organization is a 403, a missing one a 404.

- Create / update / deactivate: ORGANIZATION_OWNER / ADMIN (or an
  active SUPER_ADMIN support grant).
- List / get: any member of the organization.
- DELETE deactivates (soft): the branch keeps its students and
  groups. The default branch cannot be deactivated (409).
"""

import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict
from sqlalchemy.ext.asyncio import AsyncSession

from app import branches as branch_service
from app.auth import get_current_user
from app.db import get_session
from app.models import User

router = APIRouter(prefix="/organizations", tags=["branches"])


# --- schemas ---------------------------------------------------------------

class BranchCreateRequest(BaseModel):
    name: str
    address: str | None = None
    phone: str | None = None


class BranchUpdateRequest(BaseModel):
    name: str | None = None
    address: str | None = None
    phone: str | None = None
    is_default: bool | None = None
    is_active: bool | None = None


class BranchOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    organization_id: uuid.UUID
    name: str
    address: str | None
    phone: str | None
    is_active: bool
    is_default: bool
    created_at: datetime
    updated_at: datetime


class BranchesPage(BaseModel):
    items: list[BranchOut]
    total: int
    page: int
    per_page: int


# --- endpoints -------------------------------------------------------------

@router.post(
    "/{organization_id}/branches", response_model=BranchOut, status_code=201
)
async def create_branch(
    organization_id: uuid.UUID,
    payload: BranchCreateRequest,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    branch = await branch_service.create_branch(
        session,
        user=user,
        organization_id=organization_id,
        name=payload.name,
        address=payload.address,
        phone=payload.phone,
    )
    return BranchOut(**branch)


@router.get("/{organization_id}/branches", response_model=BranchesPage)
async def list_branches(
    organization_id: uuid.UUID,
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    items, total = await branch_service.list_branches(
        session,
        user=user,
        organization_id=organization_id,
        page=page,
        per_page=per_page,
    )
    return BranchesPage(
        items=[BranchOut(**item) for item in items],
        total=total,
        page=page,
        per_page=per_page,
    )


@router.get("/{organization_id}/branches/{branch_id}", response_model=BranchOut)
async def get_branch(
    organization_id: uuid.UUID,
    branch_id: uuid.UUID,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    branch = await branch_service.get_branch(
        session,
        user=user,
        organization_id=organization_id,
        branch_id=branch_id,
    )
    return BranchOut(**branch)


@router.patch(
    "/{organization_id}/branches/{branch_id}", response_model=BranchOut
)
async def update_branch(
    organization_id: uuid.UUID,
    branch_id: uuid.UUID,
    payload: BranchUpdateRequest,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    branch = await branch_service.update_branch(
        session,
        user=user,
        organization_id=organization_id,
        branch_id=branch_id,
        name=payload.name,
        address=payload.address,
        phone=payload.phone,
        is_default=payload.is_default,
        is_active=payload.is_active,
    )
    return BranchOut(**branch)


@router.delete("/{organization_id}/branches/{branch_id}")
async def deactivate_branch(
    organization_id: uuid.UUID,
    branch_id: uuid.UUID,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    await branch_service.deactivate_branch(
        session,
        user=user,
        organization_id=organization_id,
        branch_id=branch_id,
    )
    return {"status": "ok"}
