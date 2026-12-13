"""WhatsApp one-time codes (OTP) — forgot password + activation.

Owner spec (Dec 11, roadmap step 7): a user who forgot their
password requests a 6-digit code on the WhatsApp number linked to
their account, enters it, and sets a new password; a new account
verifies its WhatsApp number the same way to activate it. OWNER
DECISION: the code is sent from the user's ORGANIZATION's own
connected WhatsApp number (resolved from their memberships /
student / guardian links, app/whatsapp_config.py) — there is no
platform sender. When that org has not connected WhatsApp (or the
user belongs to no org), this service is honestly OFF for them:
no code is minted outside development, and the public response
never pretends a code was sent to a real phone (it is the same
uniform sentence either way, see below).

Security rules (Dec 11 review, all enforced here):
- Uniform response: the request endpoint answers the identical
  body whether the number has an account, is rate-limited, or
  WhatsApp is off — no account enumeration. Sending happens in a
  background task after the response (routers/auth.py), so Meta's
  latency cannot leak existence either.
- Hashed storage: only an HMAC-SHA256 of the code (keyed with a
  server secret, bound to purpose+user+phone) is stored — a DB
  leak reveals no live code and cannot brute-force 6 digits
  offline. The code is never logged.
- Short expiry (10 min), single-use, attempt-capped (5 wrong
  tries burn the code), and issuing a new code burns earlier ones.
- Rate limits counted in the DATABASE (whatsapp_otp_requests),
  never in process memory: per phone+purpose (3 / 15 min, 60s
  resend cooldown), per IP (10 / hour), plus a failed-verify cap.
  The ledger stores only HMAC hashes of phone/IP.
- Opt-in: an OTP is user-initiated authentication, not marketing —
  requesting a code to your own linked number IS the consent for
  that one message, so no notification-preference opt-in is
  required (a parent who opted out of fee reminders must still be
  able to reset their password). Utility templates (absence, fees,
  receipts) keep their separate opt-in enforcement in app/jobs.py.
  There is deliberately NO manual wa.me fallback for OTPs.
"""

import hashlib
import hmac
import logging
import secrets
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit import log_audit
from app.config import settings
from app.contacts import normalize_phone
from app.errors import ApiError
from app.messaging import (
    ProviderError,
    ProviderMisconfigured,
    log_only_allowed,
)
from app.models import User, WhatsappOtpCode, WhatsappOtpRequest
from app.security import hash_password, validate_password

logger = logging.getLogger("bebrand.otp")

PURPOSES = {"password_reset", "account_activation"}
TEMPLATE_BY_PURPOSE = {
    "password_reset": "be_otp_password_reset",
    "account_activation": "be_otp_account_activation",
}
# Failed verifications per phone+purpose inside the request window
# before verification itself is refused for a while.
MAX_VERIFY_FAILURES_PER_PHONE = 10

UNIFORM_REQUEST_RESPONSE = {
    "status": "ok",
    "message": (
        "If this number is linked to an account, a verification "
        "code has been sent on WhatsApp."
    ),
}


def uniform_request_response() -> dict:
    """The ONLY body the OTP request endpoints return — identical
    for existing accounts, unknown numbers, rate limits, and the
    provider-off state (no enumeration)."""
    return dict(UNIFORM_REQUEST_RESPONSE)


def _hmac_key() -> bytes:
    secret = (settings.otp_hmac_secret or "").strip()
    if not secret:
        # Domain-separated derivation from the JWT secret, so an OTP
        # HMAC can never be confused with a token signature.
        secret = hashlib.sha256(
            f"be-brand-otp-v1:{settings.jwt_secret_key}".encode()
        ).hexdigest()
    return secret.encode()


def _hmac_hex(value: str) -> str:
    return hmac.new(_hmac_key(), value.encode(), hashlib.sha256).hexdigest()


def _code_hmac(*, purpose: str, user_id: uuid.UUID, phone: str, code: str) -> str:
    return _hmac_hex(f"code:{purpose}:{user_id}:{phone}:{code}")


def _phone_variants(phone_e164: str) -> list[str]:
    """Stored forms users.phone may hold for one number (typed at
    enrollment in any Egyptian format), so lookup finds the account
    without scanning every user."""
    variants = {phone_e164, phone_e164[1:]}
    if phone_e164.startswith("+20") and len(phone_e164) == 13:
        local = "0" + phone_e164[3:]
        variants.update({local, "0020" + phone_e164[3:]})
    return sorted(variants)


