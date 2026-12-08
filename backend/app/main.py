"""FastAPI application — Phase 3 foundation + Phase 4 auth.

Error envelope (API_SPECIFICATION.md §1, SEC-API-04): every error is
{"error": {"code": ..., "message": ...}} — generic, no stack traces, no SQL,
no internal paths. Details go to server logs only.
"""

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import text
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.config import settings
from app.db import engine
from app.errors import ApiError
from app.routers import attendance as attendance_router
from app.routers import auth as auth_router
from app.routers import exams as exams_router
from app.routers import finance as finance_router
from app.routers import groups as groups_router
from app.routers import learning as learning_router
from app.routers import me as me_router
from app.routers import notifications as notifications_router
from app.routers import organizations as organizations_router
from app.routers import reports as reports_router
from app.routers import stream as stream_router
from app.routers import students as students_router
from app.routers import subscriptions as subscriptions_router

app = FastAPI(title=settings.app_name, debug=settings.debug)

# CORS (deployment): the hosted frontend lives on a different origin than
# the API, so browsers need explicit permission. Allowed origins come from
# the CORS_ALLOW_ORIGINS env var (see app/config.py). Empty = no
# cross-origin access (same-origin / dev-proxy only).
if settings.cors_allow_origins.strip():
    from fastapi.middleware.cors import CORSMiddleware

    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            origin.strip()
            for origin in settings.cors_allow_origins.split(",")
            if origin.strip()
        ],
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )


@app.exception_handler(ApiError)
async def api_error_handler(request: Request, exc: ApiError) -> JSONResponse:
    error: dict = {"code": exc.code, "message": exc.message}
    if exc.details is not None:
        error["details"] = exc.details
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": error},
    )


@app.exception_handler(RequestValidationError)
async def validation_error_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    return JSONResponse(
        status_code=422,
        content={
            "error": {
                "code": "validation_error",
                "message": "Validation failed.",
                "details": jsonable_encoder(exc.errors()),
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
        content={"error": {"code": code, "message": str(exc.detail)}},
    )


@app.exception_handler(Exception)
async def unhandled_error_handler(request: Request, exc: Exception) -> JSONResponse:
    if settings.debug:
        raise exc
    return JSONResponse(
        status_code=500,
        content={
            "error": {
                "code": "internal_error",
                "message": "An internal error occurred.",
            }
        },
    )


app.include_router(auth_router.router, prefix="/api/v1")
app.include_router(organizations_router.router, prefix="/api/v1")
app.include_router(students_router.router, prefix="/api/v1")
app.include_router(groups_router.router, prefix="/api/v1")
app.include_router(attendance_router.router, prefix="/api/v1")
app.include_router(exams_router.router, prefix="/api/v1")
app.include_router(exams_router.student_router, prefix="/api/v1")
app.include_router(finance_router.router, prefix="/api/v1")
app.include_router(finance_router.finance_router, prefix="/api/v1")
app.include_router(me_router.router, prefix="/api/v1")
app.include_router(learning_router.router, prefix="/api/v1")
app.include_router(stream_router.router, prefix="/api/v1")
app.include_router(notifications_router.router, prefix="/api/v1")
app.include_router(reports_router.router, prefix="/api/v1")
app.include_router(reports_router.audit_router, prefix="/api/v1")
app.include_router(subscriptions_router.router, prefix="/api/v1")
app.include_router(subscriptions_router.org_router, prefix="/api/v1")


@app.get("/health")
async def health() -> dict:
    return {"status": "ok", "app": settings.app_name}


@app.get("/health/db")
async def health_db() -> dict:
    async with engine.connect() as conn:
        await conn.execute(text("SELECT 1"))
    return {"status": "ok", "database": "connected"}
