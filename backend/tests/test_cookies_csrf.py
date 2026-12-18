"""Phase 17 Step 8 (D-03): httpOnly cookie auth + CSRF protection.

Proves, against the real test PostgreSQL database:
- login sets httpOnly access/refresh cookies (+ a readable CSRF cookie)
  and NO token ever appears in a JSON response body (the XSS scenario:
  injected JavaScript can read a response body, never a httpOnly cookie);
- refresh works from the cookie (with a valid CSRF token) and from the
  JSON body (dual support for non-browser clients);
- logout clears the cookies and revokes the refresh token;
- cookie-authenticated writes without (or with a forged) CSRF token
  are refused with 403 and change nothing;
- header-authenticated writes need no CSRF token (dual support);
- refresh-token rotation + reuse detection still revoke the whole
  family when the tokens travel in cookies.

Cookie tests use the raw client (its jar keeps the cookies). The
shared helpers.login() helper deliberately CLEARS the jar (tests
authenticate explicitly via auth_headers()), so it is used here only
for the header-auth (dual-support) cases.
"""

import uuid

from tests.helpers import (
    STRONG_PASSWORD,
    _reset_rate_limiter,  # noqa: F401  (autouse fixture)
    auth_headers,
    client,  # noqa: F401  (fixture, used by the tests below)
    login,
    make_user,
    unique_email,
)


def _set_cookies(response) -> dict[str, dict]:
    """Parse every Set-Cookie header into {name: {"value": ..., "flags": set}}."""
    out: dict[str, dict] = {}
    for raw in response.headers.get_list("set-cookie"):
        parts = [p.strip() for p in raw.split(";")]
        name, _, value = parts[0].partition("=")
        out[name] = {
            "value": value,
            "flags": {p.lower() for p in parts[1:]},
        }
    return out


async def _login_raw(client, email: str):
    """Log in through the real endpoint and KEEP the cookies in the
    client's jar (unlike helpers.login, which clears it)."""
    response = await client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": STRONG_PASSWORD},
    )
    assert response.status_code == 200, response.text
    return response


def _csrf_headers(client) -> dict:
    token = client.cookies.get("be-brand-csrf")
    assert token, "CSRF cookie must be set after login"
    return {"X-CSRF-Token": token}


# --- cookies set on login --------------------------------------------------

async def test_login_sets_httponly_cookies_and_no_token_in_body(client, session):
    email = unique_email("cookie-login")
    await make_user(session, email=email)
    response = await _login_raw(client, email)

    body = response.json()
    assert body == {"status": "ok", "expires_in": 900}
    assert "access_token" not in body
    assert "refresh_token" not in body

    cookies = _set_cookies(response)
    access = cookies["be-brand-access"]
    assert "httponly" in access["flags"], "access cookie must be httpOnly"
    assert "samesite=lax" in access["flags"]
    assert "path=/" in access["flags"]
    assert "max-age=900" in access["flags"]
    assert not any(f == "secure" for f in access["flags"]), (
        "dev/test is plain HTTP — a Secure cookie would be refused"
    )
    refresh = cookies["be-brand-refresh"]
    assert "httponly" in refresh["flags"], "refresh cookie must be httpOnly"
    assert "path=/api/v1/auth" in refresh["flags"], (
        "refresh cookie is scoped to the auth endpoints only"
    )
    assert "max-age=2592000" in refresh["flags"]  # 30 days
    csrf = cookies["be-brand-csrf"]
    assert "httponly" not in csrf["flags"], (
        "the CSRF cookie MUST be readable by JavaScript (double-submit)"
    )
    assert csrf["value"], "CSRF cookie must carry a token"


async def test_cookie_authenticates_reads_without_csrf(client, session):
    email = unique_email("cookie-me")
    await make_user(session, email=email)
    await _login_raw(client, email)

    # GET with only the cookies (no header, no CSRF token): reads are
    # not state-changing, so no CSRF token is needed.
    me = await client.get("/api/v1/auth/me")
    assert me.status_code == 200
    assert me.json()["email"] == email

    # A forged access cookie is a plain 401, not a session.
    client.cookies.set("be-brand-access", "garbage-not-a-token")
    forged = await client.get("/api/v1/auth/me")
    assert forged.status_code == 401


