"""Per-organization WhatsApp config (owner decision).

WhatsApp sends from EACH TEACHER/org's own number, never from a
platform number:

- one config row per org (phone_number_id, waba_id, display_number,
  status disconnected/pending/connected/error), token Fernet-
  encrypted at rest and NEVER returned;
- owner/admin endpoints only (view / connect-manual / disconnect /
  test-status / embedded-signup), cross-org = generic 403;
- Embedded Signup exchange is honest when the Meta app secret is
  missing (501, nothing stored);
- notifications + OTP route via the org's config (org resolved
  from the notification / the user's memberships);
- per-WABA template status fields; disconnected org = honest
  refusal + manual wa.me fallback preserved.

All Meta calls use a fake HTTP transport — no real Meta call.
"""

import json
import uuid

import httpx
import pytest
from sqlalchemy import select

from app import otp as otp_service
from app import whatsapp_config as wa
from app.config import settings
from app.jobs import deliver_notification
from app.messaging import ProviderMisconfigured, WhatsAppCloudProvider
from app.models import (
    OrganizationAddonEntitlement,
    OrganizationWhatsAppConfig,
    WhatsappOtpCode,
)
from tests.helpers import (
    _reset_rate_limiter,  # noqa: F401  (autouse fixture)
    auth_headers,
    client,  # noqa: F401  (fixture)
    make_member,
    make_org,
    make_user,
    org_with_roles,
    unique_email,
)
from tests.test_notifications_phase_e import (
    _notify,
    _opt_in,
    _parent_with_phone,
    _student_with_parent,
)

TOKEN = "EAAB-org-token-0123456789abcdef-SECRET"
PHONE_ID = "123456789012345"
WABA_ID = "987654321098765"


def _url(org_id, suffix=""):
    return f"/api/v1/organizations/{org_id}/whatsapp{suffix}"


def _unique_phone() -> str:
    return f"+2010{uuid.uuid4().int % 100_000_000:08d}"


async def _seed_addon(session, org):
    # Dec 14: automatic sending also needs the PAID add-on
    # entitlement active (manual wa.me is free). Seeded directly
    # here; the purchase/confirm flow is covered by
    # tests/test_whatsapp_addon.py.
    from datetime import UTC, datetime, timedelta

    now = datetime.now(UTC)
    session.add(
        OrganizationAddonEntitlement(
            organization_id=org.id,
            addon_key="whatsapp_automation",
            current_period_start=now,
            current_period_end=now + timedelta(days=30),
        )
    )
    await session.commit()


async def _seed_connected(session, org, *, templates=None):
    row = OrganizationWhatsAppConfig(
        organization_id=org.id,
        phone_number_id=PHONE_ID,
        waba_id=WABA_ID,
        display_number="+201155795190",
        access_token_encrypted=wa.encrypt_token(TOKEN),
        status="connected",
        connection_method="manual",
        templates_status=templates or {},
    )
    session.add(row)
    await session.commit()
    await _seed_addon(session, org)
    return row


# --- view + tenant isolation --------------------------------------------------


