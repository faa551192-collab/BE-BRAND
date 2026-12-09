"""Sentry error tracking — Phase B (reliability).

Sentry is a service that reports application errors to us the moment
they happen in production, with the stack trace and the request that
caused them — instead of us discovering the error from an angry user
days later.

It is wired here but OFF by default: it only activates when the
``SENTRY_DSN`` environment variable is set. The DSN is the
address/key of our Sentry project (a secret), so it lives only in
the environment, never in code or Git. No real Sentry project exists
yet — a real DSN still needs the owner to create a free Sentry
project; until then the app runs normally with tracking off.

sentry-sdk 3.x sends no personal data (PII) by default, and no
performance tracing is enabled here (``traces_sample_rate=0``) —
errors only.
"""

import sentry_sdk


def init_sentry(dsn: str | None, environment: str = "development") -> bool:
    """Initialize Sentry when a DSN is configured. Returns True when
    Sentry is active, False when it stays off (no DSN). Never raises:
    a broken DSN must not stop the app from booting."""
    if not dsn or not dsn.strip():
        return False
    try:
        sentry_sdk.init(
            dsn=dsn.strip(),
            environment=environment,
            traces_sample_rate=0.0,
        )
        return True
    except Exception:
        return False


def is_sentry_active() -> bool:
    """True when Sentry was initialized with a DSN in this process.
    (``Client.is_active()`` is not used: in sentry-sdk 3.x it
    returns True unconditionally; the DSN is the real signal.)"""
    return sentry_sdk.get_client().dsn is not None
