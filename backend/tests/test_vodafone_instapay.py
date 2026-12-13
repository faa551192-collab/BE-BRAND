"""Vodafone Cash + InstaPay only (owner decision Dec 13, 2026).

No card/Paymob: checkout-online is 503 card_payments_disabled
while CARD_PAYMENTS_ENABLED is off (the test env enables it for
the dormant legacy suites; these tests monkeypatch it off).

Fee rails: owner sets his Vodafone Cash number + InstaPay
handle/link; supervision sees configured flags only; student/
parent submits a claim on either rail -> pending -> owner
confirms -> Payment method = the rail.

Subscription rails: org OWNER/ADMIN transfers to the PLATFORM's
Vodafone Cash / InstaPay (env PLATFORM_*, monkeypatched here)
and submits a claim on the invoice; only SUPER_ADMIN confirms
(settle + renew, provider = rail) or rejects (invoice stays
open, reference freed).
"""

import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app import billing
from app.config import Settings, settings
from app.models import Payment
from app.subscriptions import get_or_create_subscription
from app.vodafone_cash import (
    normalize_instapay_handle,
    normalize_instapay_link,
)
from tests.helpers import (
    auth_headers,
    client,  # noqa: F401
    login,
    make_user,
    org_with_roles,
    unique_email,
    _reset_rate_limiter,  # noqa: F401
)
from tests.test_gap_payment_privacy_vodafone import _fee, _h, _setup

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
OWNER_NUMBER = "01012345678"
HANDLE = "mostafa.raafat@instapay"
LINK = "https://ipn.eg/pay/mostafa"


def _ref(prefix="IP"):
    return f"{prefix}{uuid.uuid4().hex[:12].upper()}"


async def _configure_both(client, ctx):
    org = ctx["org"]
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/payment-methods",
        json={
            "vodafone_cash_number": OWNER_NUMBER,
            "instapay_handle": "Mostafa.Raafat@InstaPay",
            "instapay_link": LINK,
        },
        headers=_h(ctx, "ORGANIZATION_OWNER"),
    )
    assert r.status_code == 200, r.text
    return r.json()


# --- handle / link validation ----------------------------------------------

def test_instapay_handle_and_link_validation():
    assert normalize_instapay_handle("Mostafa.Raafat@InstaPay") == HANDLE
    assert normalize_instapay_handle("mostafa") == "mostafa"
    assert normalize_instapay_handle("+20 101 234 5678") == OWNER_NUMBER
    assert normalize_instapay_handle(None) is None
    assert normalize_instapay_handle("") is None
    for bad in ("a@evil.com", "12345", "ab", "x y", "@instapay",
                "mostafa@gmail.com"):
        with pytest.raises(Exception) as exc:
            normalize_instapay_handle(bad)
        assert exc.value.status_code == 422, bad
    assert normalize_instapay_link(LINK) == LINK
    assert normalize_instapay_link("https://www.ipn.eg/x") == (
        "https://www.ipn.eg/x"
    )
    assert normalize_instapay_link(None) is None
    for bad in ("http://ipn.eg/x", "https://evil-ipn.eg/x",
                "https://ipn.eg.evil.com/x", "https://user@ipn.eg/x",
                "ipn.eg/x"):
        with pytest.raises(Exception) as exc:
            normalize_instapay_link(bad)
        assert exc.value.status_code == 422, bad


