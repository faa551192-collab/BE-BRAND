"""Redis-backed rate-limit counters with honest in-memory fallback.

Why this exists: the three limiters in ``app.security`` (login lockout,
expensive-operation, general API) used to keep counters in process
memory. A restart reset them and N API instances multiplied every
limit by N. They now count in Redis (the same Redis arq jobs use,
``REDIS_URL``) so every instance shares one counter per identifier.

Honesty rules (do not weaken these):
- Redis is an optimisation of correctness, never a single point of
  failure for login/API traffic. If Redis is unreachable, times out,
  or errors, the caller falls back to the in-memory limiter for that
  call and a circuit breaker stops retrying Redis for
  ``_FAILURE_COOLDOWN_SECONDS`` (one warning log per outage, never the
  Redis URL — it can embed a password).
- The fallback is per-instance again while Redis is down: limits are
  multiplied by the instance count and a restart resets them, exactly
  like the old behaviour. That is degraded, not broken, and it is
  logged — never silent.
- ``RATE_LIMIT_BACKEND=memory`` disables Redis entirely (tests, tiny
  single-instance deploys). ``auto`` (default) and ``redis`` both use
  Redis when reachable and fall back as above; ``redis`` only changes
  the log level of the fallback warning to ERROR, for operators who
  expect Redis to be there.
- Identifiers (emails, IPs, user ids) are SHA-256 hashed before they
  become Redis keys, so the Redis keyspace never contains raw emails.

Mechanics: one sorted set per (limiter, identifier), scored by epoch
milliseconds — a true sliding window. Check-and-record is a single
Lua script, so two instances racing the same identifier cannot both
slip under the limit. Keys expire with the window; there is nothing
to clean up.

The client is synchronous with short timeouts (0.3s connect / 0.5s
socket). Callers are sync functions on the request path; a healthy
same-region Redis answers in ~1ms, and the circuit breaker bounds
the damage of a sick one to one slow call per cooldown window.
"""

from __future__ import annotations

import hashlib
import logging
import secrets
import threading
import time

from app.config import settings

logger = logging.getLogger("bebrand.rate_limit")

_KEY_PREFIX = "bebrand:rl:v1:"
_FAILURE_COOLDOWN_SECONDS = 30.0

# Atomic check-and-record sliding window.
# KEYS[1] = bucket, ARGV = now_ms, window_ms, limit, member
# Returns {allowed 0/1, oldest_score_ms or 0}.
_HIT_SCRIPT = """
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
if redis.call('ZCARD', KEYS[1]) >= limit then
  local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
  return {0, tonumber(oldest[2] or now)}
end
redis.call('ZADD', KEYS[1], now, ARGV[4])
redis.call('PEXPIRE', KEYS[1], window)
return {1, 0}
"""

# Record without checking (login failures are counted, then read).
_RECORD_SCRIPT = """
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
redis.call('ZADD', KEYS[1], now, ARGV[3])
redis.call('PEXPIRE', KEYS[1], window)
return redis.call('ZCARD', KEYS[1])
"""

_COUNT_SCRIPT = """
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
return redis.call('ZCARD', KEYS[1])
"""

_lock = threading.Lock()
_client = None  # lazily built redis.Redis, or an injected test client
_client_injected = False
_disabled_until = 0.0  # monotonic deadline of the circuit breaker
_last_status = "memory"  # redis | memory-fallback | memory


def _backend_mode() -> str:
    mode = (settings.rate_limit_backend or "auto").strip().lower()
    return mode if mode in {"auto", "redis", "memory"} else "auto"


def _key(kind: str, identifier: str) -> str:
    digest = hashlib.sha256(identifier.encode("utf-8")).hexdigest()
    return f"{_KEY_PREFIX}{kind}:{digest}"


def _get_client():
    """Return a Redis client, or None when Redis must not be tried now
    (memory mode, or the circuit breaker is open)."""
    global _client
    if _backend_mode() == "memory":
        return None
    if time.monotonic() < _disabled_until:
        return None
    if _client_injected:
        return _client
    if _client is None:
        import redis

        _client = redis.Redis.from_url(
            settings.redis_url,
            socket_connect_timeout=0.3,
            socket_timeout=0.5,
            retry_on_timeout=False,
            decode_responses=True,
        )
    return _client


