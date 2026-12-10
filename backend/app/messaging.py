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
  - ``LogOnlyProvider`` (DEV-ONLY, Phase 17 Step 3): writes the
    message to the log and returns a fake delivery id. Used only
    in development, or when ``MESSAGING_ALLOW_LOG_ONLY=true``.
    In any other environment ``get_provider()`` RAISES
    ``ProviderMisconfigured`` instead of returning it, and its
    ``send`` refuses too — a message must never be recorded as
    delivered when nothing was sent.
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


class ProviderMisconfigured(Exception):
    """No usable messaging provider is configured (Phase 17 Step 3).

    Raised LOUDLY — never swallowed — when the app is asked to send
    a WhatsApp message in a non-dev environment without real
    WhatsApp credentials and without the explicit log-only flag.
    The old behaviour (silently logging the message and recording
    it as "sent" with a fake id) is gone: a message must never be
    reported delivered when nothing was sent."""


def log_only_allowed() -> bool:
    """May the log-only (fake) provider be used? Only in development,
    or when the owner explicitly allows it with
    ``MESSAGING_ALLOW_LOG_ONLY=true`` (staging smoke tests only)."""
    env = (settings.app_environment or "").strip().lower()
    return env == "development" or bool(settings.messaging_allow_log_only)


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
    """Dev-only provider: logs the message and returns a fake id.
    Nothing leaves the server. Phase 17 Step 3: ``send`` refuses
    outright when the log-only provider is not allowed in this
    environment (see ``log_only_allowed``) — a fake id must never
    be recorded as a real delivery outside development."""

    name = "log_only"

    async def send(
        self, *, to: str, template: str, params: dict[str, str]
    ) -> dict[str, str]:
        if not log_only_allowed():
            raise ProviderMisconfigured(
                "LogOnlyProvider is dev-only: refusing to pretend a "
                "WhatsApp message was sent in environment "
                f"'{settings.app_environment}'. Configure "
                "WHATSAPP_PHONE_NUMBER_ID + WHATSAPP_ACCESS_TOKEN, "
                "or set MESSAGING_ALLOW_LOG_ONLY=true for a staging "
                "smoke test — never in production."
            )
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
    when BOTH the phone number id and the access token are set.
    Otherwise the log-only provider is used ONLY where
    ``log_only_allowed()`` says so (development, or the explicit
    staging flag). In any other environment this RAISES
    ``ProviderMisconfigured`` — fail loudly, never pretend delivery.

    NOTE: only ONE of the two credentials set is also a loud failure
    (a half-configured provider would silently fall back before)."""
    phone_number_id = (settings.whatsapp_phone_number_id or "").strip()
    access_token = (settings.whatsapp_access_token or "").strip()
    if phone_number_id and access_token:
        return WhatsAppCloudProvider(
            phone_number_id=phone_number_id,
            access_token=access_token,
        )
    if phone_number_id or access_token:
        raise ProviderMisconfigured(
            "WhatsApp is half-configured: only one of "
            "WHATSAPP_PHONE_NUMBER_ID / WHATSAPP_ACCESS_TOKEN is set. "
            "Set both, or clear both."
        )
    if log_only_allowed():
        return LogOnlyProvider()
    raise ProviderMisconfigured(
        "No WhatsApp provider is configured in environment "
        f"'{settings.app_environment}' and the log-only provider is "
        "dev-only. Set WHATSAPP_PHONE_NUMBER_ID + "
        "WHATSAPP_ACCESS_TOKEN for real sending, or set "
        "MESSAGING_ALLOW_LOG_ONLY=true for a staging smoke test — "
        "never in production."
    )


def describe_active_provider() -> str:
    """One line for the startup log: which messaging provider is
    active, or why none is. Never raises — a misconfiguration is
    reported as text here (the loud failure happens at send time)."""
    try:
        return get_provider().name
    except ProviderMisconfigured as exc:
        return f"MISCONFIGURED: {exc}"


def template_for_notification_type(notification_type: str) -> str | None:
    """Map an in-app notification type to its WhatsApp template, or
    None when the type has no WhatsApp template (no message is sent
    for it)."""
    return {
        "absence": "be_attendance_reminder",
        "fee_due": "be_late_fee_reminder",
        "grade_posted": "be_exam_result",
    }.get(notification_type)
