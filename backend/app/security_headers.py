"""Security response headers — Phase C (SEC-API-06).

- Security headers (ترويسات أمان): extra HTTP headers the server sends
  with every response so browsers refuse common attacks — e.g. a page
  from another site cannot embed the app in a frame (clickjacking), and
  the browser will not guess a response's content type (MIME sniffing).
- The headers added here:
  - ``X-Content-Type-Options: nosniff`` — never guess the content type.
  - ``X-Frame-Options: DENY`` — never allow framing (anti-clickjacking).
  - ``Referrer-Policy: no-referrer`` — never leak the URL to other sites.
  - ``Strict-Transport-Security`` — force HTTPS for a year. Sent
    when the request is HTTPS, when the proxy says it was
    (``X-Forwarded-Proto: https`` — behind Railway the app itself
    sees plain HTTP, so scheme-only HSTS never fired live), or in
    production. Browsers ignore HSTS received over plain HTTP, so
    a spoofed forwarded header cannot weaken anything.
  - ``Permissions-Policy`` — camera/microphone/geolocation off
    (the JSON API needs none of them).
  - ``Content-Security-Policy: default-src 'none'; frame-ancestors 'none'``
    — the API serves JSON only, so no content source is allowed at all.
    The interactive docs (/docs, /redoc, /openapi.json) are exempted:
    they load Swagger UI assets and a CSP of 'none' would break them.
- The ``Server`` header (which leaks the server software) is removed.
"""

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response

from app.config import settings

# Paths that serve the interactive API docs — they need their own
# assets, so no Content-Security-Policy is set on them.
_CSP_EXEMPT_PATHS = {"/docs", "/redoc", "/openapi.json"}


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    """Add security headers to every response."""

    async def dispatch(self, request: Request, call_next) -> Response:
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer"
        forwarded_proto = (
            request.headers.get("x-forwarded-proto", "")
            .split(",")[0]
            .strip()
            .lower()
        )
        if (
            request.url.scheme == "https"
            or forwarded_proto == "https"
            or (settings.app_environment or "").strip().lower()
            == "production"
        ):
            response.headers["Strict-Transport-Security"] = (
                "max-age=31536000; includeSubDomains"
            )
        response.headers["Permissions-Policy"] = (
            "camera=(), microphone=(), geolocation=()"
        )
        if request.url.path not in _CSP_EXEMPT_PATHS:
            response.headers["Content-Security-Policy"] = (
                "default-src 'none'; frame-ancestors 'none'"
            )
        # The Server header leaks the server software/version.
        if "server" in response.headers:
            del response.headers["server"]
        return response
