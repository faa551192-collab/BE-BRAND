"""Organization endpoints (Phase 5) — API_SPECIFICATION.md §2
(Organizations & users) and §3.

Base path /api/v1/organizations. Error envelope:
{"error": {"code", "message"}}. The organization always comes from the
caller's membership, never from the request (SEC-AUTHZ-03); a failed
authorization is a generic 403 whether the resource exists or not.
"""

import uuid

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict, field_validator
from sqlalchemy.ext.asyncio import AsyncSession

from app import organizations as org_service
from app.auth import get_current_user, require_super_admin
from app.db import get_session
from app.models import User

router = APIRouter(prefix="/organizations", tags=["organizations"])


# --- schemas ---------------------------------------------------------------

def _validate_email(value: str) -> str:
    value = value.strip()
    if "@" not in value or "." not in value.split("@", 1)[1]:
        raise ValueError("Must be a valid email address.")
    return value


class CreateOrganizationRequest(BaseModel):
    name: str
    slug: str
    phone: str | None = None
    address: str | None = None
    owner_email: str
    owner_password: str
    owner_full_name: str

    _owner_email = field_validator("owner_email", mode="after")(_validate_email)


class UpdateOrganizationRequest(BaseModel):
    name: str | None = None
    phone: str | None = None
    address: str | None = None
    settings: dict | None = None


class AddMemberRequest(BaseModel):
    email: str
    role: str
    password: str | None = None
    full_name: str | None = None

    _email = field_validator("email", mode="after")(_validate_email)


class ChangeRoleRequest(BaseModel):
    role: str


class OrganizationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    slug: str
    phone: str | None
    address: str | None
    subscription_status: str
    settings: dict


class MemberOut(BaseModel):
    user_id: uuid.UUID
    email: str
    full_name: str
    role: str
    # Present on list responses; create/update responses omit it.
    joined_at: str | None = None


class MembersPage(BaseModel):
    items: list[MemberOut]
    total: int
    page: int
    per_page: int


# --- endpoints -------------------------------------------------------------

@router.post("", response_model=OrganizationOut, status_code=201)
async def create_organization(
    payload: CreateOrganizationRequest,
    super_admin: User = Depends(require_super_admin),
    session: AsyncSession = Depends(get_session),
):
    org = await org_service.create_organization(
        session,
        super_admin=super_admin,
        name=payload.name,
        slug=payload.slug,
        phone=payload.phone,
        address=payload.address,
        owner_email=payload.owner_email,
        owner_password=payload.owner_password,
        owner_full_name=payload.owner_full_name,
    )
    return org


@router.get("/{organization_id}", response_model=OrganizationOut)
async def get_organization(
    organization_id: uuid.UUID,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await org_service.get_organization(
        session, user=user, organization_id=organization_id
    )


@router.patch("/{organization_id}", response_model=OrganizationOut)
async def update_organization(
    organization_id: uuid.UUID,
    payload: UpdateOrganizationRequest,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await org_service.update_organization(
        session,
        user=user,
        organization_id=organization_id,
        name=payload.name,
        phone=payload.phone,
        address=payload.address,
        settings=payload.settings,
    )


@router.get("/{organization_id}/members", response_model=MembersPage)
async def list_members(
    organization_id: uuid.UUID,
    page: int = Query(1, ge=1),
    per_page: int = Query(20, ge=1, le=100),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    items, total = await org_service.list_members(
        session, user=user, organization_id=organization_id,
        page=page, per_page=per_page,
    )
    return MembersPage(
        items=[
            MemberOut(
                user_id=item["user_id"],
                email=item["email"],
                full_name=item["full_name"],
                role=item["role"],
                joined_at=item["joined_at"].isoformat(),
            )
            for item in items
        ],
        total=total,
        page=page,
        per_page=per_page,
    )


@router.post(
    "/{organization_id}/members", response_model=MemberOut, status_code=201
)
async def add_member(
    organization_id: uuid.UUID,
    payload: AddMemberRequest,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    member = await org_service.add_member(
        session,
        user=user,
        organization_id=organization_id,
        email=payload.email,
        role=payload.role,
        password=payload.password,
        full_name=payload.full_name,
    )
    return MemberOut(
        user_id=member["user_id"],
        email=member["email"],
        full_name=member["full_name"],
        role=member["role"],
    )


@router.patch("/{organization_id}/members/{user_id}", response_model=MemberOut)
async def change_member_role(
    organization_id: uuid.UUID,
    user_id: uuid.UUID,
    payload: ChangeRoleRequest,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    member = await org_service.change_member_role(
        session,
        user=user,
        organization_id=organization_id,
        target_user_id=user_id,
        new_role=payload.role,
    )
    return MemberOut(
        user_id=member["user_id"],
        email=member["email"],
        full_name=member["full_name"],
        role=member["role"],
    )


@router.delete("/{organization_id}/members/{user_id}")
async def remove_member(
    organization_id: uuid.UUID,
    user_id: uuid.UUID,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    await org_service.remove_member(
        session,
        user=user,
        organization_id=organization_id,
        target_user_id=user_id,
    )
    return {"status": "ok"}
