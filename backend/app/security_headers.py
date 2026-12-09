"""Security response headers — Phase C (SEC-API-06).

- Security headers (ترويسات أمان): extra HTTP headers the server sends
  with every response so browsers refuse common attacks — e.g. a page
  from another site cannot embed the app in a frame (clickjacking), and
  the browser will not guess a response's content type (MIME sniffing).
- The headers added here:
  - ``X-Content-Type-Options: nosniff`` — never guess the content type.
  - ``X-Frame-Options: DENY`` — never allow framing (anti-clickjacking).
  - ``Referrer-Policy: no-referrer`` — never leak the URL to other sites.
  - ``Strict-Transport-Security`` — only on HTTPS: force HTTPS for a year.
  - ``Content-Security-Policy: default-src 'none'; frame-ancestors 'none'``
    — the API serves JSON only, so no content source is allowed at all.
    The interactive docs (/docs, /redoc, /openapi.json) are exempted:
    they load Swagger UI assets and a CSP of 'none' would break them.
- The ``Server`` header (which leaks the server software) is removed.
"""

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response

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
        if request.url.scheme == "https":
            response.headers["Strict-Transport-Security"] = (
                "max-age=31536000; includeSubDomains"
            )
        if request.url.path not in _CSP_EXEMPT_PATHS:
            response.headers["Content-Security-Policy"] = (
                "default-src 'none'; frame-ancestors 'none'"
            )
        # The Server header leaks the server software/version.
        if "server" in response.headers:
            del response.headers["server"]
        return response
