"""Authentication & authorization service (Phase 4).

Implements the Phase 2 design:
- docs/RBAC_MATRIX.md — roles, hard rules (incl. rule 5: time-limited
  SUPER_ADMIN support mode; rule 6: no self role escalation).
- docs/SECURITY_REQUIREMENTS.md — SEC-AUTH-01..08, SEC-AUTHZ-01..06.
- docs/API_SPECIFICATION.md §2 (auth endpoints) and §3 (auth first, then
  authorize; org from the caller's membership, never from the request).

Support mode is recorded in `audit_logs` (D-008): a grant row
(`support_access_granted`, details with starts_at/ends_at) and a revoke row
(`support_access_revoked`). It expires automatically — no open-ended access.
"""

import secrets
import uuid
from datetime import UTC, datetime, timedelta

from fastapi import Depends, Request
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit import log_audit
from app.config import settings
from app.db import get_session
from app.errors import ApiError
from app.models import (
    AuditLog,
    Organization,
    OrganizationMembership,
    PasswordReset,
    RefreshToken,
    User,
)
from app.security import (
    create_access_token,
    hash_password,
    hash_token,
    new_refresh_token,
    validate_password,
    verify_password,
)

ORG_ROLES = {
    "ORGANIZATION_OWNER",
    "ADMIN",
    "TEACHER",
    "ASSISTANT",
    "STUDENT",
    "PARENT",
}

# Argon2id hash of a dummy password, used only so that a login for a
# non-existent email takes the same time as a real verification (no timing
# oracle for account enumeration, SEC-AUTH-05). Not a secret.
_DUMMY_HASH = (
    "$argon2id$v=19$m=65536,t=3,p=4$97oLiu+DP+GcNLu1EIOfBw$"
    "hXNJNfpNUDQp8v1BsRn8A/nvBxgDqTCAGcupP3Fv9Dg"
)


# --- lookups ---------------------------------------------------------------

async def _user_by_email(session: AsyncSession, email: str) -> User | None:
    # Emails are case-insensitive identifiers: registration stores
    # them lowercased, and the lookup lowercases both sides so a
    # legacy mixed-case row still matches a lowercase login (and
    # vice versa) instead of locking the user out / allowing a
    # case-variant duplicate account.
    result = await session.execute(
        select(User).where(
            func.lower(User.email) == email.strip().lower()
        )
    )
    return result.scalars().first()


def phone_variants(phone_e164: str) -> list[str]:
    """Stored forms users.phone may hold for one number (legacy rows
    typed in any Egyptian format), so phone login finds the account
    before the normalization migration has touched it."""
    variants = {phone_e164, phone_e164[1:]}
    if phone_e164.startswith("+20") and len(phone_e164) == 13:
        local = "0" + phone_e164[3:]
        variants.update({local, "0020" + phone_e164[3:]})
    return sorted(variants)


async def _user_by_phone(session: AsyncSession, phone: str) -> User | None:
    from app.contacts import normalize_phone

    normalized = normalize_phone(phone)
    if normalized is None:
        return None
    result = await session.execute(
        select(User).where(User.phone.in_(phone_variants(normalized)))
    )
    return result.scalars().first()


async def user_by_identifier(
    session: AsyncSession, identifier: str
) -> User | None:
    """Phone-first login lookup; an identifier containing @ is the
    legacy email login, anything else is a phone number."""
    identifier = (identifier or "").strip()
    if "@" in identifier:
        return await _user_by_email(session, identifier)
    return await _user_by_phone(session, identifier)


async def _membership(
    session: AsyncSession, user_id: uuid.UUID, organization_id: uuid.UUID
) -> OrganizationMembership | None:
    result = await session.execute(
        select(OrganizationMembership).where(
            OrganizationMembership.user_id == user_id,
            OrganizationMembership.organization_id == organization_id,
        )
    )
    return result.scalar_one_or_none()


async def super_admin_exists(session: AsyncSession) -> bool:
    result = await session.execute(
        select(User.id).where(User.is_super_admin.is_(True)).limit(1)
    )
    return result.scalar_one_or_none() is not None


# --- registration (RBAC matrix: who may create which roles) --------------

