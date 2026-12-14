"""Money-config readiness (Dec 14): the owner can verify the
platform destinations + subscription price in minutes.

- Env typo != silently "not configured": the SUPER_ADMIN status
  flags invalid values, masked tail only (never the full number).
- Grade plans (130/150 per student) and 0-price plans do NOT count
  as a configured SaaS subscription price; nothing is invented.
- Pending invoice claims have a SUPER_ADMIN review queue feeding
  the existing confirm/reject endpoints.
"""

import uuid

from app import billing
from app.config import settings
from app.vodafone_cash import platform_payment_config_status
from tests.helpers import (
    _reset_rate_limiter,  # noqa: F401
    auth_headers,
    client,  # noqa: F401
    login,
    make_user,
    org_with_roles,
    unique_email,
)


def _set_platform(monkeypatch, number=None, handle=None, link=None):
    monkeypatch.setattr(settings, "platform_vodafone_cash_number", number)
    monkeypatch.setattr(settings, "platform_instapay_handle", handle)
    monkeypatch.setattr(settings, "platform_instapay_link", link)


def test_platform_config_unset_invalid_and_valid(monkeypatch):
    _set_platform(monkeypatch)
    status = platform_payment_config_status()
    assert status["any_configured"] is False
    assert status["any_invalid"] is False

    _set_platform(monkeypatch, number="123", handle="bad handle!",
                  link="https://evil.example/pay")
    status = platform_payment_config_status()
    assert status["any_configured"] is False
    assert status["any_invalid"] is True
    assert all(r["invalid"] for r in status["rails"])

    _set_platform(
        monkeypatch,
        number="+20 101 234 5678",
        handle="Test.User@instapay",
        link="https://ipn.eg/pay/test",
    )
    status = platform_payment_config_status()
    assert status["any_configured"] is True
    assert status["any_invalid"] is False
    rails = {r["method"]: r for r in status["rails"]}
    assert rails["vodafone_cash"]["masked_tail"] == "678"
    assert rails["instapay"]["masked_tail"] == "ser"
    assert rails["instapay"]["link_configured"] is True
    # Full destinations never leave this diagnostic.
    assert "01012345678" not in str(status)
    assert "test.user" not in str(status).lower()


async def _sa(client, session):
    user = await make_user(
        session, email=unique_email("sa"), is_super_admin=True
    )
    return user, await login(client, user.email)


async def test_payment_config_endpoint_super_admin_only(
    client, session, monkeypatch
):
    _set_platform(monkeypatch, number="01012345678")
    monkeypatch.setattr(settings, "card_payments_enabled", False)
    ctx = await org_with_roles(session, client)
    owner = auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"])
    _sa_user, sa_tokens = await _sa(client, session)

    r = await client.get("/api/v1/platform/payment-config", headers=owner)
    assert r.status_code == 403, r.text

    r = await client.get(
        "/api/v1/platform/payment-config",
        headers=auth_headers(sa_tokens),
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["any_configured"] is True
    assert body["card_payments_enabled"] is False
    # Approved pricing (Dec 14): Silver/Gold/Platinum are the SaaS
    # price; grade plans / 0-price Starter still do not count.
    assert body["subscription_price_configured"] is True
    slugs = {p["slug"] for p in body["priced_org_wide_plans"]}
    assert {"silver", "gold", "platinum"} <= slugs
    assert body["ready_to_collect"] is True
    assert "01012345678" not in r.text


async def test_pending_claims_queue_then_confirm(
    client, session, monkeypatch
):
    _set_platform(monkeypatch, number="01012345678")
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    owner = auth_headers(tokens["ORGANIZATION_OWNER"])
    sa, sa_tokens = await _sa(client, session)
    invoice, _ = await billing.create_invoice(
        session, organization_id=org.id, amount_piasters=10000,
        created_by=sa,
    )
    reference = f"VC{uuid.uuid4().hex[:12].upper()}"
    r = await client.post(
        f"/api/v1/organizations/{org.id}/subscription/invoices"
        f"/{invoice.id}/payment-claim",
        data={"method": "vodafone_cash",
              "transaction_reference": reference},
        headers=owner,
    )
    assert r.status_code == 201, r.text

    r = await client.get(
        "/api/v1/platform/subscription-invoice-claims", headers=owner
    )
    assert r.status_code == 403, r.text
    r = await client.get(
        "/api/v1/platform/subscription-invoice-claims",
        headers=auth_headers(sa_tokens),
    )
    assert r.status_code == 200, r.text
    queue = [c for c in r.json() if c["id"] == str(invoice.id)]
    assert len(queue) == 1
    assert queue[0]["organization_name"] == org.name
    assert queue[0]["claim_reference"] == reference
    assert queue[0]["status"] == "open"  # pending is not paid

    r = await client.post(
        f"/api/v1/platform/organizations/{org.id}/subscription"
        f"/invoices/{invoice.id}/payment-claim/confirm",
        headers=auth_headers(sa_tokens),
    )
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "paid"
    assert r.json()["receipt_number"] == r.json()["invoice_number"]

    r = await client.get(
        "/api/v1/platform/subscription-invoice-claims",
        headers=auth_headers(sa_tokens),
    )
    assert all(c["id"] != str(invoice.id) for c in r.json())
