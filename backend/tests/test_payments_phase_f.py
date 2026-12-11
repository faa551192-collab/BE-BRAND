"""Phase F payment tests — Paymob gateway adapter, online checkout,
and the webhook (HMAC verification + idempotency).

- Gateway (بوابة دفع): an outside service that takes a customer's
  card/wallet money and confirms it to us. The app talks to gateways
  only through one interface, so Paymob can be swapped later.
- Paymob: the Egyptian gateway the owner chose. Legacy 3-step flow:
  auth token → order → payment key, then the customer pays on
  Paymob's hosted iframe page.
- Webhook: Paymob POSTs a transaction callback when a payment
  settles. It is trusted ONLY after its HMAC-SHA512 signature
  verifies — otherwise anyone could forge a "payment succeeded"
  message.
- Idempotency (منع التكرار): the Paymob transaction id is the
  payment's idempotency key, so a replayed webhook can never create
  a second payment row.
- The Paymob adapter is tested with a fake HTTP transport (no real
  Paymob call, no real keys); the HMAC test pins the field order
  with an explicit concatenated string, not by calling the code
  under test.
"""

import hashlib
import hmac as hmac_lib
import json

import httpx
import pytest
from sqlalchemy import select

from app.core import ApiError
from app.models import Fee, Payment, PaymentIntent, StudentLink
from app.payment_gateways import (
    GatewayError,
    LogOnlyGateway,
    PaymobGateway,
    get_payment_gateway,
    paymob_webhook_hmac,
)
from tests.helpers import (
    auth_headers,
    client,  # noqa: F401  (fixture)
    login,
    make_member,
    make_org,
    make_student_via_api,
    make_user,
    org_with_roles,
    unique_email,
    _reset_rate_limiter,  # noqa: F401  (autouse fixture)
)

HMAC_SECRET = "test-hmac-secret"

# Every test runs in one DB session (data persists across tests), so
# transaction ids and gateway order ids must be unique per test —
# otherwise the UNIQUE constraints on payments.idempotency_key and
# payment_intents.(gateway, gateway_order_id) collide.
import itertools as _itertools

_tx_counter = _itertools.count(1234567890)
_order_counter = _itertools.count(1)


def _unique_tx_id() -> int:
    return next(_tx_counter)


def _unique_order_id() -> str:
    return f"paymob-order-{next(_order_counter)}"


def _paymob_transport(captured: list, *, auth_status: int = 200, inquiry: dict | None = None):
    """Fake Paymob API: auth token, order, payment key, and the
    transaction-inquiry GET (Phase 17 Step 4: the webhook handler
    re-asks Paymob for the transaction before recording money).
    `inquiry` overrides fields of the canned inquiry response —
    tests that need Paymob to disagree with the webhook (failed
    payment, amount mismatch) pass their own values here."""

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(
            {
                "url": str(request.url),
                "headers": dict(request.headers),
                "json": json.loads(request.content.decode())
                if request.content
                else None,
            }
        )
        path = request.url.path
        if path.endswith("/auth/tokens"):
            if auth_status >= 400:
                return httpx.Response(401, json={"message": "bad key"})
            return httpx.Response(200, json={"token": "auth-token-123"})
        if path.endswith("/ecommerce/orders"):
            return httpx.Response(200, json={"id": 987654321})
        if path.endswith("/acceptance/payment_keys"):
            return httpx.Response(200, json={"token": "pay-key-abc"})
        if "/acceptance/transactions/" in path:
            tx_id = path.rsplit("/", 1)[-1]
            body = {
                "id": int(tx_id) if tx_id.isdigit() else tx_id,
                "amount_cents": 15000,
                "currency": "EGP",
                "success": True,
                "pending": False,
                "is_refunded": False,
                "is_voided": False,
                "order": {"id": 987654321},
            }
            if inquiry is not None:
                body.update(inquiry)
            return httpx.Response(200, json=body)
        return httpx.Response(404, json={"message": "unknown path"})

    return httpx.MockTransport(handler)


def _paymob_gateway(captured: list, **kwargs):
    return PaymobGateway(
        api_key="api-key",
        integration_id="111",
        iframe_id="222",
        hmac_secret=HMAC_SECRET,
        client=httpx.AsyncClient(
            transport=_paymob_transport(
                captured,
                auth_status=kwargs.get("auth_status", 200),
                inquiry=kwargs.get("inquiry"),
            )
        ),
    )