async def _user_by_phone(
    session: AsyncSession, phone_e164: str
) -> User | None:
    rows = (
        await session.execute(
            select(User).where(User.phone.in_(_phone_variants(phone_e164)))
        )
    ).scalars().all()
    for user in rows:
        if normalize_phone(user.phone) == phone_e164:
            return user
    return None


async def _ledger_count(
    session: AsyncSession,
    *,
    kind: str,
    since: datetime,
    phone_hash: str | None = None,
    ip_hash: str | None = None,
    purpose: str | None = None,
) -> int:
    stmt = select(func.count()).select_from(WhatsappOtpRequest).where(
        WhatsappOtpRequest.kind == kind,
        WhatsappOtpRequest.created_at >= since,
    )
    if phone_hash is not None:
        stmt = stmt.where(WhatsappOtpRequest.phone_hash == phone_hash)
    if ip_hash is not None:
        stmt = stmt.where(WhatsappOtpRequest.ip_hash == ip_hash)
    if purpose is not None:
        stmt = stmt.where(WhatsappOtpRequest.purpose == purpose)
    return int((await session.execute(stmt)).scalar_one())


@dataclass
class PreparedOtp:
    """Internal result of prepare_otp — NEVER returned to clients
    (it would enumerate accounts). ``code`` exists only in memory
    between minting and dispatch, and only when issued."""

    internal_status: str  # issued|no_account|invalid_phone|rate_limited|provider_off
    purpose: str
    otp_id: uuid.UUID | None = None
    phone_e164: str | None = None
    code: str | None = None
    # The org whose own WhatsApp number sends this code (resolved
    # from the user; None = no org / dev log-only).
    organization_id: uuid.UUID | None = None


async def prepare_otp(
    session: AsyncSession,
    *,
    phone: str,
    purpose: str,
    client_ip: str,
    provider=None,
) -> PreparedOtp:
    """Mint (or refuse to mint) a code. ``provider`` is for tests
    ONLY (a fake); production passes None and the honest provider
    state decides — with WhatsApp keys pending and log-only not
    allowed, nothing is minted (``provider_off``)."""
    if purpose not in PURPOSES:
        raise ValueError(f"unknown OTP purpose: {purpose}")
    now = datetime.now(timezone.utc)
    phone_e164 = normalize_phone(phone)
    phone_hash = _hmac_hex(f"phone:{phone_e164 or (phone or '').strip()}")
    ip_hash = _hmac_hex(f"ip:{client_ip or 'unknown'}")

    # DB-counted rate limits, checked before any account lookup so
    # probing unknown numbers is limited exactly like real ones.
    phone_window = now - timedelta(
        minutes=settings.otp_request_window_minutes
    )
    ip_window = now - timedelta(minutes=settings.otp_ip_window_minutes)
    phone_count = await _ledger_count(
        session, kind="request", since=phone_window,
        phone_hash=phone_hash, purpose=purpose,
    )
    ip_count = await _ledger_count(
        session, kind="request", since=ip_window, ip_hash=ip_hash,
    )
    last_request_at = (
        await session.execute(
            select(func.max(WhatsappOtpRequest.created_at)).where(
                WhatsappOtpRequest.kind == "request",
                WhatsappOtpRequest.phone_hash == phone_hash,
                WhatsappOtpRequest.purpose == purpose,
            )
        )
    ).scalar_one()
    cooldown = timedelta(seconds=settings.otp_resend_cooldown_seconds)
    if (
        phone_count >= settings.otp_max_requests_per_phone
        or ip_count >= settings.otp_max_requests_per_ip
        or (last_request_at is not None and now - last_request_at < cooldown)
    ):
        # No ledger row for a refused request: recording it would
        # let an attacker extend the victim's lockout forever.
        return PreparedOtp("rate_limited", purpose)
    session.add(
        WhatsappOtpRequest(
            phone_hash=phone_hash, ip_hash=ip_hash,
            purpose=purpose, kind="request",
        )
    )
    await session.commit()

    if phone_e164 is None:
        return PreparedOtp("invalid_phone", purpose)
    user = await _user_by_phone(session, phone_e164)
    if user is None or not user.is_active:
        return PreparedOtp("no_account", purpose)
    # Per-org routing: the code sends from the user's organization's
    # own connected WhatsApp number. Resolved server-side from
    # memberships/links — never from the request.
    from app.whatsapp_config import (
        organization_can_send,
        resolve_organization_for_user,
    )

    organization_id = await resolve_organization_for_user(
        session, user.id
    )
    if provider is None and not await organization_can_send(
        session, organization_id,
        template=TEMPLATE_BY_PURPOSE[purpose],
    ):
        # Honest OFF state (org disconnected/pending/error, template
        # not approved in its WABA, or no org at all): in
        # development log-only still mints so the flow is testable,
        # and dispatch records delivery_status='log_only' — never
        # 'sent'. Outside dev, no code is minted at all.
        if not log_only_allowed():
            return PreparedOtp(
                "provider_off", purpose,
                organization_id=organization_id,
            )

    # Only the newest code stays live.
    stale = (
        await session.execute(
            select(WhatsappOtpCode).where(
                WhatsappOtpCode.user_id == user.id,
                WhatsappOtpCode.purpose == purpose,
                WhatsappOtpCode.consumed_at.is_(None),
            )
        )
    ).scalars().all()
    for old in stale:
        old.consumed_at = now
    code = f"{secrets.randbelow(1_000_000):06d}"
    row = WhatsappOtpCode(
        user_id=user.id,
        organization_id=organization_id,
        phone_e164=phone_e164,
        purpose=purpose,
        code_hmac=_code_hmac(
            purpose=purpose, user_id=user.id, phone=phone_e164, code=code
        ),
        expires_at=now + timedelta(minutes=settings.otp_expire_minutes),
    )
    session.add(row)
    await session.commit()
    return PreparedOtp(
        "issued", purpose, otp_id=row.id, phone_e164=phone_e164,
        code=code, organization_id=organization_id,
    )


