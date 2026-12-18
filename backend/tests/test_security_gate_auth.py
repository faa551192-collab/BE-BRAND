"""Pre-launch security gate — Worker A: auth, sessions, CSRF/CORS,
rate limiting. Attack-style tests: each either proves a defence HELD
or reproduces a hole (fails before the fix, passes after).

Assumptions stated up front (Karpathy rule 1):
- The browser is cross-site vs the API in production (Railway
  subdomains), so SameSite=None+Secure is the production cookie mode;
  dev/test is Lax without Secure.
- Only the platform proxy (Railway edge) may be trusted for
  X-Forwarded-For, and only when TRUST_PROXY_HEADERS is explicitly on;
  the LAST XFF entry is the one the proxy appended (earlier entries
  are client-spoofable).
- Login CSRF (no CSRF token on /login) is an accepted risk for now:
  fixing it needs a frontend change (fetch /auth/csrf before login).
"""

import asyncio
import base64
import inspect
import json
import os
import subprocess
import sys
import time
import uuid
from datetime import UTC, datetime, timedelta, timezone

import jwt as pyjwt
from sqlalchemy import select, update

from app.config import settings
from app.models import PasswordReset, RefreshToken, User
from app.security import hash_token, is_login_locked
from tests.helpers import (
    STRONG_PASSWORD,
    _reset_rate_limiter,  # noqa: F401
    auth_headers,
    client,  # noqa: F401
    login,
    make_user,
    tokens_from_response,
    unique_email,
)

WRONG = "definitely-wrong-password"


def _set_cookies(response) -> dict[str, dict]:
    out: dict[str, dict] = {}
    for raw in response.headers.get_list("set-cookie"):
        parts = [p.strip() for p in raw.split(";")]
        name, _, value = parts[0].partition("=")
        out[name] = {"value": value, "flags": {p.lower() for p in parts[1:]}}
    return out


async def _failed_login(client, email, headers=None):
    return await client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": WRONG},
        headers=headers or {},
    )


# --- 1. Login brute force ---------------------------------------------------

async def test_login_per_ip_lockout_across_accounts_and_spoofed_xff(
    client, session
):
    """20 failures from one IP across DIFFERENT accounts lock the IP,
    even when the attacker rotates a spoofed X-Forwarded-For (the
    header is ignored unless a trusted proxy is configured)."""
    victim = unique_email("ip-victim")
    await make_user(session, email=victim)
    for i in range(settings.login_max_failures_per_ip):
        r = await _failed_login(
            client,
            unique_email(f"ip-target-{i}"),
            headers={"X-Forwarded-For": f"203.0.113.{i}"},
        )
        assert r.status_code == 401, r.text
    locked = await client.post(
        "/api/v1/auth/login",
        json={"email": victim, "password": STRONG_PASSWORD},
        headers={"X-Forwarded-For": "198.51.100.99"},
    )
    assert locked.status_code == 429, locked.text


async def test_successful_login_does_not_reset_ip_failure_counter(
    client, session
):
    """HOLE: credential stuffing — an attacker with ONE valid account
    must not reset the per-IP counter by logging in successfully
    between batches of guesses against other accounts."""
    attacker = unique_email("stuffer")
    await make_user(session, email=attacker)
    limit = settings.login_max_failures_per_ip
    for i in range(limit - 1):
        r = await _failed_login(client, unique_email(f"stuff-{i}"))
        assert r.status_code == 401
    ok = await client.post(
        "/api/v1/auth/login",
        json={"email": attacker, "password": STRONG_PASSWORD},
    )
    assert ok.status_code == 200, ok.text
    client.cookies.clear()
    r = await _failed_login(client, unique_email("stuff-last"))
    assert r.status_code == 401
    # Cumulative failures hit the IP limit: even a correct login is 429.
    locked = await client.post(
        "/api/v1/auth/login",
        json={"email": attacker, "password": STRONG_PASSWORD},
    )
    assert locked.status_code == 429, locked.text