async def register_user(
    session: AsyncSession,
    *,
    email: str | None = None,
    phone: str | None = None,
    password: str,
    full_name: str,
    caller: User | None = None,
    organization_id: uuid.UUID | None = None,
    role: str | None = None,
    is_super_admin: bool = False,
    # Phase 18: the ONE job for an ASSISTANT membership (else None).
    assistant_job: str | None = None,
) -> User:
    """Create a user, optionally as a member of an organization.

    - Unauthenticated: only the FIRST super admin, when none exists yet
      (bootstrap). Anything else is 401.
    - SUPER_ADMIN: may create any user, and members of any organization.
    - ORG_OWNER / ADMIN: may create users inside their OWN organization only,
      with an organization role (never SUPER_ADMIN). Anyone else is 403.
    """
    error = validate_password(password)
    if error is not None:
        raise ApiError(422, "validation_error", error)

    if caller is None:
        # First-run journey: self-registration is closed by design
        # (only the first SUPER_ADMIN bootstraps). Say so plainly —
        # a bare "Authentication required." left a stranger teacher
        # with no idea what to do next. Same message whether or not
        # a super admin already exists (no bootstrap-state leak).
        closed = ApiError(
            401,
            "unauthorized",
            "Self-registration is closed. Ask the platform admin "
            "to create your organization.",
        )
        if (
            not is_super_admin
            or organization_id is not None
            or role is not None
        ):
            raise closed
        if await super_admin_exists(session):
            raise closed
    elif caller.is_super_admin:
        # Phase 15 (RLS): a platform caller works under the platform
        # sentinel until an organization is selected below.
        from app.rls import set_org_context, set_platform_context

        await set_platform_context(session)
        if organization_id is not None and (
            role is None or role not in ORG_ROLES
        ):
            raise ApiError(
                422, "validation_error", "A valid organization role is required."
            )
    else:
        if is_super_admin:
            raise ApiError(
                403,
                "forbidden",
                "Only a platform admin can create a platform admin.",
            )
        if organization_id is None or role is None or role not in ORG_ROLES:
            raise ApiError(
                403,
                "forbidden",
                "Organization members can only create users inside "
                "their own organization.",
            )
        # Phase 15 (RLS): scope the session to the target org before
        # the membership check; a non-member still gets 403 below.
        from app.rls import set_org_context

        await set_org_context(session, organization_id)
        membership = await _membership(session, caller.id, organization_id)
        if membership is None or membership.role not in (
            "ORGANIZATION_OWNER",
            "ADMIN",
        ):
            raise ApiError(
                403,
                "forbidden",
                "You do not have permission to create users in this "
                "organization.",
            )
        if (
            role == "ORGANIZATION_OWNER"
            and membership.role != "ORGANIZATION_OWNER"
        ):
            raise ApiError(
                403,
                "forbidden",
                "Only the organization owner can grant the owner role.",
            )

    if organization_id is not None:
        org = await session.get(Organization, organization_id)
        if org is None:
            raise ApiError(404, "not_found", "Organization not found.")

    # Phase 18: a job belongs to an ASSISTANT membership only.
    if assistant_job is not None:
        from app.tenancy import ASSISTANT_JOBS

        if role != "ASSISTANT" or assistant_job not in ASSISTANT_JOBS:
            raise ApiError(
                422,
                "validation_error",
                "assistant_job is only valid for ASSISTANT members "
                "and must be one of: attendance, grades, fees, all.",
            )

    email = (email or "").strip().lower() or None
    from app.contacts import normalize_phone

    normalized_phone = normalize_phone(phone) if phone else None
    if phone and normalized_phone is None:
        raise ApiError(
            422, "validation_error", "A valid mobile number is required."
        )
    if email is None and normalized_phone is None:
        raise ApiError(
            422,
            "validation_error",
            "A mobile number (or email) is required.",
        )
    if email is not None and await _user_by_email(session, email) is not None:
        raise ApiError(
            409, "conflict", "An account with this email already exists."
        )
    if normalized_phone is not None and (
        await _user_by_phone(session, normalized_phone) is not None
    ):
        raise ApiError(
            409,
            "conflict",
            "An account with this phone number already exists.",
        )

    user = User(
        email=email,
        phone=normalized_phone,
        full_name=full_name,
        password_hash=hash_password(password),
        is_super_admin=is_super_admin,
    )
    session.add(user)
    await session.flush()
    if organization_id is not None:
        session.add(
            OrganizationMembership(
                organization_id=organization_id,
                user_id=user.id,
                role=role,  # type: ignore[arg-type]
                assistant_job=assistant_job,
            )
        )
    await log_audit(
        session,
        action="auth.user_registered",
        actor_user_id=caller.id if caller else None,
        organization_id=organization_id,
        target_type="user",
        target_id=user.id,
        details={
            "email": user.email,
            "phone": user.phone,
            "role": role,
            "is_super_admin": is_super_admin,
        },
    )
    await session.commit()
    await session.refresh(user)
    return user