def _note_success() -> None:
    global _last_status
    if _last_status != "redis":
        logger.info("rate limits: counting in Redis (shared across instances)")
    _last_status = "redis"


def _note_failure(exc: Exception) -> None:
    global _disabled_until, _last_status, _client
    _disabled_until = time.monotonic() + _FAILURE_COOLDOWN_SECONDS
    if not _client_injected:
        # Drop the pooled client so the next attempt reconnects cleanly.
        _client = None
    _last_status = "memory-fallback"
    log = logger.error if _backend_mode() == "redis" else logger.warning
    log(
        "rate limits: Redis unavailable (%s); falling back to per-instance "
        "in-memory counters for %.0fs — limits are per-instance until "
        "Redis recovers",
        type(exc).__name__,
        _FAILURE_COOLDOWN_SECONDS,
    )


def rate_limit_backend_status() -> str:
    """``redis`` when the last counter operation used Redis,
    ``memory-fallback`` when Redis failed and memory took over,
    ``memory`` when Redis is disabled by configuration."""
    if _backend_mode() == "memory":
        return "memory"
    return _last_status


def hit(kind: str, identifier: str, *, limit: int, window_seconds: float) -> int | None:
    """Check-and-record one call.

    Returns None when the call is allowed (and recorded), the
    Retry-After seconds when over the limit, or the sentinel
    ``-1`` when Redis is unavailable and the caller must use its
    in-memory limiter instead.
    """
    client = _get_client()
    if client is None:
        return -1
    now_ms = int(time.time() * 1000)
    member = f"{now_ms}:{secrets.token_hex(6)}"
    try:
        allowed, oldest_ms = client.eval(
            _HIT_SCRIPT,
            1,
            _key(kind, identifier),
            now_ms,
            int(window_seconds * 1000),
            int(limit),
            member,
        )
    except Exception as exc:  # redis.RedisError and friends
        _note_failure(exc)
        return -1
    _note_success()
    if int(allowed) == 1:
        return None
    retry_after = int(window_seconds - (now_ms - int(oldest_ms)) / 1000) + 1
    return max(1, retry_after)


def record(kind: str, identifier: str, *, window_seconds: float) -> bool:
    """Record one event (login failure). False = use memory fallback."""
    client = _get_client()
    if client is None:
        return False
    now_ms = int(time.time() * 1000)
    try:
        client.eval(
            _RECORD_SCRIPT,
            1,
            _key(kind, identifier),
            now_ms,
            int(window_seconds * 1000),
            f"{now_ms}:{secrets.token_hex(6)}",
        )
    except Exception as exc:
        _note_failure(exc)
        return False
    _note_success()
    return True


def count(kind: str, identifier: str, *, window_seconds: float) -> int | None:
    """Events inside the window, or None = use memory fallback."""
    client = _get_client()
    if client is None:
        return None
    try:
        result = client.eval(
            _COUNT_SCRIPT,
            1,
            _key(kind, identifier),
            int(time.time() * 1000),
            int(window_seconds * 1000),
        )
    except Exception as exc:
        _note_failure(exc)
        return None
    _note_success()
    return int(result)


def clear(kind: str, identifier: str) -> bool:
    """Forget one bucket (successful login). False = memory fallback."""
    client = _get_client()
    if client is None:
        return False
    try:
        client.delete(_key(kind, identifier))
    except Exception as exc:
        _note_failure(exc)
        return False
    _note_success()
    return True


def reset(kind: str) -> None:
    """Test helper: delete every bucket of one limiter kind.
    Best-effort — respects the circuit breaker so a dead Redis never
    stalls the test suite."""
    client = _get_client()
    if client is None:
        return
    try:
        keys = list(client.scan_iter(match=f"{_KEY_PREFIX}{kind}:*", count=500))
        if keys:
            client.delete(*keys)
    except Exception as exc:
        _note_failure(exc)


def set_redis_client_for_tests(client) -> None:
    """Inject a fakeredis (or deliberately broken) client; pass None
    to restore normal lazy construction and clear the breaker."""
    global _client, _client_injected, _disabled_until, _last_status
    with _lock:
        _client = client
        _client_injected = client is not None
        _disabled_until = 0.0
        _last_status = "memory"
