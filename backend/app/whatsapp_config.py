"""Per-organization WhatsApp connection (owner decision).

WhatsApp sends from EACH TEACHER/org's OWN number, never from a
platform number. Every organization connects its own WhatsApp
Business Account (WABA) + phone number, either:

- manually: the owner/admin pastes ``phone_number_id``, ``waba_id``,
  the display number and a Meta access token, or
- via Meta Embedded Signup: the frontend runs Meta's signup flow
  for the teacher's own WABA and posts back the short-lived ``code``
  + ``waba_id`` + ``phone_number_id``; the server exchanges the code
  for an access token with the platform Meta app secret
  (``META_APP_ID`` / ``META_APP_SECRET`` env). Without those env
  values Embedded Signup is honestly OFF (501) — no fake connect.

Rules enforced here:

- The org's access token is stored ONLY Fernet-encrypted at rest
  (same pattern as TOTP secrets in app/totp.py: key derived from a
  server secret with a domain separator) and is NEVER returned by
  any endpoint or written to logs/audit details. Views expose only
  ``has_access_token``.
- Status is honest: ``disconnected`` (nothing usable stored),
  ``pending`` (credentials stored, not yet verified with Meta),
  ``connected`` (test-status verified the number with Meta),
  ``error`` (last verification/exchange failed, ``last_error``
  says why). Sending requires ``connected`` — a pasted token alone
  never reads as connected.
- Template approval is per-WABA: ``templates_status`` records what
  Meta last reported for each catalog template in THIS org's WABA
  (approved / pending / rejected / not_found / ...). Approval is
  never assumed; a template known not-approved is refused at send
  time with the reason instead of a blind Meta error.
- Tenant isolation: config rows are tenant rows (RLS + org filter).
  Owner/admin endpoints go through ``require_org_role``; cross-org
  callers get the generic 403. Job/OTP routing resolves the org
  server-side (notification's organization_id; the OTP user's
  memberships) — never from client input — and reads the config
  under that org's RLS context, restoring the caller's context
  afterwards.
- Honest disconnected state: an org that has not connected cannot
  auto-send. Notification delivery fails loudly
  (``ProviderMisconfigured``) with the manual wa.me fallback
  attached for staff; OTP minting is refused outside development.
  The dev-only log-only fake still applies in development exactly
  as before (recorded ``log_only``, never ``sent``).
- Paid automation add-on (owner decision Dec 14): manual wa.me is
  included FREE for every org and is never gated here. AUTOMATIC
  sends additionally require an ACTIVE whatsapp_automation
  entitlement (app/addons.py), granted only after a platform admin
  confirms a Vodafone Cash / InstaPay claim. Connecting/verifying
  a number stays free (setup), sending is what the add-on buys.
  This module is the single choke point: notifications (jobs) and
  OTP both resolve their provider here, so the gate cannot be
  bypassed by a new caller that forgets to check.

HONEST LIMITS:
- Rotating the encryption source secret (WHATSAPP_ENCRYPTION_SECRET,
  else TOTP_ENCRYPTION_SECRET, else JWT_SECRET_KEY) makes stored
  org tokens undecryptable — those orgs show ``error`` and must
  reconnect. Set a dedicated WHATSAPP_ENCRYPTION_SECRET in
  production.
- Embedded Signup exchange stores the token as ``pending``; the
  WABA may still need app subscription / number registration /
  template approval inside Meta before test-status can verify it.
  This code never claims otherwise.
"""

import base64
import hashlib
import logging
import re
import uuid
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit import log_audit
from app.config import settings
from app.contacts import normalize_phone
from app.errors import ApiError
from app.messaging import (
    TEMPLATES,
    WHATSAPP_API_BASE,
    LogOnlyProvider,
    NotificationProvider,
    ProviderMisconfigured,
    WhatsAppCloudProvider,
    log_only_allowed,
    template_catalog,
)
from app.models import (
    GuardianLink,
    OrganizationMembership,
    OrganizationWhatsAppConfig,
    StudentLink,
    User,
)
from app.rls import PLATFORM_ORG_ID, set_org_context
from app.tenancy import require_org_role