async def test_instapay_settings_owner_only_supervision_nulls(
    client, session
):
    ctx = await _setup(client, session)
    org = ctx["org"]
    # Nothing configured yet: honest flags, nulls everywhere.
    r = await client.get(
        f"/api/v1/organizations/{org.id}/payment-methods",
        headers=_h(ctx, "ORGANIZATION_OWNER"),
    )
    assert r.status_code == 200, r.text
    assert r.json()["vodafone_cash_configured"] is False
    assert r.json()["instapay_configured"] is False
    assert r.json()["instapay_handle"] is None
    # Admin cannot set either rail.
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/payment-methods",
        json={"instapay_handle": HANDLE},
        headers=_h(ctx, "ADMIN"),
    )
    assert r.status_code == 403, r.text
    # Invalid handle / link are 422, never stored.
    for payload in ({"instapay_handle": "x@evil.com"},
                    {"instapay_link": "https://evil.com/pay"}):
        r = await client.patch(
            f"/api/v1/organizations/{org.id}/payment-methods",
            json=payload,
            headers=_h(ctx, "ORGANIZATION_OWNER"),
        )
        assert r.status_code == 422, (payload, r.text)

    body = await _configure_both(client, ctx)
    assert body["vodafone_cash_number"] == OWNER_NUMBER
    assert body["instapay_handle"] == HANDLE  # lower-cased
    assert body["instapay_link"] == LINK
    assert body["instapay"]["configured"] is True
    assert body["instapay"]["destination"] == HANDLE

    # Supervision: configured flags only, destinations null and
    # absent from the raw payload.
    for role in ("ADMIN", "TEACHER", "ASSISTANT"):
        r = await client.get(
            f"/api/v1/organizations/{org.id}/payment-methods",
            headers=_h(ctx, role),
        )
        assert r.status_code == 200, (role, r.text)
        assert r.json()["vodafone_cash_configured"] is True, role
        assert r.json()["instapay_configured"] is True, role
        assert r.json()["vodafone_cash_number"] is None, role
        assert r.json()["instapay_handle"] is None, role
        assert r.json()["instapay_link"] is None, role
        assert r.json()["instapay"]["destination"] is None, role
        assert OWNER_NUMBER not in r.text, role
        assert HANDLE not in r.text, role
        assert LINK not in r.text, role

    # Partial PATCH: absent fields stay; explicit null clears.
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/payment-methods",
        json={"instapay_link": None},
        headers=_h(ctx, "ORGANIZATION_OWNER"),
    )
    assert r.status_code == 200, r.text
    assert r.json()["instapay_link"] is None
    assert r.json()["instapay_handle"] == HANDLE
    assert r.json()["vodafone_cash_number"] == OWNER_NUMBER


# --- fee claims on InstaPay -------------------------------------------------

async def test_instapay_claim_pending_then_owner_confirms(
    client, session
):
    ctx = await _setup(client, session)
    org = ctx["org"]
    fee = await _fee(client, ctx)
    await _configure_both(client, ctx)

    # Pay view: both rails with destinations/steps for parent;
    # supervision gets flags + nulls (destination/link/amount).
    r = await client.get(
        f"/api/v1/fees/{fee['id']}/payment-methods"
        f"?organization_id={org.id}",
        headers=_h(ctx, "PARENT"),
    )
    assert r.status_code == 200, r.text
    view = r.json()
    assert view["amount_due_piasters"] == 15000
    methods = {m["method"]: m for m in view["methods"]}
    assert methods["vodafone_cash"]["destination"] == OWNER_NUMBER
    assert methods["instapay"]["destination"] == HANDLE
    assert methods["instapay"]["link"] == LINK
    assert methods["instapay"]["steps"]
    r = await client.get(
        f"/api/v1/fees/{fee['id']}/payment-methods"
        f"?organization_id={org.id}",
        headers=_h(ctx, "ADMIN"),
    )
    assert r.json()["amount_due_piasters"] is None
    for m in r.json()["methods"]:
        assert m["configured"] is True
        assert m["destination"] is None and m["link"] is None
    assert HANDLE not in r.text and OWNER_NUMBER not in r.text

    # Parent submits an InstaPay claim -> pending, fee unpaid.
    reference = _ref()
    r = await client.post(
        f"/api/v1/fees/{fee['id']}/payment-claims"
        f"?organization_id={org.id}",
        data={"method": "instapay",
              "transaction_reference": reference},
        files={"screenshot": ("shot.png", PNG, "image/png")},
        headers=_h(ctx, "PARENT"),
    )
    assert r.status_code == 201, r.text
    claim = r.json()
    assert claim["method"] == "instapay"
    assert claim["status"] == "pending_confirmation"
    r = await client.get(
        f"/api/v1/fees/{fee['id']}?organization_id={org.id}",
        headers=_h(ctx, "ORGANIZATION_OWNER"),
    )
    assert r.json()["status"] == "unpaid"

    # Owner confirms -> Payment method='instapay', fee paid.
    r = await client.post(
        f"/api/v1/finance/payment-claims/{claim['id']}/confirm"
        f"?organization_id={org.id}",
        headers=_h(ctx, "ORGANIZATION_OWNER"),
    )
    assert r.status_code == 200, r.text
    assert r.json()["method"] == "instapay"
    assert r.json()["status"] == "confirmed"
    assert r.json()["fee_status"] == "paid"
    payment = (
        await session.execute(
            select(Payment).where(Payment.id == claim["id"])
        )
    ).scalar_one_or_none()
    assert payment is None  # claim id is not a payment id
    payments = (
        await session.execute(
            select(Payment).where(
                Payment.organization_id == org.id,
                Payment.method == "instapay",
            )
        )
    ).scalars().all()
    assert len(payments) == 1
    assert payments[0].amount == 15000
    assert payments[0].idempotency_key == (
        f"instapay-claim:{claim['id']}"
    )


