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
from datetime import UTC, datetime, timedelta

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
        "password1",
        "1234567890",
        "123456789",
        "12345678",
        "123456789a",
        "1111111111",
        "0000000000",
        "aaaaaaaaaa",
        "abc1234567",
        "qwerty123",
        "qwertyuiop",
        "letmein123",
        "admin12345",
        "admin1234",
        "welcome123",
        "welcome1",
        "iloveyou123",
        "be-brand123",
        "bebrand123",
        "mostafa123",
        "12345678910",
        "football12",
        "monkey1234",
        "dragon1234",
        "master1234",
        "sunshine12",
        "princess12",
        "passw0rd12",
        "secret1234",
        "freedom123",
        "whatever12",
        "superman12",
        "batman1234",
        "computer12",
        "internet12",
        "shadow1234",
        "hunter1234",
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
    now = datetime.now(UTC)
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
        # require= : PyJWT only validates exp/iat when present, so a
        # signed token WITHOUT exp would otherwise never expire.
        payload = jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=[ALGORITHM],
            options={"require": ["exp", "iat", "sub"]},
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
# Per-identifier failure timestamps, counted in Redis so every API
# instance shares one lockout (app/rate_limit_store.py), with the
# in-memory dict below as the honest fallback while Redis is down.
# A lockout is temporary and never reveals whether the account exists
# (the endpoint returns the same generic 401/429 either way).

from app import rate_limit_store as _rl_store

_login_failures: dict[str, list[datetime]] = {}
# Hard cap on tracked identifiers: probing many unique emails/IPs
# must not grow process memory without bound. When full, expired
# buckets are pruned first, then the oldest-inserted buckets go.
_MAX_TRACKED_IDENTIFIERS = 4096


def client_ip(request) -> str:
    """The IP rate limiting keys on. Default: the socket peer
    (``request.client.host``) — a client-supplied X-Forwarded-For is
    NEVER trusted, so rotating it cannot dodge per-IP limits. Only
    when TRUST_PROXY_HEADERS is on (app reachable solely through a
    trusted proxy such as the Railway edge, which APPENDS the real
    client IP) is XFF read, and then only its LAST entry: earlier
    entries are whatever the client sent and are spoofable."""
    if settings.trust_proxy_headers:
        forwarded = request.headers.get("x-forwarded-for", "")
        entries = [e.strip() for e in forwarded.split(",") if e.strip()]
        if entries:
            return entries[-1]
    return request.client.host if request.client else "unknown"


def _prune(identifier: str, now: datetime) -> list[datetime]:
    window = timedelta(minutes=settings.login_lockout_minutes)
    kept = [t for t in _login_failures.get(identifier, []) if now - t < window]
    if kept:
        _login_failures[identifier] = kept
    else:
        # Drop empty buckets so probing many identifiers cannot grow
        # the dict without bound.
        _login_failures.pop(identifier, None)
    return kept


def _prune_all_login_failures(now: datetime) -> None:
    for identifier in list(_login_failures):
        _prune(identifier, now)


def record_failed_login(identifier: str) -> None:
    if _rl_store.record(
        "login", identifier,
        window_seconds=settings.login_lockout_minutes * 60,
    ):
        return
    now = datetime.now(UTC)
    if identifier not in _login_failures:
        if len(_login_failures) >= _MAX_TRACKED_IDENTIFIERS:
            _prune_all_login_failures(now)
        while len(_login_failures) >= _MAX_TRACKED_IDENTIFIERS:
            _login_failures.pop(next(iter(_login_failures)))
    _login_failures.setdefault(identifier, []).append(now)


def is_login_locked(identifier: str, *, max_failures: int) -> bool:
    counted = _rl_store.count(
        "login", identifier,
        window_seconds=settings.login_lockout_minutes * 60,
    )
    if counted is not None:
        return counted >= max_failures
    failures = _prune(identifier, datetime.now(UTC))
    return len(failures) >= max_failures


def clear_failed_logins(identifier: str) -> None:
    # Clear both stores: failures recorded during a Redis outage live
    # in memory, the rest in Redis — a successful login must reset
    # whichever one counted them.
    _rl_store.clear("login", identifier)
    _login_failures.pop(identifier, None)


def reset_login_attempts() -> None:
    """Test helper: clear all recorded login failures."""
    _login_failures.clear()
    _rl_store.reset("login")


