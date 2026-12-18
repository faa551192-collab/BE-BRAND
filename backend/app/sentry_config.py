"""Sentry error tracking — Phase B (reliability) + Fix Round 3 scrubbing.

Sentry is wired but OFF by default: it only activates when the
``SENTRY_DSN`` environment variable is set. The DSN is a secret and
lives only in the environment, never in code or Git.

Privacy (BRAIN_SPEC_02 item 09): sentry-sdk 3.x removed
``send_default_pii`` (passing it raises TypeError, which silently
left Sentry OFF — found Wave 2A) and its ``data_collection``
defaults are permissive (user_info/http_bodies/stack vars ON), so
collection is restricted explicitly below. That is still NOT
enough — exception messages, extras, tags and breadcrumbs can carry
student/parent phone numbers, emails, money amounts or tokens that
our own code put into an error string. ``before_send`` therefore
scrubs every event recursively before it leaves the process:
Egyptian/international phone numbers, emails, JWT/API-key shaped
tokens and money amounts become ``[REDACTED]``. Values under
sensitive keys (password/token/authorization/secret/phone/email)
are replaced wholesale.

Release tagging: ``SENTRY_RELEASE`` env, else ``GIT_SHA`` /
``RAILWAY_GIT_COMMIT_SHA`` env, else the app version passed by the
caller — so an event always names the build that produced it.
"""

from __future__ import annotations

import logging
import os
import re
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from sentry_sdk.types import Event, Hint

import sentry_sdk

_log = logging.getLogger("bebrand.sentry")

REDACTED = "[REDACTED]"

# Order matters: tokens and emails first (they contain digits/dots
# the phone patterns could partially eat), money before bare phones.
_PATTERNS: list[re.Pattern[str]] = [
    # JWT (three base64url segments, header starts eyJ)
    re.compile(r"eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}"),
    # API keys: sk-..., sk_live_..., generic long bearer-ish secrets
    re.compile(r"\bsk[-_][A-Za-z0-9_-]{8,}\b"),
    re.compile(r"(?i)\bBearer\s+[A-Za-z0-9._~+/=-]{8,}"),
    # Emails
    re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"),
    # Money with currency marker (EN + AR)
    re.compile(
        r"\b\d[\d,]*(?:\.\d+)?\s*(?:EGP|piasters?|ج\.م|جنيه|قرش|قروش)\b",
        re.IGNORECASE,
    ),
    # Money in key=value / key: value context
    re.compile(
        r"(?i)\b(amount|balance|total|fee|price|piasters?|collected|expected)"
        r"(\s*[:=]\s*)\d[\d,]*(?:\.\d+)?"
    ),
    # Egyptian mobile: 01xxxxxxxxx (optionally +20 / 0020 prefixed)
    re.compile(r"(?:\+?20|0020)?\b01\d{9}\b"),
    # International phone-ish digit runs
    re.compile(r"\+\d{10,15}\b"),
]

_SENSITIVE_KEYS = {
    "password", "passwd", "token", "access_token", "refresh_token",
    "authorization", "secret", "api_key", "apikey", "dsn",
    "phone", "phone_number", "email", "otp", "totp", "code",
}


def scrub_text(text: str) -> str:
    """Redact PII/secrets/money from one string."""
    out = text
    for pattern in _PATTERNS:
        if pattern.groups == 2:  # money key=value: keep the key
            out = pattern.sub(rf"\1\2{REDACTED}", out)
        else:
            out = pattern.sub(REDACTED, out)
    return out


def scrub_value(value: Any, key: str | None = None) -> Any:
    """Recursively scrub an event fragment (dict/list/str)."""
    if key is not None and key.lower() in _SENSITIVE_KEYS:
        return REDACTED
    if isinstance(value, str):
        return scrub_text(value)
    if isinstance(value, dict):
        return {k: scrub_value(v, k) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [scrub_value(v) for v in value]
    return value


def before_send(event: Event, hint: Hint) -> Event | None:
    """Sentry hook: no event leaves with raw PII/secrets/money.

    Covers exception values, logentry/message, extra, tags,
    breadcrumbs, request data and stack-frame locals alike because
    the whole event dict is scrubbed recursively. Never raises:
    a scrubbing bug must not crash error reporting — on failure the
    event is dropped (returning None) rather than sent raw."""
    try:
        return scrub_value(event)
    except Exception:
        return None


def resolve_release(app_version: str | None = None) -> str | None:
    for env in ("SENTRY_RELEASE", "GIT_SHA", "RAILWAY_GIT_COMMIT_SHA"):
        value = os.environ.get(env, "").strip()
        if value:
            return value
    return app_version or None


def init_sentry(
    dsn: str | None,
    environment: str = "development",
    app_version: str | None = None,
) -> bool:
    """Initialize Sentry when a DSN is configured. Returns True when
    Sentry is active, False when it stays off (no DSN). Never raises:
    a broken DSN must not stop the app from booting. The DSN itself
    is NEVER logged — only the exception type name on failure."""
    if not dsn or not dsn.strip():
        _log.info("sentry: OFF (no SENTRY_DSN configured)")
        return False
    release = resolve_release(app_version)
    try:
        sentry_sdk.init(
            dsn=dsn.strip(),
            environment=environment,
            release=release,
            traces_sample_rate=0.0,
            # sentry-sdk 3.x: send_default_pii is gone; restrict every
            # auto-collection category explicitly (defaults collect).
            # before_send scrubbing stays as the second layer.
            data_collection={
                "user_info": False,
                "cookies": {"mode": "off"},
                "http_headers": {"request": {"mode": "off"}},
                "http_bodies": [],
                "url_query_params": {"mode": "off"},
                "database_query_data": False,
                "stack_frame_variables": False,
                "frame_context_lines": 0,
            },
            before_send=before_send,
        )
    except Exception as exc:
        _log.warning(
            "sentry: FAILED to initialize (%s) — error tracking is OFF",
            type(exc).__name__,
        )
        return False
    _log.info(
        "sentry: active (environment=%s, release=%s)", environment, release
    )
    return True


def is_sentry_active() -> bool:
    """True when Sentry was initialized with a DSN in this process.

    bool(), not ``is not None``: SDK 3.x leaves dsn='' (empty string
    from an empty SENTRY_DSN env) on the client after init(dsn=None),
    which read as "active" (Wave 2A)."""
    return bool(sentry_sdk.get_client().dsn)
