"""Organization endpoints (Phase 5) — API_SPECIFICATION.md §2
(Organizations & users) and §3.

Base path /api/v1/organizations. Error envelope:
{"error": {"code", "message"}}. The organization always comes from the
caller's membership, never from the request (SEC-AUTHZ-03); a failed
authorization is a generic 403 whether the resource exists or not.
"""

import uuid

from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel, ConfigDict, StrictInt, field_validator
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
    owner_phone: str | None = None
    owner_email: str | None = None
    owner_password: str
    owner_full_name: str

    @field_validator("owner_email", mode="after")
    @classmethod
    def _check_owner_email(cls, v: str | None) -> str | None:
        return _validate_email(v) if v else None


class UpdateOrganizationRequest(BaseModel):
    name: str | None = None
    phone: str | None = None
    address: str | None = None
    settings: dict | None = None


class OrgGradePrice(BaseModel):
    # The org's own override for this grade, in integer piasters;
    # None means "use the platform default grade-plan price".
    override_piasters: int | None
    effective_piasters: int
    # "org_override" or "platform_default".
    source: str


class OrgPricingOut(BaseModel):
    organization_id: uuid.UUID
    prices: dict[str, OrgGradePrice]


class UpdateOrgPricingRequest(BaseModel):
    # Phase 17 Step 1b: per-grade override prices in integer
    # piasters. Only the grades present in the request change;
    # an explicit null CLEARS that grade's override back to the
    # platform default. The router passes model_fields_set so the
    # service can tell "omitted" from "explicitly cleared".
    price_prep1_piasters: StrictInt | None = None
    price_prep2_piasters: StrictInt | None = None
    price_prep3_piasters: StrictInt | None = None


class AddMemberRequest(BaseModel):
    # Phone-first; email optional legacy.
    phone: str | None = None
    email: str | None = None
    role: str
    password: str | None = None
    full_name: str | None = None
    assistant_job: str | None = None

    @field_validator("email", mode="after")
    @classmethod
    def _check_email(cls, v: str | None) -> str | None:
        return _validate_email(v) if v else None


class ChangeRoleRequest(BaseModel):
    role: str


class ChangeJobRequest(BaseModel):
    # Phase 18: an assistant's ONE job.
    assistant_job: str


class OrganizationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    slug: str
    phone: str | None
    address: str | None
    subscription_status: str
    settings: dict
    # Phase 22B (white label): the org's own identity. logo_url is
    # the hosted link (durable); logo_upload_path is the optional
    # upload key (bytes in Postgres, survives redeploys).
    logo_url: str | None = None
    logo_upload_path: str | None = None
    primary_color: str | None = None
    accent_color: str | None = None
    welcome_line: str | None = None
    signature_url: str | None = None
    signature_upload_path: str | None = None
    signature_name: str | None = None
    login_theme: str = "branded"
    theme_preset: str | None = None
    landing_public: bool = True
    is_brand_org: bool = False
    public_links: dict = {}
    custom_domain: str | None = None


class MemberOut(BaseModel):
    user_id: uuid.UUID
    email: str | None = None
    phone: str | None = None
    full_name: str
    role: str
    # Phase 18: the assistant's ONE job (None otherwise).
    assistant_job: str | None = None
    is_active: bool = True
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
        owner_phone=payload.owner_phone,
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


# --- per-grade prices (Phase 17 Step 1b) ------------------------------------
# ORG_OWNER / ADMIN only (enforced in the service: teachers,
# assistants, students, parents and cross-org callers get a generic
# 403). Prices are the org's own business decision — 130/150 EGP
# are the platform defaults, not fixed global prices.

@router.get("/{organization_id}/pricing", response_model=OrgPricingOut)
async def get_org_pricing(
    organization_id: uuid.UUID,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await org_service.get_org_pricing(
        session, user=user, organization_id=organization_id
    )


@router.patch("/{organization_id}/pricing", response_model=OrgPricingOut)
async def update_org_pricing(
    organization_id: uuid.UUID,
    payload: UpdateOrgPricingRequest,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    # Only the grades the caller actually sent change; an explicit
    # null clears that grade's override. model_fields_set is how
    # "omitted" is told apart from "explicitly null".
    prices = {
        grade: getattr(payload, f"price_{grade}_piasters")
        for grade in ("prep1", "prep2", "prep3")
        if f"price_{grade}_piasters" in payload.model_fields_set
    }
    return await org_service.update_org_pricing(
        session,
        user=user,
        organization_id=organization_id,
        prices=prices,
    )


@router.get("/{organization_id}/members", response_model=MembersPage)
async def list_members(
    organization_id: uuid.UUID,
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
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
                email=item["email"], phone=item.get("phone"),
                full_name=item["full_name"],
                role=item["role"],
                assistant_job=item.get("assistant_job"), is_active=item.get("is_active", True),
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
        phone=payload.phone,
        role=payload.role,
        password=payload.password,
        full_name=payload.full_name,
        assistant_job=payload.assistant_job,
    )
    return MemberOut(
        user_id=member["user_id"],
        email=member["email"], phone=member.get("phone"),
        full_name=member["full_name"],
        role=member["role"],
        assistant_job=member.get("assistant_job"),
    )


@router.patch(
    "/{organization_id}/members/{user_id}/job", response_model=MemberOut
)
async def change_member_job(
    organization_id: uuid.UUID,
    user_id: uuid.UUID,
    payload: ChangeJobRequest,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Phase 18: change an assistant's ONE job (OWNER/ADMIN only)."""
    member = await org_service.change_member_job(
        session,
        user=user,
        organization_id=organization_id,
        target_user_id=user_id,
        new_job=payload.assistant_job,
    )
    return MemberOut(
        user_id=member["user_id"],
        email=member["email"], phone=member.get("phone"),
        full_name=member["full_name"],
        role=member["role"],
        assistant_job=member.get("assistant_job"),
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
        email=member["email"], phone=member.get("phone"),
        full_name=member["full_name"],
        role=member["role"],
        assistant_job=member.get("assistant_job"),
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


class MemberPasswordResetOut(BaseModel):
    # Shown to the issuing staff member ONCE — hand reset_path to the
    # account holder (e.g. WhatsApp). Single-use, expires_at <= 1h.
    reset_token: str
    reset_path: str
    expires_at: str
    role: str


@router.post(
    "/{organization_id}/members/{user_id}/password-reset-link",
    response_model=MemberPasswordResetOut,
    status_code=201,
)
async def issue_member_password_reset_link(
    organization_id: uuid.UUID,
    user_id: uuid.UUID,
    response: Response,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Owner/admin/teacher issues a one-time reset link for a
    student/parent member (phone-first recovery fallback when the
    WhatsApp OTP cannot reach them). Staff never set or see the new
    password. See organizations.issue_member_password_reset for the
    privilege rules (no support-grant minting, no staff targets,
    no cross-org staff accounts)."""
    from app.security import check_operation_rate_limit

    check_operation_rate_limit("staff_password_reset", str(user.id))
    result = await org_service.issue_member_password_reset(
        session,
        user=user,
        organization_id=organization_id,
        target_user_id=user_id,
    )
    # The body carries a live credential: never cache it anywhere.
    response.headers["Cache-Control"] = "no-store"
    return MemberPasswordResetOut(
        reset_token=result["reset_token"],
        reset_path=result["reset_path"],
        expires_at=result["expires_at"].isoformat(),
        role=result["role"],
    )