logger = logging.getLogger("bebrand.whatsapp_config")

# Roles that may view/manage an org's WhatsApp connection. The token
# is the org's sending credential — teachers/assistants/students/
# parents never see even its existence details beyond this gate.
MANAGER_ROLES = ("ORGANIZATION_OWNER", "ADMIN")

_META_ID_RE = re.compile(r"^\d{5,32}$")


# --- token encryption at rest (TOTP pattern, app/totp.py) -------------------

def _fernet():
    from cryptography.fernet import Fernet

    material = (
        (getattr(settings, "whatsapp_encryption_secret", None) or "")
        or (getattr(settings, "totp_encryption_secret", None) or "")
        or settings.jwt_secret_key
    )
    key = base64.urlsafe_b64encode(
        hashlib.sha256(
            f"be-brand-whatsapp-v1:{material}".encode()
        ).digest()
    )
    return Fernet(key)


def encrypt_token(token: str) -> str:
    return _fernet().encrypt(token.encode()).decode()


def decrypt_token(encrypted: str | None) -> str | None:
    if not encrypted:
        return None
    try:
        return _fernet().decrypt(encrypted.encode()).decode()
    except Exception:
        # Rotated secret / corrupted ciphertext: undecryptable is an
        # honest error state, never a crash and never a guess.
        return None


# --- RLS context save/restore -------------------------------------------------

@asynccontextmanager
async def _org_context(session: AsyncSession, organization_id):
    """Run queries under one org's RLS context, restoring the
    caller's previous context afterwards (session-scope set_config
    is transactional, so restoring before the caller's commit keeps
    the caller's context; a rollback reverts to it anyway). Used by
    server-side routing (jobs/OTP) where the org comes from DB rows,
    never from the client."""
    previous = (
        await session.execute(
            text(
                "SELECT current_setting('app.current_org_id', true)"
            )
        )
    ).scalar_one()
    await set_org_context(session, organization_id)
    try:
        yield
    finally:
        await session.execute(
            text("SELECT set_config('app.current_org_id', :v, false)"),
            {"v": previous or ""},
        )


# --- config row access --------------------------------------------------------

async def get_config_row(
    session: AsyncSession, organization_id: uuid.UUID
) -> OrganizationWhatsAppConfig | None:
    """The org's config row or None. Caller is responsible for the
    RLS context (endpoint: require_org_role set it; routing:
    _org_context). The organization_id filter is always applied —
    RLS is defense in depth, not the only scope."""
    return (
        await session.execute(
            select(OrganizationWhatsAppConfig).where(
                OrganizationWhatsAppConfig.organization_id
                == organization_id
            )
        )
    ).scalars().first()


async def _get_or_create_row(
    session: AsyncSession, organization_id: uuid.UUID
) -> OrganizationWhatsAppConfig:
    row = await get_config_row(session, organization_id)
    if row is None:
        row = OrganizationWhatsAppConfig(
            organization_id=organization_id, status="disconnected"
        )
        session.add(row)
        await session.flush()
    return row


def embedded_signup_available() -> bool:
    return bool(
        (settings.meta_app_id or "").strip()
        and (settings.meta_app_secret or "").strip()
    )


