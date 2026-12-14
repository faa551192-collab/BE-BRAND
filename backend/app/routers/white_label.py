"""White-label endpoints (Phase 22B, roadmap step 3).

Public (no auth) — the login page and the public landing page read
the org from the link BEFORE rendering:
- GET /api/v1/public/orgs/{slug} — the public landing page
  ("الصفحة الخاصة بي"): public identity + groups + prices only.
  404 when the slug is unknown or the super admin hid the page.
- GET /api/v1/public/orgs/{slug}/login — which login theme the
  /login page renders for this org (cinematic / branded / lamp).
  A hidden landing page does NOT block login.
- GET /api/v1/public/orgs/{slug}/logo — the org's uploaded logo
  file (DB-backed, survives redeploys; a hosted logo_url is served
  by its host).

Authenticated — the org's own identity, edited once from org
settings by the org owner:
- PATCH /api/v1/organizations/{id}/identity — ORG_OWNER / ADMIN
  of that org, or SUPER_ADMIN (any org, no support grant — a
  platform moderation action, audit-logged).
- POST /api/v1/organizations/{id}/logo — logo upload (same
  writers; max 2 MB; bytes in Postgres, response carries
  ephemeral: false).

Error envelope: {"error": {"code", "message"}}. A failed
authorization is a generic 403 whether the resource exists or not.
"""

import uuid

from fastapi import APIRouter, Depends, File, Query, Response, UploadFile
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app import white_label as wl_service
from app.auth import get_current_user
from app.db import get_session
from app.models import User
from app.routers.organizations import OrganizationOut

router = APIRouter(prefix="/organizations", tags=["organizations"])
public_router = APIRouter(prefix="/public/orgs", tags=["public"])


# --- schemas ---------------------------------------------------------------

class UpdateIdentityRequest(BaseModel):
    # Only the fields the caller actually sends change; an explicit
    # null CLEARS that field. The router passes model_fields_set so
    # the service can tell "omitted" from "explicitly cleared".
    logo_url: str | None = None
    primary_color: str | None = None
    accent_color: str | None = None
    welcome_line: str | None = None
    signature_url: str | None = None
    signature_name: str | None = None
    login_theme: str | None = None
    theme_preset: str | None = None
    landing_public: bool | None = None
    is_brand_org: bool | None = None
    public_links: dict | None = None
    # Write-only here: the number is never returned in the org
    # payload (owner reads it via the vodafone-cash settings
    # endpoint; students see it only on their pay view).
    vodafone_cash_number: str | None = None
    custom_domain: str | None = None


class PublicOrgGroup(BaseModel):
    id: uuid.UUID
    name: str
    grade_level: str
    # Effective per-student price in integer piasters (group price,
    # else org per-grade price, else platform default grade price);
    # None when no price resolves. The frontend formats EGP.
    price_piasters: int | None


class PublicIdentity(BaseModel):
    id: uuid.UUID
    name: str
    slug: str
    logo_url: str | None
    primary_color: str | None
    accent_color: str | None
    welcome_line: str | None
    theme_preset: str | None
    login_theme: str
    is_brand_org: bool
    landing_public: bool
    public_links: dict
    phone: str | None
    address: str | None


class PublicOrgOut(BaseModel):
    organization: PublicIdentity
    groups: list[PublicOrgGroup]


class LoginIdentityOut(BaseModel):
    # 'cinematic' | 'branded' | 'lamp'.
    theme: str
    organization: PublicIdentity


class LogoUploadOut(BaseModel):
    logo_url: str | None = None
    signature_url: str | None = None
    # False since the gap-audit fix: bytes live in Postgres and
    # survive redeploys. Kept in the contract for older clients.
    ephemeral: bool


# --- public (no auth) ------------------------------------------------------

@public_router.get("/{slug}", response_model=PublicOrgOut)
async def public_org(
    slug: str,
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    session: AsyncSession = Depends(get_session),
):
    return await wl_service.get_public_org(
        session, slug=slug, page=page, per_page=per_page
    )


@public_router.get("/{slug}/login", response_model=LoginIdentityOut)
async def login_identity(
    slug: str,
    session: AsyncSession = Depends(get_session),
):
    return await wl_service.get_login_identity(session, slug=slug)


@public_router.get("/{slug}/logo")
async def org_logo(
    slug: str,
    session: AsyncSession = Depends(get_session),
):
    data, media_type = await wl_service.get_org_logo_file(
        session, slug=slug
    )
    return Response(
        content=data, media_type=media_type,
        headers={"X-Content-Type-Options": "nosniff"},
    )


@public_router.get("/{slug}/signature")
async def org_signature(
    slug: str,
    session: AsyncSession = Depends(get_session),
):
    data, media_type = await wl_service.get_org_signature_file(
        session, slug=slug
    )
    return Response(
        content=data, media_type=media_type,
        headers={"X-Content-Type-Options": "nosniff"},
    )


# --- authenticated (org settings) ------------------------------------------

@router.patch("/{organization_id}/identity", response_model=OrganizationOut)
async def update_identity(
    organization_id: uuid.UUID,
    payload: UpdateIdentityRequest,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    fields = {
        key: getattr(payload, key)
        for key in wl_service.IDENTITY_FIELDS
        if key in payload.model_fields_set
    }
    org = await wl_service.update_org_identity(
        session,
        user=user,
        organization_id=organization_id,
        fields=fields,
    )
    return org


@router.post("/{organization_id}/logo", response_model=LogoUploadOut)
async def upload_logo(
    organization_id: uuid.UUID,
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    data = await file.read(2 * 1024 * 1024 + 1)
    return await wl_service.upload_org_logo(
        session,
        user=user,
        organization_id=organization_id,
        filename=file.filename or "logo",
        mime_type=file.content_type or "",
        data=data,
    )


@router.post(
    "/{organization_id}/signature", response_model=LogoUploadOut
)
async def upload_signature(
    organization_id: uuid.UUID,
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    data = await file.read(2 * 1024 * 1024 + 1)
    return await wl_service.upload_org_signature(
        session,
        user=user,
        organization_id=organization_id,
        filename=file.filename or "signature",
        mime_type=file.content_type or "",
        data=data,
    )
