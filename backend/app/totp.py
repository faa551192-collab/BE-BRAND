"""TOTP two-factor authentication (gap-audit fix) — RFC 6238.

For owner/admin/super-admin accounts (the accounts that can move
money and see every student). Pure stdlib HOTP/TOTP (HMAC-SHA1,
30-second step, 6 digits, ±1 step clock-skew window) — no new
dependency for the algorithm itself. The secret is stored
Fernet-encrypted (``cryptography``, already present via pywebpush
and now pinned) with a key derived from the server secret, so a
database leak alone does not reveal live TOTP secrets.

HONEST LIMITS:
- Rotating JWT_SECRET_KEY (or TOTP_ENCRYPTION_SECRET when set)
  makes stored secrets undecryptable — affected users must
  re-enroll. Set a dedicated TOTP_ENCRYPTION_SECRET in production
  so JWT rotation stays independent.
- Recovery codes are the only fallback when the authenticator app
  is lost (8 codes, shown once at enroll, stored hashed,
  single-use). There is no SMS/email fallback by design.
- Enrollment is opt-in per user; the platform does not force 2FA
  on existing owners (that is an owner policy decision — the
  status endpoint makes adoption visible).
"""

import base64
import hashlib
import hmac
import secrets
import struct
import time
import uuid
from datetime import datetime, timezone
from urllib.parse import quote

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit import log_audit
from app.config import settings
from app.errors import ApiError
from app.models import OrganizationMembership, User, UserTotp
from app.security import hash_token, verify_password

_STEP_SECONDS = 30
_DIGITS = 6
_RECOVERY_CODE_COUNT = 8
# Roles allowed to enroll: the money/admin accounts.
_ELIGIBLE_ROLES = {"ORGANIZATION_OWNER", "ADMIN"}


# --- RFC 4226/6238 core ------------------------------------------------------