# --- login / tokens --------------------------------------------------------

async def authenticate(
    session: AsyncSession,
    *,
    password: str,
    identifier: str | None = None,
    email: str | None = None,
) -> User | None:
    """Return the user on success; None on any failure (no enumeration,
    SEC-AUTH-05). A dummy verification keeps the timing uniform.
    Phone number is the primary identifier; email stays as legacy."""
    user = await user_by_identifier(session, identifier or email or "")
    if user is None:
        verify_password(password, _DUMMY_HASH)
        return None
    # Verify BEFORE the is_active check: returning early for an
    # inactive account skipped the Argon2 work and leaked (by
    # timing) that the account exists but is inactive.
    password_ok = verify_password(password, user.password_hash)
    if not user.is_active or not password_ok:
        return None
    return user


async def issue_tokens(session: AsyncSession, *, user: User) -> dict:
    """Create an access token + a fresh refresh-token row (SEC-AUTH-03)."""
    raw, token_hash = new_refresh_token()
    row = RefreshToken(
        user_id=user.id,
        token_hash=token_hash,
        expires_at=datetime.now(UTC)
        + timedelta(days=settings.refresh_token_expire_days),
    )
    session.add(row)
    await session.commit()
    return {
        "access_token": create_access_token(user_id=str(user.id)),
        "refresh_token": raw,
        "token_type": "bearer",
        "expires_in": settings.access_token_expire_minutes * 60,
    }


async def _revoke_token_family(
    session: AsyncSession, start_row: RefreshToken
) -> None:
    """Revoke every token in a rotation chain (SEC-AUTH-08). The family is
    the chain linked by `replaced_by`, walked both ways from the given row."""
    ids: set[uuid.UUID] = set()
    current: RefreshToken | None = start_row
    while current is not None and current.id not in ids:
        ids.add(current.id)
        if current.replaced_by is None:
            break
        current = await session.get(RefreshToken, current.replaced_by)
    current = start_row
    while True:
        prev = (
            await session.execute(
                select(RefreshToken).where(
                    RefreshToken.replaced_by == current.id
                )
            )
        ).scalar_one_or_none()
        if prev is None or prev.id in ids:
            break
        ids.add(prev.id)
        current = prev
    now = datetime.now(UTC)
    for token_id in ids:
        token = await session.get(RefreshToken, token_id)
        if token is not None and token.revoked_at is None:
            token.revoked_at = now


async def refresh_tokens(
    session: AsyncSession, *, raw_refresh_token: str
) -> dict | None:
    """Rotate a refresh token. Returns new tokens, or None on any failure.

    Presenting an already-rotated token is reuse (SEC-AUTH-08): the whole
    token family is revoked and a security event is logged.
    """
    token_hash = hash_token(raw_refresh_token)
    # FOR UPDATE: two concurrent refreshes with the same token must
    # not both rotate (that would mint two live families and defeat
    # reuse detection). The loser waits, then sees rotated_at set.
    result = await session.execute(
        select(RefreshToken)
        .where(RefreshToken.token_hash == token_hash)
        .with_for_update()
    )
    row = result.scalar_one_or_none()
    now = datetime.now(UTC)
    if row is None:
        return None
    # Reuse check FIRST, before revoked/expired: a rotated token
    # replayed after it expired (or after a logout revoked that one
    # row) is still a theft signal — its descendant may be live,
    # since every rotation extends the family by another 30 days.
    if row.rotated_at is not None:
        already_revoked = row.revoked_at is not None
        await _revoke_token_family(session, row)
        if not already_revoked:
            await log_audit(
                session,
                action="auth.refresh_token_reuse",
                actor_user_id=row.user_id,
                target_type="refresh_token",
                target_id=row.id,
                details={"token_id": str(row.id)},
            )
        await session.commit()
        return None
    if row.revoked_at is not None or row.expires_at < now:
        return None
    # A deactivated (or deleted) account must not keep a session
    # alive by rotating forever.
    user = await session.get(User, row.user_id)
    if user is None or not user.is_active:
        return None
    new_raw, new_hash = new_refresh_token()
    new_row = RefreshToken(
        user_id=row.user_id,
        token_hash=new_hash,
        expires_at=now
        + timedelta(days=settings.refresh_token_expire_days),
    )
    session.add(new_row)
    await session.flush()
    row.rotated_at = now
    row.replaced_by = new_row.id
    await session.commit()
    return {
        "access_token": create_access_token(user_id=str(row.user_id)),
        "refresh_token": new_raw,
        "token_type": "bearer",
        "expires_in": settings.access_token_expire_minutes * 60,
    }


