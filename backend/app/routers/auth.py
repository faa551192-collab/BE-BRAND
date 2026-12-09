"""Auth endpoints (Phase 4) — API_SPECIFICATION.md §2 (Auth) and §3.

Base path /api/v1/auth. Error envelope: {"error": {"code", "message"}}.
Login and password-reset responses are identical whether the account exists
or not (SEC-AUTH-05). The organization always comes from the caller's
membership, never from the request (SEC-AUTHZ-03).
"""

import uuid

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, field_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app import auth as auth_service
from app.audit import log_audit
from app.auth import get_current_user, require_super_admin
from app.config import settings
from app.db import get_session
from app.errors import ApiError
from app.models import OrganizationMembership, User
from app.security import (
    clear_failed_logins,
    is_login_locked,
    record_failed_login,
)

router = APIRouter(prefix="/auth", tags=["auth"])


# --- schemas ---------------------------------------------------------------

def _validate_email(value: str) -> str:
    value = value.strip()
    if "@" not in value or "." not in value.split("@", 1)[1]:
        raise ValueError("Must be a valid email address.")
    return value


class RegisterRequest(BaseModel):
    email: str
    password: str
    full_name: str
    organization_id: uuid.UUID | None = None
    role: str | None = None
    is_super_admin: bool = False

    _email = field_validator("email", mode="after")(_validate_email)


class LoginRequest(BaseModel):
    email: str
    password: str

    _email = field_validator("email", mode="after")(_validate_email)


class RefreshRequest(BaseModel):
    refresh_token: str


class PasswordResetRequest(BaseModel):
    email: str

    _email = field_validator("email", mode="after")(_validate_email)


class PasswordResetConfirm(BaseModel):
    token: str
    new_password: str


class SupportGrantRequest(BaseModel):
    organization_id: uuid.UUID
    duration_minutes: int
    reason: str


class SupportRevokeRequest(BaseModel):
    organization_id: uuid.UUID
    reason: str | None = None


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    full_name: str
    is_super_admin: bool


class MembershipOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    organization_id: uuid.UUID
    role: str


class MeOut(BaseModel):
    id: uuid.UUID
    email: str
    full_name: str
    is_super_admin: bool
    memberships: list[MembershipOut]