def test_trusted_proxy_uses_last_xff_entry_only(monkeypatch):
    """Behind a trusted proxy the real client IP is the LAST
    X-Forwarded-For entry (appended by the proxy); earlier entries
    are attacker-controlled and must be ignored."""
    from app.security import client_ip

    class FakeClient:
        host = "10.0.0.1"  # the proxy itself

    class FakeRequest:
        client = FakeClient()
        headers = {"x-forwarded-for": "1.2.3.4, 5.6.7.8, 203.0.113.7"}

    monkeypatch.setattr(settings, "trust_proxy_headers", False)
    assert client_ip(FakeRequest()) == "10.0.0.1"
    monkeypatch.setattr(settings, "trust_proxy_headers", True)
    assert client_ip(FakeRequest()) == "203.0.113.7"


# --- 2. Enumeration / timing -------------------------------------------------

async def test_login_enumeration_identical_and_verify_always_runs(
    client, session, monkeypatch
):
    """Unknown user, wrong password, and INACTIVE user: identical
    status/body AND an Argon2 verification runs in every case (no
    timing oracle — the inactive path used to skip verification)."""
    import app.auth as auth_module

    calls = []
    real_verify = auth_module.verify_password

    def spy(password, password_hash):
        calls.append(password_hash)
        return real_verify(password, password_hash)

    monkeypatch.setattr(auth_module, "verify_password", spy)

    active = unique_email("enum-active")
    await make_user(session, email=active)
    inactive = unique_email("enum-inactive")
    await make_user(session, email=inactive, is_active=False)

    bodies = []
    for email, password in [
        (unique_email("enum-ghost"), WRONG),
        (active, WRONG),
        (inactive, STRONG_PASSWORD),
    ]:
        before = len(calls)
        r = await client.post(
            "/api/v1/auth/login", json={"email": email, "password": password}
        )
        assert r.status_code == 401, r.text
        assert len(calls) == before + 1, f"no verify ran for {email}"
        bodies.append(r.json())
    assert bodies[0] == bodies[1] == bodies[2]


async def test_register_duplicate_email_case_insensitive(client, session):
    """HELD at the DB layer: users.email is CITEXT, so
    'Victim@Example.com' and 'victim@example.com' are the SAME
    account — no case-variant duplicate, login any casing."""
    admin = await make_user(
        session, email=unique_email("case-admin"), is_super_admin=True
    )
    tokens = await login(client, admin.email)
    local = f"CaseVictim-{uuid.uuid4().hex[:8]}"
    first = await client.post(
        "/api/v1/auth/register",
        json={
            "email": f"{local}@Example.COM",
            "password": STRONG_PASSWORD,
            "full_name": "Case Victim",
        },
        headers=auth_headers(tokens),
    )
    assert first.status_code == 201, first.text
    dupe = await client.post(
        "/api/v1/auth/register",
        json={
            "email": f"{local.lower()}@example.com",
            "password": STRONG_PASSWORD,
            "full_name": "Impostor",
        },
        headers=auth_headers(tokens),
    )
    assert dupe.status_code == 409, dupe.text
    ok = await client.post(
        "/api/v1/auth/login",
        json={
            "email": f"{local.upper()}@EXAMPLE.COM",
            "password": STRONG_PASSWORD,
        },
    )
    assert ok.status_code == 200, ok.text


async def test_unauthenticated_register_does_not_leak_duplicate(
    client, session
):
    """After bootstrap, unauthenticated register answers the same 401
    for an existing and a new email (the 409 duplicate signal is only
    visible to an authenticated admin creating accounts)."""
    await make_user(
        session, email=unique_email("leak-admin"), is_super_admin=True
    )
    existing = unique_email("leak-existing")
    await make_user(session, email=existing)
    responses = []
    for email in (existing, unique_email("leak-new")):
        r = await client.post(
            "/api/v1/auth/register",
            json={
                "email": email,
                "password": STRONG_PASSWORD,
                "full_name": "Probe",
            },
        )
        responses.append((r.status_code, r.json()))
    assert responses[0] == responses[1]
    assert responses[0][0] == 401


