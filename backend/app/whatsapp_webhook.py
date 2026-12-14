"""Meta WhatsApp webhook — delivery status + template status.

Closes the noted delivery-status gap: until now a send was recorded
``sent`` when Meta ACCEPTED it and nothing ever confirmed delivery
(``mark_notification_delivered`` in app/jobs.py was a reserved hook
with no caller). Meta calls this webhook back per message:

- GET  /api/v1/whatsapp/webhook — Meta's one-time verification
  handshake (``hub.mode=subscribe`` + ``hub.verify_token`` must equal
  ``META_WEBHOOK_VERIFY_TOKEN``; echo ``hub.challenge``).
- POST /api/v1/whatsapp/webhook — status callbacks, trusted ONLY
  after ``X-Hub-Signature-256`` (HMAC-SHA256 of the raw body with
  the platform ``META_APP_SECRET``) verifies. Without app secret /
  verify token configured the webhook is honestly OFF (503/403) —
  it never accepts unsigned callbacks.

Handled events (everything else is acknowledged and ignored, so
Meta does not retry forever):
- ``messages`` field, ``statuses[]``: sent/delivered/read/failed by
  provider message id (wamid). Notification deliveries move
  monotonically sent -> delivered (read also lands as delivered;
  the delivery enum has no ``read``), failed records Meta's error.
  A delivered row never regresses on a late/duplicate callback.
  OTP rows: failed marks the code's delivery failed; delivered/read
  keep ``sent`` (the OTP enum has no ``delivered`` — no migration
  was invented for cosmetics).
- ``message_template_status_update`` field: per-WABA template
  approval (APPROVED/REJECTED/...) refreshes that org's
  ``templates_status`` without waiting for a manual test-status.

Tenant safety: callbacks carry no org selector and no auth; the
handler runs under the platform RLS sentinel (like the Paymob
webhook) and finds rows ONLY by Meta's provider message id / WABA
id — never by client-supplied organization. Message bodies from
inbound ``messages[]`` are NOT stored (we do not read parents'
replies; storing them would be new personal data with no product
need).
"""

import hashlib
import hmac
import logging
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models import (
    NotificationDelivery,
    OrganizationWhatsAppConfig,
    WhatsappOtpCode,
)

logger = logging.getLogger("bebrand.whatsapp_webhook")

# Monotonic delivery ranks: a callback may only move a row forward.
_DELIVERY_RANK = {
    "pending": 0, "queued": 0, "failed": 1, "sent": 2, "delivered": 3,
    "skipped": 3,
}
_META_STATUS_TO_DELIVERY = {
    "sent": "sent", "delivered": "delivered", "read": "delivered",
    "failed": "failed",
}


def webhook_configured() -> bool:
    return bool(
        (settings.meta_app_secret or "").strip()
        and (settings.meta_webhook_verify_token or "").strip()
    )


def verify_signature(raw_body: bytes, header: str | None) -> bool:
    """X-Hub-Signature-256: ``sha256=<hex HMAC of raw body>`` keyed
    with the Meta app secret. Constant-time compare; any missing
    piece fails closed."""
    secret = (settings.meta_app_secret or "").strip()
    if not secret or not header or not header.startswith("sha256="):
        return False
    expected = hmac.new(
        secret.encode(), raw_body, hashlib.sha256
    ).hexdigest()
    return hmac.compare_digest(expected, header[len("sha256="):].strip())


def verify_handshake(
    mode: str | None, token: str | None, challenge: str | None
) -> str | None:
    """Meta GET handshake: return the challenge to echo, else None."""
    expected = (settings.meta_webhook_verify_token or "").strip()
    if not expected or mode != "subscribe" or not challenge:
        return None
    if not token or not hmac.compare_digest(token, expected):
        return None
    return challenge