class TokenOut(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int


class SupportGrantOut(BaseModel):
    organization_id: uuid.UUID
    granted_by: uuid.UUID
    starts_at: str
    ends_at: str


class SupportStatusOut(BaseModel):
    organization_id: uuid.UUID
    support_active: bool
    granted_by: uuid.UUID | None
    ends_at: str | None


# --- endpoints -------------------------------------------------------------

@router.post("/register", response_model=UserOut, status_code=201)
async def register(
    payload: RegisterRequest,
    request: Request,
    session: AsyncSession = Depends(get_session),
):
    # Optional authentication: a bearer token, when present, resolves the
    # caller (a bad token is a 401, not silently ignored). No token means
    # the bootstrap path inside register_user.
    caller: User | None = None
    auth = request.headers.get("Authorization", "")
    if auth.lower().startswith("bearer "):
        caller = await get_current_user(request, session)
    user = await auth_service.register_user(
        session,
        email=payload.email,
        password=payload.password,
        full_name=payload.full_name,
        caller=caller,
        organization_id=payload.organization_id,
        role=payload.role,
        is_super_admin=payload.is_super_admin,
    )
    return user


@router.post("/login", response_model=TokenOut)
async def login(
    payload: LoginRequest,
    request: Request,
    session: AsyncSession = Depends(get_session),
):
    email_key = f"email:{payload.email.strip().lower()}"
    ip = request.client.host if request.client else "unknown"
    ip_key = f"ip:{ip}"
    locked_by_account = is_login_locked(
        email_key, max_failures=settings.login_max_failures_per_account
    )
    locked_by_ip = is_login_locked(
        ip_key, max_failures=settings.login_max_failures_per_ip
    )
    if locked_by_account or locked_by_ip:
        # Phase C: a lockout is a security event — record it in the
        # audit log (append-only) before refusing. No email or IP is
        # stored in the details, only which counter tripped.
        await log_audit(
            session,
            action="auth.login_locked",
            target_type="user",
            details={
                "locked_by": "account" if locked_by_account else "ip"
            },
        )
        await session.commit()
        raise ApiError(
            429, "rate_limited", "Too many failed attempts. Try again later."
        )
    user = await auth_service.authenticate(
        session, email=payload.email, password=payload.password
    )
    if user is None:
        record_failed_login(email_key)
        record_failed_login(ip_key)
        raise ApiError(401, "unauthorized", "Invalid email or password.")
    clear_failed_logins(email_key)
    clear_failed_logins(ip_key)
    await log_audit(
        session,
        action="auth.login",
        actor_user_id=user.id,
        target_type="user",
        target_id=user.id,
        details={},
    )
    await session.commit()
    return await auth_service.issue_tokens(session, user=user)


@router.post("/refresh", response_model=TokenOut)
async def refresh(
    payload: RefreshRequest,
    session: AsyncSession = Depends(get_session),
):
    tokens = await auth_service.refresh_tokens(
        session, raw_refresh_token=payload.refresh_token
    )
    if tokens is None:
        raise ApiError(401, "unauthorized", "Invalid or expired refresh token.")
    return tokens


@router.post("/logout")
async def logout(
    payload: RefreshRequest,
    session: AsyncSession = Depends(get_session),
):
    # Always 200: the token is the caller's own, and the outcome must not
    # reveal whether it existed.
    await auth_service.revoke_refresh_token(
        session, raw_refresh_token=payload.refresh_token
    )
    return {"status": "ok"}


@router.post("/password-reset/request")
async def password_reset_request(
    payload: PasswordResetRequest,
    session: AsyncSession = Depends(get_session),
):
    # Generic response either way (SEC-AUTH-05): no account enumeration.
    await auth_service.request_password_reset(session, email=payload.email)
    return {
        "status": "ok",
        "message": "If an account exists for this email, a reset link "
        "has been sent.",
    }


@router.post("/password-reset/confirm")
async def password_reset_confirm(
    payload: PasswordResetConfirm,
    session: AsyncSession = Depends(get_session),
):
    ok = await auth_service.confirm_password_reset(
        session, raw_token=payload.token, new_password=payload.new_password
    )
    if not ok:
        raise ApiError(400, "invalid_token", "Invalid or expired reset token.")
    return {"status": "ok"}


@router.get("/me", response_model=MeOut)
async def me(
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    memberships = (
        await session.execute(
            select(OrganizationMembership).where(
                OrganizationMembership.user_id == user.id
            )
        )
    ).scalars().all()
    return MeOut(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        is_super_admin=user.is_super_admin,
        memberships=[
            MembershipOut(organization_id=m.organization_id, role=m.role)
            for m in memberships
        ],
    )


@router.post("/support/grant", response_model=SupportGrantOut, status_code=201)
async def support_grant(
    payload: SupportGrantRequest,
    super_admin: User = Depends(require_super_admin),
    session: AsyncSession = Depends(get_session),
):
    grant = await auth_service.grant_support(
        session,
        super_admin=super_admin,
        organization_id=payload.organization_id,
        duration_minutes=payload.duration_minutes,
        reason=payload.reason,
    )
    return SupportGrantOut(
        organization_id=grant["organization_id"],
        granted_by=grant["granted_by"],
        starts_at=grant["starts_at"].isoformat(),
        ends_at=grant["ends_at"].isoformat(),
    )


@router.post("/support/revoke")
async def support_revoke(
    payload: SupportRevokeRequest,
    super_admin: User = Depends(require_super_admin),
    session: AsyncSession = Depends(get_session),
):
    await auth_service.revoke_support(
        session,
        super_admin=super_admin,
        organization_id=payload.organization_id,
        reason=payload.reason,
    )
    return {"status": "ok"}


@router.get("/support/status", response_model=SupportStatusOut)
async def support_status(
    organization_id: uuid.UUID,
    super_admin: User = Depends(require_super_admin),
    session: AsyncSession = Depends(get_session),
):
    status = await auth_service.support_status(
        session,
        super_admin_id=super_admin.id,
        organization_id=organization_id,
    )
    return SupportStatusOut(**status)
