"""httpOnly cookie auth + CSRF protection (Phase 17 Step 8, D-03).

Glossary (one line each):
- httpOnly cookie: a cookie JavaScript cannot read (``document.cookie``
  never sees it), so a cross-site-scripting (XSS) flaw — injected
  JavaScript running in the page — can no longer steal the token.
- CSRF (cross-site request forgery): a malicious site tricking the
  victim's browser into sending an authenticated request (cookies are
  sent automatically, so the attacker needs no token to trigger one).
- Double-submit cookie (the CSRF pattern used here): the server sets a
  second, readable cookie holding a random token; JavaScript reads it
  and sends the same value back in an ``X-CSRF-Token`` header. A
  cross-site attacker cannot read the cookie (same-origin policy), so
  it cannot forge the header, and the request is refused.
- SameSite: a cookie attribute that tells the browser when to attach
  the cookie to a cross-site request (``Lax`` = same-site requests
  plus top-level GET navigations; ``None`` = always, requires Secure).
- Secure: a cookie attribute that sends the cookie only over HTTPS.

Design (dual support — see docs/PHASE17_STEP8_COOKIES_CSRF.md):
- The browser authenticates with the httpOnly cookies. Non-browser
  clients (tests, scripts, curl) keep authenticating with the
  ``Authorization: Bearer`` header — dropping header auth would break
  every existing test and script for no security gain, because a
  header is not ambient: a malicious site cannot make the browser
  attach a header it does not know.
- CSRF is therefore required ONLY for cookie-authenticated writes:
  a state-changing request (POST/PUT/PATCH/DELETE) whose only
  credential is the cookie must carry a valid ``X-CSRF-Token`` header
  matching the CSRF cookie. Header-authenticated writes skip the
  check (the header itself is the proof), reads (GET) never need it,
  and the login / password-reset endpoints are unauthenticated, so
  they are exempt by construction.
- ``/auth/refresh`` and ``/auth/logout`` accept the refresh token
  from the cookie OR from the JSON body (dual support for the old
  clients; an explicit body token wins over the cookie). A refresh
  token in the JSON body is not ambient — an attacker cannot supply
  a value it does not know — so CSRF is required only when the
  token came from the cookie.
"""

import hmac
import secrets

from fastapi import Request, Response

from app.config import settings
from app.errors import ApiError

# Cookie names (browser-visible, not secrets — the values are).
ACCESS_COOKIE = "be-brand-access"
REFRESH_COOKIE = "be-brand-refresh"
CSRF_COOKIE = "be-brand-csrf"
CSRF_HEADER = "X-CSRF-Token"

WRITE_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})


def _cookie_flags() -> dict:
    """Shared flags for all three cookies. SameSite=None without
    Secure is rejected by browsers, so None forces Secure on."""
    samesite = settings.cookie_samesite.lower()
    secure = settings.cookie_secure_effective or samesite == "none"
    return {
        "secure": secure,
        "samesite": samesite,
        "domain": settings.cookie_domain,
    }


def new_csrf_token() -> str:
    """A fresh random CSRF token (not a credential — its secrecy
    comes from the same-origin policy, not from the value)."""
    return secrets.token_urlsafe(32)


def set_csrf_cookie(response: Response, token: str) -> None:
    """The CSRF cookie is deliberately NOT httpOnly: JavaScript must
    read it to send the matching header (that is the whole pattern)."""
    response.set_cookie(
        CSRF_COOKIE,
        token,
        httponly=False,
        path="/",
        max_age=settings.refresh_token_expire_days * 24 * 60 * 60,
        **_cookie_flags(),
    )


def set_auth_cookies(
    response: Response,
    *,
    access_token: str,
    refresh_token: str,
    csrf_token: str | None = None,
) -> str:
    """Set the access + refresh cookies (httpOnly) and the CSRF
    cookie. The CSRF token is fresh unless one is passed in —
    /auth/refresh passes the existing one through, so a second tab's
    in-flight write is not invalidated by a rotation. The refresh
    cookie is scoped to ``/api/v1/auth`` — it is only ever sent to
    the auth endpoints, never to the rest of the API."""
    flags = _cookie_flags()
    response.set_cookie(
        ACCESS_COOKIE,
        access_token,
        httponly=True,
        path="/",
        max_age=settings.access_token_expire_minutes * 60,
        **flags,
    )
    response.set_cookie(
        REFRESH_COOKIE,
        refresh_token,
        httponly=True,
        path="/api/v1/auth",
        max_age=settings.refresh_token_expire_days * 24 * 60 * 60,
        **flags,
    )
    token = csrf_token or new_csrf_token()
    set_csrf_cookie(response, token)
    return token


def clear_auth_cookies(response: Response) -> None:
    """Delete all three cookies (logout). The path must match the one
    the cookie was set with, or the browser keeps the old cookie."""
    flags = _cookie_flags()
    response.delete_cookie(ACCESS_COOKIE, path="/", **flags)
    response.delete_cookie(REFRESH_COOKIE, path="/api/v1/auth", **flags)
    response.delete_cookie(CSRF_COOKIE, path="/", **flags)


def csrf_token_valid(request: Request) -> bool:
    """True when the X-CSRF-Token header equals the CSRF cookie
    (constant-time comparison — no timing oracle)."""
    header = request.headers.get(CSRF_HEADER, "")
    cookie = request.cookies.get(CSRF_COOKIE, "")
    if not header or not cookie:
        return False
    return hmac.compare_digest(header, cookie)


def ensure_csrf(request: Request) -> None:
    """Refuse a cookie-authenticated write without a valid CSRF
    token: 403, and no state change happens (callers check this
    before doing any work)."""
    if not csrf_token_valid(request):
        raise ApiError(
            403, "csrf_failed", "Missing or invalid CSRF token."
        )
