"""General API rate-limit middleware — Phase C (SEC-API-05).

One client IP gets a fixed window of requests (600/minute by default,
see ``api_rate_limit_per_minute`` in app/config.py). Over the limit the
API answers 429 with the standard error envelope and a ``Retry-After``
header (in seconds) telling the client when to try again.

/health and /health/db are exempt — a health check must never be
rate-limited. Login has its own stricter lockout (SEC-AUTH-04) and the
six heavy operations have their own per-user limiter; this middleware
is the catch-all for everything else.

Counters (this limiter, login lockout, heavy-operation) live in
Redis via app/rate_limit_store.py, shared across API instances, so
scaling past one instance no longer multiplies the limits. If Redis
is unreachable the limiters fall back to per-instance in-memory
counters (logged, circuit-broken) instead of blocking traffic —
degraded to the old single-instance semantics until Redis recovers,
never silently. RATE_LIMIT_BACKEND=memory disables Redis entirely.
"""

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from app.security import check_api_rate_limit, client_ip

# Health checks must never be rate-limited. OPTIONS preflights are
# exempt too: they carry no auth, do no work, and browsers send them
# automatically before every cross-origin call — limiting them would
# break legitimate CORS flows instead of stopping abuse.
_EXEMPT_PATHS = {"/health", "/health/db"}


class ApiRateLimitMiddleware(BaseHTTPMiddleware):
    """Reject over-limit clients with 429 before the app does any work."""

    async def dispatch(self, request: Request, call_next) -> Response:
        if request.url.path in _EXEMPT_PATHS or request.method == "OPTIONS":
            return await call_next(request)
        # client_ip: socket peer by default; last X-Forwarded-For
        # entry only behind a configured trusted proxy — otherwise
        # every user shares the proxy's single rate-limit bucket.
        retry_after = check_api_rate_limit(client_ip(request))
        if retry_after is not None:
            return JSONResponse(
                status_code=429,
                content={
                    "error": {
                        "code": "rate_limited",
                        "message": "Too many requests. Please try again shortly.",
                    }
                },
                headers={"Retry-After": str(retry_after)},
            )
        return await call_next(request)
