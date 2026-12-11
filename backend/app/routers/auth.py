"""Auth endpoints (Phase 4) — API_SPECIFICATION.md §2 (Auth) and §3.

Base path /api/v1/auth. Error envelope: {"error": {"code", "message"}}.
Login and password-reset responses are identical whether the account exists
or not (SEC-AUTH-05). The organization always comes from the caller's
membership, never from the request (SEC-AUTHZ-03).
"""

import uuid

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ConfigDict, field_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app import auth as auth_service
from app.audit import log_audit
from app.auth import get_current_user, require_super_admin
from app.config import settings
from app.cookies import (
    REFRESH_COOKIE,
    ensure_csrf,
    new_csrf_token,
    set_auth_cookies,
    set_csrf_cookie,
    clear_auth_cookies,
)
from app.db import get_session
from app.errors import ApiError
from app.models import OrganizationMembership, User
from app.security import (
    clear_failed_logins,
    client_ip,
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
    # Phase 17 Step 8 (D-03): the refresh token normally arrives in
    # the httpOnly cookie now; the body form stays accepted (dual
    # support) for non-browser clients that cannot store cookies.
    refresh_token: str | None = None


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
    # Phase 18: the ONE job an assistant account may do
    # ('attendance' / 'grades' / 'fees' / 'all'); None otherwise.
    assistant_job: str | None = None


class MeOut(BaseModel):
    id: uuid.UUID
    email: str
    full_name: str
    is_super_admin: bool
    memberships: list[MembershipOut]


class SessionOut(BaseModel):
    """What login/refresh return now (Phase 17 Step 8, D-03): the
    tokens themselves travel ONLY in httpOnly cookies and NEVER
    appear in a JSON body — a response body is readable by any
    JavaScript on the page, a httpOnly cookie is not."""

    status: str = "ok"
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


@router.post("/login", response_model=SessionOut)
async def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    session: AsyncSession = Depends(get_session),
):
    email_key = f"email:{payload.email.strip().lower()}"
    ip_key = f"ip:{client_ip(request)}"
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
    # Clear only the ACCOUNT counter. Clearing the IP counter on
    # success let a credential-stuffing attacker with one valid
    # account reset the per-IP limit between batches of guesses.
    # Trade-off: users behind one shared NAT IP share the failure
    # budget until the window passes (15 min) — the per-account
    # limit still protects each account individually.
    clear_failed_logins(email_key)
    await log_audit(
        session,
        action="auth.login",
        actor_user_id=user.id,
        target_type="user",
        target_id=user.id,
        details={},
    )
    await session.commit()
    # Phase 17 Step 8 (D-03): tokens go into httpOnly cookies; the
    # JSON body carries no token at all.
    tokens = await auth_service.issue_tokens(session, user=user)
    set_auth_cookies(
        response,
        access_token=tokens["access_token"],
        refresh_token=tokens["refresh_token"],
    )
    return SessionOut(expires_in=tokens["expires_in"])


@router.get("/csrf")
async def csrf_token(request: Request, response: Response):
    """Mint (or re-issue) the CSRF token: the frontend reads it from
    the readable CSRF cookie and sends it back in the X-CSRF-Token
    header on writes. A GET needs no CSRF token itself. The value is
    also returned in the body so a client that cannot read cookies
    (e.g. a test) can still use it."""
    from app.cookies import CSRF_COOKIE

    token = request.cookies.get(CSRF_COOKIE) or new_csrf_token()
    set_csrf_cookie(response, token)
    return {"csrf_token": token}