def totp_at(secret_b32: str, timestamp: float) -> str:
    """The 6-digit TOTP code for a base32 secret at a Unix time."""
    counter = int(timestamp // _STEP_SECONDS)
    return _hotp(secret_b32, counter)


def _hotp(secret_b32: str, counter: int) -> str:
    key = base64.b32decode(secret_b32)
    digest = hmac.new(
        key, struct.pack(">Q", counter), hashlib.sha1
    ).digest()
    offset = digest[-1] & 0x0F
    value = struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7FFFFFFF
    return f"{value % (10 ** _DIGITS):0{_DIGITS}d}"


def _matching_counter(secret_b32: str, code: str,
                      now: float | None = None) -> int | None:
    """The counter a code matches within ±1 step, else None.
    Constant-time comparison per candidate."""
    if not code or not code.isdigit() or len(code) != _DIGITS:
        return None
    current = int((now if now is not None else time.time()) // _STEP_SECONDS)
    for counter in (current - 1, current, current + 1):
        if hmac.compare_digest(_hotp(secret_b32, counter), code):
            return counter
    return None


# --- secret encryption at rest ------------------------------------------------

def _fernet():
    from cryptography.fernet import Fernet

    material = (
        getattr(settings, "totp_encryption_secret", None)
        or settings.jwt_secret_key
    )
    key = base64.urlsafe_b64encode(
        hashlib.sha256(f"be-brand-totp-v1:{material}".encode()).digest()
    )
    return Fernet(key)


def _encrypt_secret(secret_b32: str) -> str:
    return _fernet().encrypt(secret_b32.encode()).decode()


def _decrypt_secret(encrypted: str) -> str | None:
    try:
        return _fernet().decrypt(encrypted.encode()).decode()
    except Exception:
        return None


# --- eligibility / status -----------------------------------------------------

async def is_eligible(session: AsyncSession, user: User) -> bool:
    """Super admins always; org OWNER/ADMIN in any org. Students,
    parents, teachers and assistants cannot enroll (their accounts
    cannot move money; 2FA friction belongs on admin accounts)."""
    if user.is_super_admin:
        return True
    row = (
        await session.execute(
            select(OrganizationMembership.id).where(
                OrganizationMembership.user_id == user.id,
                OrganizationMembership.role.in_(_ELIGIBLE_ROLES),
            ).limit(1)
        )
    ).scalar_one_or_none()
    return row is not None


async def _row(
    session: AsyncSession, user_id: uuid.UUID, *, for_update: bool = False
) -> UserTotp | None:
    stmt = select(UserTotp).where(UserTotp.user_id == user_id)
    if for_update:
        # Serialize code consumption: two concurrent requests with
        # the same TOTP/recovery code must not both pass before
        # either commits the consumed counter/hash.
        stmt = stmt.with_for_update()
    return (await session.execute(stmt)).scalar_one_or_none()


async def totp_status(session: AsyncSession, *, user: User) -> dict:
    row = await _row(session, user.id)
    return {
        "enabled": bool(row and row.enabled),
        "pending": bool(row and not row.enabled),
        "eligible": await is_eligible(session, user),
    }


async def is_totp_enabled(session: AsyncSession, user_id: uuid.UUID) -> bool:
    row = await _row(session, user_id)
    return bool(row and row.enabled)


# --- enroll / confirm / disable ------------------------------------------------

async def enroll(
    session: AsyncSession, *, user: User, password: str
) -> dict:
    """Start (or restart a pending) enrollment. Returns the secret
    + otpauth URI + recovery codes ONCE — they are never readable
    again. 403 when not eligible, 409 when already enabled
    (disable first, with password + code). The current password is
    required: a stolen session alone must not be able to enroll an
    attacker's authenticator and lock the owner out."""
    if not await is_eligible(session, user):
        raise ApiError(
            403, "forbidden",
            "Two-factor authentication is for owner/admin accounts.",
        )
    if not verify_password(password or "", user.password_hash):
        raise ApiError(401, "unauthorized", "Invalid password.")
    row = await _row(session, user.id, for_update=True)
    if row is not None and row.enabled:
        raise ApiError(
            409, "conflict",
            "Two-factor authentication is already enabled. "
            "Disable it first to re-enroll.",
        )
    secret = base64.b32encode(secrets.token_bytes(20)).decode()
    recovery_codes = [
        "-".join(
            secrets.token_hex(2).upper() for _ in range(3)
        )
        for _ in range(_RECOVERY_CODE_COUNT)
    ]
    hashes = [hash_token(c.replace("-", "")) for c in recovery_codes]
    if row is None:
        row = UserTotp(user_id=user.id, secret_encrypted="",
                       recovery_code_hashes=[])
        session.add(row)
    row.secret_encrypted = _encrypt_secret(secret)
    row.enabled = False
    row.confirmed_at = None
    row.last_used_counter = None
    row.recovery_code_hashes = hashes
    await log_audit(
        session, action="auth.totp_enroll_started",
        actor_user_id=user.id, target_type="user", target_id=user.id,
        details={},
    )
    await session.commit()
    issuer = quote("Be Brand")
    label = quote(f"Be Brand:{user.email}")
    uri = (
        f"otpauth://totp/{label}?secret={secret}"
        f"&issuer={issuer}&digits={_DIGITS}&period={_STEP_SECONDS}"
    )
    # QR as SVG (segno, already a dependency for student QR cards)
    # so the enrollment UI needs no QR library of its own. The SVG
    # encodes the same otpauth URI — it is shown once, to the
    # enrolling user only, exactly like the secret.
    import io

    import segno

    buf = io.BytesIO()
    segno.make(uri, error="m").save(buf, kind="svg", scale=6)
    return {
        "secret": secret,
        "otpauth_uri": uri,
        "qr_svg": buf.getvalue().decode("utf-8"),
        "recovery_codes": recovery_codes,
    }


async def _verify_and_consume(
    session: AsyncSession, row: UserTotp, code: str
) -> bool:
    """Verify a TOTP or recovery code and consume it (replay-proof:
    a TOTP counter is accepted once, a recovery code once).
    Flushes; caller commits."""
    code = (code or "").strip()
    secret = _decrypt_secret(row.secret_encrypted)
    if secret is not None:
        counter = _matching_counter(secret, code)
        if counter is not None:
            if (
                row.last_used_counter is not None
                and counter <= row.last_used_counter
            ):
                return False  # replay inside the validity window
            row.last_used_counter = counter
            await session.flush()
            return True
    # Recovery code fallback (dashes optional, case-insensitive).
    normalized = code.replace("-", "").replace(" ", "").upper()
    if normalized:
        digest = hash_token(normalized)
        hashes = list(row.recovery_code_hashes or [])
        for stored in hashes:
            if hmac.compare_digest(stored, digest):
                hashes.remove(stored)
                row.recovery_code_hashes = hashes
                await session.flush()
                return True
    return False


async def confirm(session: AsyncSession, *, user: User, code: str) -> dict:
    """Prove possession of the authenticator and enable 2FA."""
    row = await _row(session, user.id, for_update=True)
    if row is None:
        raise ApiError(
            409, "conflict", "No two-factor enrollment in progress."
        )
    if row.enabled:
        raise ApiError(
            409, "conflict",
            "Two-factor authentication is already enabled.",
        )
    if not await _verify_and_consume(session, row, code):
        await session.rollback()
        raise ApiError(401, "unauthorized", "Invalid code.")
    row.enabled = True
    row.confirmed_at = datetime.now(timezone.utc)
    await log_audit(
        session, action="auth.totp_enabled",
        actor_user_id=user.id, target_type="user", target_id=user.id,
        details={},
    )
    await session.commit()
    return {"enabled": True}


async def disable(
    session: AsyncSession, *, user: User, password: str, code: str
) -> dict:
    """Turn 2FA off — requires the account password AND a valid
    code, so a stolen session alone cannot strip it."""
    row = await _row(session, user.id, for_update=True)
    if row is None or not row.enabled:
        raise ApiError(
            409, "conflict",
            "Two-factor authentication is not enabled.",
        )
    if not verify_password(password, user.password_hash):
        raise ApiError(401, "unauthorized", "Invalid password or code.")
    if not await _verify_and_consume(session, row, code):
        await session.rollback()
        raise ApiError(401, "unauthorized", "Invalid password or code.")
    await session.delete(row)
    await log_audit(
        session, action="auth.totp_disabled",
        actor_user_id=user.id, target_type="user", target_id=user.id,
        details={},
    )
    await session.commit()
    return {"enabled": False}


async def verify_login_code(
    session: AsyncSession, *, user_id: uuid.UUID, code: str
) -> bool:
    """Second login step: verify + consume a code for an enabled
    enrollment. Commits the consumption."""
    row = await _row(session, user_id, for_update=True)
    if row is None or not row.enabled:
        return False
    ok = await _verify_and_consume(session, row, code)
    if ok:
        await session.commit()
    else:
        await session.rollback()
    return ok
