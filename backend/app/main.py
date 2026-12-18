"""FastAPI application — Phase 3 foundation + Phase 4 auth.

Error envelope (API_SPECIFICATION.md §1, SEC-API-04): every error is
{"error": {"code": ..., "message": ...}} — generic, no stack traces, no SQL,
no internal paths. Details go to server logs only.
"""

import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.config import settings
from app.db import engine
from app.errors import ApiError
from app.logging_config import RequestIdMiddleware, configure_logging
from app.messaging import describe_active_provider
from app.rate_limit import ApiRateLimitMiddleware
from app.routers import attendance as attendance_router
from app.routers import auth as auth_router
from app.routers import branches as branches_router
from app.routers import consent as consent_router
from app.routers import exams as exams_router
from app.routers import finance as finance_router
from app.routers import groups as groups_router
from app.routers import homework as homework_router
from app.routers import jobs as jobs_router
from app.routers import leaderboard as leaderboard_router
from app.routers import learning as learning_router
from app.routers import me as me_router
from app.routers import notification_preferences as notification_preferences_router
from app.routers import notifications as notifications_router
from app.routers import organizations as organizations_router
from app.routers import payments as payments_router

# Phase 23B (§23 items 5-7, 9): contacts import, scheduled
# messages, cheating flags, org Excel export.
from app.routers import phase23b as phase23b_router
from app.routers import platform_admin as platform_admin_router
from app.routers import reports as reports_router
from app.routers import revision as revision_router
from app.routers import search as search_router
from app.routers import smart as smart_router  # Phase 23A
from app.routers import speaking as speaking_router
from app.routers import stream as stream_router
from app.routers import students as students_router
from app.routers import subscriptions as subscriptions_router
from app.routers import teacher as teacher_router
from app.routers import trial_applications as trial_applications_router
from app.routers import whatsapp as whatsapp_router
from app.routers import white_label as white_label_router
from app.security_headers import SecurityHeadersMiddleware
from app.sentry_config import init_sentry, is_sentry_active

logger = logging.getLogger(__name__)