async def test_view_disconnected_default_and_role_gate(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    r = await client.get(
        _url(org.id),
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["status"] == "disconnected"
    assert body["connected"] is False
    assert body["has_access_token"] is False
    assert body["display_number"] is None
    assert body["manual_fallback_available"] is True
    assert {t["status"] for t in body["templates"]} == {"unknown"}
    # Admin may view; teacher/assistant/student/parent may not.
    r = await client.get(
        _url(org.id), headers=auth_headers(tokens["ADMIN"])
    )
    assert r.status_code == 200
    for role in ("TEACHER", "ASSISTANT", "STUDENT", "PARENT"):
        r = await client.get(
            _url(org.id), headers=auth_headers(tokens[role])
        )
        assert r.status_code == 403, role
    # Cross-org owner: generic 403, no existence leak.
    r = await client.get(
        _url(org.id), headers=auth_headers(ctx["tokens_b"])
    )
    assert r.status_code == 403
    r = await client.get(
        _url(ctx["org_b"].id),
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 403


async def test_manual_connect_pending_token_encrypted_never_returned(
    session, client
):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    r = await client.post(
        _url(org.id, "/connect/manual"),
        json={
            "phone_number_id": PHONE_ID,
            "waba_id": WABA_ID,
            "display_number": "01155795190",
            "access_token": TOKEN,
        },
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 200, r.text
    body = r.json()
    # Pasted credentials are pending, NOT connected, until verified.
    assert body["status"] == "pending"
    assert body["connected"] is False
    assert body["has_access_token"] is True
    assert body["display_number"] == "+201155795190"
    assert TOKEN not in r.text
    row = (
        await session.execute(
            select(OrganizationWhatsAppConfig).where(
                OrganizationWhatsAppConfig.organization_id == org.id
            )
        )
    ).scalars().one()
    assert row.access_token_encrypted != TOKEN
    assert TOKEN not in row.access_token_encrypted
    assert wa.decrypt_token(row.access_token_encrypted) == TOKEN
    # Cross-org connect attempt is refused and changes nothing.
    r = await client.post(
        _url(org.id, "/connect/manual"),
        json={
            "phone_number_id": "111111111111111",
            "access_token": "EAAB-attacker-token-0123456789",
        },
        headers=auth_headers(ctx["tokens_b"]),
    )
    assert r.status_code == 403
    await session.refresh(row)
    assert row.phone_number_id == PHONE_ID


async def test_manual_connect_validation(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    headers = auth_headers(tokens["ORGANIZATION_OWNER"])
    r = await client.post(
        _url(org.id, "/connect/manual"),
        json={"phone_number_id": "not-numeric", "access_token": TOKEN},
        headers=headers,
    )
    assert r.status_code == 422
    r = await client.post(
        _url(org.id, "/connect/manual"),
        json={"phone_number_id": PHONE_ID, "access_token": "short"},
        headers=headers,
    )
    assert r.status_code == 422


# --- test-status ---------------------------------------------------------------


def _meta_client(captured, *, phone_status=200, templates=None):
    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(str(request.url))
        if request.url.path.endswith("/message_templates"):
            return httpx.Response(
                200, json={"data": templates or []}
            )
        if phone_status >= 400:
            return httpx.Response(
                phone_status,
                json={"error": {"message": "bad token", "code": 190}},
            )
        return httpx.Response(
            200,
            json={
                "display_phone_number": "+20 115 579 5190",
                "verified_name": "Be Brand",
                "quality_rating": "GREEN",
            },
        )

    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


async def test_test_status_disconnected_honest(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    r = await client.post(
        _url(org.id, "/test-status"),
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 200
    assert r.json()["status"] == "disconnected"
    assert r.json()["connected"] is False


async def test_test_status_verifies_and_records_template_status(
    session, client, monkeypatch
):
    monkeypatch.setattr(settings, "app_environment", "production")
    monkeypatch.setattr(settings, "messaging_allow_log_only", False)
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    owner = ctx["users"]["ORGANIZATION_OWNER"]
    row = OrganizationWhatsAppConfig(
        organization_id=org.id, phone_number_id=PHONE_ID,
        waba_id=WABA_ID, access_token_encrypted=wa.encrypt_token(TOKEN),
        status="pending", connection_method="manual",
    )
    session.add(row)
    await session.commit()
    captured: list[str] = []
    view = await wa.test_status(
        session, user=owner, organization_id=org.id,
        client=_meta_client(
            captured,
            templates=[
                {
                    "name": "be_absence_alert", "status": "APPROVED",
                    "category": "UTILITY", "language": "ar",
                },
                {
                    "name": "be_exam_result", "status": "PENDING",
                    "category": "UTILITY", "language": "ar",
                },
            ],
        ),
    )
    assert view["status"] == "connected"
    assert view["display_number"] == "+201155795190"
    assert view["last_verified_at"] is not None
    by_name = {t["name"]: t["status"] for t in view["templates"]}
    assert by_name["be_absence_alert"] == "approved"
    assert by_name["be_exam_result"] == "pending"
    # Catalog templates absent from this WABA read not_found,
    # never assumed approved.
    assert by_name["be_payment_receipt"] == "not_found"
    assert TOKEN not in json.dumps(view)
    await _seed_addon(session, org)
    # Sending: approved template resolves to THIS org's number;
    # a not-approved template is refused with the reason.
    provider = await wa.provider_for_organization(
        session, org.id, template="be_absence_alert"
    )
    assert isinstance(provider, WhatsAppCloudProvider)
    assert provider._phone_number_id == PHONE_ID
    with pytest.raises(ProviderMisconfigured, match="not approved"):
        await wa.provider_for_organization(
            session, org.id, template="be_payment_receipt"
        )
    # Tenant isolation: org B stays disconnected while A connected.
    with pytest.raises(ProviderMisconfigured, match="not connected"):
        await wa.provider_for_organization(session, ctx["org_b"].id)


async def test_test_status_meta_refusal_lands_error(session, client):
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    owner = ctx["users"]["ORGANIZATION_OWNER"]
    session.add(
        OrganizationWhatsAppConfig(
            organization_id=org.id, phone_number_id=PHONE_ID,
            waba_id=WABA_ID,
            access_token_encrypted=wa.encrypt_token(TOKEN),
            status="pending", connection_method="manual",
        )
    )
    await session.commit()
    view = await wa.test_status(
        session, user=owner, organization_id=org.id,
        client=_meta_client([], phone_status=401),
    )
    assert view["status"] == "error"
    assert view["connected"] is False
    assert "401" in view["last_error"]
    assert TOKEN not in json.dumps(view)


async def test_disconnect_wipes_credentials(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    await _seed_connected(session, org)
    r = await client.post(
        _url(org.id, "/disconnect"),
        headers=auth_headers(tokens["ADMIN"]),
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["status"] == "disconnected"
    assert body["has_access_token"] is False
    assert body["phone_number_id"] is None
    row = (
        await session.execute(
            select(OrganizationWhatsAppConfig).where(
                OrganizationWhatsAppConfig.organization_id == org.id
            )
        )
    ).scalars().one()
    assert row.access_token_encrypted is None
    assert row.waba_id is None


# --- Embedded Signup -------------------------------------------------------------


async def test_embedded_signup_honest_501_without_app_secret(
    session, client, monkeypatch
):
    monkeypatch.setattr(settings, "meta_app_id", None)
    monkeypatch.setattr(settings, "meta_app_secret", None)
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    r = await client.post(
        _url(org.id, "/connect/embedded-signup"),
        json={
            "code": "signup-code-xyz", "waba_id": WABA_ID,
            "phone_number_id": PHONE_ID,
        },
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 501
    assert r.json()["error"]["code"] == "embedded_signup_not_configured"
    # Nothing stored, code never persisted.
    rows = (
        await session.execute(
            select(OrganizationWhatsAppConfig).where(
                OrganizationWhatsAppConfig.organization_id == org.id
            )
        )
    ).scalars().all()
    assert rows == []
    view = await client.get(
        _url(org.id),
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert view.json()["embedded_signup"]["available"] is False


async def test_embedded_signup_exchange_stores_pending(
    session, client, monkeypatch
):
    monkeypatch.setattr(settings, "meta_app_id", "111222333")
    monkeypatch.setattr(settings, "meta_app_secret", "app-secret-xyz")
    monkeypatch.setattr(
        settings, "meta_embedded_signup_config_id", "cfg-1"
    )
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    owner = ctx["users"]["ORGANIZATION_OWNER"]
    captured: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        return httpx.Response(
            200,
            json={
                "access_token": TOKEN, "token_type": "bearer",
                "expires_in": 3600,
            },
        )

    view = await wa.connect_embedded_signup(
        session, user=owner, organization_id=org.id,
        code="signup-code-xyz", waba_id=WABA_ID,
        phone_number_id=PHONE_ID,
        client=httpx.AsyncClient(
            transport=httpx.MockTransport(handler)
        ),
    )
    assert view["status"] == "pending"
    assert view["connection_method"] == "embedded_signup"
    assert view["has_access_token"] is True
    assert view["token_expires_at"] is not None
    assert view["embedded_signup"] == {
        "available": True, "app_id": "111222333", "config_id": "cfg-1",
    }
    assert TOKEN not in json.dumps(view)
    assert "app-secret-xyz" not in json.dumps(view)
    row = (
        await session.execute(
            select(OrganizationWhatsAppConfig).where(
                OrganizationWhatsAppConfig.organization_id == org.id
            )
        )
    ).scalars().one()
    assert wa.decrypt_token(row.access_token_encrypted) == TOKEN
    assert "signup-code-xyz" not in (row.access_token_encrypted or "")


async def test_embedded_signup_exchange_failure_stores_nothing(
    session, client, monkeypatch
):
    monkeypatch.setattr(settings, "meta_app_id", "111222333")
    monkeypatch.setattr(settings, "meta_app_secret", "app-secret-xyz")
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    owner = ctx["users"]["ORGANIZATION_OWNER"]

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(400, json={"error": {"code": 100}})

    with pytest.raises(Exception) as excinfo:
        await wa.connect_embedded_signup(
            session, user=owner, organization_id=org.id,
            code="bad-code", waba_id=WABA_ID,
            phone_number_id=PHONE_ID,
            client=httpx.AsyncClient(
                transport=httpx.MockTransport(handler)
            ),
        )
    assert excinfo.value.status_code == 502
    rows = (
        await session.execute(
            select(OrganizationWhatsAppConfig).where(
                OrganizationWhatsAppConfig.organization_id == org.id
            )
        )
    ).scalars().all()
    assert rows == []


# --- encryption ------------------------------------------------------------------


def test_token_encryption_roundtrip_and_wrong_secret(monkeypatch):
    encrypted = wa.encrypt_token(TOKEN)
    assert encrypted != TOKEN and TOKEN not in encrypted
    assert wa.decrypt_token(encrypted) == TOKEN
    monkeypatch.setattr(
        settings, "whatsapp_encryption_secret", "rotated-secret"
    )
    assert wa.decrypt_token(encrypted) is None


# --- notification routing ---------------------------------------------------------


async def test_notification_sends_from_orgs_own_number(
    session, client, monkeypatch
):
    monkeypatch.setattr(settings, "app_environment", "production")
    monkeypatch.setattr(settings, "messaging_allow_log_only", False)
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    await _seed_connected(
        session, org,
        templates={"be_absence_alert": {"status": "approved"}},
    )
    parent = await _parent_with_phone(session, org)
    student = await _student_with_parent(session, client, org, tokens, parent)
    row = await _notify(
        session, org, parent.id, student["id"], "absence",
        title="غياب — 2026-12-13",
    )
    await _opt_in(session, org, parent.id)
    sent: list[dict] = []

    class CapturingProvider:
        name = "whatsapp_cloud"

        def __init__(self, *, phone_number_id, access_token):
            self.phone_number_id = phone_number_id
            self.access_token = access_token

        async def send(self, *, to, template, params):
            sent.append(
                {
                    "from_phone_number_id": self.phone_number_id,
                    "token": self.access_token,
                    "to": to, "template": template,
                }
            )
            return {"provider_message_id": "wamid.ORG"}

    monkeypatch.setattr(
        wa, "WhatsAppCloudProvider", CapturingProvider
    )
    result = await deliver_notification(session, row.id)
    assert result["status"] == "sent"
    # Sender is the org's own connected number + its own token.
    assert sent[0]["from_phone_number_id"] == PHONE_ID
    assert sent[0]["token"] == TOKEN
    assert sent[0]["template"] == "be_absence_alert"


# --- OTP routing -------------------------------------------------------------------


async def test_otp_routes_via_users_org_connected_number(
    session, monkeypatch
):
    monkeypatch.setattr(settings, "app_environment", "production")
    monkeypatch.setattr(settings, "messaging_allow_log_only", False)
    org_a = await make_org(session, name="Teacher A")
    org_b = await make_org(session, name="Teacher B")
    await _seed_connected(
        session, org_a,
        templates={
            "be_otp_password_reset": {"status": "approved"},
        },
    )
    user = await make_user(session, email=unique_email("otp-org"))
    user.phone = _unique_phone()
    await session.commit()
    # Student of A (connected), owner of B (disconnected): the code
    # must come from A's number.
    await make_member(session, org=org_b, user=user,
                      role="ORGANIZATION_OWNER")
    await make_member(session, org=org_a, user=user, role="STUDENT")
    resolved = await wa.resolve_organization_for_user(session, user.id)
    assert resolved == org_a.id
    sent: list[dict] = []

    class CapturingProvider:
        name = "whatsapp_cloud"

        def __init__(self, *, phone_number_id, access_token):
            self.phone_number_id = phone_number_id

        async def send(self, *, to, template, params):
            sent.append(
                {"from": self.phone_number_id, "to": to,
                 "template": template}
            )
            return {"provider_message_id": "wamid.OTP"}

    monkeypatch.setattr(wa, "WhatsAppCloudProvider", CapturingProvider)
    prepared = await otp_service.request_otp(
        session, phone=user.phone, purpose="password_reset",
        client_ip="203.0.113.9",
    )
    assert prepared.internal_status == "issued"
    assert prepared.organization_id == org_a.id
    assert sent[0]["from"] == PHONE_ID
    row = await session.get(WhatsappOtpCode, prepared.otp_id)
    assert row.organization_id == org_a.id
    assert row.delivery_status == "sent"


async def test_otp_provider_off_when_org_disconnected(
    session, monkeypatch
):
    monkeypatch.setattr(settings, "app_environment", "production")
    monkeypatch.setattr(settings, "messaging_allow_log_only", False)
    org = await make_org(session, name="Disconnected Teacher")
    user = await make_user(session, email=unique_email("otp-off"))
    user.phone = _unique_phone()
    await session.commit()
    await make_member(session, org=org, user=user, role="STUDENT")
    prepared = await otp_service.prepare_otp(
        session, phone=user.phone, purpose="password_reset",
        client_ip="203.0.113.10",
    )
    assert prepared.internal_status == "provider_off"
    assert prepared.code is None
    rows = (
        await session.execute(
            select(WhatsappOtpCode).where(
                WhatsappOtpCode.user_id == user.id
            )
        )
    ).scalars().all()
    assert rows == []