@router.post("/refresh", response_model=SessionOut)
async def refresh(
    request: Request,
    response: Response,
    payload: RefreshRequest | None = None,
    session: AsyncSession = Depends(get_session),
):
    # Phase 17 Step 8 (D-03): the refresh token comes from the JSON
    # body when the caller presents one (dual support — an explicit
    # credential beats the ambient cookie), else from the httpOnly
    # cookie. A token in the body is not ambient — an attacker cannot
    # supply a value it does not know — so CSRF is required only for
    # the cookie form, and checked BEFORE rotation (a failed CSRF
    # check must not rotate anything).
    raw = payload.refresh_token if payload is not None else None
    via_cookie = False
    if raw is None:
        raw = request.cookies.get(REFRESH_COOKIE)
        via_cookie = raw is not None
    if raw is None:
        raise ApiError(401, "unauthorized", "Invalid or expired refresh token.")
    if via_cookie:
        ensure_csrf(request)
    tokens = await auth_service.refresh_tokens(
        session, raw_refresh_token=raw
    )
    if tokens is None:
        raise ApiError(401, "unauthorized", "Invalid or expired refresh token.")
    # Keep the existing CSRF token across rotation: minting a fresh
    # one on every refresh would invalidate a second tab's in-flight
    # write (it read the old token from its cookie a moment ago).
    from app.cookies import CSRF_COOKIE

    set_auth_cookies(
        response,
        access_token=tokens["access_token"],
        refresh_token=tokens["refresh_token"],
        csrf_token=request.cookies.get(CSRF_COOKIE),
    )
    return SessionOut(expires_in=tokens["expires_in"])


@router.post("/logout")
async def logout(
    request: Request,
    response: Response,
    payload: RefreshRequest | None = None,
    session: AsyncSession = Depends(get_session),
):
    # Always 200: the token is the caller's own, and the outcome must not
    # reveal whether it existed. CSRF applies only when the token came
    # from the cookie (same rule as /refresh); the cookies are cleared
    # either way, so a stolen-cookie logout cannot keep a session alive.
    # Like /refresh, an explicit body token beats the ambient cookie.
    raw = payload.refresh_token if payload is not None else None
    via_cookie = False
    if raw is None:
        raw = request.cookies.get(REFRESH_COOKIE)
        via_cookie = raw is not None
    if via_cookie:
        ensure_csrf(request)
    if raw is not None:
        await auth_service.revoke_refresh_token(
            session, raw_refresh_token=raw
        )
    clear_auth_cookies(response)
    return {"status": "ok"}


@router.post("/password-reset/request")
async def password_reset_request(
    payload: PasswordResetRequest,
    request: Request,
    session: AsyncSession = Depends(get_session),
):
    # Generic response either way (SEC-AUTH-05): no account
    # enumeration — including when rate-limited. Over the limit
    # (5/email or 20/IP per lockout window) the same 200 is
    # returned but NO token is minted, so the endpoint cannot be
    # used to stockpile live tokens or spam the victim once
    # delivery (WhatsApp/email) is wired.
    email_key = f"reset-email:{payload.email.strip().lower()}"
    ip_key = f"reset-ip:{client_ip(request)}"
    limited = is_login_locked(
        email_key, max_failures=settings.login_max_failures_per_account
    ) or is_login_locked(
        ip_key, max_failures=settings.login_max_failures_per_ip
    )
    if not limited:
        record_failed_login(email_key)
        record_failed_login(ip_key)
        await auth_service.request_password_reset(
            session, email=payload.email
        )
    return {
        "status": "ok",
        "message": "If an account exists for this email, a reset link "
        "has been sent.",
    }


@router.post("/password-reset/confirm")
async def password_reset_confirm(
    payload: PasswordResetConfirm,
    request: Request,
    session: AsyncSession = Depends(get_session),
):
    # Defence in depth against token guessing from one IP (the
    # 256-bit token already makes guessing hopeless).
    ip_key = f"reset-confirm-ip:{client_ip(request)}"
    if is_login_locked(
        ip_key, max_failures=settings.login_max_failures_per_ip
    ):
        raise ApiError(
            429, "rate_limited", "Too many failed attempts. Try again later."
        )
    ok = await auth_service.confirm_password_reset(
        session, raw_token=payload.token, new_password=payload.new_password
    )
    if not ok:
        record_failed_login(ip_key)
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
            MembershipOut(
                organization_id=m.organization_id,
                role=m.role,
                assistant_job=m.assistant_job,
            )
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