def config_view(
    organization_id: uuid.UUID,
    row: OrganizationWhatsAppConfig | None,
) -> dict[str, Any]:
    """Owner/admin-safe view. NEVER contains the token (plain or
    encrypted) — only ``has_access_token``. No row = the honest
    disconnected default."""
    templates_status = (row.templates_status if row else None) or {}
    templates = []
    for entry in template_catalog():
        known = templates_status.get(entry["name"]) or {}
        templates.append(
            {
                "name": entry["name"],
                "category": entry["category"],
                "language": entry["language"],
                # Per-WABA approval as last read from Meta; "unknown"
                # until test-status checks this org's WABA.
                "status": known.get("status", "unknown"),
                # Submission-ready text: approval is per-WABA, so
                # the teacher must create each template in THEIR
                # WhatsApp Manager — the exact body/examples to
                # paste travel with the status (activation runbook).
                "body": entry["body"],
                "params": entry["params"],
                "examples": entry["examples"],
                "description": entry["description"],
            }
        )
    return {
        "organization_id": str(organization_id),
        "status": row.status if row else "disconnected",
        "connected": bool(row and row.status == "connected"),
        "connection_method": row.connection_method if row else None,
        "phone_number_id": row.phone_number_id if row else None,
        "waba_id": row.waba_id if row else None,
        "display_number": row.display_number if row else None,
        "has_access_token": bool(row and row.access_token_encrypted),
        "token_expires_at": (
            row.token_expires_at.isoformat()
            if row and row.token_expires_at
            else None
        ),
        # Honest expiry: an expired token cannot send even when the
        # row still reads 'connected' (provider guard enforces it).
        "token_expired": bool(
            row and row.token_expires_at
            and row.token_expires_at <= datetime.now(UTC)
        ),
        "connected_at": (
            row.connected_at.isoformat()
            if row and row.connected_at
            else None
        ),
        "last_verified_at": (
            row.last_verified_at.isoformat()
            if row and row.last_verified_at
            else None
        ),
        "last_error": row.last_error if row else None,
        "templates": templates,
        "templates_checked_at": (
            row.templates_checked_at.isoformat()
            if row and row.templates_checked_at
            else None
        ),
        "manual_fallback_available": True,
        # Dec 14 add-on state; filled by _view_with_addon (async).
        # Manual wa.me is free/included; automation is the paid part.
        "manual_included": True,
        "automation_addon": None,
        "embedded_signup": {
            "available": embedded_signup_available(),
            # Public identifiers for the frontend Meta JS SDK;
            # the app secret never leaves the server.
            "app_id": (settings.meta_app_id or "").strip() or None,
            "config_id": (
                (settings.meta_embedded_signup_config_id or "").strip()
                or None
            ),
        },
    }


async def _view_with_addon(
    session: AsyncSession,
    organization_id: uuid.UUID,
    row: OrganizationWhatsAppConfig | None,
) -> dict[str, Any]:
    from app.addons import addon_view

    view = config_view(organization_id, row)
    view["automation_addon"] = (
        await addon_view(session, organization_id)
    )["automation"]
    return view


async def _require_manager(
    session: AsyncSession, *, user: User, organization_id: uuid.UUID
) -> None:
    await require_org_role(
        session, user=user, organization_id=organization_id,
        roles=MANAGER_ROLES,
    )


# --- endpoints' service functions --------------------------------------------

async def view_config(
    session: AsyncSession, *, user: User, organization_id: uuid.UUID
) -> dict[str, Any]:
    await _require_manager(
        session, user=user, organization_id=organization_id
    )
    row = await get_config_row(session, organization_id)
    return await _view_with_addon(session, organization_id, row)


async def view_addon(
    session: AsyncSession, *, user: User, organization_id: uuid.UUID
) -> dict[str, Any]:
    """Manual-free / automation-add-on state (OWNER/ADMIN only)."""
    await _require_manager(
        session, user=user, organization_id=organization_id
    )
    from app.addons import addon_view

    return await addon_view(session, organization_id)


async def purchase_addon(
    session: AsyncSession, *, user: User, organization_id: uuid.UUID
) -> dict[str, Any]:
    """Start/resume buying automation (OWNER/ADMIN only). Returns
    the open add-on invoice to pay by Vodafone Cash / InstaPay
    claim; activation waits for platform-admin confirmation."""
    await _require_manager(
        session, user=user, organization_id=organization_id
    )
    from app.addons import purchase_whatsapp_addon

    return await purchase_whatsapp_addon(
        session, user=user, organization_id=organization_id
    )


def _validate_meta_id(value: str, field: str) -> str:
    cleaned = (value or "").strip()
    if not _META_ID_RE.match(cleaned):
        raise ApiError(
            422, "validation_error",
            f"{field} must be the numeric id from Meta's WhatsApp "
            "Manager.",
        )
    return cleaned