async def test_password_reset_request_rate_limited_silently(client, session):
    """No-mint contract (Brain Gate closure, Dec 16 2026): the email
    reset-request endpoint is intentionally silent — no token is
    minted until a delivery channel is wired (Phase 3 backlog:
    password reset delivery + token mint/expiry + E2E). This test
    proves all three legs together:
    1. success-shaped response with ZERO live reset tokens in DB;
    2. anti-enumeration: identical status/body and same timing
       class for an existing vs a non-existing identifier;
    3. the rate limiter still engages (per-email cooldown and
       per-IP cap) even though nothing is minted.
    """
    email = unique_email("reset-spam")
    user = await make_user(session, email=email)
    ghost = unique_email("reset-ghost")

    async def _request(addr):
        started = time.perf_counter()
        r = await client.post(
            "/api/v1/auth/password-reset/request", json={"email": addr}
        )
        return r, time.perf_counter() - started

    # Anti-enumeration pair first, before any limiter state builds.
    r_real, t_real = await _request(email)
    r_ghost, t_ghost = await _request(ghost)
    assert r_real.status_code == r_ghost.status_code == 200
    assert r_real.json() == r_ghost.json()
    # Same timing class: both are the cheap silent path (no hashing,
    # no delivery), well under a second and close to each other.
    assert t_real < 1.0 and t_ghost < 1.0, (t_real, t_ghost)
    assert abs(t_real - t_ghost) < 0.5, (t_real, t_ghost)

    # Spam the real address past the per-email limit: every response
    # stays the same generic success shape.
    bodies = [r_real.json()]
    for _ in range(7):
        r, _elapsed = await _request(email)
        assert r.status_code == 200, r.text
        bodies.append(r.json())
    assert len({json.dumps(b, sort_keys=True) for b in bodies}) == 1

    # Zero live tokens minted for the real user.
    rows = (
        await session.execute(
            select(PasswordReset).where(PasswordReset.user_id == user.id)
        )
    ).scalars().all()
    assert len(rows) == 0, f"{len(rows)} live reset tokens minted"

    # Rate limiter still engaged: per-email cooldown is locked...
    assert is_login_locked(
        f"reset-email:{email.strip().lower()}",
        max_failures=settings.login_max_failures_per_account,
    )
    # ...and the per-IP cap engages under distinct identifiers
    # (each below its own per-email limit).
    for _ in range(30):
        if is_login_locked(
            "reset-ip:127.0.0.1",
            max_failures=settings.login_max_failures_per_ip,
        ):
            break
        r, _elapsed = await _request(unique_email("reset-ip-probe"))
        assert r.status_code == 200, r.text
    assert is_login_locked(
        "reset-ip:127.0.0.1",
        max_failures=settings.login_max_failures_per_ip,
    )


async def test_password_reset_confirm_brute_force_rate_limited(client):
    """Guessing reset tokens from one IP eventually gets 429, not an
    unlimited oracle (token entropy already makes guessing hopeless;
    this is defence in depth)."""
    statuses = []
    for _ in range(25):
        r = await client.post(
            "/api/v1/auth/password-reset/confirm",
            json={
                "token": f"guess-{uuid.uuid4().hex}",
                "new_password": "brand-new-password-99",
            },
        )
        statuses.append(r.status_code)
    assert statuses[0] == 400
    assert 429 in statuses, statuses


async def test_invite_redeem_invalid_token_is_generic_404(client):
    """A made-up invite token reveals nothing (404, same for preview
    and redeem). The token is 192-bit random, so 404-vs-410 for a
    REAL dead token is not enumerable."""
    token = f"not-a-real-invite-{uuid.uuid4().hex}"
    preview = await client.get(f"/api/v1/invites/{token}")
    redeem = await client.post(
        f"/api/v1/invites/{token}/redeem", json={"full_name": "Probe"}
    )
    assert preview.status_code == 404, preview.text
    assert redeem.status_code == 404, redeem.text


# --- 3. Refresh tokens / JWT --------------------------------------------------