async def test_unconfigured_method_409_and_duplicate_reference(
    client, session
):
    ctx = await _setup(client, session)
    org = ctx["org"]
    fee = await _fee(client, ctx)
    # Only Vodafone Cash configured.
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/payment-methods",
        json={"vodafone_cash_number": OWNER_NUMBER},
        headers=_h(ctx, "ORGANIZATION_OWNER"),
    )
    assert r.status_code == 200, r.text
    # InstaPay claim: honest 409 payment_method_not_configured.
    r = await client.post(
        f"/api/v1/fees/{fee['id']}/payment-claims"
        f"?organization_id={org.id}",
        data={"method": "instapay",
              "transaction_reference": _ref()},
        headers=_h(ctx, "PARENT"),
    )
    assert r.status_code == 409, r.text
    assert r.json()["error"]["code"] == "payment_method_not_configured"
    # Unknown method: 422.
    r = await client.post(
        f"/api/v1/fees/{fee['id']}/payment-claims"
        f"?organization_id={org.id}",
        data={"method": "card", "transaction_reference": _ref()},
        headers=_h(ctx, "PARENT"),
    )
    assert r.status_code == 422, r.text

    # Legacy Vodafone claim via the generalized endpoint, then
    # the same reference on another fee is a duplicate 409.
    reference = _ref("VC")
    r = await client.post(
        f"/api/v1/fees/{fee['id']}/payment-claims"
        f"?organization_id={org.id}",
        data={"method": "vodafone_cash",
              "transaction_reference": reference},
        headers=_h(ctx, "STUDENT"),
    )
    assert r.status_code == 201, r.text
    assert r.json()["method"] == "vodafone_cash"
    fee2 = await _fee(client, ctx, amount=13000)
    r = await client.post(
        f"/api/v1/fees/{fee2['id']}/payment-claims"
        f"?organization_id={org.id}",
        data={"method": "vodafone_cash",
              "transaction_reference": reference},
        headers=_h(ctx, "STUDENT"),
    )
    assert r.status_code == 409, r.text
    assert "duplicate" in r.text


# --- card gate ---------------------------------------------------------------