async def connect_manual(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    phone_number_id: str,
    waba_id: str | None,
    display_number: str | None,
    access_token: str,
) -> dict[str, Any]:
    """Store the org's own Meta credentials (token encrypted).
    Status becomes ``pending`` — NOT connected — until test-status
    verifies the number with Meta."""
    await _require_manager(
        session, user=user, organization_id=organization_id
    )
    phone_number_id = _validate_meta_id(
        phone_number_id, "phone_number_id"
    )
    waba_id = (
        _validate_meta_id(waba_id, "waba_id") if waba_id else None
    )
    token = (access_token or "").strip()
    if len(token) < 20:
        raise ApiError(
            422, "validation_error",
            "access_token looks too short to be a Meta access token.",
        )
    display = None
    if display_number:
        display = normalize_phone(display_number)
        if display is None:
            raise ApiError(
                422, "validation_error",
                "display_number must be a valid mobile number.",
            )
    row = await _get_or_create_row(session, organization_id)
    row.phone_number_id = phone_number_id
    row.waba_id = waba_id
    row.display_number = display
    row.access_token_encrypted = encrypt_token(token)
    row.status = "pending"
    row.connection_method = "manual"
    row.token_expires_at = None
    row.templates_status = {}
    row.templates_checked_at = None
    row.connected_at = None
    row.last_verified_at = None
    row.last_error = None
    row.connected_by_user_id = user.id
    await log_audit(
        session,
        action="whatsapp.config_connected_manual",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="organization_whatsapp_config",
        target_id=row.id,
        # Ids only — never the token.
        details={
            "phone_number_id": phone_number_id,
            "waba_id": waba_id,
            "display_number": display,
        },
    )
    await session.commit()
    return await _view_with_addon(session, organization_id, row)


async def disconnect(
    session: AsyncSession, *, user: User, organization_id: uuid.UUID
) -> dict[str, Any]:
    """Disconnect the org's WhatsApp: token and ids are wiped, so
    nothing can send until the org reconnects. Idempotent."""
    await _require_manager(
        session, user=user, organization_id=organization_id
    )
    row = await _get_or_create_row(session, organization_id)
    row.phone_number_id = None
    row.waba_id = None
    row.display_number = None
    row.access_token_encrypted = None
    row.status = "disconnected"
    row.connection_method = None
    row.token_expires_at = None
    row.templates_status = {}
    row.templates_checked_at = None
    row.connected_at = None
    row.last_verified_at = None
    row.last_error = None
    row.connected_by_user_id = None
    await log_audit(
        session,
        action="whatsapp.config_disconnected",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="organization_whatsapp_config",
        target_id=row.id,
        details={},
    )
    await session.commit()
    return await _view_with_addon(session, organization_id, row)


def _sanitize_meta_error(exc: Exception, token: str | None) -> str:
    message = str(exc)[:500]
    if token:
        message = message.replace(token, "***")
    return message


async def _meta_get(
    client: httpx.AsyncClient, path: str, token: str,
    params: dict | None = None,
) -> dict:
    response = await client.get(
        f"{WHATSAPP_API_BASE}/{path}",
        params=params or {},
        headers={"Authorization": f"Bearer {token}"},
    )
    if response.status_code >= 400:
        raise ProviderMisconfigured(
            f"Meta refused the request (HTTP "
            f"{response.status_code}): {response.text[:300]}"
        )
    return response.json()


