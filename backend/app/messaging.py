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
  such as ``{{1}}`` (student name). Every template in the catalog
  below must be created AND approved in Meta's WhatsApp Manager
  before any real message can be sent; the code only references
  their names. ``template_catalog()`` returns the exact name,
  category, language, body and examples to submit to Meta.
- Manual fallback (إرسال يدوي): while the owner has no WhatsApp
  Business keys, ``manual_fallback_payload()`` builds a ready
  wa.me link a staff member taps to send from their own WhatsApp.
  It is NEVER a delivery: the payload says ``not_sent`` until a
  human taps it, it requires recorded opt-in, and it refuses OTP
  templates outright (a code in a wa.me URL would leak to whoever
  holds the link).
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
import re
from typing import Any
from urllib.parse import quote

import httpx

from app.config import settings

logger = logging.getLogger("bebrand.messaging")

# Meta WhatsApp Business Cloud API. The version is pinned so a Meta
# upgrade cannot silently change the request shape.
WHATSAPP_API_VERSION = "v19.0"
WHATSAPP_API_BASE = f"https://graph.facebook.com/{WHATSAPP_API_VERSION}"

# Template catalog: the single source of truth for every WhatsApp
# template the platform may send. Each entry is submission-ready for
# Meta's WhatsApp Manager: name, category (utility = transactional
# updates the parent asked for; authentication = one-time codes,
# which Meta formats with a copy-code button), language, the exact
# Arabic body with {{1}}.. placeholders, the placeholder names in
# order, and one example value per placeholder (Meta requires
# examples at submission). Names are prefixed ``be_`` so they cannot
# collide with another business's templates.
#
# AUDIT FIX: absence used to map to ``be_attendance_reminder`` whose
# body says "your child HAS a session today" — the opposite of an
# absence alert. Absence now has its own ``be_absence_alert``; the
# reminder template stays in the catalog for pre-session reminders.
TEMPLATES: dict[str, dict[str, Any]] = {
    "be_absence_alert": {
        "category": "utility",
        "language": "ar",
        "params": ["student_name", "group_name", "session_date"],
        "body": (
            "السلام عليكم، نبلغكم أن الطالب {{1}} كان غائبًا عن حصة "
            "{{2}} يوم {{3}}. برجاء المتابعة معنا إذا كان هناك عذر."
        ),
        "examples": ["أحمد علي", "مجموعة الصف الأول الإعدادي", "2026-12-13"],
        "description": "Instant absence alert to the parent.",
    },
    "be_attendance_reminder": {
        "category": "utility",
        "language": "ar",
        "params": ["student_name", "group_name", "session_date"],
        "body": (
            "السلام عليكم، نذكّركم أن الطالب {{1}} لديه حصة {{2}} "
            "يوم {{3}}."
        ),
        "examples": ["أحمد علي", "مجموعة الصف الأول الإعدادي", "2026-12-13"],
        "description": "Reminder that a student has a session today.",
    },
    "be_late_fee_reminder": {
        "category": "utility",
        "language": "ar",
        "params": ["student_name", "amount_egp", "due_date"],
        "body": (
            "السلام عليكم، نذكّركم أن رسوم الطالب {{1}} بمبلغ {{2}} "
            "جنيه مستحقة يوم {{3}}. برجاء السداد في أقرب وقت."
        ),
        "examples": ["أحمد علي", "150.00", "2026-12-15"],
        "description": "Payment reminder for an unpaid/overdue fee.",
    },
    "be_payment_receipt": {
        "category": "utility",
        "language": "ar",
        "params": [
            "student_name",
            "amount_egp",
            "payment_date",
            "remaining_egp",
        ],
        "body": (
            "السلام عليكم، تم استلام مبلغ {{2}} جنيه عن الطالب {{1}} "
            "بتاريخ {{3}}. المتبقي من الرسوم: {{4}} جنيه. شكرًا لكم."
        ),
        "examples": ["أحمد علي", "150.00", "2026-12-13", "0.00"],
        "description": "Digital receipt after a payment is recorded.",
    },
    "be_exam_result": {
        "category": "utility",
        "language": "ar",
        "params": ["student_name", "exam_title", "marks", "total_marks"],
        "body": "السلام عليكم، نتيجة الطالب {{1}} في {{2}}: {{3}} من {{4}}.",
        "examples": ["أحمد علي", "امتحان الوحدة الأولى", "9", "10"],
        "description": "A new grade was posted.",
    },
    "be_otp_password_reset": {
        "category": "authentication",
        "language": "ar",
        "params": ["code"],
        "body": (
            "{{1}} هو رمز التحقق الخاص بك لإعادة تعيين كلمة المرور. "
            "لأمانك، لا تشارك هذا الرمز مع أي شخص."
        ),
        "examples": ["123456"],
        # Meta authentication templates carry a copy-code button;
        # the send payload repeats the code in the button component.
        "buttons": [{"type": "copy_code"}],
        "description": "Forgot-password one-time code (app/otp.py).",
    },
    "be_otp_account_activation": {
        "category": "authentication",
        "language": "ar",
        "params": ["code"],
        "body": (
            "{{1}} هو رمز تفعيل حسابك. لأمانك، لا تشارك هذا الرمز "
            "مع أي شخص."
        ),
        "examples": ["123456"],
        "buttons": [{"type": "copy_code"}],
        "description": "Account-activation one-time code (app/otp.py).",
    },
}