async def revoke_refresh_token(
    session: AsyncSession, *, raw_refresh_token: str
) -> bool:
    """Logout: revoke one refresh token (SEC-AUTH-03)."""
    row = (
        await session.execute(
            select(RefreshToken).where(
                RefreshToken.token_hash == hash_token(raw_refresh_token)
            )
        )
    ).scalar_one_or_none()
    if row is None or row.revoked_at is not None:
        return False
    row.revoked_at = datetime.now(UTC)
    await session.commit()
    return True


async def revoke_all_sessions(session: AsyncSession, *, user_id: uuid.UUID) -> None:
    """Revoke every refresh token of a user (password change, SEC-AUTH-03)."""
    rows = (
        await session.execute(
            select(RefreshToken).where(
                RefreshToken.user_id == user_id,
                RefreshToken.revoked_at.is_(None),
            )
        )
    ).scalars().all()
    now = datetime.now(UTC)
    for row in rows:
        row.revoked_at = now
    await session.commit()


# --- change password (gap-audit fix) -------------------------------------

async def change_password(
    session: AsyncSession,
    *,
    user: User,
    current_password: str,
    new_password: str,
    current_refresh_token: str | None = None,
) -> int:
    """Change the caller's own password. Verifies the current
    password (Argon2id), enforces the password policy, rejects
    reusing the current password, revokes every OTHER refresh
    token (other devices must log in again), and audit-logs.
    Returns how many other sessions were revoked.

    The current session survives only when the caller presents its
    refresh token (cookie or body); without one, ALL refresh tokens
    are revoked and the caller logs in again — the safe default.
    Already-issued access tokens stay valid until their short
    (15-minute) expiry; that is the stateless-JWT trade-off,
    unchanged from password reset."""
    if not verify_password(current_password, user.password_hash):
        raise ApiError(401, "unauthorized", "Current password is incorrect.")
    error = validate_password(new_password)
    if error is not None:
        raise ApiError(422, "validation_error", error)
    if verify_password(new_password, user.password_hash):
        raise ApiError(
            422, "validation_error",
            "New password must differ from the current password.",
        )
    keep_hash = (
        hash_token(current_refresh_token)
        if current_refresh_token else None
    )
    rows = (
        await session.execute(
            select(RefreshToken).where(
                RefreshToken.user_id == user.id,
                RefreshToken.revoked_at.is_(None),
            )
        )
    ).scalars().all()
    now = datetime.now(UTC)
    revoked = 0
    for row in rows:
        if keep_hash is not None and row.token_hash == keep_hash:
            continue
        row.revoked_at = now
        revoked += 1
    user.password_hash = hash_password(new_password)
    await log_audit(
        session,
        action="auth.password_changed",
        actor_user_id=user.id,
        target_type="user",
        target_id=user.id,
        details={"other_sessions_revoked": revoked},
    )
    await session.commit()
    return revoked


# --- TOTP login challenge (gap-audit fix) ----------------------------------
# After a correct password for a 2FA-enabled account, login returns
# a short-lived signed challenge instead of session cookies. The
# challenge proves "password step done for this user" and nothing
# else: type claim differs from access tokens, so it can never be
# used as a bearer token (decode_access_token checks the type).

TOTP_CHALLENGE_TYPE = "totp_challenge"
TOTP_CHALLENGE_TTL_SECONDS = 300