async def test_status(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    client: httpx.AsyncClient | None = None,
) -> dict[str, Any]:
    """Verify the stored connection with Meta (read-only calls):
    the phone number must answer, and the WABA's template list is
    recorded per template. Success -> ``connected``; any refusal
    -> ``error`` with the sanitized reason. A disconnected org is
    reported as disconnected — never fake-verified. ``client`` is
    for tests (fake transport); production creates a real one."""
    await _require_manager(
        session, user=user, organization_id=organization_id
    )
    row = await get_config_row(session, organization_id)
    if (
        row is None
        or row.status == "disconnected"
        or not row.phone_number_id
        or not row.access_token_encrypted
    ):
        return await _view_with_addon(session, organization_id, row)
    token = decrypt_token(row.access_token_encrypted)
    now = datetime.now(UTC)
    if token is None:
        row.status = "error"
        row.last_error = (
            "Stored WhatsApp token cannot be decrypted (encryption "
            "secret rotated?) — disconnect and reconnect this "
            "organization's WhatsApp."
        )
        await session.commit()
        return await _view_with_addon(session, organization_id, row)
    own_client = client is None
    client = client or httpx.AsyncClient(timeout=30)
    try:
        phone = await _meta_get(
            client, row.phone_number_id, token,
            params={
                "fields": "display_phone_number,verified_name,"
                "quality_rating"
            },
        )
        templates_status: dict[str, Any] = {}
        if row.waba_id:
            listing = await _meta_get(
                client, f"{row.waba_id}/message_templates", token,
                params={
                    "fields": "name,status,category,language",
                    "limit": "100",
                },
            )
            by_name = {
                item.get("name"): item
                for item in (listing.get("data") or [])
            }
            for name in TEMPLATES:
                item = by_name.get(name)
                if item is None:
                    templates_status[name] = {"status": "not_found"}
                else:
                    templates_status[name] = {
                        "status": str(
                            item.get("status") or "unknown"
                        ).lower(),
                        "category": item.get("category"),
                        "language": item.get("language"),
                    }
    except Exception as exc:
        row.status = "error"
        row.last_error = _sanitize_meta_error(exc, token)
        row.last_verified_at = now
        await log_audit(
            session,
            action="whatsapp.config_test_failed",
            actor_user_id=user.id,
            organization_id=organization_id,
            target_type="organization_whatsapp_config",
            target_id=row.id,
            details={"error": row.last_error[:200]},
        )
        await session.commit()
        return await _view_with_addon(session, organization_id, row)
    finally:
        if own_client:
            await client.aclose()
    display = normalize_phone(phone.get("display_phone_number"))
    if display:
        row.display_number = display
    if templates_status:
        row.templates_status = templates_status
        row.templates_checked_at = now
    row.status = "connected"
    row.connected_at = row.connected_at or now
    row.last_verified_at = now
    row.last_error = None
    await log_audit(
        session,
        action="whatsapp.config_test_verified",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="organization_whatsapp_config",
        target_id=row.id,
        details={
            "phone_number_id": row.phone_number_id,
            "waba_id": row.waba_id,
            "display_number": row.display_number,
        },
    )
    await session.commit()
    return await _view_with_addon(session, organization_id, row)


