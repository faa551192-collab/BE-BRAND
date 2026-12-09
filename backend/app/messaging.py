"""External notification providers — Phase E (WhatsApp).

- Provider (مزود): an outside service that delivers a message to a
  parent's phone. The app talks to providers only through the
  ``NotificationProvider`` interface below, so WhatsApp can be swapped
  for SMS or email later without touching the rest of the code.
- WhatsApp Business Cloud API: Meta's official API for businesses to
  send WhatsApp messages. The app sends **template messages**
  (pre-written, Meta-approved texts with placeholders) — WhatsApp
  forbids free-form marketing messages to users who did not opt in.
- Template (قالب): a named, Meta-approved message with placeholders
  such as ``{{1}}`` (student name). The three templates below must be
  created AND approved in Meta's WhatsApp Manager before any real
  message can be sent; the code only references their names.
- Opt-in (موافقة مسبقة): a parent must explicitly agree to receive
  WhatsApp messages before anything is sent to them — enforced in
  ``app/jobs.py`` (the delivery job), never in the provider.
- Two providers ship here:
  - ``LogOnlyProvider`` (the default): writes the message to the log
    and returns a fake delivery id. Used when no WhatsApp credentials
    are configured — nothing leaves the server.
  - ``WhatsAppCloudProvider``: the real Meta API adapter. Used only
    when ``WHATSAPP_PHONE_NUMBER_ID`` and ``WHATSAPP_ACCESS_TOKEN``
    are both set in the environment. The token is never logged.
"""

import logging
from typing import Any

import httpx

from app.config import settings

logger = logging.getLogger("bebrand.messaging")

# Meta WhatsApp Business Cloud API. The version is pinned so a Meta
# upgrade cannot silently change the request shape.
WHATSAPP_API_VERSION = "v19.0"
WHATSAPP_API_BASE = f"https://graph.facebook.com/{WHATSAPP_API_VERSION}"

# Templates that must exist (and be approved) in Meta's WhatsApp
# Manager. Names are prefixed ``be_`` so they cannot collide with
# another business's templates. ``params`` lists the placeholders in
# order — {{1}}, {{2}}, ... in the template body.
TEMPLATES: dict[str, dict[str, Any]] = {
    "be_attendance_reminder": {
        "language": "ar",
        "params": ["student_name", "group_name", "session_date"],
        "description": (
            "Reminder that a student has a session today. "
            "Body: 'أهلاً {parent_name}، نذكّرك أن {student_name} لديه "
            "حصة {group_name} يوم {session_date}.'"
        ),
    },
    "be_late_fee_reminder": {
        "language": "ar",
        "params": ["student_name", "amount_egp", "due_date"],
        "description": (
            "Reminder of an unpaid fee. Body: 'أهلاً {parent_name}، "
            "نذكّرك أن رسوم {student_name} ({amount_egp} جنيه) مستحقة "
            "يوم {due_date}.'"
        ),
    },
    "be_exam_result": {
        "language": "ar",
        "params": ["student_name", "exam_title", "marks", "total_marks"],
        "description": (
            "A new grade was posted. Body: 'أهلاً {parent_name}، نتيجة "
            "{student_name} في {exam_title}: {marks} من {total_marks}.'"
        ),
    },
}


class ProviderError(Exception):
    """The provider refused the message (bad credentials, unknown
    template, invalid number, ...). The message is never retried
    blindly — the delivery job records the error."""


class NotificationProvider:
    """Interface every provider must implement."""

    name: str = "base"

    async def send(
        self,
        *,
        to: str,
        template: str,
        params: dict[str, str],
    ) -> dict[str, str]:
        """Send one template message. Returns at least
        ``{"provider_message_id": ...}``. Raises ``ProviderError`` on
        refusal. ``to`` is the recipient's phone in international
        format (e.g. ``+2010...``)."""
        raise NotImplementedError


class LogOnlyProvider(NotificationProvider):
    """Default provider: logs the message and pretends it was sent.
    Nothing leaves the server. Used when WhatsApp is not configured."""

    name = "log_only"

    async def send(
        self, *, to: str, template: str, params: dict[str, str]
    ) -> dict[str, str]:
        logger.info(
            "notification (log-only, no provider configured)",
            extra={"to": to, "template": template, "params": params},
        )
        return {"provider_message_id": f"log-only-{template}"}


class WhatsAppCloudProvider(NotificationProvider):
    """Meta WhatsApp Business Cloud API adapter."""

    name = "whatsapp_cloud"

    def __init__(
        self,
        *,
        phone_number_id: str,
        access_token: str,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self._phone_number_id = phone_number_id
        # The token is stored only in memory, never logged.
        self._access_token = access_token
        self._client = client

    def _template_payload(
        self, *, template: str, params: dict[str, str]
    ) -> dict[str, Any]:
        definition = TEMPLATES.get(template)
        if definition is None:
            raise ProviderError(f"unknown template: {template}")
        ordered = [
            {"type": "text", "text": str(params[name])}
            for name in definition["params"]
            if name in params
        ]
        if len(ordered) != len(definition["params"]):
            missing = [
                name
                for name in definition["params"]
                if name not in params
            ]
            raise ProviderError(
                f"template {template} missing params: {missing}"
            )
        return {
            "name": template,
            "language": {"code": definition["language"]},
            "components": [{"type": "body", "parameters": ordered}],
        }

    async def send(
        self, *, to: str, template: str, params: dict[str, str]
    ) -> dict[str, str]:
        payload = {
            "messaging_product": "whatsapp",
            "recipient_type": "individual",
            "to": to,
            "type": "template",
            "template": self._template_payload(
                template=template, params=params
            ),
        }
        client = self._client or httpx.AsyncClient(timeout=30)
        try:
            response = await client.post(
                f"{WHATSAPP_API_BASE}/{self._phone_number_id}/messages",
                json=payload,
                headers={"Authorization": f"Bearer {self._access_token}"},
            )
        finally:
            if self._client is None:
                await client.aclose()
        if response.status_code >= 400:
            # Never log the token; the error body may name the problem
            # (unknown template, invalid number, expired token).
            raise ProviderError(
                f"WhatsApp API refused the message "
                f"(HTTP {response.status_code}): {response.text[:500]}"
            )
        body = response.json()
        messages = body.get("messages") or []
        if not messages or not messages[0].get("id"):
            raise ProviderError(
                f"WhatsApp API gave no message id: {response.text[:500]}"
            )
        return {"provider_message_id": messages[0]["id"]}


def get_provider() -> NotificationProvider:
    """Pick the provider from the environment. WhatsApp is used only
    when BOTH the phone number id and the access token are set;
    otherwise the log-only provider is used and nothing is sent."""
    phone_number_id = (settings.whatsapp_phone_number_id or "").strip()
    access_token = (settings.whatsapp_access_token or "").strip()
    if phone_number_id and access_token:
        return WhatsAppCloudProvider(
            phone_number_id=phone_number_id,
            access_token=access_token,
        )
    return LogOnlyProvider()


def template_for_notification_type(notification_type: str) -> str | None:
    """Map an in-app notification type to its WhatsApp template, or
    None when the type has no WhatsApp template (no message is sent
    for it)."""
    return {
        "absence": "be_attendance_reminder",
        "fee_due": "be_late_fee_reminder",
        "grade_posted": "be_exam_result",
    }.get(notification_type)
