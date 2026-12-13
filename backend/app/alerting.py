"""Optional alert webhook — launch monitoring hook.

Sentry email + an uptime monitor polling /health/db are the primary
alert channels (docs/MONITORING.md). This is the optional extra: when
ALERT_WEBHOOK_URL is set (env only — webhook URLs usually embed a
secret token, so the URL is never logged or returned by /health),
a degraded /health/db check POSTs a small JSON payload to it, e.g.
for a Slack/Discord/ntfy-style incoming webhook.

Honest limits, by design:
- OFF unless the env var is set; /health reports only the boolean.
- At most one alert per event per cooldown window (in-process), so
  a 5-minute uptime poll cannot spam the channel during an outage.
  The cooldown resets on restart — acceptable for a hook, not a
  paging system.
- Fire-and-forget from the health endpoint: a slow/dead webhook
  never delays or changes the 503 response, and a failed send is
  logged by exception type only (the URL never appears).
"""

import logging
import time

import httpx

_log = logging.getLogger("bebrand.alerting")

ALERT_COOLDOWN_SECONDS = 15 * 60
ALERT_TIMEOUT_SECONDS = 3.0

_last_sent_at: dict[str, float] = {}


def reset_alert_cooldowns() -> None:
    """Test hook: forget when alerts were last sent."""
    _last_sent_at.clear()


async def maybe_send_alert(
    webhook_url: str | None,
    *,
    event: str,
    detail: str,
    environment: str = "development",
    now: float | None = None,
    transport: httpx.AsyncBaseTransport | None = None,
) -> bool:
    """POST one alert if configured and outside the cooldown.

    Returns True when a send was attempted (even if it failed),
    False when unconfigured or suppressed by the cooldown.
    Never raises."""
    if not webhook_url or not webhook_url.strip():
        return False
    current = time.monotonic() if now is None else now
    last = _last_sent_at.get(event)
    if last is not None and current - last < ALERT_COOLDOWN_SECONDS:
        return False
    # Stamp before sending so concurrent polls cannot double-fire.
    _last_sent_at[event] = current
    payload = {
        "event": event,
        "detail": detail,
        "environment": environment,
        "text": f"[BE BRAND {environment}] {event}: {detail}",
    }
    try:
        async with httpx.AsyncClient(
            timeout=ALERT_TIMEOUT_SECONDS, transport=transport
        ) as client:
            await client.post(webhook_url.strip(), json=payload)
    except Exception as exc:
        _log.warning(
            "alert webhook: send failed (%s)", type(exc).__name__
        )
    return True