async def test_card_checkout_503_disabled_fee_and_invoice(
    client, session, monkeypatch
):
    # Production default is OFF (test env enables the dormant
    # path for legacy suites; monkeypatch it back off here).
    assert Settings.model_fields["card_payments_enabled"].default is False
    monkeypatch.setattr(settings, "card_payments_enabled", False)
    ctx = await _setup(client, session)
    org = ctx["org"]
    fee = await _fee(client, ctx)
    r = await client.post(
        f"/api/v1/fees/{fee['id']}/checkout-online"
        f"?organization_id={org.id}",
        headers=_h(ctx, "ORGANIZATION_OWNER"),
    )
    assert r.status_code == 503, r.text
    assert r.json()["error"]["code"] == "card_payments_disabled"

    sa = await make_user(
        session, email=unique_email("sa"), is_super_admin=True
    )
    invoice, _ = await billing.create_invoice(
        session, organization_id=org.id, amount_piasters=29900,
        created_by=sa,
    )
    r = await client.post(
        f"/api/v1/organizations/{org.id}/subscription/invoices"
        f"/{invoice.id}/checkout-online",
        headers=_h(ctx, "ORGANIZATION_OWNER"),
    )
    assert r.status_code == 503, r.text
    assert r.json()["error"]["code"] == "card_payments_disabled"
    inv = await billing.get_invoice(
        session, organization_id=org.id, invoice_id=invoice.id
    )
    assert inv.status == "open" and inv.payment_url is None


# --- subscription invoice claims --------------------------------------------

async def _sa(client, session):
    user = await make_user(
        session, email=unique_email("sa"), is_super_admin=True
    )
    return user, await login(client, user.email)