async def test_refresh_reuse_of_expired_rotated_token_revokes_family(
    client, session
):
    """HOLE: reuse detection must fire even when the replayed rotated
    token has since EXPIRED — its descendant may still be live
    (each rotation extends 30 days)."""
    email = unique_email("reuse-expired")
    await make_user(session, email=email)
    tokens = await login(client, email)
    rotated = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": tokens["refresh_token"]},
    )
    assert rotated.status_code == 200, rotated.text
    new_refresh = tokens_from_response(rotated)["refresh_token"]
    client.cookies.clear()
    # Age the OLD (rotated) token past expiry, as 31 days would.
    await session.execute(
        update(RefreshToken)
        .where(RefreshToken.token_hash == hash_token(tokens["refresh_token"]))
        .values(
            expires_at=datetime.now(UTC) - timedelta(days=1)
        )
    )
    await session.commit()
    reuse = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": tokens["refresh_token"]},
    )
    assert reuse.status_code == 401
    after = await client.post(
        "/api/v1/auth/refresh", json={"refresh_token": new_refresh}
    )
    assert after.status_code == 401, "family survived expired-token reuse"


async def test_refresh_rejected_for_deactivated_user(client, session):
    """HOLE: a deactivated account must not keep rotating refresh
    tokens (it could otherwise hold a live session indefinitely and
    resume the moment it is reactivated)."""
    email = unique_email("deactivated")
    user = await make_user(session, email=email)
    tokens = await login(client, email)
    await session.execute(
        update(User).where(User.id == user.id).values(is_active=False)
    )
    await session.commit()
    r = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": tokens["refresh_token"]},
    )
    assert r.status_code == 401, r.text


async def test_concurrent_refresh_same_token_only_one_succeeds(
    client, session
):
    """Two simultaneous refreshes with the same token: exactly one
    rotation may win (row lock), never two live families."""
    email = unique_email("race-refresh")
    await make_user(session, email=email)
    tokens = await login(client, email)
    results = await asyncio.gather(
        client.post(
            "/api/v1/auth/refresh",
            json={"refresh_token": tokens["refresh_token"]},
        ),
        client.post(
            "/api/v1/auth/refresh",
            json={"refresh_token": tokens["refresh_token"]},
        ),
    )
    assert sorted(r.status_code for r in results) == [200, 401]


async def test_logout_invalidates_refresh_access_lives_until_expiry(
    client, session
):
    """Logout kills the refresh token immediately. The stateless
    access JWT cannot be recalled and lives out its <=15 min —
    asserted here so the limit is explicit, not accidental."""
    email = unique_email("logout-limit")
    await make_user(session, email=email)
    tokens = await login(client, email)
    out = await client.post(
        "/api/v1/auth/logout",
        json={"refresh_token": tokens["refresh_token"]},
    )
    assert out.status_code == 200
    after = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": tokens["refresh_token"]},
    )
    assert after.status_code == 401
    me = await client.get("/api/v1/auth/me", headers=auth_headers(tokens))
    assert me.status_code == 200  # documented 15-minute window


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


async def test_jwt_alg_none_tampered_and_wrong_secret_rejected(
    client, session
):
    email = unique_email("jwt-attack")
    user = await make_user(session, email=email)
    victim = await make_user(session, email=unique_email("jwt-victim"))
    tokens = await login(client, email)
    now = datetime.now(UTC)
    payload = {
        "sub": str(victim.id),
        "type": "access",
        "iat": now,
        "exp": now + timedelta(minutes=15),
    }
    alg_none = (
        _b64(json.dumps({"alg": "none", "typ": "JWT"}).encode())
        + "."
        + _b64(
            json.dumps(
                {**payload, "iat": int(now.timestamp()),
                 "exp": int((now + timedelta(minutes=15)).timestamp())}
            ).encode()
        )
        + "."
    )
    wrong_secret = pyjwt.encode(payload, "attacker-secret", algorithm="HS256")
    head, _body, sig = tokens["access_token"].split(".")
    tampered = (
        head
        + "."
        + _b64(
            json.dumps(
                {**payload, "iat": int(now.timestamp()),
                 "exp": int((now + timedelta(minutes=15)).timestamp())}
            ).encode()
        )
        + "."
        + sig
    )
    assert user.id != victim.id
    for forged in (alg_none, wrong_secret, tampered):
        r = await client.get(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {forged}"},
        )
        assert r.status_code == 401, r.text


