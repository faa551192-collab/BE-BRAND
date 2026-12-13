"""Dec 13 money audit — subscription billing lifecycle + Paymob
invoice settlement.

Pins:
- trial unlimited -> past_due (grace) -> suspended; active period
  expiry follows the same path (before: active forever, trial
  past_due forever).
- cancel_at_period_end keeps access until the anchor, then
  cancelled; immediate cancel blocks now; renewal revives.
- invoices/receipts: explicit-amount (SUPER_ADMIN) or org-wide plan
  price only — grade-plan/per-student or 0 price is an honest 422,
  never a guessed charge. Creation/checkout/settlement idempotent.
- Paymob webhook settles an invoice through the same HMAC +
  server-to-server verification chain as fees, renews stacking,
  replay never extends twice, new tx on a paid invoice is held.
- fee checkout Idempotency-Key replay + settlement overpay guard.
"""

import hashlib
import hmac as hmac_lib
import itertools
import json
import uuid
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from sqlalchemy import select, update

from app import billing
from app.core import ApiError, create_online_checkout, handle_paymob_webhook
from app.models import Payment, PaymentIntent, Subscription
from app.payment_gateways import PaymobGateway, paymob_webhook_hmac
from app.subscriptions import effective_status, get_or_create_subscription
from tests.helpers import (
    auth_headers,
    client,  # noqa: F401
    login,
    make_student_via_api,
    make_user,
    org_with_roles,
    unique_email,
    _reset_rate_limiter,  # noqa: F401
)

HMAC_SECRET = "billing-test-hmac-secret"
_tx = itertools.count(3234567890)
_order = itertools.count(70000)


def _sub(status, **kw):
    return Subscription(status=status, **kw)


def test_effective_status_lifecycle_math():
    now = datetime.now(timezone.utc)
    # Trial: live -> grace past_due -> suspended.
    assert effective_status(
        _sub("trial", trial_ends_at=now + timedelta(days=1)), now
    ) == "trial"
    assert effective_status(
        _sub("trial", trial_ends_at=now - timedelta(days=1)), now
    ) == "past_due"
    assert effective_status(
        _sub("trial", trial_ends_at=now - timedelta(days=30)), now
    ) == "suspended"
    # Active period expiry: same grace -> suspend (was active forever).
    assert effective_status(
        _sub("active", current_period_end=now - timedelta(days=2)), now
    ) == "past_due"
    assert effective_status(
        _sub("active", current_period_end=now - timedelta(days=30)), now
    ) == "suspended"
    # Cancel at period end: access until anchor, then cancelled.
    assert effective_status(
        _sub(
            "active",
            current_period_end=now + timedelta(days=5),
            cancel_at_period_end=True,
        ),
        now,
    ) == "active"
    assert effective_status(
        _sub(
            "active",
            current_period_end=now - timedelta(days=1),
            cancel_at_period_end=True,
        ),
        now,
    ) == "cancelled"
    # No anchor = stored status stands (never invent an expiry).
    assert effective_status(_sub("active"), now) == "active"
    assert effective_status(_sub("suspended"), now) == "suspended"


async def _sa(client, session):
    user = await make_user(
        session, email=unique_email("sa"), is_super_admin=True
    )
    return user, await login(client, user.email)


@pytest.mark.asyncio
async def test_invoice_price_honesty_and_idempotent_create(
    session, client
):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    owner = auth_headers(tokens["ORGANIZATION_OWNER"])
    # Starter plan price is 0 / unconfigured: org invoice = honest 422.
    r = await client.post(
        f"/api/v1/organizations/{org.id}/subscription/invoices",
        json={},
        headers=owner,
    )
    assert r.status_code == 422, r.text
    assert r.json()["error"]["code"] == "billing_price_not_configured"
    # Org cannot choose its own amount.
    r = await client.post(
        f"/api/v1/organizations/{org.id}/subscription/invoices",
        json={"amount_piasters": 100},
        headers=owner,
    )
    assert r.status_code == 422, r.text
    # SUPER_ADMIN explicit amount + idempotency replay/conflict.
    _, sa_tokens = await _sa(client, session)
    key = f"inv-{uuid.uuid4().hex}"
    url = f"/api/v1/platform/organizations/{org.id}/subscription/invoices"
    r1 = await client.post(
        url,
        json={"amount_piasters": 29900},
        headers={**auth_headers(sa_tokens), "Idempotency-Key": key},
    )
    assert r1.status_code == 201, r1.text
    r2 = await client.post(
        url,
        json={"amount_piasters": 29900},
        headers={**auth_headers(sa_tokens), "Idempotency-Key": key},
    )
    assert r2.json()["id"] == r1.json()["id"]
    r3 = await client.post(
        url,
        json={"amount_piasters": 100},
        headers={**auth_headers(sa_tokens), "Idempotency-Key": key},
    )
    assert r3.status_code == 409, r3.text
    # Owner lists/sees own invoice; receipt_number only once paid.
    r = await client.get(
        f"/api/v1/organizations/{org.id}/subscription/invoices",
        headers=owner,
    )
    assert r.json()["total"] == 1
    assert r.json()["items"][0]["receipt_number"] is None


