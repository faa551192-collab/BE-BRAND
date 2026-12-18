"""Auth endpoints (Phase 4) — API_SPECIFICATION.md §2 (Auth) and §3.

Base path /api/v1/auth. Error envelope: {"error": {"code", "message"}}.
Login and password-reset responses are identical whether the account exists
or not (SEC-AUTH-05). The organization always comes from the caller's
membership, never from the request (SEC-AUTHZ-03).
"""

import uuid

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Query,
    Request,
    Response,
    UploadFile,
)
from pydantic import BaseModel, ConfigDict, field_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app import auth as auth_service
from app import avatar as avatar_service
from app.audit import log_audit
from app.auth import get_current_user, require_super_admin
from app.config import settings
from app.cookies import (
    REFRESH_COOKIE,
    clear_auth_cookies,
    ensure_csrf,
    new_csrf_token,
    set_auth_cookies,
    set_csrf_cookie,
)
from app.db import get_session
from app.errors import ApiError
from app.models import Organization, OrganizationMembership, User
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
    # Phone-first (owner Dec 13); email optional legacy.
    phone: str | None = None
    email: str | None = None
    password: str
    full_name: str
    organization_id: uuid.UUID | None = None
    role: str | None = None
    is_super_admin: bool = False

    @field_validator("email", mode="after")
    @classmethod
    def _check_email(cls, value: str | None) -> str | None:
        return _validate_email(value) if value else None


class LoginRequest(BaseModel):
    # Primary: phone number. `email`/`phone` accepted for old clients.
    identifier: str | None = None
    phone: str | None = None
    email: str | None = None
    password: str

    @property
    def login_identifier(self) -> str:
        return (self.identifier or self.phone or self.email or "").strip()


class RefreshRequest(BaseModel):
    # Phase 17 Step 8 (D-03): the refresh token normally arrives in
    # the httpOnly cookie now; the body form stays accepted (dual
    # support) for non-browser clients that cannot store cookies.
    refresh_token: str | None = None


class PasswordResetRequest(BaseModel):
    # Phone-first (Batch D): `identifier` is a phone number (any
    # Egyptian format, Arabic-Indic digits included) or an email.
    # `email` stays accepted for old clients.
    identifier: str | None = None
    email: str | None = None

    @property
    def reset_identifier(self) -> str:
        return (self.identifier or self.email or "").strip()


class OtpRequest(BaseModel):
    # WhatsApp number linked to the account, any Egyptian format.
    phone: str


class OtpPasswordResetConfirm(BaseModel):
    phone: str
    code: str
    new_password: str


class OtpActivationConfirm(BaseModel):
    phone: str
    code: str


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
    email: str | None = None
    phone: str | None = None
    full_name: str
    is_super_admin: bool
    # Mono identity: "/auth/me/avatar" when an avatar is set, else
    # None (frontend shows the name initial).
    avatar_url: str | None = None


class MembershipOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    organization_id: uuid.UUID
    role: str
    # Phase 18: the ONE job an assistant account may do
    # ('attendance' / 'grades' / 'fees' / 'all'); None otherwise.
    assistant_job: str | None = None
    # First-run journey: a brand-new teacher's first login must be
    # able to show their own center without a second round-trip —
    # a bare org UUID is not an identity. Additive; older clients
    # ignore the extra fields.
    organization_name: str | None = None
    organization_slug: str | None = None


class MeOut(BaseModel):
    id: uuid.UUID
    email: str | None = None
    phone: str | None = None
    full_name: str
    is_super_admin: bool
    avatar_url: str | None = None
    memberships: list[MembershipOut]


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str
    # Optional: the caller's own refresh token, so THIS session
    # survives while every other device is revoked. The refresh
    # cookie is used when the body omits it.
    refresh_token: str | None = None


class TotpEnrollRequest(BaseModel):
    password: str


class TotpCodeRequest(BaseModel):
    code: str


class TotpDisableRequest(BaseModel):
    password: str
    code: str


class TotpLoginRequest(BaseModel):
    challenge_token: str
    code: str


class SessionOut(BaseModel):
    """What login/refresh return now (Phase 17 Step 8, D-03): the
    tokens themselves travel ONLY in httpOnly cookies and NEVER
    appear in a JSON body — a response body is readable by any
    JavaScript on the page, a httpOnly cookie is not."""

    status: str = "ok"  # "ok" | "totp_required"
    expires_in: int
    # Present only when status == "totp_required": present it with
    # a TOTP/recovery code at POST /auth/login/totp within
    # expires_in seconds. No session cookies are set yet.
    challenge_token: str | None = None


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
        phone=payload.phone,
        password=payload.password,
        full_name=payload.full_name,
        caller=caller,
        organization_id=payload.organization_id,
        role=payload.role,
        is_super_admin=payload.is_super_admin,
    )
    return user