# --- Expensive-operation rate limiting (Phase 15, D-02 / SEC-API-05) -----
# Login is rate-limited above; import, export, reports, audit-log reads
# and video upload had no limit. This is a single-process, per-user
# fixed-window guard (60 calls / 60 seconds per operation). It does NOT
# replace the login limiter. Counters live in Redis (shared across
# instances) with the in-memory buckets below as fallback while Redis
# is down. ``reset_operation_rate_limits()`` exists so the test suite
# can clear the buckets between tests.

import threading
import time as _time

from app.errors import ApiError

_operation_buckets: dict[tuple[str, str], list[float]] = {}
_operation_lock = threading.Lock()
_OPERATION_LIMIT = 60
_OPERATION_WINDOW_SECONDS = 60


def check_operation_rate_limit(operation: str, user_id: str) -> None:
    """Raise ApiError(429) when the caller is over the per-operation
    limit; otherwise record the call."""
    retry_after = _rl_store.hit(
        "operation", f"{operation}:{user_id}",
        limit=_OPERATION_LIMIT, window_seconds=_OPERATION_WINDOW_SECONDS,
    )
    if retry_after is not None and retry_after >= 0:
        raise ApiError(
            429,
            "rate_limited",
            "Too many requests. Please try again shortly.",
        )
    if retry_after is None:
        return
    # retry_after == -1: Redis unavailable — in-memory fallback below.
    now = _time.monotonic()
    key = (operation, user_id)
    with _operation_lock:
        bucket = [
            t
            for t in _operation_buckets.get(key, [])
            if now - t < _OPERATION_WINDOW_SECONDS
        ]
        if len(bucket) >= _OPERATION_LIMIT:
            raise ApiError(
                429,
                "rate_limited",
                "Too many requests. Please try again shortly.",
            )
        if key not in _operation_buckets:
            while len(_operation_buckets) >= _MAX_TRACKED_IDENTIFIERS:
                _operation_buckets.pop(next(iter(_operation_buckets)))
        bucket.append(now)
        _operation_buckets[key] = bucket


def reset_operation_rate_limits() -> None:
    """Test helper: clear all operation rate-limit buckets."""
    with _operation_lock:
        _operation_buckets.clear()
    _rl_store.reset("operation")


# --- General API rate limiting (Phase C / SEC-API-05) ----------------------
# Login has its own lockout above; the six heavy operations have their own
# per-user limiter. This is the catch-all: a fixed window per client IP
# for every API request, so one client cannot flood the whole API.
# Default 600 requests / 60 seconds per IP. /health and /health/db are
# exempt — a health check must never be rate-limited. Like the other
# limiters here counters live in Redis (shared across instances) with
# the in-memory buckets below as fallback while Redis is down.
# ``reset_api_rate_limits()`` exists so the test suite can clear the
# buckets between tests.

_api_buckets: dict[str, list[float]] = {}
_api_lock = threading.Lock()


def check_api_rate_limit(ip: str) -> int | None:
    """Return seconds to wait (Retry-After) when ``ip`` is over the
    general API limit, otherwise record the call and return None."""
    shared = _rl_store.hit(
        "api", ip,
        limit=int(settings.api_rate_limit_per_minute),
        window_seconds=float(settings.api_rate_limit_window_seconds),
    )
    if shared is None or shared >= 0:
        return shared
    # shared == -1: Redis unavailable — in-memory fallback below.
    now = _time.monotonic()
    window = float(settings.api_rate_limit_window_seconds)
    limit = int(settings.api_rate_limit_per_minute)
    with _api_lock:
        bucket = [t for t in _api_buckets.get(ip, []) if now - t < window]
        if len(bucket) >= limit:
            oldest = min(bucket)
            retry_after = max(1, int(window - (now - oldest)) + 1)
            return retry_after
        if ip not in _api_buckets:
            # Prune expired buckets, then oldest-inserted, so IP
            # rotation cannot grow this dict without bound.
            for other in list(_api_buckets):
                if all(now - t >= window for t in _api_buckets[other]):
                    del _api_buckets[other]
            while len(_api_buckets) >= _MAX_TRACKED_IDENTIFIERS:
                _api_buckets.pop(next(iter(_api_buckets)))
        bucket.append(now)
        _api_buckets[ip] = bucket
    return None


def reset_api_rate_limits() -> None:
    """Test helper: clear all general API rate-limit buckets."""
    with _api_lock:
        _api_buckets.clear()
    _rl_store.reset("api")
