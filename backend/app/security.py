"""Security primitives for Phase 4 (Authentication & Authorization).

Implements the Phase 2 design (docs/SECURITY_REQUIREMENTS.md):
- SEC-AUTH-01: Argon2id password hashing (memory-hard parameters from config).
- SEC-AUTH-02: short-lived JWT access tokens (<= 15 minutes), HS256, secret
  from the environment.
- SEC-AUTH-03: rotating refresh tokens — the raw token is returned once and
  only its SHA-256 hash is stored; rotation/revocation lives in auth.py.
- SEC-AUTH-04: login rate limiting / temporary lockout (per account + per IP).
- SEC-AUTH-07: minimum password policy (length >= 10) + denylist of commonly
  breached passwords.

Plain-text passwords and raw tokens are never stored or logged here.
"""

import hashlib
import secrets
from datetime import datetime, timedelta, timezone

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHash, VerificationError, VerifyMismatchError

from app.config import settings

ALGORITHM = "HS256"
ACCESS_TOKEN_TYPE = "access"

# Commonly breached / trivially guessable passwords (SEC-AUTH-07). Checked
# case-insensitively against the exact password only.
PASSWORD_DENYLIST = frozenset(
    {
        "password",
        "password123",
        "1234567890",
        "123456789",
        "qwerty123",
        "letmein123",
        "admin12345",
        "welcome123",
        "iloveyou123",
        "be-brand123",
        "bebrand123",
        "mostafa123",
        "12345678910",
        "0000000000",
        "aaaaaaaaaa",
    }
)


def _hasher() -> PasswordHasher:
    return PasswordHasher(
        time_cost=settings.argon2_time_cost,
        memory_cost=settings.argon2_memory_cost,
        parallelism=settings.argon2_parallelism,
    )


def hash_password(password: str) -> str:
    """Argon2id hash of a password (SEC-AUTH-01)."""
    return _hasher().hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    """Constant-time-ish verification; any malformed hash verifies False."""
    try:
        return _hasher().verify(password_hash, password)
    except (InvalidHash, VerificationError, VerifyMismatchError):
        return False


def validate_password(password: str) -> str | None:
    """Return an error message if the password violates the policy (SEC-AUTH-07),
    otherwise None."""
    if len(password) < 10:
        return "Password must be at least 10 characters long."
    if password.lower() in PASSWORD_DENYLIST:
        return "This password is too common; choose a different one."
    return None


def create_access_token(
    *, user_id: str, expires_delta: timedelta | None = None
) -> str:
    """Short-lived JWT access token (SEC-AUTH-02)."""
    now = datetime.now(timezone.utc)
    exp = now + (
        expires_delta
        if expires_delta is not None
        else timedelta(minutes=settings.access_token_expire_minutes)
    )
    payload = {
        "sub": user_id,
        "type": ACCESS_TOKEN_TYPE,
        "jti": secrets.token_hex(16),
        "iat": now,
        "exp": exp,
    }
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=ALGORITHM)


def decode_access_token(token: str) -> dict | None:
    """Decode + verify an access token; None if invalid, expired, or not an
    access token (a refresh token used as a bearer must fail here)."""
    try:
        payload = jwt.decode(
            token, settings.jwt_secret_key, algorithms=[ALGORITHM]
        )
    except jwt.PyJWTError:
        return None
    if payload.get("type") != ACCESS_TOKEN_TYPE:
        return None
    return payload


def hash_token(raw_token: str) -> str:
    """SHA-256 hex of a token; the raw token is never stored (SEC-AUTH-03)."""
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def new_refresh_token() -> tuple[str, str]:
    """Return (raw_token, token_hash). The raw token is shown once, to the
    client, and never stored."""
    raw = secrets.token_urlsafe(48)
    return raw, hash_token(raw)


# --- Login rate limiting / temporary lockout (SEC-AUTH-04) ---------------
# In-memory per-identifier failure timestamps. A lockout is temporary and
# never reveals whether the account exists (the endpoint returns the same
# generic 401/429 either way).

_login_failures: dict[str, list[datetime]] = {}


def _prune(identifier: str, now: datetime) -> list[datetime]:
    window = timedelta(minutes=settings.login_lockout_minutes)
    kept = [t for t in _login_failures.get(identifier, []) if now - t < window]
    _login_failures[identifier] = kept
    return kept


def record_failed_login(identifier: str) -> None:
    _login_failures.setdefault(identifier, []).append(
        datetime.now(timezone.utc)
    )


def is_login_locked(identifier: str, *, max_failures: int) -> bool:
    failures = _prune(identifier, datetime.now(timezone.utc))
    return len(failures) >= max_failures


def clear_failed_logins(identifier: str) -> None:
    _login_failures.pop(identifier, None)


def reset_login_attempts() -> None:
    """Test helper: clear all recorded login failures."""
    _login_failures.clear()