def parse_events(payload: dict[str, Any]) -> list[dict[str, Any]]:
    """Normalize a Meta callback into flat events (pure, testable):
    ``{kind: status, wamid, status, error}`` and
    ``{kind: template_status, waba_id, name, status}``."""
    events: list[dict[str, Any]] = []
    if not isinstance(payload, dict):
        return events
    for entry in payload.get("entry") or []:
        if not isinstance(entry, dict):
            continue
        waba_id = str(entry.get("id") or "") or None
        for change in entry.get("changes") or []:
            if not isinstance(change, dict):
                continue
            field = change.get("field")
            value = change.get("value") or {}
            if not isinstance(value, dict):
                continue
            if field == "messages":
                for status in value.get("statuses") or []:
                    if not isinstance(status, dict):
                        continue
                    wamid = status.get("id")
                    meta_status = str(status.get("status") or "").lower()
                    if not wamid or meta_status not in _META_STATUS_TO_DELIVERY:
                        continue
                    errors = status.get("errors") or []
                    error = None
                    if errors and isinstance(errors[0], dict):
                        error = str(
                            errors[0].get("title")
                            or errors[0].get("message")
                            or errors[0].get("code")
                            or ""
                        )[:300] or None
                    events.append({
                        "kind": "status", "wamid": str(wamid),
                        "status": _META_STATUS_TO_DELIVERY[meta_status],
                        "error": error,
                    })
            elif field == "message_template_status_update":
                name = value.get("message_template_name")
                event = str(value.get("event") or "").lower()
                if waba_id and name and event:
                    events.append({
                        "kind": "template_status", "waba_id": waba_id,
                        "name": str(name), "status": event,
                    })
    return events


def next_delivery_status(current: str, incoming: str) -> str:
    """Monotonic transition: delivered never regresses; a failure
    after delivery is ignored (Meta already delivered it)."""
    if _DELIVERY_RANK.get(incoming, 0) > _DELIVERY_RANK.get(current, 0):
        return incoming
    # failed (rank 1) must still replace sent? No: sent means Meta
    # accepted; a later failed is real (e.g. number not on WhatsApp)
    # and must surface — but only from sent, never from delivered.
    if incoming == "failed" and current == "sent":
        return "failed"
    return current


async def apply_events(
    session: AsyncSession, events: list[dict[str, Any]]
) -> dict[str, int]:
    """Apply parsed events under the caller's (platform) RLS
    context. Idempotent: duplicate callbacks change nothing."""
    counts = {"status_updated": 0, "template_updated": 0, "ignored": 0}
    for event in events:
        if event["kind"] == "status":
            changed = False
            delivery = (
                await session.execute(
                    select(NotificationDelivery).where(
                        NotificationDelivery.provider_message_id
                        == event["wamid"],
                        NotificationDelivery.channel == "whatsapp",
                    )
                )
            ).scalars().first()
            if delivery is not None:
                new_status = next_delivery_status(
                    delivery.status, event["status"]
                )
                if new_status != delivery.status:
                    delivery.status = new_status
                    if new_status == "failed" and event.get("error"):
                        delivery.error = (
                            f"WhatsApp delivery failed: {event['error']}"
                        )
                    changed = True
            otp = (
                await session.execute(
                    select(WhatsappOtpCode).where(
                        WhatsappOtpCode.provider_message_id
                        == event["wamid"]
                    )
                )
            ).scalars().first()
            if otp is not None and event["status"] == "failed" \
                    and otp.delivery_status == "sent":
                otp.delivery_status = "failed"
                changed = True
            counts["status_updated" if changed else "ignored"] += 1
        elif event["kind"] == "template_status":
            config = (
                await session.execute(
                    select(OrganizationWhatsAppConfig).where(
                        OrganizationWhatsAppConfig.waba_id
                        == event["waba_id"]
                    )
                )
            ).scalars().first()
            if config is None:
                counts["ignored"] += 1
                continue
            templates = dict(config.templates_status or {})
            known = dict(templates.get(event["name"]) or {})
            known["status"] = event["status"]
            templates[event["name"]] = known
            config.templates_status = templates
            config.templates_checked_at = datetime.now(UTC)
            counts["template_updated"] += 1
    await session.commit()
    return counts