async def connect_embedded_signup(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    code: str,
    waba_id: str,
    phone_number_id: str,
    display_number: str | None = None,
    client: httpx.AsyncClient | None = None,
) -> dict[str, Any]:
    """Meta Embedded Signup: exchange the teacher's signup ``code``
    for an access token to THEIR WABA and store it (encrypted,
    ``pending`` until test-status verifies). The code is never
    stored or logged. Without META_APP_ID/META_APP_SECRET on the
    platform this is honestly OFF: 501, nothing stored, existing
    config untouched."""
    await _require_manager(
        session, user=user, organization_id=organization_id
    )
    if not embedded_signup_available():
        raise ApiError(
            501, "embedded_signup_not_configured",
            "Embedded Signup is not configured on the platform yet "
            "(META_APP_ID / META_APP_SECRET missing). Nothing was "
            "connected; use manual connect, or set the Meta app "
            "credentials first.",
        )
    code = (code or "").strip()
    if not code:
        raise ApiError(
            422, "validation_error",
            "code from Meta Embedded Signup is required.",
        )
    waba_id = _validate_meta_id(waba_id, "waba_id")
    phone_number_id = _validate_meta_id(
        phone_number_id, "phone_number_id"
    )
    display = None
    if display_number:
        display = normalize_phone(display_number)
        if display is None:
            raise ApiError(
                422, "validation_error",
                "display_number must be a valid mobile number.",
            )
    own_client = client is None
    client = client or httpx.AsyncClient(timeout=30)
    try:
        response = await client.get(
            f"{WHATSAPP_API_BASE}/oauth/access_token",
            params={
                "client_id": (settings.meta_app_id or "").strip(),
                "client_secret": (
                    settings.meta_app_secret or ""
                ).strip(),
                "code": code,
            },
        )
    finally:
        if own_client:
            await client.aclose()
            client = None  # subscribe step below opens a fresh one
    if response.status_code >= 400:
        # The code is short-lived and single-use; a failed exchange
        # stores nothing and does not clobber an existing config.
        raise ApiError(
            502, "embedded_signup_exchange_failed",
            "Meta refused the Embedded Signup code exchange "
            f"(HTTP {response.status_code}). Nothing was connected; "
            "run Embedded Signup again to get a fresh code.",
        )
    body = response.json()
    token = (body.get("access_token") or "").strip()
    if not token:
        raise ApiError(
            502, "embedded_signup_exchange_failed",
            "Meta's code exchange returned no access token. "
            "Nothing was connected.",
        )
    # Subscribe the platform app to the teacher's WABA — without
    # this Meta sends no delivery/template webhooks for this number
    # (Embedded Signup does not do it for us). Best-effort: a
    # refusal is recorded honestly in last_error/note and the row
    # stays 'pending'; it never blocks storing the token, and
    # re-running test-status/manual subscribe in Meta can fix it.
    subscribe_error = None
    own_client = client is None
    client = client or httpx.AsyncClient(timeout=30)
    try:
        subscribed = await client.post(
            f"{WHATSAPP_API_BASE}/{waba_id}/subscribed_apps",
            headers={"Authorization": f"Bearer {token}"},
        )
        if subscribed.status_code >= 400:
            subscribe_error = (
                "App subscription to this WABA was refused by Meta "
                f"(HTTP {subscribed.status_code}); delivery-status "
                "webhooks will not arrive until it is subscribed."
            )
    except Exception as exc:  # network etc: honest note, not a crash
        subscribe_error = (
            "App subscription to this WABA could not be completed "
            f"({_sanitize_meta_error(exc, token)}); delivery-status "
            "webhooks will not arrive until it is subscribed."
        )
    finally:
        if own_client:
            await client.aclose()
    row = await _get_or_create_row(session, organization_id)
    row.phone_number_id = phone_number_id
    row.waba_id = waba_id
    row.display_number = display
    row.access_token_encrypted = encrypt_token(token)
    row.status = "pending"
    row.connection_method = "embedded_signup"
    expires_in = body.get("expires_in")
    row.token_expires_at = (
        datetime.now(UTC) + timedelta(seconds=int(expires_in))
        if isinstance(expires_in, (int, float)) and expires_in > 0
        else None
    )
    row.templates_status = {}
    row.templates_checked_at = None
    row.connected_at = None
    row.last_verified_at = None
    row.last_error = subscribe_error
    row.connected_by_user_id = user.id
    await log_audit(
        session,
        action="whatsapp.config_connected_embedded_signup",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="organization_whatsapp_config",
        target_id=row.id,
        details={
            "phone_number_id": phone_number_id,
            "waba_id": waba_id,
            "display_number": display,
        },
    )
    await session.commit()
    view = await _view_with_addon(session, organization_id, row)
    view["note"] = (
        "Token exchanged and stored encrypted. Status stays "
        "'pending' until test-status verifies the number with "
        "Meta; template approval in this WABA is still required "
        "before sending."
        + (f" {subscribe_error}" if subscribe_error else "")
    )
    return view


# --- sending: provider routing ------------------------------------------------