async def test_csrf_endpoint_mints_token(client):
    first = await client.get("/api/v1/auth/csrf")
    assert first.status_code == 200
    token = first.json()["csrf_token"]
    assert token
    assert client.cookies.get("be-brand-csrf") == token
    assert "httponly" not in _set_cookies(first)["be-brand-csrf"]["flags"]

    # Calling it again with the cookie returns the same token.
    second = await client.get("/api/v1/auth/csrf")
    assert second.json()["csrf_token"] == token


# --- refresh ---------------------------------------------------------------

async def test_refresh_from_cookie_with_csrf(client, session):
    email = unique_email("cookie-refresh")
    await make_user(session, email=email)
    await _login_raw(client, email)
    old_access = client.cookies.get("be-brand-access")
    old_refresh = client.cookies.get("be-brand-refresh")

    rotated = await client.post(
        "/api/v1/auth/refresh", headers=_csrf_headers(client)
    )
    assert rotated.status_code == 200, rotated.text
    body = rotated.json()
    assert body == {"status": "ok", "expires_in": 900}
    assert "access_token" not in body and "refresh_token" not in body
    # The new tokens are real: neither appears in the response body.
    assert old_refresh not in rotated.text
    assert client.cookies.get("be-brand-access") != old_access
    assert client.cookies.get("be-brand-refresh") != old_refresh

    me = await client.get("/api/v1/auth/me")
    assert me.status_code == 200


async def test_refresh_from_cookie_without_csrf_is_403_and_rotates_nothing(
    client, session
):
    email = unique_email("cookie-nocsrf")
    await make_user(session, email=email)
    await _login_raw(client, email)
    old_refresh = client.cookies.get("be-brand-refresh")

    refused = await client.post("/api/v1/auth/refresh")
    assert refused.status_code == 403
    assert refused.json()["error"]["code"] == "csrf_failed"

    # No state change: the old refresh token still rotates fine
    # (proving the refused request did not consume it).
    ok = await client.post(
        "/api/v1/auth/refresh", json={"refresh_token": old_refresh}
    )
    assert ok.status_code == 200


async def test_refresh_from_cookie_with_forged_csrf_is_403(client, session):
    email = unique_email("cookie-forged")
    await make_user(session, email=email)
    await _login_raw(client, email)

    forged = await client.post(
        "/api/v1/auth/refresh",
        headers={"X-CSRF-Token": "forged-token-the-attacker-guessed"},
    )
    assert forged.status_code == 403
    assert forged.json()["error"]["code"] == "csrf_failed"


async def test_refresh_from_body_still_works_dual_support(client, session):
    """Non-browser clients keep sending the refresh token in the JSON
    body (dual support) — no cookie, no CSRF token needed."""
    email = unique_email("body-refresh")
    await make_user(session, email=email)
    tokens = await login(client, email)

    rotated = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": tokens["refresh_token"]},
    )
    assert rotated.status_code == 200, rotated.text
    assert "access_token" not in rotated.json()
    assert "refresh_token" not in rotated.json()


async def test_refresh_reuse_via_cookies_revokes_whole_family(client, session):
    email = unique_email("cookie-reuse")
    await make_user(session, email=email)
    await _login_raw(client, email)
    first_refresh = client.cookies.get("be-brand-refresh")

    rotated = await client.post(
        "/api/v1/auth/refresh", headers=_csrf_headers(client)
    )
    assert rotated.status_code == 200
    second_refresh = client.cookies.get("be-brand-refresh")
    assert second_refresh != first_refresh

    # Present the already-rotated token again: reuse.
    client.cookies.set("be-brand-refresh", first_refresh)
    reuse = await client.post(
        "/api/v1/auth/refresh", headers=_csrf_headers(client)
    )
    assert reuse.status_code == 401

    # The whole family is revoked: the second token is dead too.
    client.cookies.set("be-brand-refresh", second_refresh)
    after = await client.post(
        "/api/v1/auth/refresh", headers=_csrf_headers(client)
    )
    assert after.status_code == 401