async def test_jwt_without_exp_rejected_even_if_signed(client, session):
    """HOLE: a token with no exp must never authenticate, even with a
    valid signature (PyJWT only checks exp when present)."""
    user = await make_user(session, email=unique_email("jwt-noexp"))
    token = pyjwt.encode(
        {
            "sub": str(user.id),
            "type": "access",
            "iat": datetime.now(UTC),
        },
        settings.jwt_secret_key,
        algorithm="HS256",
    )
    r = await client.get(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"}
    )
    assert r.status_code == 401, r.text


# --- 4. Cookies ----------------------------------------------------------------

async def test_cookie_flags_dev_and_production_modes(client, session, monkeypatch):
    email = unique_email("cookie-flags")
    await make_user(session, email=email)
    r = await client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": STRONG_PASSWORD},
    )
    assert r.status_code == 200, r.text
    cookies = _set_cookies(r)
    for name in ("be-brand-access", "be-brand-refresh"):
        assert "httponly" in cookies[name]["flags"], cookies[name]
        assert "samesite=lax" in cookies[name]["flags"], cookies[name]
    assert "path=/api/v1/auth" in cookies["be-brand-refresh"]["flags"]
    # CSRF cookie is readable BY DESIGN (double-submit pattern).
    assert "httponly" not in cookies["be-brand-csrf"]["flags"]
    client.cookies.clear()

    # Production cross-site mode: SameSite=None forces Secure on.
    monkeypatch.setattr(settings, "cookie_samesite", "none")
    monkeypatch.setattr(settings, "cookie_secure", True)
    r2 = await client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": STRONG_PASSWORD},
    )
    assert r2.status_code == 200, r2.text
    cookies2 = _set_cookies(r2)
    for name in ("be-brand-access", "be-brand-refresh", "be-brand-csrf"):
        assert "secure" in cookies2[name]["flags"], cookies2[name]
        assert "samesite=none" in cookies2[name]["flags"], cookies2[name]
    client.cookies.clear()


def test_cookie_secure_defaults_on_in_production():
    from app.config import Settings

    prod = Settings(
        _env_file=None,
        app_environment="production",
        jwt_secret_key="x" * 48,
    )
    assert prod.cookie_secure_effective is True
    assert prod.trust_proxy_headers is False


# --- 5. CSRF: every mutating route ----------------------------------------------

# The ONLY mutating routes without get_current_user/ensure_csrf, each
# justified: login + password-reset are unauthenticated by design (no
# ambient credential to forge; login CSRF accepted, see module note);
# invite redeem is authorized by the 192-bit token in the URL, not a
# cookie; the Paymob webhook is authorized by its HMAC signature.
CSRF_EXEMPT = {
    ("POST", "/api/v1/auth/login"),
    # Gap-audit 2FA: authorized by the signed challenge token in the
    # body (not an ambient cookie), same class as password-reset.
    ("POST", "/api/v1/auth/login/totp"),
    ("POST", "/api/v1/auth/password-reset/request"),
    ("POST", "/api/v1/auth/password-reset/confirm"),
    ("POST", "/api/v1/invites/{token}/redeem"),
    ("POST", "/api/v1/payments/webhooks/paymob"),
    # WhatsApp OTP flows: authorized by the one-time code in the body,
    # uniform response + rate limits; no ambient cookie auth.
    ("POST", "/api/v1/auth/otp/password-reset/request"),
    ("POST", "/api/v1/auth/otp/password-reset/confirm"),
    ("POST", "/api/v1/auth/otp/account-activation/request"),
    ("POST", "/api/v1/auth/otp/account-activation/confirm"),
    # Public trial application + status lookup by one-time tracking code.
    ("POST", "/api/v1/trial-applications"),
    ("POST", "/api/v1/trial-applications/status"),
    # Meta webhook: authorized by X-Hub-Signature-256, not a cookie.
    ("POST", "/api/v1/whatsapp/webhook"),
}
# Protected by hand instead of the dependency: register resolves an
# optional BEARER caller (cookie-only callers are ignored, so no
# ambient auth is ever used); refresh/logout call ensure_csrf when
# the token came from the cookie.
CSRF_MANUAL = {
    ("POST", "/api/v1/auth/register"),
    ("POST", "/api/v1/auth/refresh"),
    ("POST", "/api/v1/auth/logout"),
}