@router.post("/login", response_model=SessionOut,
             response_model_exclude_none=True)
async def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    session: AsyncSession = Depends(get_session),
):
    from app.contacts import normalize_phone

    _ident = payload.login_identifier
    _norm = normalize_phone(_ident) if "@" not in _ident else None
    email_key = f"account:{_norm or _ident.lower()}"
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
        session, identifier=payload.login_identifier,
        password=payload.password,
    )
    if user is None:
        record_failed_login(email_key)
        record_failed_login(ip_key)
        raise ApiError(401, "unauthorized", "Invalid phone number or password.")
    # Clear only the ACCOUNT counter. Clearing the IP counter on
    # success let a credential-stuffing attacker with one valid
    # account reset the per-IP limit between batches of guesses.
    # Trade-off: users behind one shared NAT IP share the failure
    # budget until the window passes (15 min) — the per-account
    # limit still protects each account individually.
    clear_failed_logins(email_key)
    # Gap-audit fix (2FA): a TOTP-enabled account stops here — no
    # session cookies until POST /auth/login/totp proves the code.
    from app.totp import is_totp_enabled

    if await is_totp_enabled(session, user.id):
        await log_audit(
            session,
            action="auth.login_totp_challenge",
            actor_user_id=user.id,
            target_type="user",
            target_id=user.id,
            details={},
        )
        await session.commit()
        return SessionOut(
            status="totp_required",
            expires_in=auth_service.TOTP_CHALLENGE_TTL_SECONDS,
            challenge_token=auth_service.create_totp_challenge(
                user_id=user.id
            ),
        )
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