def create_totp_challenge(*, user_id: uuid.UUID) -> str:
    import jwt as _jwt

    now = datetime.now(UTC)
    payload = {
        "sub": str(user_id),
        "type": TOTP_CHALLENGE_TYPE,
        "jti": secrets.token_hex(16),
        "iat": now,
        "exp": now + timedelta(seconds=TOTP_CHALLENGE_TTL_SECONDS),
    }
    return _jwt.encode(payload, settings.jwt_secret_key, algorithm="HS256")


def decode_totp_challenge(token: str) -> uuid.UUID | None:
    import jwt as _jwt

    try:
        payload = _jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=["HS256"],
            options={"require": ["exp", "iat", "sub"]},
        )
    except _jwt.PyJWTError:
        return None
    if payload.get("type") != TOTP_CHALLENGE_TYPE:
        return None
    try:
        return uuid.UUID(str(payload["sub"]))
    except (ValueError, TypeError):
        return None


# --- password reset (SEC-AUTH-05, SEC-AUTH-06) ---------------------------

async def mint_password_reset_token(
    session: AsyncSession, *, user: User
) -> tuple[str, datetime]:
    """Mint a single-use, short-lived reset token for ``user``.

    Returns (raw_token, expires_at). Only the hash is stored; the raw
    token is returned ONCE to the caller, who is responsible for
    delivering it only to the account holder (registered contact, or
    an authorized staff member handing it over — see
    organizations.issue_member_password_reset). Issuing burns every
    earlier unused token, so requests cannot stockpile valid tokens.
    Flushes but does NOT commit: the caller owns the transaction (so
    an audit row can land atomically with the token)."""
    now = datetime.now(UTC)
    stale = (
        await session.execute(
            select(PasswordReset).where(
                PasswordReset.user_id == user.id,
                PasswordReset.used_at.is_(None),
            )
        )
    ).scalars().all()
    for old in stale:
        old.used_at = now
    raw = secrets.token_urlsafe(32)
    expires_at = now + timedelta(
        minutes=settings.password_reset_expire_minutes
    )
    session.add(
        PasswordReset(
            user_id=user.id,
            token_hash=hash_token(raw),
            expires_at=expires_at,
        )
    )
    await session.flush()
    return raw, expires_at


async def request_password_reset(
    session: AsyncSession, *, email: str
) -> str | None:
    """Create a single-use, short-lived reset token. Returns the raw token
    (to be sent to the registered contact only) or None when no active
    account exists — the endpoint always answers the same way."""
    user = await _user_by_email(session, email)
    if user is None or not user.is_active:
        return None
    raw, _expires_at = await mint_password_reset_token(session, user=user)
    await session.commit()
    return raw


async def confirm_password_reset(
    session: AsyncSession, *, raw_token: str, new_password: str
) -> bool:
    """Consume a reset token and set the new password. Single-use; also
    revokes all sessions (SEC-AUTH-03)."""
    error = validate_password(new_password)
    if error is not None:
        raise ApiError(422, "validation_error", error)
    # FOR UPDATE: single-use must hold under concurrent confirms.
    row = (
        await session.execute(
            select(PasswordReset)
            .where(PasswordReset.token_hash == hash_token(raw_token))
            .with_for_update()
        )
    ).scalar_one_or_none()
    now = datetime.now(UTC)
    if row is None or row.used_at is not None or row.expires_at < now:
        return False
    user = await session.get(User, row.user_id)
    if user is None or not user.is_active:
        return False
    row.used_at = now
    user.password_hash = hash_password(new_password)
    await log_audit(
        session,
        action="auth.password_reset_confirmed",
        actor_user_id=user.id,
        target_type="user",
        target_id=user.id,
        details={},
    )
    await session.commit()
    await revoke_all_sessions(session, user_id=user.id)
    return True


# --- SUPER_ADMIN support mode (RBAC rule 5, D-008) -----------------------