async def dispatch_otp(
    prepared: PreparedOtp,
    *,
    provider=None,
    session: AsyncSession | None = None,
) -> str:
    """Send a minted code and record the honest delivery outcome.
    Runs in a background task from the HTTP endpoints (uniform
    response timing). Returns the delivery_status recorded."""
    if prepared.internal_status != "issued" or prepared.otp_id is None:
        return prepared.internal_status
    own_session = session is None
    if own_session:
        from app.db import AsyncSessionLocal

        session = AsyncSessionLocal()
    try:
        row = await session.get(WhatsappOtpCode, prepared.otp_id)
        if row is None:
            return "failed"
        chosen = provider if provider is not None else None
        try:
            if chosen is None:
                # Route via the org recorded at mint time (its own
                # connected number; disconnected by then = honest
                # provider_off, never a platform fallback).
                from app.whatsapp_config import (
                    provider_for_organization,
                )

                chosen = await provider_for_organization(
                    session,
                    prepared.organization_id
                    or row.organization_id,
                    template=TEMPLATE_BY_PURPOSE[prepared.purpose],
                )
            result = await chosen.send(
                to=prepared.phone_e164,
                template=TEMPLATE_BY_PURPOSE[prepared.purpose],
                params={"code": prepared.code or ""},
            )
        except ProviderMisconfigured:
            row.delivery_status = "provider_off"
            await session.commit()
            logger.error("WhatsApp OTP dispatch refused: provider off")
            return "provider_off"
        except ProviderError as exc:
            row.delivery_status = "failed"
            await session.commit()
            logger.error(
                "WhatsApp OTP dispatch failed",
                extra={"error": str(exc)[:300]},
            )
            return "failed"
        if getattr(chosen, "name", "") == "log_only":
            # Dev-only fake: recorded as log_only, never as sent.
            row.delivery_status = "log_only"
        else:
            row.delivery_status = "sent"
            row.provider_message_id = result.get("provider_message_id")
        await session.commit()
        return row.delivery_status
    finally:
        if own_session:
            await session.close()


async def request_otp(
    session: AsyncSession,
    *,
    phone: str,
    purpose: str,
    client_ip: str,
    provider=None,
) -> PreparedOtp:
    """Prepare + dispatch in one call (tests / non-HTTP callers).
    HTTP endpoints use prepare + background dispatch instead."""
    prepared = await prepare_otp(
        session, phone=phone, purpose=purpose,
        client_ip=client_ip, provider=provider,
    )
    await dispatch_otp(prepared, provider=provider, session=session)
    return prepared