async def test_subscription_instapay_claim_super_admin_confirms(
    client, session, monkeypatch
):
    monkeypatch.setattr(
        settings, "platform_instapay_handle", "bebrand@instapay"
    )
    monkeypatch.setattr(
        settings, "platform_instapay_link", "https://ipn.eg/pay/bebrand"
    )
    monkeypatch.setattr(settings, "platform_vodafone_cash_number", None)
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    owner = auth_headers(tokens["ORGANIZATION_OWNER"])
    sa, sa_tokens = await _sa(client, session)
    invoice, _ = await billing.create_invoice(
        session, organization_id=org.id, amount_piasters=29900,
        created_by=sa,
    )
    base = (
        f"/api/v1/organizations/{org.id}/subscription/invoices"
        f"/{invoice.id}"
    )
    # Payment-methods view: platform destinations + amount.
    r = await client.get(f"{base}/payment-methods", headers=owner)
    assert r.status_code == 200, r.text
    view = r.json()
    assert view["amount_piasters"] == 29900
    assert view["claim_status"] is None
    methods = {m["method"]: m for m in view["methods"]}
    assert methods["instapay"]["configured"] is True
    assert methods["instapay"]["destination"] == "bebrand@instapay"
    assert methods["instapay"]["link"] == "https://ipn.eg/pay/bebrand"
    assert methods["instapay"]["steps"]
    assert methods["vodafone_cash"]["configured"] is False
    # Student cannot see platform destinations.
    r = await client.get(
        f"{base}/payment-methods",
        headers=auth_headers(tokens["STUDENT"]),
    )
    assert r.status_code == 403, r.text
    # Unconfigured platform rail: honest 409.
    r = await client.post(
        f"{base}/payment-claim",
        data={"method": "vodafone_cash",
              "transaction_reference": _ref("VC")},
        headers=owner,
    )
    assert r.status_code == 409, r.text
    assert r.json()["error"]["code"] == "payment_method_not_configured"

    # Owner submits the InstaPay claim (+ screenshot): pending,
    # invoice still open, subscription not renewed yet.
    reference = _ref()
    r = await client.post(
        f"{base}/payment-claim",
        data={"method": "instapay",
              "transaction_reference": reference},
        files={"screenshot": ("shot.png", PNG, "image/png")},
        headers=owner,
    )
    assert r.status_code == 201, r.text
    assert r.json()["status"] == "open"
    assert r.json()["claim_method"] == "instapay"
    assert r.json()["claim_status"] == "pending_confirmation"
    assert r.json()["has_claim_screenshot"] is True
    # Second pending claim on the same invoice: 409.
    r = await client.post(
        f"{base}/payment-claim",
        data={"method": "instapay",
              "transaction_reference": _ref()},
        headers=owner,
    )
    assert r.status_code == 409, r.text

    platform_base = (
        f"/api/v1/platform/organizations/{org.id}/subscription"
        f"/invoices/{invoice.id}/payment-claim"
    )
    # Non-super-admin (the org owner) cannot confirm or view the
    # screenshot.
    r = await client.post(f"{platform_base}/confirm", headers=owner)
    assert r.status_code == 403, r.text
    r = await client.get(f"{platform_base}/screenshot", headers=owner)
    assert r.status_code == 403, r.text
    # Super admin sees the screenshot, then confirms: settled +
    # renewed, provider = instapay.
    r = await client.get(
        f"{platform_base}/screenshot",
        headers=auth_headers(sa_tokens),
    )
    assert r.status_code == 200, r.text
    r = await client.post(
        f"{platform_base}/confirm", headers=auth_headers(sa_tokens)
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["status"] == "paid"
    assert body["provider"] == "instapay"
    assert body["claim_status"] == "confirmed"
    assert body["receipt_number"] == body["invoice_number"]
    sub = await get_or_create_subscription(session, org.id)
    await session.refresh(sub)
    assert sub.status == "active"
    assert sub.provider == "instapay"
    assert sub.current_period_end > (
        datetime.now(timezone.utc) + timedelta(days=29)
    )
    # Confirming again: no pending claim, no double renewal.
    end = sub.current_period_end
    r = await client.post(
        f"{platform_base}/confirm", headers=auth_headers(sa_tokens)
    )
    assert r.status_code == 409, r.text
    await session.refresh(sub)
    assert sub.current_period_end == end


async def test_subscription_claim_reject_keeps_open_frees_reference(
    client, session, monkeypatch
):
    monkeypatch.setattr(
        settings, "platform_vodafone_cash_number", OWNER_NUMBER
    )
    monkeypatch.setattr(settings, "platform_instapay_handle", None)
    monkeypatch.setattr(settings, "platform_instapay_link", None)
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    owner = auth_headers(tokens["ORGANIZATION_OWNER"])
    sa, sa_tokens = await _sa(client, session)
    invoice, _ = await billing.create_invoice(
        session, organization_id=org.id, amount_piasters=29900,
        created_by=sa,
    )
    other, _ = await billing.create_invoice(
        session, organization_id=org.id, amount_piasters=29900,
        created_by=sa,
    )
    base = (
        f"/api/v1/organizations/{org.id}/subscription/invoices"
        f"/{invoice.id}"
    )
    reference = _ref("VC")
    r = await client.post(
        f"{base}/payment-claim",
        data={"method": "vodafone_cash",
              "transaction_reference": reference},
        headers=owner,
    )
    assert r.status_code == 201, r.text
    # Same live reference on another invoice: duplicate 409.
    r = await client.post(
        f"/api/v1/organizations/{org.id}/subscription/invoices"
        f"/{other.id}/payment-claim",
        data={"method": "vodafone_cash",
              "transaction_reference": reference},
        headers=owner,
    )
    assert r.status_code == 409, r.text
    assert "duplicate" in r.text

    platform_base = (
        f"/api/v1/platform/organizations/{org.id}/subscription"
        f"/invoices/{invoice.id}/payment-claim"
    )
    # Owner cannot reject his own claim.
    r = await client.post(
        f"{platform_base}/reject",
        json={"reason": "مش وصل"},
        headers=owner,
    )
    assert r.status_code == 403, r.text
    # Super admin rejects: invoice stays open, reason recorded.
    r = await client.post(
        f"{platform_base}/reject",
        json={"reason": "الرقم المرجعي مش موجود"},
        headers=auth_headers(sa_tokens),
    )
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "open"
    assert r.json()["claim_status"] == "rejected"
    assert r.json()["claim_rejection_reason"] == "الرقم المرجعي مش موجود"
    sub = await get_or_create_subscription(session, org.id)
    await session.refresh(sub)
    assert sub.status == "trial"  # not renewed
    # Reference freed: corrected resubmission with the SAME
    # reference works and is pending again.
    r = await client.post(
        f"{base}/payment-claim",
        data={"method": "vodafone_cash",
              "transaction_reference": reference},
        headers=owner,
    )
    assert r.status_code == 201, r.text
    assert r.json()["claim_status"] == "pending_confirmation"
    assert r.json()["claim_rejection_reason"] is None