class FakeGateway:
    """Records checkouts; returns a fake payment URL."""

    name = "fake"

    def __init__(self):
        self.checkouts: list[dict] = []

    async def create_checkout(
        self,
        *,
        amount_piasters,
        currency,
        order_ref,
        customer_name,
        customer_email,
        customer_phone,
    ):
        from app.payment_gateways import CheckoutResult

        self.checkouts.append(
            {
                "amount_piasters": amount_piasters,
                "currency": currency,
                "order_ref": order_ref,
                "customer_name": customer_name,
            }
        )
        return CheckoutResult(
            gateway_order_id=f"fake-order-{order_ref}",
            payment_url=f"https://fake.pay/{order_ref}",
        )


def _webhook_obj(**overrides):
    """One Paymob transaction object (payload['obj']). The
    transaction id is unique per call (see the counter above)."""
    obj = {
        "id": _unique_tx_id(),
        "amount_cents": 15000,
        "currency": "EGP",
        "created_at": "2026-12-09T10:00:00Z",
        "error_occured": False,
        "has_parent_transaction": False,
        "integration_id": 111,
        "is_3d_secure": False,
        "is_auth": False,
        "is_capture": False,
        "is_refunded": False,
        "is_standalone_payment": False,
        "is_voided": False,
        "order": {"id": 987654321},
        "owner": 555,
        "pending": False,
        "source_data": {
            "pan": "2346",
            "sub_type": "MasterCard",
            "type": "card",
        },
        "success": True,
    }
    obj.update(overrides)
    return obj


def _sign(obj: dict, secret: str = HMAC_SECRET) -> str:
    """Compute the HMAC INDEPENDENTLY of the code under test: the
    concatenated string is written out literally, in Paymob's
    alphabetical field order, booleans as lowercase true/false."""
    fields = [
        str(obj["amount_cents"]),
        obj["created_at"],
        obj["currency"],
        "false" if not obj["error_occured"] else "true",
        "false" if not obj["has_parent_transaction"] else "true",
        str(obj["id"]),
        str(obj["integration_id"]),
        "false" if not obj["is_3d_secure"] else "true",
        "false" if not obj["is_auth"] else "true",
        "false" if not obj["is_capture"] else "true",
        "false" if not obj["is_refunded"] else "true",
        "false" if not obj["is_standalone_payment"] else "true",
        "false" if not obj["is_voided"] else "true",
        str(obj["order"]["id"]),
        str(obj["owner"]),
        "false" if not obj["pending"] else "true",
        obj["source_data"]["pan"],
        obj["source_data"]["sub_type"],
        obj["source_data"]["type"],
        "true" if obj["success"] else "false",
    ]
    data = "".join(fields)
    return hmac_lib.new(
        secret.encode(), data.encode(), hashlib.sha512
    ).hexdigest()


def _signed_payload(obj: dict) -> dict:
    return {"obj": obj, "hmac": _sign(obj)}


