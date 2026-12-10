"""Phase 17 Step 4 — Paymob verification + webhook hardening.

- HMAC (Hash-based Message Authentication Code): a keyed hash that
  proves a message came from whoever holds the secret key. Paymob
  sends the HMAC as the ``hmac`` QUERY PARAMETER (?hmac=<hex>), not
  in the JSON body — Phase F read it from the body, which would
  reject every real Paymob webhook. These tests pin the query-param
  scheme (and keep the body value as a fallback).
- Server-to-server verification: after the HMAC check, the handler
  re-asks Paymob for the transaction (GET /acceptance/transactions/
  {id}) and only records money when Paymob's own records agree with
  the webhook. A frontend success claim is never trusted: there is
  no endpoint that marks a fee paid from a client claim.
- Webhook event (webhook_events row): one stored record per received
  webhook — raw payload, signature result, processing outcome — so
  every delivery (including forged ones) is auditable and a
  redelivery can be answered from the stored outcome instead of
  re-applying the money.
- State machine: pending → succeeded / failed / needs_review /
  cancelled; succeeded and cancelled are terminal; failed is
  retryable with a NEW transaction; needs_review is a human hold
  that a failure never clears.

The Paymob adapter is tested with a fake HTTP transport (no real
Paymob call, no real keys). The refund adapter method is tested the
same way — request shape only; it has NEVER run against a live
Paymob account, so no API endpoint or UI exposes refunds.
"""

import hashlib
import hmac as hmac_lib
import itertools as _itertools
import json
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from sqlalchemy import select