# --- logout ----------------------------------------------------------------

async def test_logout_clears_cookies_and_revokes(client, session):
    email = unique_email("cookie-logout")
    await make_user(session, email=email)
    await _login_raw(client, email)
    old_refresh = client.cookies.get("be-brand-refresh")

    response = await client.post(
        "/api/v1/auth/logout", headers=_csrf_headers(client)
    )
    assert response.status_code == 200
    cleared = _set_cookies(response)
    for name in ("be-brand-access", "be-brand-refresh", "be-brand-csrf"):
        assert name in cleared, f"logout must clear {name}"
        assert "max-age=0" in cleared[name]["flags"], f"{name} not cleared"

    after = await client.post(
        "/api/v1/auth/refresh", json={"refresh_token": old_refresh}
    )
    assert after.status_code == 401


async def test_logout_without_csrf_from_cookie_is_403(client, session):
    email = unique_email("cookie-logout-nocsrf")
    await make_user(session, email=email)
    await _login_raw(client, email)

    refused = await client.post("/api/v1/auth/logout")
    assert refused.status_code == 403
    # The session survived the refused logout.
    me = await client.get("/api/v1/auth/me")
    assert me.status_code == 200


# --- CSRF on a real write endpoint (dual support) --------------------------

def _org_payload() -> dict:
    suffix = uuid.uuid4().hex[:8]
    return {
        "name": f"CSRF Org {suffix}",
        "slug": f"csrf-org-{suffix}",
        "owner_email": f"csrf-owner-{suffix}@example.com",
        "owner_password": STRONG_PASSWORD,
        "owner_full_name": "CSRF Owner",
    }


async def test_header_auth_write_needs_no_csrf(client, session):
    """Dual support: a Bearer header is not ambient, so a
    header-authenticated write skips the CSRF check entirely."""
    admin = await make_user(
        session, email=unique_email("csrf-admin-h"), is_super_admin=True
    )
    tokens = await login(client, admin.email)
    response = await client.post(
        "/api/v1/organizations",
        json=_org_payload(),
        headers=auth_headers(tokens),
    )
    assert response.status_code == 201, response.text


async def test_cookie_auth_write_needs_valid_csrf(client, session):
    admin = await make_user(
        session, email=unique_email("csrf-admin-c"), is_super_admin=True
    )
    await _login_raw(client, admin.email)

    no_token = await client.post("/api/v1/organizations", json=_org_payload())
    assert no_token.status_code == 403
    assert no_token.json()["error"]["code"] == "csrf_failed"

    forged = await client.post(
        "/api/v1/organizations",
        json=_org_payload(),
        headers={"X-CSRF-Token": "attacker-guess"},
    )
    assert forged.status_code == 403

    valid = await client.post(
        "/api/v1/organizations",
        json=_org_payload(),
        headers=_csrf_headers(client),
    )
    assert valid.status_code == 201, valid.text


# --- the XSS scenario ------------------------------------------------------

async def test_no_token_value_appears_in_any_auth_response(client, session):
    """Even if JavaScript on the page reads a login/refresh response
    body (the XSS scenario), there is no token in it to steal."""
    email = unique_email("cookie-xss")
    await make_user(session, email=email)
    login_response = await _login_raw(client, email)
    access = client.cookies.get("be-brand-access")
    refresh = client.cookies.get("be-brand-refresh")
    assert access not in login_response.text
    assert refresh not in login_response.text

    rotated = await client.post(
        "/api/v1/auth/refresh", headers=_csrf_headers(client)
    )
    assert rotated.status_code == 200
    assert client.cookies.get("be-brand-access") not in rotated.text
    assert client.cookies.get("be-brand-refresh") not in rotated.text