async def verify_otp(
    session: AsyncSession,
    *,
    phone: str,
    purpose: str,
    code: str,
    client_ip: str,
) -> User | None:
    """Check a code. Returns the user on success (code consumed),
    None on ANY failure — wrong/expired/burned/unknown number are
    indistinguishable to the caller."""
    if purpose not in PURPOSES:
        raise ValueError(f"unknown OTP purpose: {purpose}")
    now = datetime.now(timezone.utc)
    phone_e164 = normalize_phone(phone)
    phone_hash = _hmac_hex(f"phone:{phone_e164 or (phone or '').strip()}")
    ip_hash = _hmac_hex(f"ip:{client_ip or 'unknown'}")
    failures = await _ledger_count(
        session, kind="verify_failed",
        since=now - timedelta(minutes=settings.otp_request_window_minutes),
        phone_hash=phone_hash, purpose=purpose,
    )

    async def _fail() -> None:
        session.add(
            WhatsappOtpRequest(
                phone_hash=phone_hash, ip_hash=ip_hash,
                purpose=purpose, kind="verify_failed",
            )
        )
        await session.commit()
        return None

    if failures >= MAX_VERIFY_FAILURES_PER_PHONE or phone_e164 is None:
        # Dummy compare so the refusal path does similar work.
        hmac.compare_digest(_hmac_hex("dummy"), _hmac_hex("dummy2"))
        return await _fail()
    user = await _user_by_phone(session, phone_e164)
    if user is None or not user.is_active:
        hmac.compare_digest(_hmac_hex("dummy"), _hmac_hex("dummy2"))
        return await _fail()
    row = (
        await session.execute(
            select(WhatsappOtpCode)
            .where(
                WhatsappOtpCode.user_id == user.id,
                WhatsappOtpCode.purpose == purpose,
                WhatsappOtpCode.phone_e164 == phone_e164,
                WhatsappOtpCode.consumed_at.is_(None),
            )
            .order_by(WhatsappOtpCode.created_at.desc())
            .with_for_update()
        )
    ).scalars().first()
    if row is None or row.expires_at < now:
        if row is not None:
            row.consumed_at = now  # expired: burn it
        return await _fail()
    if row.attempts >= settings.otp_max_verify_attempts:
        row.consumed_at = now
        return await _fail()
    expected = _code_hmac(
        purpose=purpose, user_id=user.id, phone=phone_e164,
        code=(code or "").strip(),
    )
    if not hmac.compare_digest(expected, row.code_hmac):
        row.attempts += 1
        if row.attempts >= settings.otp_max_verify_attempts:
            row.consumed_at = now  # burned: even the right code dies
        return await _fail()
    row.consumed_at = now
    await session.commit()
    return user


async def confirm_password_reset_otp(
    session: AsyncSession,
    *,
    phone: str,
    code: str,
    new_password: str,
    client_ip: str,
) -> bool:
    """Forgot-password completion: valid code -> new password,
    all sessions revoked (SEC-AUTH-03), audit-logged. A weak new
    password is refused BEFORE the code is checked, so it does not
    consume the code."""
    error = validate_password(new_password)
    if error is not None:
        raise ApiError(422, "validation_error", error)
    user = await verify_otp(
        session, phone=phone, purpose="password_reset",
        code=code, client_ip=client_ip,
    )
    if user is None:
        return False
    user.password_hash = hash_password(new_password)
    await log_audit(
        session,
        action="auth.password_reset_otp_confirmed",
        actor_user_id=user.id,
        target_type="user",
        target_id=user.id,
        details={"channel": "whatsapp_otp"},
    )
    await session.commit()
    from app.auth import revoke_all_sessions

    await revoke_all_sessions(session, user_id=user.id)
    return True


async def confirm_account_activation_otp(
    session: AsyncSession,
    *,
    phone: str,
    code: str,
    client_ip: str,
) -> bool:
    """Activation completion: valid code -> the account's WhatsApp
    number is verified (stored normalized + phone_verified_at).
    Deliberately does NOT flip is_active: a deactivated account
    stays deactivated until staff re-enable it."""
    user = await verify_otp(
        session, phone=phone, purpose="account_activation",
        code=code, client_ip=client_ip,
    )
    if user is None:
        return False
    user.phone = normalize_phone(phone)
    user.phone_verified_at = datetime.now(timezone.utc)
    await log_audit(
        session,
        action="auth.phone_verified_whatsapp",
        actor_user_id=user.id,
        target_type="user",
        target_id=user.id,
        details={"channel": "whatsapp_otp"},
    )
    await session.commit()
    return True
