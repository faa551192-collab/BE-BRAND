"""Structured JSON logging + request IDs — Phase B (reliability).

- Structured log (سجل منظم): every log line is ONE JSON object
  (``{"ts": ..., "level": ..., "message": ..., ...}``). A machine can
  parse it, a human can read it, and a log service can search it —
  unlike free-form text lines.
- request_id (معرّف الطلب): a unique ID (UUID4) generated for every
  HTTP request. The same ID is attached to every log line of that
  request and returned in the ``X-Request-ID`` response header, so
  one request's logs can be traced end to end. A client may send its
  own ``X-Request-ID`` header; the server honors it when present.
- Sensitive data never reaches the logs: the middleware logs only
  method, path, status and timing — never request bodies, headers,
  tokens or passwords. Any extra field whose key looks secret is
  replaced with ``[REDACTED]`` (see ``SENSITIVE_KEYS``).
"""

import json
import logging
import time
import uuid
from contextvars import ContextVar
from typing import Any

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response

# Keys that must never appear with their real value in a log line.
# A key is redacted when it CONTAINS one of these substrings
# (case-insensitive), so `access_token`, `jwt_secret` and friends are
# all caught, not just exact matches.
SENSITIVE_KEYS = frozenset(
    {
        "password",
        "passwd",
        "pwd",
        "token",
        "jwt",
        "secret",
        "authorization",
        "auth",
        "api_key",
        "apikey",
        "dsn",
        "credit_card",
        "card_number",
        "ssn",
        "national_id",
    }
)


_TOKEN_PATH_PREFIXES = ("/api/v1/stream/", "/api/v1/invites/")


def redact_path(path: str) -> str:
    """Bearer tokens travel in these URL paths (signed stream URLs,
    student invite links); the raw path must never reach the logs,
    where anyone with log access could replay the token."""
    for prefix in _TOKEN_PATH_PREFIXES:
        if path.startswith(prefix):
            rest = path[len(prefix):]
            suffix = "/redeem" if rest.endswith("/redeem") else ""
            return f"{prefix}[REDACTED]{suffix}"
    return path


def _is_sensitive(key: str) -> bool:
    lowered = key.lower()
    return any(part in lowered for part in SENSITIVE_KEYS)


def redact(obj: Any) -> Any:
    """Return a copy of ``obj`` with every sensitive value replaced
    by ``[REDACTED]``. Dicts and lists are walked recursively; other
    values pass through unchanged."""
    if isinstance(obj, dict):
        return {
            key: ("[REDACTED]" if _is_sensitive(str(key)) else redact(value))
            for key, value in obj.items()
        }
    if isinstance(obj, (list, tuple)):
        return [redact(item) for item in obj]
    return obj


# The request_id of the request being handled by this task.
# ContextVar (متغير سياق): a value that is local to the current
# async task, so concurrent requests never see each other's ID.
request_id_var: ContextVar[str | None] = ContextVar(
    "bebrand_request_id", default=None
)


def get_request_id() -> str | None:
    """The request_id of the current request, or None outside one."""
    return request_id_var.get()


class JsonFormatter(logging.Formatter):
    """Format a log record as one JSON object per line."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "ts": self.formatTime(record, "%Y-%m-%dT%H:%M:%S%z"),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        request_id = request_id_var.get()
        if request_id is not None:
            payload["request_id"] = request_id
        # Any structured extra fields the caller attached (record
        # attributes beyond the standard ones) are redacted first.
        standard = {
            "name",
            "msg",
            "args",
            "levelname",
            "levelno",
            "pathname",
            "filename",
            "module",
            "exc_info",
            "exc_text",
            "stack_info",
            "lineno",
            "funcName",
            "created",
            "msecs",
            "relativeCreated",
            "thread",
            "threadName",
            "processName",
            "process",
            "message",
            "asctime",
            "taskName",
        }
        extras = {
            key: value
            for key, value in record.__dict__.items()
            if key not in standard
        }
        if extras:
            payload.update(redact(extras))
        if record.exc_info:
            payload["exc_info"] = self.formatException(record.exc_info)
        return json.dumps(payload, ensure_ascii=False, default=str)


def configure_logging(level: str = "INFO") -> None:
    """Route all application logs through the JSON formatter.

    The root handler is replaced (uvicorn's default plain-text
    handler is removed) so every line the app emits is JSON. The
    uvicorn access logger is silenced: this middleware already logs
    one JSON line per request, and the access log would only
    duplicate it in a different format.
    """
    handler = logging.StreamHandler()
    handler.setFormatter(JsonFormatter())
    root = logging.getLogger()
    root.handlers = [handler]
    root.setLevel(level.upper())
    logging.getLogger("uvicorn.access").setLevel(logging.WARNING)
    logging.getLogger("uvicorn.error").propagate = True


class RequestIdMiddleware(BaseHTTPMiddleware):
    """Assign a request_id to every request, log the request as one
    JSON line when it finishes, and return the ID in the
    ``X-Request-ID`` response header."""

    async def dispatch(self, request: Request, call_next) -> Response:
        incoming = request.headers.get("x-request-id")
        request_id = incoming.strip() if incoming and incoming.strip() else uuid.uuid4().hex
        token = request_id_var.set(request_id)
        logger = logging.getLogger("bebrand.http")
        started = time.perf_counter()
        try:
            response = await call_next(request)
            duration_ms = round((time.perf_counter() - started) * 1000, 2)
            # Logged BEFORE the ContextVar is reset (see the finally
            # below): the formatter reads the request_id from the
            # ContextVar at format time, so resetting first would
            # strip the request_id from this very line.
            logger.info(
                "request completed",
                extra={
                    "method": request.method,
                    "path": redact_path(request.url.path),
                    "status_code": response.status_code,
                    "duration_ms": duration_ms,
                },
            )
            response.headers["X-Request-ID"] = request_id
            return response
        except Exception:
            # Logged while the ContextVar is still set, so this line
            # also carries the request_id.
            logger.exception(
                "request failed",
                extra={
                    "method": request.method,
                    "path": redact_path(request.url.path),
                    "status_code": 500,
                },
            )
            raise
        finally:
            request_id_var.reset(token)