async def grant_support(
    session: AsyncSession,
    *,
    super_admin: User,
    organization_id: uuid.UUID,
    duration_minutes: int,
    reason: str,
) -> dict:
    """Grant time-limited support access to one organization. Recorded in
    audit_logs with start/end; never open-ended."""
    if not super_admin.is_super_admin:
        raise ApiError(
            403, "forbidden", "Only a platform admin can grant support access."
        )
    if (
        duration_minutes < 1
        or duration_minutes > settings.support_max_duration_minutes
    ):
        raise ApiError(
            422,
            "validation_error",
            "Support duration must be between 1 and "
            f"{settings.support_max_duration_minutes} minutes.",
        )
    # Phase 15 (RLS): the org lookup below runs under the platform
    # sentinel (a SUPER_ADMIN has no org context of their own).
    from app.rls import set_platform_context

    await set_platform_context(session)
    org = await session.get(Organization, organization_id)
    if org is None:
        raise ApiError(404, "not_found", "Organization not found.")
    now = datetime.now(UTC)
    ends_at = now + timedelta(minutes=duration_minutes)
    await log_audit(
        session,
        action="support_access_granted",
        actor_user_id=super_admin.id,
        organization_id=organization_id,
        target_type="organization",
        target_id=organization_id,
        details={
            "starts_at": now.isoformat(),
            "ends_at": ends_at.isoformat(),
            "reason": reason,
        },
    )
    await session.commit()
    return {
        "organization_id": organization_id,
        "granted_by": super_admin.id,
        "starts_at": now,
        "ends_at": ends_at,
    }


async def revoke_support(
    session: AsyncSession,
    *,
    super_admin: User,
    organization_id: uuid.UUID,
    reason: str | None = None,
) -> None:
    if not super_admin.is_super_admin:
        raise ApiError(
            403, "forbidden", "Only a platform admin can revoke support access."
        )
    # Phase 15 (RLS): see grant_support — platform sentinel for the
    # org lookup.
    from app.rls import set_platform_context

    await set_platform_context(session)
    org = await session.get(Organization, organization_id)
    if org is None:
        raise ApiError(404, "not_found", "Organization not found.")
    await log_audit(
        session,
        action="support_access_revoked",
        actor_user_id=super_admin.id,
        organization_id=organization_id,
        target_type="organization",
        target_id=organization_id,
        details={"reason": reason or ""},
    )
    await session.commit()