# Phase B (reliability): structured JSON logs for every line the app
# emits, and Sentry error tracking — off unless SENTRY_DSN is set.
configure_logging(settings.log_level)
init_sentry(settings.sentry_dsn, settings.sentry_environment, settings.app_version)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Startup log: WhatsApp is per-organization (each org sends
    from its own connected number; no platform sender), and whether
    the dev-only log-only fake is allowed here — a log-only provider
    in production must never go unnoticed. This does NOT stop boot
    (the API still works); a disconnected org's sends fail loudly
    at send time instead."""
    _log = logging.getLogger("bebrand.startup")
    _log.info("messaging provider: %s", describe_active_provider())
    yield


def docs_urls(environment: str) -> dict:
    """Interactive API docs are a full endpoint map: on in dev/test,
    OFF in production (Phase A security M5)."""
    if (environment or "").strip().lower() == "production":
        return {"docs_url": None, "redoc_url": None, "openapi_url": None}
    return {"docs_url": "/docs", "redoc_url": "/redoc",
            "openapi_url": "/openapi.json"}


app = FastAPI(
    title=settings.app_name,
    debug=settings.debug,
    lifespan=lifespan,
    **docs_urls(settings.app_environment),
)

# CORS (deployment): the hosted frontend lives on a different origin than
# the API, so browsers need explicit permission. Allowed origins come from
# the CORS_ALLOW_ORIGINS env var (see app/config.py). Empty = no
# cross-origin access (same-origin / dev-proxy only).
# Phase 17 Step 8 (D-03): cookie auth needs credentials — the browser
# only sends the httpOnly cookies cross-origin when the API answers
# Access-Control-Allow-Credentials: true AND names an explicit origin.
# A "*" origin is rejected by browsers together with credentials, so a
# "*" here fails the boot loudly instead of failing every login silently.
if settings.cors_allow_origins.strip():
    from fastapi.middleware.cors import CORSMiddleware

    _cors_origins = [
        origin.strip()
        for origin in settings.cors_allow_origins.split(",")
        if origin.strip()
    ]
    if "*" in _cors_origins:
        raise ValueError(
            "CORS_ALLOW_ORIGINS must list explicit origins (never '*'): "
            "cookie auth requires Access-Control-Allow-Credentials, which "
            "browsers refuse together with a '*' origin."
        )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=_cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

# General API rate limiting (Phase C): added after CORS and before the
# request-ID middleware, so it runs inside the request-ID middleware
# (a 429 still carries X-Request-ID) and outside CORS.
app.add_middleware(ApiRateLimitMiddleware)

# Request IDs (Phase B): added after the rate limiter so it is outside
# it — it sees every request, including CORS preflights, and logs one
# JSON line per request.
app.add_middleware(RequestIdMiddleware)

# Security headers (Phase C): added last so it is the outermost
# middleware — every response, including 429s and CORS preflights,
# carries the security headers.
app.add_middleware(SecurityHeadersMiddleware)


def _message_key(code: str, status_code: int, path: str) -> str:
    """Stable i18n key for the envelope (frontend localizes from it)."""
    if status_code == 403 and "/finance" in path:
        return "finance.forbidden"
    return {
        "validation_error": "validation.failed",
        "unauthorized": "auth.unauthorized",
        "forbidden": "auth.forbidden",
        "not_found": "resource.not_found",
        "conflict": "resource.conflict",
        "rate_limited": "rate.limited",
        "internal_error": "server.internal_error",
    }.get(code, f"error.{code}")


@app.exception_handler(ApiError)
async def api_error_handler(request: Request, exc: ApiError) -> JSONResponse:
    error: dict = {
        "code": exc.code,
        "message_key": exc.message_key
        or _message_key(exc.code, exc.status_code, request.url.path),
        "message": exc.message,
    }
    if exc.details is not None:
        error["details"] = exc.details
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": error},
    )


def _integrity_details(exc: IntegrityError) -> dict[str, str | None]:
    """Extract PostgreSQL diagnostics across asyncpg/psycopg wrappers.

    asyncpg exposes constraint_name/table_name/column_name/sqlstate
    directly (and SQLAlchemy may expose it as driver_exception);
    psycopg exposes them under diag. Reading only diag made every
    asyncpg conflict generic and hid the exact live constraint.
    """
    candidates = [getattr(exc, "driver_exception", None), exc.orig]
    details: dict[str, str | None] = {}
    for field, attrs in {
        "constraint": ("constraint_name",),
        "table": ("table_name",),
        "column": ("column_name",),
        "pgcode": ("sqlstate", "pgcode"),
    }.items():
        value = None
        for candidate in candidates:
            if candidate is None:
                continue
            for source in (candidate, getattr(candidate, "diag", None)):
                if source is None:
                    continue
                for attr in attrs:
                    value = getattr(source, attr, None)
                    if value:
                        break
                if value:
                    break
            if value:
                break
        details[field] = str(value) if value else None
    return details


@app.exception_handler(IntegrityError)
async def _integrity_handler(request: Request, exc: IntegrityError) -> JSONResponse:
    details = _integrity_details(exc)
    constraint = details["constraint"]
    logger.warning(
        "integrity conflict constraint=%s pgcode=%s table=%s column=%s path=%s",
        constraint,
        details["pgcode"],
        details["table"],
        details["column"],
        request.url.path,
    )
    messages = {
        "uq_memberships_organization_user": "This user is already a member.",
        "uq_subscriptions_organization_id": "This organization already has a subscription.",
        "users_phone_key": "An account with this phone number already exists.",
        "users_email_key": "An account with this email already exists.",
    }
    message = messages.get(constraint or '')
    if message is None and details["pgcode"] == "23502":
        # NOT NULL has no constraint name. Phone-only member creation
        # must never be reported as a duplicate record.
        message = "A required field is missing."
        if details["table"] == "users" and details["column"] == "email":
            message = "Email is required by the current database schema."
    return JSONResponse(
        status_code=409,
        content={"error": {"code": "conflict", "message_key": "resource.conflict", "message": message or "This record already exists."}},
    )


@app.exception_handler(RequestValidationError)
async def validation_error_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    # Normalized [{field, code}] — never raw Pydantic {type, loc, msg}
    # and never the submitted input value.
    details = []
    for e in exc.errors():
        loc = [str(s) for s in e.get("loc", ()) if s not in ("body", "query", "path")]
        details.append({"field": loc[-1] if loc else "", "code": e.get("type", "invalid")})
    missing = any(d["code"] == "missing" for d in details)
    return JSONResponse(
        status_code=422,
        content={
            "error": {
                "code": "validation_error",
                "message_key": "validation.missing_field" if missing else "validation.failed",
                "message": "Validation failed.",
                "details": details,
            }
        },
    )


@app.exception_handler(StarletteHTTPException)
async def http_error_handler(
    request: Request, exc: StarletteHTTPException
) -> JSONResponse:
    code = {
        401: "unauthorized",
        403: "forbidden",
        404: "not_found",
        405: "method_not_allowed",
        429: "rate_limited",
    }.get(exc.status_code, "error")
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": {"code": code, "message_key": _message_key(code, exc.status_code, request.url.path), "message": str(exc.detail)}},
    )


@app.exception_handler(Exception)
async def unhandled_error_handler(request: Request, exc: Exception) -> JSONResponse:
    logging.getLogger(__name__).exception("unhandled error", exc_info=exc)
    if settings.debug:
        raise exc
    return JSONResponse(
        status_code=500,
        content={
            "error": {
                "code": "internal_error",
                "message_key": "server.internal_error",
                "message": "An internal error occurred.",
            }
        },
    )


app.include_router(auth_router.router, prefix="/api/v1")
app.include_router(organizations_router.router, prefix="/api/v1")
# Per-org WhatsApp connection (owner/admin; each org sends from
# its own number, no platform sender).
app.include_router(whatsapp_router.router, prefix="/api/v1")
# Public Meta WhatsApp webhook (delivery/template status; signature-
# verified, see app/whatsapp_webhook.py).
app.include_router(whatsapp_router.webhook_router, prefix="/api/v1")
app.include_router(branches_router.router, prefix="/api/v1")
app.include_router(students_router.router, prefix="/api/v1")
app.include_router(groups_router.router, prefix="/api/v1")
app.include_router(homework_router.router, prefix="/api/v1")
app.include_router(attendance_router.router, prefix="/api/v1")
app.include_router(exams_router.router, prefix="/api/v1")
app.include_router(exams_router.student_router, prefix="/api/v1")
# Phase 21C: student ideas — revision-quiz drafts, speaking tasks,
# leaderboard. No push to GitHub, no Railway touch: local copy only.
app.include_router(revision_router.router, prefix="/api/v1")
app.include_router(speaking_router.router, prefix="/api/v1")
app.include_router(leaderboard_router.router, prefix="/api/v1")
app.include_router(finance_router.router, prefix="/api/v1")
app.include_router(finance_router.finance_router, prefix="/api/v1")
app.include_router(me_router.router, prefix="/api/v1")
# Launch blocker: guardian consent (parent + staff capture points).
app.include_router(consent_router.me_router, prefix="/api/v1")
app.include_router(consent_router.students_router, prefix="/api/v1")
app.include_router(jobs_router.router, prefix="/api/v1")
app.include_router(learning_router.router, prefix="/api/v1")
app.include_router(stream_router.router, prefix="/api/v1")
app.include_router(notifications_router.router, prefix="/api/v1")
app.include_router(notification_preferences_router.router, prefix="/api/v1")
app.include_router(payments_router.router, prefix="/api/v1")
app.include_router(payments_router.webhook_router, prefix="/api/v1")
# Vodafone Cash claims + owner number settings (Dec 12).
app.include_router(payments_router.claims_router, prefix="/api/v1")
app.include_router(payments_router.org_vc_router, prefix="/api/v1")
app.include_router(reports_router.router, prefix="/api/v1")
app.include_router(reports_router.audit_router, prefix="/api/v1")
app.include_router(subscriptions_router.router, prefix="/api/v1")
app.include_router(platform_admin_router.router, prefix="/api/v1")
app.include_router(platform_admin_router.org_router, prefix="/api/v1")
# Teacher trial applications (owner decision Dec 13): public apply +
# status check; SUPER_ADMIN approve/reject queue. The free month is
# by application only — approval creates org + owner + trial.
app.include_router(trial_applications_router.public_router, prefix="/api/v1")
app.include_router(trial_applications_router.admin_router, prefix="/api/v1")
app.include_router(subscriptions_router.org_router, prefix="/api/v1")
app.include_router(teacher_router.router, prefix="/api/v1")
app.include_router(teacher_router.public_router, prefix="/api/v1")
# Phase 22B (white label): org identity + public org pages.
app.include_router(white_label_router.router, prefix="/api/v1")
app.include_router(white_label_router.public_router, prefix="/api/v1")
app.include_router(smart_router.router, prefix="/api/v1")  # Phase 23A
# Mono identity (Dec 15): global students+groups search.
app.include_router(search_router.router, prefix="/api/v1")
# Phase 23B (smart features, Worker B).
app.include_router(phase23b_router.router, prefix="/api/v1")


@app.get("/health")
async def health() -> dict:
    # Liveness only (fast, no database round-trip): the process is up
    # and serving. /health/db below is the readiness check that also
    # proves the database is reachable. `version` lets operators and
    # the frontend confirm which release is running.
    from app.smart import push_enabled

    return {
        "status": "ok",
        "app": settings.app_name,
        "version": settings.app_version,
        # Which environment answered (development/staging/production)
        # — catches "I set the env var on the wrong service".
        "environment": settings.app_environment,
        # Integration wiring, booleans only (gap-audit fix): the
        # owner can verify Sentry/VAPID actually took effect after
        # setting env vars, instead of trusting a silent no-op.
        # ai_generation stays False until a provider client is
        # wired — a key alone does not generate questions (the
        # endpoint returns an honest 501, see core.generate_revision_draft).
        "integrations": {
            "sentry": is_sentry_active(),
            "web_push": push_enabled(),
            "ai_generation": False,
            "alert_webhook": bool(
                settings.alert_webhook_url
                and settings.alert_webhook_url.strip()
            ),
        },
    }


# A hung (not refused) database must not hang the readiness check
# with it: cap the probe well under any uptime-monitor timeout.
HEALTH_DB_TIMEOUT_SECONDS = 5.0
_alert_tasks: set[asyncio.Task] = set()


async def _db_ping() -> None:
    async with engine.connect() as conn:
        await conn.execute(text("SELECT 1"))


@app.get("/health/db")
async def health_db() -> JSONResponse:
    # Readiness: 200 only when the database actually answers. On
    # failure return an honest 503 "degraded" (uptime monitors and
    # load balancers key off the status code) instead of an
    # unhandled 500. No internals in the body; the log line carries
    # only the exception type — connection errors can embed the
    # DATABASE_URL, credentials included.
    try:
        await asyncio.wait_for(
            _db_ping(), timeout=HEALTH_DB_TIMEOUT_SECONDS
        )
    except Exception as exc:
        logging.getLogger("bebrand.health").error(
            "health/db: database unreachable (%s)", type(exc).__name__
        )
        # Optional alert webhook (app/alerting.py), fire-and-forget:
        # it must never delay or change this 503. Cooldown inside
        # maybe_send_alert stops a polling monitor spamming it.
        if settings.alert_webhook_url:
            from app.alerting import maybe_send_alert

            task = asyncio.create_task(
                maybe_send_alert(
                    settings.alert_webhook_url,
                    event="health_db_degraded",
                    detail="database unreachable",
                    environment=settings.app_environment,
                )
            )
            _alert_tasks.add(task)
            task.add_done_callback(_alert_tasks.discard)
        return JSONResponse(
            status_code=503,
            content={"status": "degraded", "database": "unreachable"},
        )
    return JSONResponse(
        content={"status": "ok", "database": "connected"}
    )