async def provider_for_organization(
    session: AsyncSession,
    organization_id: uuid.UUID | None,
    *,
    template: str | None = None,
) -> NotificationProvider:
    """The sending provider for ONE organization: its own connected
    WhatsApp number, or an honest refusal.

    - Connected config (+ template approved or unknown in its WABA)
      -> ``WhatsAppCloudProvider`` with the org's decrypted token.
    - Disconnected/pending/error, undecryptable token, or a
      template known not-approved in this WABA ->
      ``ProviderMisconfigured`` (recorded as failed by callers,
      manual wa.me fallback for staff) — except in development /
      explicit log-only staging, where the dev fake applies exactly
      as before.
    - ``organization_id=None`` (no org could be resolved, e.g. a
      super-admin OTP) is disconnected by definition: there is no
      platform sender to fall back to."""
    row = None
    addon_active = False
    if organization_id is not None:
        async with _org_context(session, organization_id):
            row = await get_config_row(session, organization_id)
            if row is not None:
                # Detach values we need before context restore.
                session.expunge(row)
            from app.addons import whatsapp_automation_active

            addon_active = await whatsapp_automation_active(
                session, organization_id
            )
    if row is not None and row.status == "connected":
        token = decrypt_token(row.access_token_encrypted)
        if (
            row.token_expires_at
            and row.token_expires_at <= datetime.now(UTC)
        ):
            reason = (
                "this organization's WhatsApp token has expired — "
                "reconnect its WhatsApp (Embedded Signup again, or "
                "paste a fresh token) to resume sending"
            )
        elif not addon_active:
            # Connected + verified is NOT enough (Dec 14): automatic
            # sending is the paid add-on. Manual wa.me stays free.
            reason = (
                "the WhatsApp automation add-on is not active for "
                "this organization (manual wa.me sending is "
                "included free; automatic sending activates after "
                "a platform admin confirms the Vodafone Cash / "
                "InstaPay add-on payment)"
            )
        elif token and row.phone_number_id:
            if template:
                known = (row.templates_status or {}).get(template)
                if known and known.get("status") not in (
                    "approved", "unknown", None,
                ):
                    raise ProviderMisconfigured(
                        f"WhatsApp template {template} is not "
                        f"approved in this organization's WABA "
                        f"(status: {known.get('status')}). Approve "
                        "it in Meta's WhatsApp Manager, then run "
                        "test-status again."
                    )
            return WhatsAppCloudProvider(
                phone_number_id=row.phone_number_id,
                access_token=token,
            )
        else:
            reason = (
                "this organization's stored WhatsApp token cannot be "
                "decrypted — disconnect and reconnect its WhatsApp"
            )
    elif row is None or row.status == "disconnected":
        reason = (
            "this organization has not connected its own WhatsApp "
            "number (no platform sender exists)"
        )
    elif row.status == "pending":
        reason = (
            "this organization's WhatsApp connection is still "
            "pending verification — run test-status to verify it "
            "with Meta before sending"
        )
    else:  # error
        reason = (
            "this organization's WhatsApp connection is in error"
            + (f": {row.last_error}" if row.last_error else "")
        )
    if log_only_allowed():
        return LogOnlyProvider()
    raise ProviderMisconfigured(
        f"No WhatsApp provider for this organization: {reason}. "
        "Connect the organization's own WhatsApp number "
        "(owner/admin WhatsApp settings), or set "
        "MESSAGING_ALLOW_LOG_ONLY=true for a staging smoke test — "
        "never in production."
    )


async def organization_can_send(
    session: AsyncSession,
    organization_id: uuid.UUID | None,
    *,
    template: str | None = None,
) -> bool:
    """True when provider_for_organization would return a REAL
    provider (connected org). Log-only dev does not count as
    can-send here; callers check log_only_allowed() separately."""
    if organization_id is None:
        return False
    async with _org_context(session, organization_id):
        from app.addons import whatsapp_automation_active

        if not await whatsapp_automation_active(
            session, organization_id
        ):
            # No paid automation entitlement = cannot auto-send
            # (OTP minting refuses outside dev, exactly like a
            # disconnected number). Manual wa.me is unaffected.
            return False
        row = await get_config_row(session, organization_id)
        if row is None:
            return False
        status = row.status
        token_ok = bool(decrypt_token(row.access_token_encrypted)) and not (
            row.token_expires_at
            and row.token_expires_at <= datetime.now(UTC)
        )
        phone_ok = bool(row.phone_number_id)
        template_status = (
            ((row.templates_status or {}).get(template) or {}).get(
                "status"
            )
            if template
            else None
        )
        session.expunge(row)
    if status != "connected" or not token_ok or not phone_ok:
        return False
    return template_status in ("approved", "unknown", None)