def _walk_routes(routes, prefix=""):
    for route in routes:
        if type(route).__name__ == "_IncludedRouter":
            yield from _walk_routes(
                route.original_router.routes,
                prefix + route.include_context.prefix,
            )
        else:
            yield prefix, route


def test_all_mutating_routes_require_csrf_or_are_justified_exemptions():
    from app.auth import get_current_user
    from app.main import app

    def dep_calls(dependant):
        out = []
        for sub in dependant.dependencies:
            out.append(sub.call)
            out.extend(dep_calls(sub))
        return out

    unprotected = set()
    total = 0
    for prefix, route in _walk_routes(app.routes):
        methods = getattr(route, "methods", None) or set()
        mutating = methods & {"POST", "PUT", "PATCH", "DELETE"}
        if not mutating:
            continue
        total += len(mutating)
        if get_current_user in dep_calls(route.dependant):
            continue  # CSRF enforced inside get_current_user for cookies
        try:
            source = inspect.getsource(route.endpoint)
        except (OSError, TypeError):
            source = ""
        if "ensure_csrf" in source or "get_current_user" in source:
            for method in mutating:
                assert (method, prefix + route.path) in CSRF_MANUAL, (
                    method,
                    prefix + route.path,
                )
            continue
        for method in mutating:
            unprotected.add((method, prefix + route.path))
    assert total >= 100, f"route walk looks vacuous: {total}"
    assert unprotected == CSRF_EXEMPT, unprotected ^ CSRF_EXEMPT


async def test_cookie_auth_write_without_csrf_rejected_all_methods(
    client, session
):
    """Behavioural sample across POST/PUT/PATCH/DELETE: cookie-only
    writes without X-CSRF-Token are 403 csrf_failed before any work."""
    email = unique_email("csrf-methods")
    await make_user(session, email=email, is_super_admin=True)
    r = await client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": STRONG_PASSWORD},
    )
    assert r.status_code == 200, r.text  # jar now holds the cookies
    org_id = str(uuid.uuid4())
    attempts = [
        ("POST", "/api/v1/auth/support/grant",
         {"organization_id": org_id, "duration_minutes": 5, "reason": "x"}),
        ("PUT", "/api/v1/me/notification-preferences",
         {"organization_id": org_id, "opted_in": True}),
        ("PATCH", f"/api/v1/organizations/{org_id}/identity",
         {"display_name": "Forged"}),
        ("DELETE", f"/api/v1/organizations/{org_id}/members/{uuid.uuid4()}",
         None),
    ]
    for method, path, body in attempts:
        resp = await client.request(method, path, json=body)
        assert resp.status_code == 403, (method, path, resp.text)
        assert resp.json()["error"]["code"] == "csrf_failed"
    client.cookies.clear()


# --- 6. CORS ---------------------------------------------------------------------

async def test_cors_evil_origin_never_reflected(client):
    """With no origins configured (test env) an evil Origin gets no
    Access-Control-Allow-Origin on actual or preflight requests —
    never a reflected origin, never '*' with credentials."""
    evil = {"Origin": "https://evil.example.com"}
    actual = await client.get("/api/v1/auth/me", headers=evil)
    assert "access-control-allow-origin" not in actual.headers
    preflight = await client.options(
        "/api/v1/auth/login",
        headers={
            **evil,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type,x-csrf-token",
        },
    )
    assert "access-control-allow-origin" not in preflight.headers
    assert "access-control-allow-credentials" not in preflight.headers


def test_cors_wildcard_with_credentials_refuses_to_boot():
    """CORS_ALLOW_ORIGINS='*' must fail loudly at startup (cookie auth
    + credentials + wildcard is the dangerous combination)."""
    env = {**os.environ, "CORS_ALLOW_ORIGINS": "*"}
    proc = subprocess.run(
        [sys.executable, "-c", "import app.main"],
        capture_output=True,
        text=True,
        env=env,
        timeout=60,
    )
    assert proc.returncode != 0
    assert "CORS_ALLOW_ORIGINS" in proc.stderr