def template_catalog() -> list[dict[str, Any]]:
    """The submission-ready catalog for Meta's WhatsApp Manager:
    one dict per template with everything the owner pastes in
    (name, category, language, body, examples, buttons). This is
    a READY-TO-SUBMIT list, not proof of approval — approval lives
    in Meta and the code cannot see it."""
    return [
        {
            "name": name,
            "category": definition["category"],
            "language": definition["language"],
            "body": definition["body"],
            "params": list(definition["params"]),
            "examples": list(definition["examples"]),
            "buttons": [dict(b) for b in definition.get("buttons", [])],
            "description": definition["description"],
        }
        for name, definition in TEMPLATES.items()
    ]


def _validated_params(
    template: str, params: dict[str, str]
) -> dict[str, Any]:
    definition = TEMPLATES.get(template)
    if definition is None:
        raise ProviderError(f"unknown template: {template}")
    missing = [n for n in definition["params"] if n not in params]
    if missing:
        raise ProviderError(
            f"template {template} missing params: {missing}"
        )
    return definition


def render_template_text(template: str, params: dict[str, str]) -> str:
    """The Arabic text a parent would read: the catalog body with
    {{1}}.. replaced by the param values, in catalog order. Used
    for the manual wa.me fallback (and previews) — the real API
    send ships the template name + params, never this text."""
    definition = _validated_params(template, params)
    values = [str(params[name]) for name in definition["params"]]

    def _sub(match: re.Match) -> str:
        index = int(match.group(1)) - 1
        return values[index] if 0 <= index < len(values) else match.group(0)

    return re.sub(r"\{\{(\d+)\}\}", _sub, definition["body"])


def manual_fallback_payload(
    *,
    to: str | None,
    template: str,
    params: dict[str, str],
    opted_in: bool,
) -> dict[str, Any]:
    """Ready-to-tap wa.me payload for staff while WhatsApp Business
    keys are pending (the honest OFF state). Enforcement:
    - authentication (OTP) templates are REFUSED — a code must
      never travel in a wa.me URL;
    - without recorded opt-in the payload is ``blocked_opt_out``
      and carries NO link and NO message text (a fallback must not
      become an opt-in bypass);
    - an unusable number is ``blocked_invalid_phone``, never a
      broken link;
    - a usable payload is ``manual_action_required`` /
      ``not_sent``: nothing was delivered until a human taps it.
    """
    definition = _validated_params(template, params)
    if definition["category"] == "authentication":
        raise ProviderError(
            "OTP templates have no manual wa.me fallback: a one-time "
            "code must never be placed in a wa.me link."
        )
    base = {
        "channel": "manual_whatsapp",
        "template": template,
        "delivery": "not_sent",
    }
    if not opted_in:
        return {
            **base,
            "status": "blocked_opt_out",
            "whatsapp_url": None,
            "message": None,
            "reason": (
                "no WhatsApp opt-in recorded for this recipient — "
                "record the parent's consent first"
            ),
        }
    from app.contacts import normalize_phone

    phone = normalize_phone(to)
    if phone is None:
        return {
            **base,
            "status": "blocked_invalid_phone",
            "whatsapp_url": None,
            "message": None,
            "reason": "no usable mobile number on file",
        }
    message = render_template_text(template, params)
    return {
        **base,
        "status": "manual_action_required",
        "to": phone,
        "message": message,
        "whatsapp_url": f"https://wa.me/{phone[1:]}?text={quote(message)}",
        "reason": (
            "WhatsApp Business is not configured yet; a staff member "
            "must tap the link to send from their own WhatsApp"
        ),
    }


def whatsapp_delivery_status() -> dict[str, Any]:
    """Honest state of WhatsApp sending, safe to show in the UI:
    never includes keys, never claims templates are approved
    (approval is Meta-side and invisible to the code)."""
    phone_number_id = (settings.whatsapp_phone_number_id or "").strip()
    access_token = (settings.whatsapp_access_token or "").strip()
    if phone_number_id and access_token:
        mode, available = "whatsapp_cloud", True
    elif phone_number_id or access_token:
        mode, available = "misconfigured_half_configured", False
    elif log_only_allowed():
        mode, available = "log_only_dev", False
    else:
        mode, available = "off_no_keys", False
    return {
        "available": available,
        "mode": mode,
        "manual_fallback_available": True,
        "templates_must_be_approved_in_meta": True,
        "template_names": sorted(TEMPLATES),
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
        # OTP codes (and any param named like one) are NEVER logged,
        # even in dev: logs get shipped and kept.
        safe_params = {
            key: ("***" if "code" in key.lower() else value)
            for key, value in params.items()
        }
        logger.info(
            "notification (log-only, no provider configured)",
            extra={"to": to, "template": template, "params": safe_params},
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
        definition = _validated_params(template, params)
        ordered = [
            {"type": "text", "text": str(params[name])}
            for name in definition["params"]
        ]
        components: list[dict[str, Any]] = [
            {"type": "body", "parameters": ordered}
        ]
        if definition["category"] == "authentication":
            # Meta authentication templates: the code is repeated
            # in the copy-code button component (sub_type "url",
            # index 0) or Meta rejects the send.
            components.append(
                {
                    "type": "button",
                    "sub_type": "url",
                    "index": "0",
                    "parameters": [
                        {"type": "text", "text": str(params["code"])}
                    ],
                }
            )
        return {
            "name": template,
            "language": {"code": definition["language"]},
            "components": components,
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
        "absence": "be_absence_alert",
        "fee_due": "be_late_fee_reminder",
        "payment_received": "be_payment_receipt",
        "grade_posted": "be_exam_result",
    }.get(notification_type)