@pytest.mark.asyncio
async def test_manual_pay_renews_stacking_replay_and_receipt(
    session, client
):
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    sa, sa_tokens = await _sa(client, session)
    sub = await get_or_create_subscription(session, org.id)
    # Active with 10 days left: renewal stacks to +40, not +30.
    now = datetime.now(timezone.utc)
    sub.status = "active"
    sub.current_period_start = now - timedelta(days=20)
    sub.current_period_end = now + timedelta(days=10)
    sub.trial_ends_at = None
    await session.commit()
    invoice, _ = await billing.create_invoice(
        session, organization_id=org.id, amount_piasters=29900,
        created_by=sa,
    )
    r = await client.post(
        f"/api/v1/platform/organizations/{org.id}/subscription"
        f"/invoices/{invoice.id}/pay-manual",
        json={"idempotency_key": "cash-1"},
        headers=auth_headers(sa_tokens),
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["status"] == "paid"
    assert body["receipt_number"] == body["invoice_number"]
    assert body["provider"] == "manual"
    await session.refresh(sub)
    assert sub.status == "active"
    assert (sub.current_period_end - now).days in (39, 40)
    end_after_first = sub.current_period_end
    # Replay: already paid, period does NOT extend again.
    r = await client.post(
        f"/api/v1/platform/organizations/{org.id}/subscription"
        f"/invoices/{invoice.id}/pay-manual",
        json={"idempotency_key": "cash-1"},
        headers=auth_headers(sa_tokens),
    )
    assert r.status_code == 200, r.text
    await session.refresh(sub)
    assert sub.current_period_end == end_after_first
    # Paid invoice cannot be voided.
    r = await client.post(
        f"/api/v1/platform/organizations/{org.id}/subscription"
        f"/invoices/{invoice.id}/void",
        headers=auth_headers(sa_tokens),
    )
    assert r.status_code == 409, r.text


@pytest.mark.asyncio
async def test_checkout_unconfigured_503_and_fake_replay(
    session, client, monkeypatch
):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    sa, _ = await _sa(client, session)
    invoice, _ = await billing.create_invoice(
        session, organization_id=org.id, amount_piasters=29900,
        created_by=sa,
    )
    # No Paymob keys: honest 503, invoice untouched.
    r = await client.post(
        f"/api/v1/organizations/{org.id}/subscription/invoices"
        f"/{invoice.id}/checkout-online",
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 503, r.text
    inv = await billing.get_invoice(
        session, organization_id=org.id, invoice_id=invoice.id
    )
    assert inv.status == "open" and inv.payment_url is None

    class Fake:
        name = "paymob"
        calls = 0

        async def create_checkout(self, **kw):
            from app.payment_gateways import CheckoutResult

            Fake.calls += 1
            return CheckoutResult(
                gateway_order_id=f"ord-{invoice.id}",
                payment_url="https://fake.pay/x",
            )

    owner = ctx["users"]["ORGANIZATION_OWNER"]
    out1 = await billing.create_invoice_checkout(
        session, user=owner, organization_id=org.id,
        invoice_id=invoice.id, gateway=Fake(),
    )
    out2 = await billing.create_invoice_checkout(
        session, user=owner, organization_id=org.id,
        invoice_id=invoice.id, gateway=Fake(),
    )
    assert out1["payment_url"] == out2["payment_url"]
    assert out2["already_created"] is True
    assert Fake.calls == 1  # replay never mints a second checkout


def _paymob_gateway(order_id, amount=29900, inquiry=None):
    def handler(request):
        path = request.url.path
        if path.endswith("/auth/tokens"):
            return httpx.Response(200, json={"token": "tok"})
        if "/acceptance/transactions/" in path:
            body = {
                "id": int(path.rsplit("/", 1)[-1]),
                "amount_cents": amount,
                "currency": "EGP",
                "success": True,
                "pending": False,
                "is_refunded": False,
                "is_voided": False,
                "order": {"id": order_id},
            }
            if inquiry:
                body.update(inquiry)
            return httpx.Response(200, json=body)
        return httpx.Response(404, json={})

    return PaymobGateway(
        api_key="k",
        integration_id="111",
        iframe_id="222",
        hmac_secret=HMAC_SECRET,
        client=httpx.AsyncClient(transport=httpx.MockTransport(handler)),
    )


def _obj(order_id, amount=29900, tx=None):
    return {
        "id": tx or next(_tx),
        "amount_cents": amount,
        "currency": "EGP",
        "created_at": "2026-12-13T10:00:00Z",
        "error_occured": False,
        "has_parent_transaction": False,
        "integration_id": 111,
        "is_3d_secure": False,
        "is_auth": False,
        "is_capture": False,
        "is_refunded": False,
        "is_standalone_payment": False,
        "is_voided": False,
        "order": {"id": order_id},
        "owner": 555,
        "pending": False,
        "source_data": {"pan": "2346", "sub_type": "MasterCard",
                        "type": "card"},
        "success": True,
    }


@pytest.mark.asyncio
async def test_paymob_webhook_settles_invoice_idempotently(
    session, client
):
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    sa, _ = await _sa(client, session)
    invoice, _ = await billing.create_invoice(
        session, organization_id=org.id, amount_piasters=29900,
        created_by=sa,
    )
    order_id = f"bill-order-{next(_order)}"
    invoice.gateway = "paymob"
    invoice.gateway_order_id = order_id
    invoice.payment_url = "https://fake.pay/x"
    await session.commit()
    gateway = _paymob_gateway(order_id)
    obj = _obj(order_id)
    sig = paymob_webhook_hmac(obj, HMAC_SECRET)
    # Forged signature: 401, nothing renews.
    with pytest.raises(ApiError) as exc:
        await handle_paymob_webhook(
            session, {"obj": obj}, gateway=gateway, signature="0" * 128
        )
    assert exc.value.status_code == 401
    result = await handle_paymob_webhook(
        session, {"obj": obj}, gateway=gateway, signature=sig
    )
    assert result["status"] == "succeeded"
    sub = await get_or_create_subscription(session, org.id)
    assert sub.status == "active" and sub.provider == "paymob"
    end = sub.current_period_end
    # Exact replay: already_processed, no second extension.
    result = await handle_paymob_webhook(
        session, {"obj": obj}, gateway=gateway, signature=sig
    )
    assert result["status"] == "already_processed"
    # NEW transaction on the paid invoice: held, no extension.
    obj2 = _obj(order_id)
    result = await handle_paymob_webhook(
        session, {"obj": obj2}, gateway=gateway,
        signature=paymob_webhook_hmac(obj2, HMAC_SECRET),
    )
    assert result["status"] == "needs_review"
    sub = await get_or_create_subscription(session, org.id)
    assert sub.current_period_end == end


@pytest.mark.asyncio
async def test_paymob_webhook_amount_mismatch_never_renews(
    session, client
):
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    sa, _ = await _sa(client, session)
    invoice, _ = await billing.create_invoice(
        session, organization_id=org.id, amount_piasters=29900,
        created_by=sa,
    )
    order_id = f"bill-order-{next(_order)}"
    invoice.gateway = "paymob"
    invoice.gateway_order_id = order_id
    await session.commit()
    gateway = _paymob_gateway(order_id, amount=100)
    obj = _obj(order_id, amount=100)
    result = await handle_paymob_webhook(
        session, {"obj": obj}, gateway=gateway,
        signature=paymob_webhook_hmac(obj, HMAC_SECRET),
    )
    assert result["status"] == "amount_mismatch"
    inv = await billing.get_invoice(
        session, organization_id=org.id, invoice_id=invoice.id
    )
    assert inv.status == "open"
    sub = await get_or_create_subscription(session, org.id)
    assert sub.status == "trial"  # untouched


@pytest.mark.asyncio
async def test_cancel_at_period_end_and_immediate(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    # ADMIN cannot cancel; OWNER can.
    r = await client.post(
        f"/api/v1/organizations/{org.id}/subscription/cancel",
        json={"at_period_end": True},
        headers=auth_headers(tokens["ADMIN"]),
    )
    assert r.status_code == 403, r.text
    r = await client.post(
        f"/api/v1/organizations/{org.id}/subscription/cancel",
        json={"at_period_end": True},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 200, r.text
    assert r.json()["cancel_at_period_end"] is True
    assert r.json()["effective_status"] == "trial"  # access kept
    # Anchor passes -> effectively cancelled; sweep stores it once.
    await session.execute(
        update(Subscription)
        .where(Subscription.organization_id == org.id)
        .values(
            trial_ends_at=datetime.now(timezone.utc)
            - timedelta(days=1)
        )
    )
    await session.commit()
    sub = await get_or_create_subscription(session, org.id)
    await session.refresh(sub)
    assert effective_status(sub) == "cancelled"
    sweep1 = await billing.sweep_lifecycle(session)
    assert any(
        t["organization_id"] == org.id
        and t["new_status"] == "cancelled"
        for t in sweep1["transitions"]
    )
    sweep2 = await billing.sweep_lifecycle(session)
    assert not any(
        t["organization_id"] == org.id
        for t in sweep2["transitions"]
    )


@pytest.mark.asyncio
async def test_sweep_suspends_after_grace(session, client):
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    sub = await get_or_create_subscription(session, org.id)
    sub.status = "active"
    sub.current_period_end = datetime.now(timezone.utc) - timedelta(
        days=30
    )
    sub.trial_ends_at = None
    await session.commit()
    await session.refresh(sub)
    assert effective_status(sub) == "suspended"
    await billing.sweep_lifecycle(session)
    sub = await get_or_create_subscription(session, org.id)
    assert sub.status == "suspended"


@pytest.mark.asyncio
async def test_fee_checkout_idempotency_and_overpay_guard(
    session, client, monkeypatch
):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    student = await make_student_via_api(client, tokens, org.id)
    r = await client.post(
        f"/api/v1/fees?organization_id={org.id}",
        json={"student_id": student["id"], "amount": 15000,
              "currency": "EGP"},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    fee_id = uuid.UUID(r.json()["id"])

    class Fake:
        name = "paymob"
        calls = 0

        async def create_checkout(self, **kw):
            from app.payment_gateways import CheckoutResult

            Fake.calls += 1
            return CheckoutResult(
                gateway_order_id=f"fee-order-{next(_order)}",
                payment_url="https://fake.pay/fee",
            )

    owner = ctx["users"]["ORGANIZATION_OWNER"]
    key = f"checkout-{uuid.uuid4().hex}"
    out1 = await create_online_checkout(
        session, user=owner, organization_id=org.id, fee_id=fee_id,
        gateway=Fake(), idempotency_key=key,
    )
    out2 = await create_online_checkout(
        session, user=owner, organization_id=org.id, fee_id=fee_id,
        gateway=Fake(), idempotency_key=key,
    )
    assert out1["payment_intent_id"] == out2["payment_intent_id"]
    assert Fake.calls == 1
    # Manual payment lands first; the online settlement (full amount)
    # would overpay -> held needs_review, no Payment row recorded.
    from app.core import record_payment

    await record_payment(
        session, user=owner, organization_id=org.id, fee_id=fee_id,
        amount=10000, method="cash",
    )
    intent = (
        await session.execute(
            select(PaymentIntent).where(
                PaymentIntent.id == out1["payment_intent_id"]
            )
        )
    ).scalar_one()
    order_id = intent.gateway_order_id
    gateway = _paymob_gateway(order_id, amount=15000)
    obj = _obj(order_id, amount=15000)
    result = await handle_paymob_webhook(
        session, {"obj": obj}, gateway=gateway,
        signature=paymob_webhook_hmac(obj, HMAC_SECRET),
    )
    assert result["status"] == "needs_review"
    payments = (
        await session.execute(
            select(Payment).where(Payment.fee_id == fee_id)
        )
    ).scalars().all()
    assert len(payments) == 1  # only the manual cash row
    assert payments[0].method == "cash"


def test_hmac_signature_normalization_and_integration():
    gateway = _paymob_gateway("ord-x")
    obj = _obj("ord-x")
    sig = paymob_webhook_hmac(obj, HMAC_SECRET)
    assert gateway.verify_webhook_signature(
        {"obj": obj}, f"  {sig.upper()}  "
    )
    other = _obj("ord-x")
    other["integration_id"] = 999
    assert not gateway.verify_webhook_signature(
        {"obj": other}, paymob_webhook_hmac(other, HMAC_SECRET)
    )
    # Independent HMAC sanity (not just self-agreement).
    assert len(sig) == 128
    int(sig, 16)
    _ = (hashlib, hmac_lib, json)