@router.post("/refresh", response_model=SessionOut,
             response_model_exclude_none=True)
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
    # (5/identifier or 20/IP per lockout window) the same 200 is
    # returned but NO token is minted, so the endpoint cannot be
    # used to stockpile live tokens or spam the victim.
    #
    # Delivery (Batch D): a token is minted ONLY when a delivery
    # provider is configured (app/recovery_delivery.py). With none
    # configured — today's production state, real provider deferred
    # to Pilot — the approved no-mint contract holds: zero live
    # tokens, same uniform response. The message is conditional
    # ("if an account exists...") and never claims a send happened.
    from app.contacts import normalize_phone

    identifier = payload.reset_identifier
    if "@" in identifier:
        normalized = identifier.lower()
    else:
        normalized = normalize_phone(identifier) or identifier
    email_key = f"reset-email:{normalized}"
    ip_key = f"reset-ip:{client_ip(request)}"
    limited = is_login_locked(
        email_key, max_failures=settings.login_max_failures_per_account
    ) or is_login_locked(
        ip_key, max_failures=settings.login_max_failures_per_ip
    )
    if not limited:
        record_failed_login(email_key)
        record_failed_login(ip_key)
        from app.recovery_delivery import (
            RecoveryMessage,
            get_recovery_provider,
        )

        provider = get_recovery_provider()
        if provider is not None and identifier:
            user = await auth_service.user_by_identifier(
                session, identifier
            )
            if user is not None and user.is_active:
                raw, _expires = (
                    await auth_service.mint_password_reset_token(
                        session, user=user
                    )
                )
                await session.commit()
                # Addressed to the REGISTERED contact, never to a
                # caller-supplied destination. The token travels
                # only inside this message — never to logs.
                await provider.send_password_reset(
                    RecoveryMessage(
                        destination=user.email or user.phone or "",
                        reset_path=f"/reset-password?token={raw}",
                    )
                )
    return {
        "status": "ok",
        "message": "If an account exists for this phone number or "
        "email, password recovery instructions will be sent.",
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


# --- WhatsApp OTP: forgot password + account activation -------------------
# Request endpoints ALWAYS return the same uniform body (account
# exists / unknown number / rate-limited / the user's org has not
# connected its own WhatsApp are indistinguishable) and dispatch happens in a
# background task after the response, so provider latency cannot
# enumerate accounts. See app/otp.py for the full security rules.

@router.get("/whatsapp-otp/status")
async def whatsapp_otp_status():
    """Honest platform-level WhatsApp state for the UI: there is
    no platform sender — each organization sends from its own
    connected number (owner/admin state at
    GET /organizations/{id}/whatsapp), otherwise the manual wa.me
    fallback is what staff have. No keys, no approval claims."""
    from app.messaging import whatsapp_delivery_status

    return whatsapp_delivery_status()


async def _otp_request(payload, request, background, session, purpose):
    from app import otp as otp_service

    prepared = await otp_service.prepare_otp(
        session, phone=payload.phone, purpose=purpose,
        client_ip=client_ip(request),
    )
    if prepared.internal_status == "issued":
        background.add_task(otp_service.dispatch_otp, prepared)
    return otp_service.uniform_request_response()


@router.post("/otp/password-reset/request")
async def otp_password_reset_request(
    payload: OtpRequest,
    request: Request,
    background: BackgroundTasks,
    session: AsyncSession = Depends(get_session),
):
    return await _otp_request(
        payload, request, background, session, "password_reset"
    )


@router.post("/otp/password-reset/confirm")
async def otp_password_reset_confirm(
    payload: OtpPasswordResetConfirm,
    request: Request,
    session: AsyncSession = Depends(get_session),
):
    from app import otp as otp_service

    ok = await otp_service.confirm_password_reset_otp(
        session, phone=payload.phone, code=payload.code,
        new_password=payload.new_password,
        client_ip=client_ip(request),
    )
    if not ok:
        raise ApiError(
            400, "invalid_code", "Invalid or expired verification code."
        )
    return {"status": "ok"}


@router.post("/otp/account-activation/request")
async def otp_account_activation_request(
    payload: OtpRequest,
    request: Request,
    background: BackgroundTasks,
    session: AsyncSession = Depends(get_session),
):
    return await _otp_request(
        payload, request, background, session, "account_activation"
    )


@router.post("/otp/account-activation/confirm")
async def otp_account_activation_confirm(
    payload: OtpActivationConfirm,
    request: Request,
    session: AsyncSession = Depends(get_session),
):
    from app import otp as otp_service

    ok = await otp_service.confirm_account_activation_otp(
        session, phone=payload.phone, code=payload.code,
        client_ip=client_ip(request),
    )
    if not ok:
        raise ApiError(
            400, "invalid_code", "Invalid or expired verification code."
        )
    return {"status": "ok", "phone_verified": True}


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
    # First-run journey: name each membership's organization. The
    # memberships above are the caller's OWN rows (user context), so
    # scoping the session to each of those orgs in turn to read its
    # name/slug is authorized; RLS hides organizations rows until an
    # org context is set. Read-only; get_session clears the context.
    from app.rls import set_org_context

    membership_out: list[MembershipOut] = []
    for m in memberships:
        await set_org_context(session, m.organization_id)
        org = await session.get(Organization, m.organization_id)
        membership_out.append(
            MembershipOut(
                organization_id=m.organization_id,
                role=m.role,
                assistant_job=m.assistant_job,
                organization_name=org.name if org else None,
                organization_slug=org.slug if org else None,
            )
        )
    return MeOut(
        id=user.id,
        email=user.email,
        phone=user.phone,
        full_name=user.full_name,
        is_super_admin=user.is_super_admin,
        avatar_url=avatar_service.avatar_url(user),
        memberships=membership_out,
    )


@router.post("/me/avatar", status_code=201)
async def upload_my_avatar(
    file: UploadFile = File(...),
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Upload/replace your own avatar (JPEG/PNG/WebP, max 2 MB).
    organization_id selects whose stored-files row holds the bytes;
    membership in it is verified (any role — it is your own photo)."""
    data = await file.read(2 * 1024 * 1024 + 1)
    updated = await avatar_service.upload_avatar(
        session,
        user=user,
        organization_id=organization_id,
        mime_type=file.content_type or "",
        data=data,
    )
    return {"avatar_url": avatar_service.avatar_url(updated)}


@router.get("/me/avatar")
async def get_my_avatar(
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Serve your own avatar (authenticated; no user id is accepted,
    so nobody can read another user's avatar here). 404 = none set."""
    data, mime = await avatar_service.get_avatar(session, user=user)
    return Response(
        content=data, media_type=mime,
        headers={"X-Content-Type-Options": "nosniff",
                 "Cache-Control": "private, no-store"},
    )


@router.delete("/me/avatar")
async def delete_my_avatar(
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Remove your own avatar. No avatar is a no-op."""
    updated = await avatar_service.delete_avatar(session, user=user)
    return {"avatar_url": avatar_service.avatar_url(updated)}


@router.post("/change-password")
async def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Change your own password (gap-audit fix). Rate-limited like
    login (5 failures/account, 20/IP per lockout window): a stolen
    access token must not become a password-guessing oracle.
    Revokes every other session; this session survives when its
    refresh token is presented (body or cookie)."""
    account_key = f"change-password:{user.id}"
    ip_key = f"change-password-ip:{client_ip(request)}"
    if is_login_locked(
        account_key, max_failures=settings.login_max_failures_per_account
    ) or is_login_locked(
        ip_key, max_failures=settings.login_max_failures_per_ip
    ):
        raise ApiError(
            429, "rate_limited", "Too many failed attempts. Try again later."
        )
    current_refresh = payload.refresh_token or request.cookies.get(
        REFRESH_COOKIE
    )
    try:
        revoked = await auth_service.change_password(
            session,
            user=user,
            current_password=payload.current_password,
            new_password=payload.new_password,
            current_refresh_token=current_refresh,
        )
    except ApiError as exc:
        if exc.status_code == 401:
            record_failed_login(account_key)
            record_failed_login(ip_key)
        raise
    clear_failed_logins(account_key)
    return {"status": "ok", "other_sessions_revoked": revoked}


@router.post("/login/totp", response_model=SessionOut,
             response_model_exclude_none=True)
async def login_totp(
    payload: TotpLoginRequest,
    request: Request,
    response: Response,
    session: AsyncSession = Depends(get_session),
):
    """Second login step for 2FA accounts: challenge token (from
    POST /auth/login) + TOTP or recovery code -> session cookies.
    Rate-limited per account and IP like login."""
    user_id = auth_service.decode_totp_challenge(payload.challenge_token)
    if user_id is None:
        raise ApiError(401, "unauthorized", "Invalid or expired challenge.")
    account_key = f"totp:{user_id}"
    ip_key = f"totp-ip:{client_ip(request)}"
    if is_login_locked(
        account_key, max_failures=settings.login_max_failures_per_account
    ) or is_login_locked(
        ip_key, max_failures=settings.login_max_failures_per_ip
    ):
        raise ApiError(
            429, "rate_limited", "Too many failed attempts. Try again later."
        )
    from app.totp import verify_login_code

    if not await verify_login_code(
        session, user_id=user_id, code=payload.code
    ):
        record_failed_login(account_key)
        record_failed_login(ip_key)
        raise ApiError(401, "unauthorized", "Invalid code.")
    user = await session.get(User, user_id)
    if user is None or not user.is_active:
        raise ApiError(401, "unauthorized", "Invalid code.")
    clear_failed_logins(account_key)
    await log_audit(
        session,
        action="auth.login",
        actor_user_id=user.id,
        target_type="user",
        target_id=user.id,
        details={"totp": True},
    )
    await session.commit()
    tokens = await auth_service.issue_tokens(session, user=user)
    set_auth_cookies(
        response,
        access_token=tokens["access_token"],
        refresh_token=tokens["refresh_token"],
    )
    return SessionOut(expires_in=tokens["expires_in"])


@router.get("/2fa/status")
async def totp_status(
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    from app import totp as totp_service

    return await totp_service.totp_status(session, user=user)


def _totp_attempt_keys(action: str, user: User, request: Request):
    return f"totp-{action}:{user.id}", f"totp-{action}-ip:{client_ip(request)}"


def _check_totp_attempts(action: str, user: User, request: Request) -> None:
    account_key, ip_key = _totp_attempt_keys(action, user, request)
    if is_login_locked(
        account_key, max_failures=settings.login_max_failures_per_account
    ) or is_login_locked(
        ip_key, max_failures=settings.login_max_failures_per_ip
    ):
        raise ApiError(
            429, "rate_limited", "Too many failed attempts. Try again later."
        )


async def _totp_call(action, user, request, coro):
    """Run a 2FA mutation with login-style failure lockout, so a
    stolen session cannot use confirm/disable/enroll as an
    unbounded password/code guessing oracle."""
    # Capture keys BEFORE the call: a failed confirm/disable rolls
    # the session back, expiring `user` — reading user.id after
    # that would lazy-load outside the greenlet and 500.
    keys = _totp_attempt_keys(action, user, request)
    _check_totp_attempts(action, user, request)
    try:
        result = await coro
    except ApiError as exc:
        if exc.status_code == 401:
            for key in keys:
                record_failed_login(key)
        raise
    clear_failed_logins(keys[0])
    return result


@router.post("/2fa/enroll")
async def totp_enroll(
    payload: TotpEnrollRequest,
    request: Request,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Start 2FA enrollment (owner/admin/super-admin). Requires the
    current password. The secret and recovery codes are returned
    ONCE."""
    from app import totp as totp_service

    return await _totp_call(
        "enroll", user, request,
        totp_service.enroll(session, user=user, password=payload.password),
    )


@router.post("/2fa/confirm")
async def totp_confirm(
    payload: TotpCodeRequest,
    request: Request,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    from app import totp as totp_service

    return await _totp_call(
        "confirm", user, request,
        totp_service.confirm(session, user=user, code=payload.code),
    )


@router.post("/2fa/disable")
async def totp_disable(
    payload: TotpDisableRequest,
    request: Request,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    from app import totp as totp_service

    return await _totp_call(
        "disable", user, request,
        totp_service.disable(
            session, user=user, password=payload.password, code=payload.code
        ),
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