async def is_support_active(
    session: AsyncSession,
    *,
    super_admin_id: uuid.UUID,
    organization_id: uuid.UUID,
) -> bool:
    """True only when the latest support event for this admin+org is a grant
    whose end time has not passed (auto-expiring)."""
    # Phase 15 (RLS): the grant row is found via the actor clause of
    # the audit_logs policy, so the user context must be this admin —
    # this also makes the check work when called directly (tests),
    # not only through an HTTP request.
    from app.rls import set_user_context

    await set_user_context(session, super_admin_id)
    row = (
        await session.execute(
            select(AuditLog)
            .where(
                AuditLog.organization_id == organization_id,
                AuditLog.actor_user_id == super_admin_id,
                AuditLog.action.in_(
                    ["support_access_granted", "support_access_revoked"]
                ),
            )
            .order_by(AuditLog.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    if row is None or row.action != "support_access_granted":
        return False
    ends_at = (row.details or {}).get("ends_at")
    if not ends_at:
        return False
    end = datetime.fromisoformat(ends_at)
    if end.tzinfo is None:
        end = end.replace(tzinfo=UTC)
    return datetime.now(UTC) < end


async def support_status(
    session: AsyncSession,
    *,
    super_admin_id: uuid.UUID,
    organization_id: uuid.UUID,
) -> dict:
    # Phase 15 (RLS): same actor-clause requirement as
    # is_support_active — set the user context first.
    from app.rls import set_user_context

    await set_user_context(session, super_admin_id)
    row = (
        await session.execute(
            select(AuditLog)
            .where(
                AuditLog.organization_id == organization_id,
                AuditLog.actor_user_id == super_admin_id,
                AuditLog.action.in_(
                    ["support_access_granted", "support_access_revoked"]
                ),
            )
            .order_by(AuditLog.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    active = False
    ends_at = None
    granted_by = None
    if row is not None and row.action == "support_access_granted":
        details = row.details or {}
        ends_at = details.get("ends_at")
        if ends_at:
            end = datetime.fromisoformat(ends_at)
            if end.tzinfo is None:
                end = end.replace(tzinfo=UTC)
            active = datetime.now(UTC) < end
            granted_by = row.actor_user_id
    return {
        "organization_id": organization_id,
        "support_active": active,
        "granted_by": granted_by,
        "ends_at": ends_at,
    }


async def super_admin_has_support(
    session: AsyncSession, *, user: User, organization_id: uuid.UUID
) -> bool:
    """Can this SUPER_ADMIN touch this org's teaching data right now?
    Only with an active, time-limited support grant (RBAC rule 5)."""
    if not user.is_super_admin:
        return False
    return await is_support_active(
        session, super_admin_id=user.id, organization_id=organization_id
    )


# --- FastAPI dependencies (SEC-AUTHZ-01: enforced in the backend) --------

async def get_current_user(
    request: Request, session: AsyncSession = Depends(get_session)
) -> User:
    # Phase 17 Step 8 (D-03, dual support): the access token comes
    # from the Authorization header when present (non-browser clients:
    # tests, scripts — a header is not ambient, so a malicious site
    # cannot forge it), otherwise from the httpOnly cookie (the
    # browser). A cookie-authenticated WRITE must also carry a valid
    # CSRF token (see app/cookies.py) — the cookie is sent
    # automatically, so without that check any site could trigger an
    # authenticated write. Reads need no CSRF token.
    from app.cookies import ACCESS_COOKIE, WRITE_METHODS, ensure_csrf

    auth = request.headers.get("Authorization", "")
    token: str | None = None
    via_cookie = False
    if auth.lower().startswith("bearer "):
        token = auth[7:].strip()
    else:
        cookie_token = request.cookies.get(ACCESS_COOKIE)
        if cookie_token:
            token = cookie_token
            via_cookie = True
    if not token:
        raise ApiError(401, "unauthorized", "Authentication required.")
    if via_cookie and request.method in WRITE_METHODS:
        ensure_csrf(request)
    payload = None
    from app.security import decode_access_token

    payload = decode_access_token(token)
    if payload is None:
        raise ApiError(401, "unauthorized", "Invalid or expired token.")
    try:
        user_id = uuid.UUID(payload["sub"])
    except (KeyError, ValueError):
        raise ApiError(401, "unauthorized", "Invalid or expired token.")
    user = await session.get(User, user_id)
    if user is None or not user.is_active:
        raise ApiError(401, "unauthorized", "Invalid or expired token.")
    # Phase 15 (RLS): the user context lets user-keyed tables
    # (memberships, student/guardian links, notifications, audit
    # actor rows) resolve the caller's own rows before an org is
    # selected. Set on every authenticated request.
    from app.rls import set_user_context

    await set_user_context(session, user.id)
    return user


async def require_super_admin(
    user: User = Depends(get_current_user),
) -> User:
    if not user.is_super_admin:
        raise ApiError(
            403, "forbidden", "This action requires a platform admin."
        )
    return user


async def require_org_access(
    session: AsyncSession,
    user: User,
    organization_id: uuid.UUID,
    allowed_roles: set[str],
) -> OrganizationMembership:
    """The organization comes from the caller's membership, never from the
    request (SEC-AUTHZ-03). Raises a generic 403 whether the org exists or
    not (API spec §3 rule 3)."""
    # Phase 15 (RLS): scope the session to the claimed org BEFORE the
    # membership lookup. RLS only narrows visibility to that org; the
    # membership check below still 403s a non-member, so setting the
    # context first leaks nothing.
    from app.rls import set_org_context

    await set_org_context(session, organization_id)
    membership = await _membership(session, user.id, organization_id)
    if membership is None or membership.role not in allowed_roles:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission for this organization.",
        )
    return membership


def require_org_role(*roles: str):
    """Dependency factory for path-based org endpoints (Phase 5+):
    `Depends(require_org_role("ORGANIZATION_OWNER", "ADMIN"))`."""

    async def _dep(
        organization_id: uuid.UUID,
        user: User = Depends(get_current_user),
        session: AsyncSession = Depends(get_session),
    ) -> OrganizationMembership:
        return await require_org_access(session, user, organization_id, set(roles))

    return _dep


def rate_limit_dependency(operation: str):
    """Dependency factory for expensive operations (Phase 15, D-02):
    ``Depends(rate_limit_dependency("import_students"))`` allows 60
    calls per minute per authenticated user, else 429. The import is
    lazy because auth.py is imported by security.py's callers; the
    check itself lives in app.security."""

    def _dep(user: User = Depends(get_current_user)) -> None:
        from app.security import check_operation_rate_limit

        check_operation_rate_limit(operation, str(user.id))

    return _dep