# Role priority when a user belongs to several orgs: the message
# should come from the teacher the user is a student/parent of
# first; staff/owner accounts fall back to their own org.
_ROLE_PRIORITY = {
    "STUDENT": 0,
    "PARENT": 1,
    "TEACHER": 2,
    "ASSISTANT": 3,
    "ADMIN": 4,
    "ORGANIZATION_OWNER": 5,
}


async def resolve_organization_for_user(
    session: AsyncSession, user_id: uuid.UUID
) -> uuid.UUID | None:
    """Which organization's WhatsApp sends to this user (OTP routing).

    Candidates: the user's memberships, plus orgs from their
    student_link / guardian_links (a linked student/parent whose
    membership row is missing still routes to their teacher).
    Preference: an org whose WhatsApp is CONNECTED, then role
    priority (student/parent before staff/owner), then oldest
    membership — deterministic, never guessed from client input.
    Returns the best candidate even when none is connected (so the
    OTP row records the intended org and the honest provider_off
    path applies), or None when the user belongs to no org at all
    (e.g. super admin — no platform sender exists for them).

    Runs under the platform sentinel server-side: the OTP request
    is unauthenticated, so no org/user RLS context exists yet; the
    org is derived from DB rows keyed by the verified account, and
    the caller's context is restored afterwards."""
    async with _org_context(session, PLATFORM_ORG_ID):
        memberships = (
            await session.execute(
                select(OrganizationMembership).where(
                    OrganizationMembership.user_id == user_id
                )
            )
        ).scalars().all()
        candidates: dict[uuid.UUID, tuple[int, datetime]] = {}
        for m in memberships:
            candidates[m.organization_id] = (
                _ROLE_PRIORITY.get(m.role, 9), m.created_at,
            )
        for model, role in (
            (StudentLink, "STUDENT"), (GuardianLink, "PARENT"),
        ):
            links = (
                await session.execute(
                    select(model).where(model.user_id == user_id)
                    if model is StudentLink
                    else select(model).where(
                        model.parent_user_id == user_id
                    )
                )
            ).scalars().all()
            for link in links:
                candidates.setdefault(
                    link.organization_id,
                    (_ROLE_PRIORITY[role], link.created_at),
                )
        if not candidates:
            return None
        configs = (
            await session.execute(
                select(OrganizationWhatsAppConfig).where(
                    OrganizationWhatsAppConfig.organization_id.in_(
                        list(candidates)
                    )
                )
            )
        ).scalars().all()
        connected = {
            c.organization_id
            for c in configs
            if c.status == "connected"
            and c.phone_number_id
            and decrypt_token(c.access_token_encrypted)
        }
        # Dec 14: a connected org WITHOUT the paid automation
        # add-on cannot send; prefer an org that can actually send
        # (connected + entitlement active) over merely connected.
        from app.addons import (
            WHATSAPP_AUTOMATION_KEY,
            entitlement_active,
        )
        from app.models import OrganizationAddonEntitlement

        entitlements = (
            await session.execute(
                select(OrganizationAddonEntitlement).where(
                    OrganizationAddonEntitlement.organization_id.in_(
                        list(candidates)
                    ),
                    OrganizationAddonEntitlement.addon_key
                    == WHATSAPP_AUTOMATION_KEY,
                )
            )
        ).scalars().all()
        can_send = connected & {
            e.organization_id
            for e in entitlements
            if entitlement_active(e)
        }
        for row in entitlements:
            session.expunge(row)
        for row in memberships:
            session.expunge(row)
        for row in configs:
            session.expunge(row)
    return min(
        candidates,
        key=lambda org_id: (
            0 if org_id in can_send else 1 if org_id in connected else 2,
            candidates[org_id][0],
            candidates[org_id][1],
            str(org_id),
        ),
    )