async def _make_fee(client, tokens, org_id, student_id, amount=15000):
    response = await client.post(
        f"/api/v1/fees?organization_id={org_id}",
        json={
            "student_id": student_id,
            "amount": amount,
            "currency": "EGP",
            "description": "December fee",
        },
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _payments_for_fee(session, fee_id):
    return (
        await session.execute(
            select(Payment).where(Payment.fee_id == fee_id)
        )
    ).scalars().all()


# --- Gateway adapter ----------------------------------------------------


async def test_paymob_adapter_checkout_flow():
    captured: list[dict] = []
    gateway = _paymob_gateway(captured)
    result = await gateway.create_checkout(
        amount_piasters=15000,
        currency="EGP",
        order_ref="intent-1",
        customer_name="Ahmed Ali",
        customer_email="ahmed@example.com",
        customer_phone="+201001111111",
    )
    assert result.gateway_order_id == "987654321"
    assert result.payment_url == (
        "https://accept.paymob.com/api/acceptance/iframes/"
        "222?payment_token=pay-key-abc"
    )
    assert len(captured) == 3
    auth, order, key = captured
    assert auth["url"].endswith("/auth/tokens")
    assert auth["json"] == {"api_key": "api-key"}
    assert order["url"].endswith("/ecommerce/orders")
    assert order["headers"]["authorization"] == "Bearer auth-token-123"
    assert order["json"]["amount_cents"] == 15000
    assert order["json"]["merchant_order_id"] == "intent-1"
    assert key["url"].endswith("/acceptance/payment_keys")
    assert key["json"]["order_id"] == 987654321
    assert key["json"]["integration_id"] == 111
    assert key["json"]["billing_data"]["first_name"] == "Ahmed"
    assert key["json"]["billing_data"]["last_name"] == "Ali"


async def test_paymob_adapter_auth_failure():
    captured: list[dict] = []
    gateway = _paymob_gateway(captured, auth_status=401)
    with pytest.raises(GatewayError, match="401"):
        await gateway.create_checkout(
            amount_piasters=15000,
            currency="EGP",
            order_ref="intent-1",
            customer_name="Ahmed Ali",
            customer_email=None,
            customer_phone=None,
        )


def test_paymob_hmac_known_vector():
    # The expected HMAC is computed from the literal concatenated
    # string — not by calling the code under test.
    obj = _webhook_obj()
    assert paymob_webhook_hmac(obj, HMAC_SECRET) == _sign(obj)


def test_paymob_verify_signature():
    gateway = PaymobGateway(
        api_key="k",
        integration_id="111",
        iframe_id="222",
        hmac_secret=HMAC_SECRET,
    )
    obj = _webhook_obj()
    good = _signed_payload(obj)
    assert gateway.verify_webhook_signature(good, good["hmac"]) is True
    tampered = {"obj": obj, "hmac": "0" * 128}
    assert gateway.verify_webhook_signature(tampered, tampered["hmac"]) is False
    assert gateway.verify_webhook_signature(good, None) is False
    assert gateway.verify_webhook_signature({"no": "obj"}, "x") is False


def test_paymob_parse_webhook():
    gateway = PaymobGateway(
        api_key="k",
        integration_id="111",
        iframe_id="222",
        hmac_secret=HMAC_SECRET,
    )
    obj = _webhook_obj()
    event = gateway.parse_webhook(_signed_payload(obj))
    assert event == {
        "gateway_order_id": "987654321",
        "gateway_transaction_id": str(obj["id"]),
        "amount_piasters": 15000,
        "currency": "EGP",
        "success": True,
        "pending": False,
        "is_refunded": False,
        "is_voided": False,
    }
    with pytest.raises(GatewayError):
        gateway.parse_webhook({"no": "obj"})


async def test_log_only_gateway_returns_fake_checkout(monkeypatch):
    # Security gate (Worker D): fake checkout ONLY with the explicit
    # PAYMENTS_ALLOW_LOG_ONLY opt-in; unconfigured = honest 503.
    from app.config import settings

    monkeypatch.setattr(settings, "payments_allow_log_only", True)
    gateway = LogOnlyGateway()
    result = await gateway.create_checkout(
        amount_piasters=15000,
        currency="EGP",
        order_ref="intent-9",
        customer_name="Ahmed Ali",
        customer_email=None,
        customer_phone=None,
    )
    assert result.gateway_order_id == "log-only-intent-9"
    assert result.payment_url.startswith("https://example.invalid/pay/")
    assert gateway.verify_webhook_signature({}, "anything") is False


def test_get_payment_gateway_defaults_to_log_only():
    # No Paymob credentials in the test env → log-only.
    assert isinstance(get_payment_gateway(), LogOnlyGateway)


# --- Online checkout endpoint -------------------------------------------


async def test_checkout_creates_intent_and_returns_url(
    session, client, monkeypatch
):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    student = await make_student_via_api(client, tokens, org.id)
    fee = await _make_fee(client, tokens, org.id, student["id"])
    fake = FakeGateway()
    monkeypatch.setattr("app.core.get_payment_gateway", lambda: fake)
    response = await client.post(
        f"/api/v1/fees/{fee['id']}/checkout-online?organization_id={org.id}",
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["amount"] == 15000
    assert body["currency"] == "EGP"
    assert body["gateway"] == "fake"
    assert body["payment_url"].startswith("https://fake.pay/")
    assert len(fake.checkouts) == 1
    assert fake.checkouts[0]["amount_piasters"] == 15000
    intent = (
        await session.execute(
            select(PaymentIntent).where(
                PaymentIntent.id == body["payment_intent_id"]
            )
        )
    ).scalars().first()
    assert intent is not None
    assert intent.status == "pending"
    assert intent.gateway_order_id == body["gateway_order_id"]
    assert str(intent.fee_id) == fee["id"]


async def test_checkout_rejects_fully_paid_fee(session, client, monkeypatch):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    student = await make_student_via_api(client, tokens, org.id)
    fee = await _make_fee(client, tokens, org.id, student["id"])
    paid = await client.post(
        f"/api/v1/fees/{fee['id']}/payments?organization_id={org.id}",
        json={"amount": 15000, "method": "cash"},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert paid.status_code == 201, paid.text
    monkeypatch.setattr(
        "app.core.get_payment_gateway", lambda: FakeGateway()
    )
    response = await client.post(
        f"/api/v1/fees/{fee['id']}/checkout-online?organization_id={org.id}",
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 409


async def test_checkout_charges_remaining_balance_only(
    session, client, monkeypatch
):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    student = await make_student_via_api(client, tokens, org.id)
    fee = await _make_fee(client, tokens, org.id, student["id"])
    partial = await client.post(
        f"/api/v1/fees/{fee['id']}/payments?organization_id={org.id}",
        json={"amount": 5000, "method": "cash"},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert partial.status_code == 201, partial.text
    fake = FakeGateway()
    monkeypatch.setattr("app.core.get_payment_gateway", lambda: fake)
    response = await client.post(
        f"/api/v1/fees/{fee['id']}/checkout-online?organization_id={org.id}",
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 200, response.text
    # 15000 fee - 5000 paid = 10000 remaining.
    assert response.json()["amount"] == 10000
    assert fake.checkouts[0]["amount_piasters"] == 10000


async def test_checkout_student_cannot_pay_others_fee(
    session, client, monkeypatch
):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    student_a = await make_student_via_api(
        client, tokens, org.id, full_name="Student A"
    )
    student_b = await make_student_via_api(
        client, tokens, org.id, full_name="Student B"
    )
    fee_b = await _make_fee(client, tokens, org.id, student_b["id"])
    user_a = await make_user(session, email=unique_email("studenta"))
    session.add(
        StudentLink(
            organization_id=org.id,
            user_id=user_a.id,
            student_id=student_a["id"],
        )
    )
    await session.commit()
    tokens_a = await login(client, user_a.email)
    monkeypatch.setattr(
        "app.core.get_payment_gateway", lambda: FakeGateway()
    )
    response = await client.post(
        f"/api/v1/fees/{fee_b['id']}/checkout-online?organization_id={org.id}",
        headers=auth_headers(tokens_a),
    )
    assert response.status_code == 403


async def test_checkout_teacher_cannot_pay(session, client, monkeypatch):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    student = await make_student_via_api(client, tokens, org.id)
    fee = await _make_fee(client, tokens, org.id, student["id"])
    monkeypatch.setattr(
        "app.core.get_payment_gateway", lambda: FakeGateway()
    )
    response = await client.post(
        f"/api/v1/fees/{fee['id']}/checkout-online?organization_id={org.id}",
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert response.status_code == 403


# --- Webhook --------------------------------------------------------------


async def _checkout_intent(session, client, monkeypatch, amount=15000):
    """Create a fee + a fake-gateway intent; returns (fee, intent)."""
    from app.core import create_online_checkout

    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    student = await make_student_via_api(client, tokens, org.id)
    fee = await _make_fee(client, tokens, org.id, student["id"], amount)
    fake = FakeGateway()
    monkeypatch.setattr("app.core.get_payment_gateway", lambda: fake)
    owner = ctx["users"]["ORGANIZATION_OWNER"]
    out = await create_online_checkout(
        session,
        user=owner,
        organization_id=org.id,
        fee_id=fee["id"],
        gateway=fake,
    )
    intent = (
        await session.execute(
            select(PaymentIntent).where(
                PaymentIntent.id == out["payment_intent_id"]
            )
        )
    ).scalars().first()
    return org, fee, intent, out


async def test_webhook_success_creates_exactly_one_payment(
    session, client, monkeypatch
):
    from app.core import handle_paymob_webhook

    org, fee, intent, out = await _checkout_intent(session, client, monkeypatch)
    # Paymob's inquiry must agree with the webhook, including the order.
    gateway = _paymob_gateway(
        [], inquiry={"order": {"id": intent.gateway_order_id}}
    )
    obj = _webhook_obj(order={"id": intent.gateway_order_id})
    result = await handle_paymob_webhook(
        session, _signed_payload(obj), gateway=gateway
    )
    assert result["status"] == "succeeded"
    payments = await _payments_for_fee(session, fee["id"])
    assert len(payments) == 1
    assert payments[0].amount == 15000
    assert payments[0].method == "online"
    assert payments[0].currency == "EGP"
    assert payments[0].idempotency_key == f"paymob:{obj['id']}"
    intent_id = intent.id
    session.expire_all()
    intent = (
        await session.execute(
            select(PaymentIntent).where(PaymentIntent.id == intent_id)
        )
    ).scalars().first()
    assert intent.status == "succeeded"
    assert intent.gateway_transaction_id == str(obj["id"])
    assert intent.webhook_payload is not None


async def test_webhook_replay_is_idempotent(session, client, monkeypatch):
    from app.core import handle_paymob_webhook

    org, fee, intent, out = await _checkout_intent(session, client, monkeypatch)
    order_id = _unique_order_id()
    intent.gateway_order_id = order_id
    await session.commit()
    gateway = _paymob_gateway([], inquiry={"order": {"id": order_id}})
    payload = _signed_payload(_webhook_obj(order={"id": order_id}))
    first = await handle_paymob_webhook(session, payload, gateway=gateway)
    second = await handle_paymob_webhook(session, payload, gateway=gateway)
    assert first["status"] == "succeeded"
    assert second["status"] == "already_processed"
    payments = await _payments_for_fee(session, fee["id"])
    assert len(payments) == 1


async def test_webhook_bad_signature_rejected(session, client, monkeypatch):
    from app.core import handle_paymob_webhook

    org, fee, intent, out = await _checkout_intent(session, client, monkeypatch)
    order_id = _unique_order_id()
    intent.gateway_order_id = order_id
    await session.commit()
    gateway = _paymob_gateway([], inquiry={"order": {"id": order_id}})
    payload = _signed_payload(_webhook_obj(order={"id": order_id}))
    payload["hmac"] = "0" * 128
    with pytest.raises(ApiError) as exc_info:
        await handle_paymob_webhook(session, payload, gateway=gateway)
    assert exc_info.value.status_code == 401
    assert await _payments_for_fee(session, fee["id"]) == []
    intent_id = intent.id
    session.expire_all()
    intent = (
        await session.execute(
            select(PaymentIntent).where(PaymentIntent.id == intent_id)
        )
    ).scalars().first()
    assert intent.status == "pending"


async def test_webhook_unknown_order(session, client):
    from app.core import handle_paymob_webhook

    gateway = _paymob_gateway([])
    with pytest.raises(ApiError) as exc_info:
        await handle_paymob_webhook(
            session, _signed_payload(_webhook_obj()), gateway=gateway
        )
    assert exc_info.value.status_code == 404


async def test_webhook_failed_payment_marks_intent_failed(
    session, client, monkeypatch
):
    from app.core import handle_paymob_webhook

    org, fee, intent, out = await _checkout_intent(session, client, monkeypatch)
    order_id = _unique_order_id()
    intent.gateway_order_id = order_id
    await session.commit()
    # Paymob's own records must agree the payment failed.
    gateway = _paymob_gateway(
        [],
        inquiry={"success": False, "order": {"id": order_id}},
    )
    result = await handle_paymob_webhook(
        session,
        _signed_payload(_webhook_obj(order={"id": order_id}, success=False)),
        gateway=gateway,
    )
    assert result["status"] == "failed"
    assert await _payments_for_fee(session, fee["id"]) == []
    intent_id = intent.id
    session.expire_all()
    intent = (
        await session.execute(
            select(PaymentIntent).where(PaymentIntent.id == intent_id)
        )
    ).scalars().first()
    assert intent.status == "failed"


async def test_webhook_amount_mismatch(session, client, monkeypatch):
    from app.core import handle_paymob_webhook

    org, fee, intent, out = await _checkout_intent(session, client, monkeypatch)
    order_id = _unique_order_id()
    intent.gateway_order_id = order_id
    await session.commit()
    gateway = _paymob_gateway(
        [], inquiry={"amount_cents": 9999, "order": {"id": order_id}}
    )
    result = await handle_paymob_webhook(
        session,
        _signed_payload(
            _webhook_obj(order={"id": order_id}, amount_cents=9999)
        ),
        gateway=gateway,
    )
    assert result["status"] == "amount_mismatch"
    assert await _payments_for_fee(session, fee["id"]) == []


async def test_webhook_endpoint_via_http(session, client, monkeypatch):
    org, fee, intent, out = await _checkout_intent(session, client, monkeypatch)
    order_id = _unique_order_id()
    intent.gateway_order_id = order_id
    await session.commit()
    # The endpoint uses the real gateway factory (log-only in tests),
    # so its HMAC check would always fail — monkeypatch the handler's
    # gateway via the core module instead: the route calls
    # core.handle_paymob_webhook, which calls get_payment_gateway().
    gateway = _paymob_gateway([], inquiry={"order": {"id": order_id}})
    monkeypatch.setattr("app.core.get_payment_gateway", lambda: gateway)
    response = await client.post(
        "/api/v1/payments/webhooks/paymob",
        json=_signed_payload(_webhook_obj(order={"id": order_id})),
    )
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "succeeded"
    bad = _signed_payload(_webhook_obj(order={"id": order_id}))
    bad["hmac"] = "0" * 128
    response2 = await client.post(
        "/api/v1/payments/webhooks/paymob", json=bad
    )
    assert response2.status_code == 401
