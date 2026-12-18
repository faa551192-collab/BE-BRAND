"""Phase C security tests — headers, general API rate limiting, and the
login-lockout audit entry.

- Security headers (ترويسات أمان): extra response headers that make
  browsers refuse common attacks (framing, MIME sniffing).
- General API rate limiting: a fixed window per client IP (600/minute
  by default); /health is exempt.
- Lockout audit: a refused login after too many failures must leave an
  append-only audit row (auth.login_locked).
"""

import pytest
from sqlalchemy import select

from app.config import settings
from app.models import AuditLog
from tests.helpers import (
    STRONG_PASSWORD,
    _reset_rate_limiter,  # noqa: F401  (autouse fixture)
    auth_headers,
    client,  # noqa: F401  (fixture)
    login,
    make_user,
    org_with_roles,
    unique_email,
)


async def test_security_headers_present_on_api_response(client):
    """Every API response carries the anti-framing / anti-sniffing headers."""
    response = await client.get("/health")
    assert response.status_code == 200
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["x-frame-options"] == "DENY"
    assert response.headers["referrer-policy"] == "no-referrer"
    assert (
        response.headers["content-security-policy"]
        == "default-src 'none'; frame-ancestors 'none'"
    )
    # The Server header must not leak the server software.
    assert "server" not in response.headers


async def test_security_headers_csp_exempt_on_docs(client):
    """The interactive docs still work — no CSP of 'none' on them —
    but the other headers still apply."""
    response = await client.get("/docs")
    assert response.status_code == 200
    assert "content-security-policy" not in response.headers
    assert response.headers["x-frame-options"] == "DENY"
    assert response.headers["x-content-type-options"] == "nosniff"


async def test_api_rate_limit_blocks_over_limit_and_health_exempt(
    client, monkeypatch
):
    """5 requests per minute (lowered for the test) → the 6th is 429
    with Retry-After; /health keeps answering (exempt)."""
    monkeypatch.setattr(settings, "api_rate_limit_per_minute", 5)
    url = "/api/v1/students?organization_id=00000000-0000-0000-0000-000000000000"
    for _ in range(5):
        r = await client.get(url)
        assert r.status_code == 401, r.text  # unauthenticated, but counted
    limited = await client.get(url)
    assert limited.status_code == 429, limited.text
    assert limited.json()["error"]["code"] == "rate_limited"
    assert "retry-after" in limited.headers
    assert int(limited.headers["retry-after"]) >= 1
    # Health checks are never rate-limited.
    health = await client.get("/health")
    assert health.status_code == 200


async def test_login_lockout_writes_audit_log(client, session):
    """After 5 failed logins the 6th is 429 AND an audit row
    (auth.login_locked) was recorded — append-only evidence."""
    email = unique_email("lockout-audit")
    await make_user(session, email=email)
    for _ in range(5):
        r = await client.post(
            "/api/v1/auth/login",
            json={"email": email, "password": "wrong-password-123"},
        )
        assert r.status_code == 401, r.text
    locked = await client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": STRONG_PASSWORD},
    )
    assert locked.status_code == 429, locked.text
    assert locked.json()["error"]["code"] == "rate_limited"

    rows = (
        await session.execute(
            select(AuditLog).where(AuditLog.action == "auth.login_locked")
        )
    ).scalars().all()
    assert len(rows) >= 1
    assert rows[0].details.get("locked_by") in ("account", "ip")