from app.core import ApiError
from app.models import (
    Fee,
    Payment,
    PaymentIntent,
    StudentLink,
    Subscription,
    WebhookEvent,
)
from app.payment_gateways import (
    GatewayError,
    LogOnlyGateway,
    PaymobGateway,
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

HMAC_SECRET = "test-hmac-secret-step4"

# Unique per test in the shared test DB (Phase F counters start at
# 1234567890 / 1 — these must not overlap in one pytest run).
_tx_counter = _itertools.count(2234567890)
_order_counter = _itertools.count(10000)


def _unique_tx_id() -> int:
    return next(_tx_counter)


def _unique_order_id() -> str:
    return f"step4-order-{next(_order_counter)}"


def _transport(
    captured: list,
    *,
    inquiry: dict | None = None,
    inquiry_status: int = 200,
    refund_status: int = 200,
):
    """Fake Paymob API: auth token, order, payment key, transaction
    inquiry (GET /acceptance/transactions/{id}) and refund
    (POST /acceptance/void_refund/refund). `inquiry` overrides the
    canned inquiry response; `inquiry_status` 404 means Paymob has
    no such transaction, >= 400 (other) means the check itself
    failed."""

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
            return httpx.Response(200, json={"token": "auth-token-123"})
        if path.endswith("/ecommerce/orders"):
            return httpx.Response(200, json={"id": 987654321})
        if path.endswith("/acceptance/payment_keys"):
            return httpx.Response(200, json={"token": "pay-key-abc"})
        if "/acceptance/transactions/" in path:
            if inquiry_status == 404:
                return httpx.Response(404, json={"message": "no such tx"})
            if inquiry_status >= 400:
                return httpx.Response(
                    inquiry_status, json={"message": "paymob down"}
                )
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
        if path.endswith("/acceptance/void_refund/refund"):
            if refund_status >= 400:
                return httpx.Response(
                    refund_status, json={"message": "refund refused"}
                )
            req = json.loads(request.content.decode())
            return httpx.Response(
                200,
                json={
                    "id": int(req["transaction_id"]),
                    "amount_cents": 15000,
                    "success": True,
                    "is_refunded": True,
                    "refunded_amount_cents": req.get(
                        "amount_cents", 15000
                    ),
                },
            )
        return httpx.Response(404, json={"message": "unknown path"})

    return httpx.MockTransport(handler)


def _gateway(captured: list, **kwargs):
    return PaymobGateway(
        api_key="api-key",
        integration_id="111",
        iframe_id="222",
        hmac_secret=HMAC_SECRET,
        client=httpx.AsyncClient(
            transport=_transport(captured, **kwargs)
        ),
    )


class FakeGateway:
    """Records checkouts; returns a fake payment URL."""

    name = "fake"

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

        return CheckoutResult(
            gateway_order_id=f"fake-order-{order_ref}",
            payment_url=f"https://fake.pay/{order_ref}",
        )


def _webhook_obj(**overrides):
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
    return hmac_lib.new(
        secret.encode(), "".join(fields).encode(), hashlib.sha512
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


async def _checkout_intent(session, client, monkeypatch, amount=15000):
    """Create a fee + a fake-gateway intent; returns (org, fee,
    intent, out)."""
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


async def _payments_for_fee(session, fee_id):
    return (
        await session.execute(
            select(Payment).where(Payment.fee_id == fee_id)
        )
    ).scalars().all()


async def _event_for_tx(session, tx_id):
    return (
        await session.execute(
            select(WebhookEvent).where(
                WebhookEvent.gateway_transaction_id == str(tx_id)
            )
        )
    ).scalars().first()


async def _events_for_tx(session, tx_id):
    return (
        await session.execute(
            select(WebhookEvent).where(
                WebhookEvent.gateway_transaction_id == str(tx_id)
            )
        )
    ).scalars().all()


async def _reload_intent(session, intent_id):
    session.expire_all()
    return (
        await session.execute(
            select(PaymentIntent).where(PaymentIntent.id == intent_id)
        )
    ).scalars().first()


# --- HMAC transport: query parameter vs body ------------------------------


async def test_webhook_hmac_accepted_from_query_param(
    session, client, monkeypatch
):
    """The critical Phase F fix: Paymob sends the HMAC as the
    ?hmac= query parameter, not in the JSON body. A webhook with
    the signature ONLY in the query string must succeed."""
    org, fee, intent, out = await _checkout_intent(
        session, client, monkeypatch
    )
    order_id = _unique_order_id()
    intent.gateway_order_id = order_id
    await session.commit()
    gateway = _gateway([], inquiry={"order": {"id": order_id}})
    monkeypatch.setattr("app.core.get_payment_gateway", lambda: gateway)
    obj = _webhook_obj(order={"id": order_id})
    response = await client.post(
        f"/api/v1/payments/webhooks/paymob?hmac={_sign(obj)}",
        json={"obj": obj},  # no "hmac" key in the body at all
    )
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "succeeded"
    assert len(await _payments_for_fee(session, fee["id"])) == 1


async def test_webhook_hmac_in_body_still_accepted(
    session, client, monkeypatch
):
    """Backwards-compatible fallback: a signature in the JSON body
    (the Phase F convention) is still accepted."""
    org, fee, intent, out = await _checkout_intent(
        session, client, monkeypatch
    )
    order_id = _unique_order_id()
    intent.gateway_order_id = order_id
    await session.commit()
    gateway = _gateway([], inquiry={"order": {"id": order_id}})
    monkeypatch.setattr("app.core.get_payment_gateway", lambda: gateway)
    response = await client.post(
        "/api/v1/payments/webhooks/paymob",
        json=_signed_payload(_webhook_obj(order={"id": order_id})),
    )
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "succeeded"


async def test_webhook_no_signature_rejected_and_audited(
    session, client, monkeypatch
):
    """No signature anywhere → 401, no payment, and the attempt is
    stored in webhook_events (signature_valid=False) so a forgery
    attempt leaves a trace."""
    org, fee, intent, out = await _checkout_intent(
        session, client, monkeypatch
    )
    order_id = _unique_order_id()
    intent.gateway_order_id = order_id
    await session.commit()
    gateway = _gateway([], inquiry={"order": {"id": order_id}})
    monkeypatch.setattr("app.core.get_payment_gateway", lambda: gateway)
    obj = _webhook_obj(order={"id": order_id})
    response = await client.post(
        "/api/v1/payments/webhooks/paymob", json={"obj": obj}
    )
    assert response.status_code == 401, response.text
    assert await _payments_for_fee(session, fee["id"]) == []
    event = await _event_for_tx(session, obj["id"])
    assert event is not None
    assert event.signature_valid is False
    assert event.outcome == "rejected_invalid_signature"
    assert event.organization_id is None


async def test_webhook_forged_signature_rejected_and_audited(
    session, client, monkeypatch
):
    from app.core import handle_paymob_webhook

    org, fee, intent, out = await _checkout_intent(
        session, client, monkeypatch
    )
    order_id = _unique_order_id()
    intent.gateway_order_id = order_id
    await session.commit()
    gateway = _gateway([], inquiry={"order": {"id": order_id}})
    obj = _webhook_obj(order={"id": order_id})
    payload = _signed_payload(obj)
    payload["hmac"] = "0" * 128
    with pytest.raises(ApiError) as exc_info:
        await handle_paymob_webhook(session, payload, gateway=gateway)
    assert exc_info.value.status_code == 401
    assert await _payments_for_fee(session, fee["id"]) == []
    event = await _event_for_tx(session, obj["id"])
    assert event is not None
    assert event.signature_valid is False
    assert event.outcome == "rejected_invalid_signature"
    intent = await _reload_intent(session, intent.id)
    assert intent.status == "pending"


async def test_webhook_unknown_order_audited(session, client):
    from app.core import handle_paymob_webhook

    gateway = _gateway([])
    obj = _webhook_obj()
    with pytest.raises(ApiError) as exc_info:
        await handle_paymob_webhook(
            session, _signed_payload(obj), gateway=gateway
        )
    assert exc_info.value.status_code == 404
    event = await _event_for_tx(session, obj["id"])
    assert event is not None
    assert event.signature_valid is True
    assert event.outcome == "unknown_order"
    assert event.organization_id is None


async def test_webhook_unsupported_type_rejected(session, client):
    """A card-token callback (type TOKEN) is not a payment: 422,
    audited, nothing applied."""
    from app.core import handle_paymob_webhook

    gateway = _gateway([])
    obj = _webhook_obj()
    payload = {"type": "TOKEN", "obj": obj, "hmac": _sign(obj)}
    with pytest.raises(ApiError) as exc_info:
        await handle_paymob_webhook(session, payload, gateway=gateway)
    assert exc_info.value.status_code == 422
    event = await _event_for_tx(session, obj["id"])
    assert event is not None
    assert event.outcome == "unsupported_type"


# --- Idempotency + crash/replay safety ------------------------------------


async def test_webhook_duplicate_delivery_one_payment_and_one_event(
    session, client, monkeypatch
):
    """The same webhook delivered twice → exactly ONE payment row
    and exactly ONE webhook_events row; the second delivery answers
    already_processed without re-applying anything."""
    from app.core import handle_paymob_webhook

    org, fee, intent, out = await _checkout_intent(
        session, client, monkeypatch
    )
    order_id = _unique_order_id()
    intent.gateway_order_id = order_id
    await session.commit()
    gateway = _gateway([], inquiry={"order": {"id": order_id}})
    obj = _webhook_obj(order={"id": order_id})
    payload = _signed_payload(obj)
    first = await handle_paymob_webhook(session, payload, gateway=gateway)
    second = await handle_paymob_webhook(session, payload, gateway=gateway)
    assert first["status"] == "succeeded"
    assert second["status"] == "already_processed"
    assert len(await _payments_for_fee(session, fee["id"])) == 1
    assert len(await _events_for_tx(session, obj["id"])) == 1
    event = await _event_for_tx(session, obj["id"])
    assert event.outcome == "succeeded"
    assert event.signature_valid is True
    assert event.organization_id == org.id


async def test_webhook_verification_failure_holds_then_retry_succeeds(
    session, client, monkeypatch
):
    """Crash/replay safety: when the server-to-server check cannot
    run (Paymob down), the webhook is a 502, the intent stays
    pending and NO money is recorded — only the audit event. When
    Paymob recovers, the redelivery succeeds and records exactly
    one payment (the first attempt persisted nothing to double)."""
    from app.core import handle_paymob_webhook

    org, fee, intent, out = await _checkout_intent(
        session, client, monkeypatch
    )
    order_id = _unique_order_id()
    intent.gateway_order_id = order_id
    await session.commit()
    obj = _webhook_obj(order={"id": order_id})
    payload = _signed_payload(obj)
    down = _gateway([], inquiry_status=500)
    with pytest.raises(ApiError) as exc_info:
        await handle_paymob_webhook(session, payload, gateway=down)
    assert exc_info.value.status_code == 502
    assert await _payments_for_fee(session, fee["id"]) == []
    intent = await _reload_intent(session, intent.id)
    assert intent.status == "pending"
    event = await _event_for_tx(session, obj["id"])
    assert event is not None
    assert event.outcome == "verification_failed"
    # Paymob recovers; the redelivery now succeeds exactly once.
    up = _gateway([], inquiry={"order": {"id": order_id}})
    result = await handle_paymob_webhook(session, payload, gateway=up)
    assert result["status"] == "succeeded"
    assert len(await _payments_for_fee(session, fee["id"])) == 1
    assert len(await _events_for_tx(session, obj["id"])) == 1
    event = await _event_for_tx(session, obj["id"])
    assert event.outcome == "succeeded"


# --- Server-side verification ---------------------------------------------


async def test_webhook_success_claim_refuted_by_paymob(
    session, client, monkeypatch
):
    """A webhook claiming success is NOT enough: when Paymob's own
    records say the transaction failed, no money is recorded and
    the intent is held for manual review (needs_review)."""
    from app.core import handle_paymob_webhook

    org, fee, intent, out = await _checkout_intent(
        session, client, monkeypatch
    )
    order_id = _unique_order_id()
    intent.gateway_order_id = order_id
    await session.commit()
    gateway = _gateway(
        [],
        inquiry={"success": False, "order": {"id": order_id}},
    )
    result = await handle_paymob_webhook(
        session,
        _signed_payload(_webhook_obj(order={"id": order_id})),
        gateway=gateway,
    )
    assert result["status"] == "verification_mismatch"
    assert await _payments_for_fee(session, fee["id"]) == []
    intent = await _reload_intent(session, intent.id)
    assert intent.status == "needs_review"
    # The disputed delivery is stored for the owner to investigate.
    events = (
        await session.execute(
            select(WebhookEvent).where(
                WebhookEvent.gateway_order_id == order_id
            )
        )
    ).scalars().all()
    assert len(events) == 1
    assert events[0].outcome == "verification_mismatch"


async def test_webhook_transaction_unknown_to_paymob(
    session, client, monkeypatch
):
    """Paymob answers 404 for the transaction id → the webhook's
    success claim is held, never recorded."""
    from app.core import handle_paymob_webhook

    org, fee, intent, out = await _checkout_intent(
        session, client, monkeypatch
    )
    order_id = _unique_order_id()
    intent.gateway_order_id = order_id
    await session.commit()
    gateway = _gateway([], inquiry_status=404)
    obj = _webhook_obj(order={"id": order_id})
    result = await handle_paymob_webhook(
        session, _signed_payload(obj), gateway=gateway
    )
    assert result["status"] == "verification_mismatch"
    assert await _payments_for_fee(session, fee["id"]) == []
    intent = await _reload_intent(session, intent.id)
    assert intent.status == "needs_review"
    event = await _event_for_tx(session, obj["id"])
    assert event.outcome == "verification_not_found"


async def test_webhook_amount_mismatch_held_for_review(
    session, client, monkeypatch
):
    """The customer paid a different amount than the checkout asked
    for (and Paymob agrees): the money is NOT recorded and the
    intent is held for a human — it is needs_review, not failed,
    so the hold is visible as 'needs a human' rather than 'failed'."""
    from app.core import handle_paymob_webhook

    org, fee, intent, out = await _checkout_intent(
        session, client, monkeypatch
    )
    order_id = _unique_order_id()
    intent.gateway_order_id = order_id
    await session.commit()
    gateway = _gateway(
        [],
        inquiry={"amount_cents": 9999, "order": {"id": order_id}},
    )
    obj = _webhook_obj(order={"id": order_id}, amount_cents=9999)
    result = await handle_paymob_webhook(
        session, _signed_payload(obj), gateway=gateway
    )
    assert result["status"] == "amount_mismatch"
    assert await _payments_for_fee(session, fee["id"]) == []
    intent = await _reload_intent(session, intent.id)
    assert intent.status == "needs_review"
    event = await _event_for_tx(session, obj["id"])
    assert event.outcome == "amount_mismatch"


async def test_webhook_pending_stays_pending_then_succeeds(
    session, client, monkeypatch
):
    """A still-processing transaction (pending=true) does NOT fail
    the intent: it stays pending, no money is recorded, and the
    final success webhook (same transaction id, new state) then
    records exactly one payment."""
    from app.core import handle_paymob_webhook

    org, fee, intent, out = await _checkout_intent(
        session, client, monkeypatch
    )
    order_id = _unique_order_id()
    intent.gateway_order_id = order_id
    await session.commit()
    obj = _webhook_obj(order={"id": order_id})
    pending_gw = _gateway(
        [],
        inquiry={
            "pending": True,
            "success": False,
            "order": {"id": order_id},
        },
    )
    first = await handle_paymob_webhook(
        session,
        _signed_payload(
            _webhook_obj(
                id=obj["id"],
                order={"id": order_id},
                pending=True,
                success=False,
            )
        ),
        gateway=pending_gw,
    )
    assert first["status"] == "pending"
    assert await _payments_for_fee(session, fee["id"]) == []
    intent = await _reload_intent(session, intent.id)
    assert intent.status == "pending"
    # The final state arrives for the SAME transaction id.
    good_gw = _gateway([], inquiry={"order": {"id": order_id}})
    second = await handle_paymob_webhook(
        session,
        _signed_payload(_webhook_obj(id=obj["id"], order={"id": order_id})),
        gateway=good_gw,
    )
    assert second["status"] == "succeeded"
    assert len(await _payments_for_fee(session, fee["id"])) == 1


# --- Refund / void state changes ------------------------------------------


async def test_webhook_refunded_after_payment_held_for_review(
    session, client, monkeypatch
):
    """Paymob reuses the SAME transaction id when a transaction is
    later refunded — so the refund callback must NOT be swallowed
    as a duplicate. It is recorded (outcome refunded), the intent
    stays succeeded, and NO reversal row is created automatically:
    a refund is a manual owner decision on an append-only ledger."""
    from app.core import handle_paymob_webhook

    org, fee, intent, out = await _checkout_intent(
        session, client, monkeypatch
    )
    order_id = _unique_order_id()
    intent.gateway_order_id = order_id
    await session.commit()
    obj = _webhook_obj(order={"id": order_id})
    good_gw = _gateway([], inquiry={"order": {"id": order_id}})
    first = await handle_paymob_webhook(
        session, _signed_payload(obj), gateway=good_gw
    )
    assert first["status"] == "succeeded"
    assert len(await _payments_for_fee(session, fee["id"])) == 1
    # The refund callback: same transaction id, is_refunded flips.
    refund_gw = _gateway(
        [],
        inquiry={"is_refunded": True, "order": {"id": order_id}},
    )
    refunded = await handle_paymob_webhook(
        session,
        _signed_payload(
            _webhook_obj(id=obj["id"], order={"id": order_id},
                         is_refunded=True)
        ),
        gateway=refund_gw,
    )
    assert refunded["status"] == "refunded"
    payments = await _payments_for_fee(session, fee["id"])
    assert len(payments) == 1  # no automatic reversal row
    assert all(p.amount > 0 for p in payments)
    intent = await _reload_intent(session, intent.id)
    assert intent.status == "succeeded"
    event = await _event_for_tx(session, obj["id"])
    assert event.outcome == "refunded"
    assert event.last_is_refunded is True


# --- State machine ----------------------------------------------------------


async def test_webhook_new_transaction_on_terminal_intent_held(
    session, client, monkeypatch
):
    """The order already succeeded, but a DIFFERENT transaction now
    claims to have paid it: never record a second payment
    automatically — hold for manual review."""
    from app.core import handle_paymob_webhook

    org, fee, intent, out = await _checkout_intent(
        session, client, monkeypatch
    )
    order_id = _unique_order_id()
    intent.gateway_order_id = order_id
    await session.commit()
    first_gw = _gateway([], inquiry={"order": {"id": order_id}})
    first = await handle_paymob_webhook(
        session,
        _signed_payload(_webhook_obj(order={"id": order_id})),
        gateway=first_gw,
    )
    assert first["status"] == "succeeded"
    second_obj = _webhook_obj(order={"id": order_id})
    second_gw = _gateway([], inquiry={"order": {"id": order_id}})
    second = await handle_paymob_webhook(
        session, _signed_payload(second_obj), gateway=second_gw
    )
    assert second["status"] == "needs_review"
    assert len(await _payments_for_fee(session, fee["id"])) == 1
    intent = await _reload_intent(session, intent.id)
    assert intent.status == "succeeded"


async def test_webhook_cancelled_intent_held(session, client, monkeypatch):
    """A cancelled checkout that later receives a success webhook:
    nothing is recorded; the delivery is held for review."""
    from app.core import handle_paymob_webhook

    org, fee, intent, out = await _checkout_intent(
        session, client, monkeypatch
    )
    order_id = _unique_order_id()
    intent.gateway_order_id = order_id
    intent.status = "cancelled"
    await session.commit()
    gateway = _gateway([], inquiry={"order": {"id": order_id}})
    result = await handle_paymob_webhook(
        session,
        _signed_payload(_webhook_obj(order={"id": order_id})),
        gateway=gateway,
    )
    assert result["status"] == "needs_review"
    assert await _payments_for_fee(session, fee["id"]) == []


def test_intent_transition_machine():
    """The state machine itself: terminal states allow nothing out,
    and a review hold is never cleared by a failure."""
    from app.core import _transition_intent

    intent = PaymentIntent(status="succeeded")
    with pytest.raises(ApiError) as exc_info:
        _transition_intent(intent, "failed")
    assert exc_info.value.status_code == 409
    intent = PaymentIntent(status="cancelled")
    with pytest.raises(ApiError):
        _transition_intent(intent, "succeeded")
    intent = PaymentIntent(status="needs_review")
    with pytest.raises(ApiError):
        _transition_intent(intent, "failed")
    # Retryable paths stay open.
    intent = PaymentIntent(status="failed")
    _transition_intent(intent, "succeeded")
    assert intent.status == "succeeded"
    intent = PaymentIntent(status="needs_review")
    _transition_intent(intent, "succeeded")
    assert intent.status == "succeeded"
    intent = PaymentIntent(status="pending")
    _transition_intent(intent, "pending")  # same-status no-op
    assert intent.status == "pending"


# --- Subscriptions: webhooks never activate them ----------------------------


async def test_webhook_success_does_not_change_subscription(
    session, client, monkeypatch
):
    """A verified fee payment is student→teacher money. It must
    NEVER change the org's SaaS subscription: activation is a
    SUPER_ADMIN decision (change_subscription), not a webhook
    side effect."""
    from app.core import handle_paymob_webhook
    from app.subscriptions import get_or_create_subscription

    org, fee, intent, out = await _checkout_intent(
        session, client, monkeypatch
    )
    sub_before = await get_or_create_subscription(session, org.id)
    assert sub_before.status == "trial"
    order_id = _unique_order_id()
    intent.gateway_order_id = order_id
    await session.commit()
    gateway = _gateway([], inquiry={"order": {"id": order_id}})
    result = await handle_paymob_webhook(
        session,
        _signed_payload(_webhook_obj(order={"id": order_id})),
        gateway=gateway,
    )
    assert result["status"] == "succeeded"
    sub_after = await get_or_create_subscription(session, org.id)
    assert sub_after.status == "trial"
    assert sub_after.plan_id == sub_before.plan_id
    assert sub_after.current_period_end == sub_before.current_period_end


def test_trial_expiry_and_activation_period_math():
    """Trial end / period end math (Phase 14): a trial whose
    trial_ends_at has passed is effectively past_due (computed
    live, no background job); an activation sets a fresh 30-day
    period. Pure-function checks on effective_status."""
    from app.subscriptions import effective_status

    now = datetime.now(timezone.utc)
    trial = Subscription(
        status="trial",
        trial_ends_at=now - timedelta(days=1),
    )
    assert effective_status(trial, now) == "past_due"
    live_trial = Subscription(
        status="trial",
        trial_ends_at=now + timedelta(days=5),
    )
    assert effective_status(live_trial, now) == "trial"
    active = Subscription(
        status="active",
        current_period_start=now,
        current_period_end=now + timedelta(days=30),
    )
    assert effective_status(active, now) == "active"
    assert (active.current_period_end - active.current_period_start).days == 30


async def test_activation_sets_thirty_day_period(session, client):
    """Activating a subscription (SUPER_ADMIN, change_subscription)
    sets current_period_end = now + 30 days and clears the trial."""
    from app.subscriptions import (
        change_subscription,
        get_or_create_subscription,
    )

    sa = await make_user(session, email=unique_email("sa"), is_super_admin=True)
    org = await make_org(session, name="Center Period")
    sub = await get_or_create_subscription(session, org.id)
    assert sub.status == "trial"
    before = datetime.now(timezone.utc)
    out = await change_subscription(
        session, super_admin=sa, organization_id=org.id, status="active"
    )
    assert out["status"] == "active"
    assert out["trial_ends_at"] is None
    period = out["current_period_end"] - out["current_period_start"]
    assert period.days == 30
    assert out["current_period_start"] >= before - timedelta(seconds=5)


# --- Partial payments + refunds: proven INCOMPLETE --------------------------


async def test_checkout_ignores_caller_amount_no_partial_online(
    session, client, monkeypatch
):
    """Partial online payments are NOT supported: the checkout
    endpoint takes no amount — it always charges exactly the fee's
    REMAINING balance. A caller trying to pass ?amount= is ignored,
    so the API can never present a partial online payment as
    working. (A partial MANUAL payment first, then an online
    checkout for the rest, is the only partial path — proven by
    Phase F's remaining-balance test.)"""
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    student = await make_student_via_api(client, tokens, org.id)
    fee = await _make_fee(client, tokens, org.id, student["id"])
    monkeypatch.setattr(
        "app.core.get_payment_gateway", lambda: FakeGateway()
    )
    response = await client.post(
        f"/api/v1/fees/{fee['id']}/checkout-online"
        f"?organization_id={org.id}&amount=5000",
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 200, response.text
    assert response.json()["amount"] == 15000  # full remaining, not 5000


async def test_no_refund_endpoint_exists(session, client, monkeypatch):
    """No API route exposes refunds: a refund today is a manual
    reversal row (record_payment with reversal_of), not a gateway
    call. This test pins that absence so no future change can
    silently present refunds as working."""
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
    payment_id = paid.json()["id"]
    response = await client.post(
        f"/api/v1/fees/{fee['id']}/payments/{payment_id}/refund"
        f"?organization_id={org.id}",
        json={},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 404


# --- Adapter: verification + refund request shapes --------------------------


async def test_verify_transaction_adapter():
    """GET /acceptance/transactions/{id} with the auth token in the
    Authorization header; 404 → None; any other failure → GatewayError."""
    captured: list = []
    gateway = _gateway(captured)
    result = await gateway.verify_transaction("1234567890")
    assert result is not None
    assert result["gateway_transaction_id"] == "1234567890"
    assert result["amount_piasters"] == 15000
    assert result["currency"] == "EGP"
    assert result["success"] is True
    assert result["pending"] is False
    inquiry = [c for c in captured if "/acceptance/transactions/" in c["url"]]
    assert len(inquiry) == 1
    assert (
        inquiry[0]["headers"]["authorization"] == "Bearer auth-token-123"
    )
    missing = _gateway([], inquiry_status=404)
    assert await missing.verify_transaction("999") is None
    down = _gateway([], inquiry_status=500)
    with pytest.raises(GatewayError):
        await down.verify_transaction("999")


async def test_refund_adapter_request_shape():
    """POST /acceptance/void_refund/refund with the auth token in
    the body; amount_cents omitted = FULL refund, present = PARTIAL
    refund. Docs-level only — NEVER verified against live Paymob."""
    captured: list = []
    gateway = _gateway(captured)
    full = await gateway.refund_transaction("1234567890")
    assert full["is_refunded"] is True
    assert full["refunded_amount_cents"] == 15000
    refund_calls = [
        c for c in captured if c["url"].endswith("/void_refund/refund")
    ]
    assert len(refund_calls) == 1
    assert refund_calls[0]["json"]["transaction_id"] == "1234567890"
    assert "amount_cents" not in refund_calls[0]["json"]
    assert refund_calls[0]["json"]["auth_token"] == "auth-token-123"
    partial = await gateway.refund_transaction("1234567890", 5000)
    assert partial["refunded_amount_cents"] == 5000
    refund_calls = [
        c for c in captured if c["url"].endswith("/void_refund/refund")
    ]
    assert len(refund_calls) == 2
    assert refund_calls[1]["json"]["amount_cents"] == 5000
    refused = _gateway([], refund_status=401)
    with pytest.raises(GatewayError):
        await refused.refund_transaction("1234567890")


async def test_log_only_gateway_never_verifies_or_refunds():
    """Without Paymob configured, verification and refunds fail
    closed — the log-only gateway can never confirm a payment."""
    gateway = LogOnlyGateway()
    assert gateway.verify_webhook_signature({}, "anything") is False
    with pytest.raises(GatewayError):
        await gateway.verify_transaction("123")
    with pytest.raises(GatewayError):
        await gateway.refund_transaction("123")


def test_paymob_hmac_known_vector_still_valid():
    """The 20-field HMAC (query-param scheme does not change the
    signed fields) still matches the independent computation."""
    obj = _webhook_obj()
    assert paymob_webhook_hmac(obj, HMAC_SECRET) == _sign(obj)
