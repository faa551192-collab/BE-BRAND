"""Phase 17 Step 1b — per-organization configurable pricing (backend).

Owner decision Dec 9, 22:03 (docs/PHASE17_STEP1B_PER_ORG_PRICING.md,
DECISION_LOG D-016): pricing is PER-TEACHER (per-organization),
not a fixed global price. Each org owner sets their own per-grade
student prices; 130 EGP (Prep 1 & 2) and 150 EGP (Prep 3) are BE
BRAND's own org prices and live on the platform grade plans as the
DEFAULT/SEED, not as hardcoded global prices.

What these tests pin:
- A fee created without an amount derives it from the student's
  grade price in THEIR org: the org's override when set, else the
  platform default (13000/15000 piasters).
- Org A with one price and org B with a different price stay
  independent at every step: fee creation, checkout amount, and
  webhook verification (a webhook claiming the other org's price
  is held as amount_mismatch, never recorded).
- An explicit amount still wins over any derivation.
- RBAC on the pricing endpoints: OWNER/ADMIN only; teachers,
  assistants, students, parents and cross-org owners get 403.
- The webhook code itself is untouched (Step 4) — these tests only
  prove the amount chain feeds it each org's own price.

Webhook helpers (signed payloads, the fake Paymob transport) are
imported from the Step 4 test module so the HMAC construction is
identical to the tests that pin the scheme.
"""

import uuid

import pytest
from sqlalchemy import select, update

from app.core import create_online_checkout, handle_paymob_webhook
from app.errors import ApiError
from app.models import AuditLog, Payment, PaymentIntent, SubscriptionPlan
from app.subscriptions import org_grade_price_piasters
from tests.helpers import (
    auth_headers,
    client,  # noqa: F401
    make_student_via_api,
    org_with_roles,
    _reset_rate_limiter,  # noqa: F401
)
from tests.test_payments_phase17_step4 import (
    FakeGateway,
    _gateway,
    _payments_for_fee,
    _reload_intent,
    _signed_payload,
    _unique_order_id,
    _webhook_obj,
)

PREP1_DEFAULT = 13000
PREP3_DEFAULT = 15000


async def _make_fee(client, tokens, org_id, student_id, amount="omit"):
    """Create a fee via the API. amount='omit' leaves the key out
    of the JSON so the backend derives it (Step 1b)."""
    payload = {
        "student_id": student_id,
        "currency": "EGP",
        "description": "December fee",
    }
    if amount != "omit":
        payload["amount"] = amount
    response = await client.post(
        f"/api/v1/fees?organization_id={org_id}",
        json=payload,
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _get_pricing(client, tokens, org_id, role="ORGANIZATION_OWNER"):
    return await client.get(
        f"/api/v1/organizations/{org_id}/pricing",
        headers=auth_headers(tokens[role]),
    )


async def _set_pricing(client, tokens, org_id, body, role="ORGANIZATION_OWNER"):
    response = await client.patch(
        f"/api/v1/organizations/{org_id}/pricing",
        json=body,
        headers=auth_headers(tokens[role]),
    )
    assert response.status_code == 200, response.text
    return response.json()


async def _checkout(session, ctx, org, fee, monkeypatch):
    """A checkout intent for a fee, via the service with a fake
    gateway (same pattern as the Step 4 tests)."""
    fake = FakeGateway()
    monkeypatch.setattr("app.core.get_payment_gateway", lambda: fake)
    owner = ctx["users"]["ORGANIZATION_OWNER"]
    out = await create_online_checkout(
        session,
        user=owner,
        organization_id=org.id,
        fee_id=uuid.UUID(fee["id"]),
        gateway=fake,
    )
    intent = (
        await session.execute(
            select(PaymentIntent).where(
                PaymentIntent.id == out["payment_intent_id"]
            )
        )
    ).scalars().first()
    return intent, out


async def _audit_amount_source(session, fee_id):
    row = (
        await session.execute(
            select(AuditLog).where(
                AuditLog.action == "fees.created",
                AuditLog.target_id == uuid.UUID(fee_id),
            )
        )
    ).scalars().first()
    assert row is not None
    return row.details.get("amount_source")


# --- fee derivation: default vs override ------------------------------------

@pytest.mark.asyncio
async def test_fee_without_amount_uses_platform_default(client, session):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    # No override set on this org: every grade falls back to the
    # platform default grade-plan price (130/150 EGP).
    pricing = await _get_pricing(client, tokens, org.id)
    assert pricing.status_code == 200, pricing.text
    body = pricing.json()
    assert body["prices"]["prep1"]["override_piasters"] is None
    assert body["prices"]["prep1"]["effective_piasters"] == PREP1_DEFAULT
    assert body["prices"]["prep1"]["source"] == "platform_default"
    assert body["prices"]["prep3"]["effective_piasters"] == PREP3_DEFAULT
    for grade, expected in (
        ("prep1", PREP1_DEFAULT),
        ("prep2", PREP1_DEFAULT),
        ("prep3", PREP3_DEFAULT),
    ):
        student = await make_student_via_api(
            client, tokens, org.id, grade_level=grade
        )
        fee = await _make_fee(client, tokens, org.id, student["id"])
        assert fee["amount"] == expected
        assert await _audit_amount_source(session, fee["id"]) == (
            "platform_default"
        )


@pytest.mark.asyncio
async def test_org_override_used_then_cleared_back_to_default(client, session):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    # The owner sets their own Prep 1 price: 100 EGP, not 130.
    pricing = await _set_pricing(
        client, tokens, org.id, {"price_prep1_piasters": 10000}
    )
    assert pricing["prices"]["prep1"]["override_piasters"] == 10000
    assert pricing["prices"]["prep1"]["effective_piasters"] == 10000
    assert pricing["prices"]["prep1"]["source"] == "org_override"
    # Prep 3 was not touched: still the platform default.
    assert pricing["prices"]["prep3"]["override_piasters"] is None
    assert pricing["prices"]["prep3"]["effective_piasters"] == PREP3_DEFAULT
    student1 = await make_student_via_api(
        client, tokens, org.id, grade_level="prep1"
    )
    fee = await _make_fee(client, tokens, org.id, student1["id"])
    assert fee["amount"] == 10000
    assert await _audit_amount_source(session, fee["id"]) == "org_override"
    student3 = await make_student_via_api(
        client, tokens, org.id, grade_level="prep3"
    )
    fee3 = await _make_fee(client, tokens, org.id, student3["id"])
    assert fee3["amount"] == PREP3_DEFAULT
    # Clearing the override (explicit null) restores the default.
    pricing = await _set_pricing(
        client, tokens, org.id, {"price_prep1_piasters": None}
    )
    assert pricing["prices"]["prep1"]["override_piasters"] is None
    assert pricing["prices"]["prep1"]["effective_piasters"] == PREP1_DEFAULT
    assert pricing["prices"]["prep1"]["source"] == "platform_default"
    fee_again = await _make_fee(client, tokens, org.id, student1["id"])
    assert fee_again["amount"] == PREP1_DEFAULT


@pytest.mark.asyncio
async def test_explicit_amount_still_wins_over_override(client, session):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    await _set_pricing(
        client, tokens, org.id, {"price_prep1_piasters": 10000}
    )
    student = await make_student_via_api(
        client, tokens, org.id, grade_level="prep1"
    )
    # Staff set a custom amount for this one student: 200 EGP.
    fee = await _make_fee(client, tokens, org.id, student["id"], amount=20000)
    assert fee["amount"] == 20000
    assert await _audit_amount_source(session, fee["id"]) == "explicit"


@pytest.mark.asyncio
async def test_pricing_validation(client, session):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    for bad in (0, -500):
        response = await client.patch(
            f"/api/v1/organizations/{org.id}/pricing",
            json={"price_prep1_piasters": bad},
            headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
        )
        assert response.status_code == 422, response.text
    response = await client.patch(
        f"/api/v1/organizations/{org.id}/pricing",
        json={"price_prep1_piasters": "ten thousand"},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 422, response.text
    # An empty PATCH changes nothing and still succeeds.
    pricing = await _set_pricing(client, tokens, org.id, {})
    assert pricing["prices"]["prep1"]["override_piasters"] is None


@pytest.mark.asyncio
async def test_price_resolution_service_tiers(client, session):
    """The three resolution tiers, at the service level: override,
    then the active grade plan, then the constant when no active
    grade plan prices the grade."""
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    org_id = org.id  # capture before expire_all() below expires it
    price, source = await org_grade_price_piasters(session, org_id, "prep1")
    assert (price, source) == (PREP1_DEFAULT, "platform_default")
    await _set_pricing(
        client, ctx["tokens"], org_id, {"price_prep3_piasters": 17000}
    )
    # The PATCH ran in the API's own session, so this test session's
    # cached org row is stale — expire it before re-resolving, or
    # the identity map hands back the pre-PATCH override (None).
    session.expire_all()
    price, source = await org_grade_price_piasters(session, org_id, "prep3")
    assert (price, source) == (17000, "org_override")
    with pytest.raises(ApiError) as exc:
        await org_grade_price_piasters(session, org_id, "sec1")
    assert exc.value.status_code == 422
    # Deactivate the Prep 1 grade plan: the constant is the last
    # resort and returns the same default price. Restored afterwards:
    # the seed is shared by the whole suite run, and later files
    # (test_pricing_phase17) expect the Prep 1 plan to be active.
    try:
        await session.execute(
            update(SubscriptionPlan)
            .where(SubscriptionPlan.slug == "prep1")
            .values(is_active=False)
        )
        await session.commit()
        price, source = await org_grade_price_piasters(session, org_id, "prep1")
        assert (price, source) == (PREP1_DEFAULT, "platform_default")
    finally:
        await session.execute(
            update(SubscriptionPlan)
            .where(SubscriptionPlan.slug == "prep1")
            .values(is_active=True)
        )
        await session.commit()


# --- cross-org independence ---------------------------------------------------

@pytest.mark.asyncio
async def test_cross_org_prices_independent_at_fee_and_checkout(
    client, session, monkeypatch
):
    """Org A charges 100 EGP for Prep 1, org B charges 200 EGP.
    Fee creation AND the checkout amount each enforce the fee's
    own org's price — never the other org's."""
    ctx = await org_with_roles(session, client)
    org_a, org_b = ctx["org"], ctx["org_b"]
    tokens_a = ctx["tokens"]
    # tokens_b is a flat token dict; the helpers expect role-keyed tokens.
    tokens_b = {"ORGANIZATION_OWNER": ctx["tokens_b"]}
    await _set_pricing(
        client, tokens_a, org_a.id, {"price_prep1_piasters": 10000}
    )
    await _set_pricing(
        client, tokens_b, org_b.id, {"price_prep1_piasters": 20000}
    )
    student_a = await make_student_via_api(
        client, tokens_a, org_a.id, grade_level="prep1"
    )
    student_b = await make_student_via_api(
        client, tokens_b, org_b.id, grade_level="prep1"
    )
    fee_a = await _make_fee(client, tokens_a, org_a.id, student_a["id"])
    fee_b = await _make_fee(client, tokens_b, org_b.id, student_b["id"])
    assert fee_a["amount"] == 10000
    assert fee_b["amount"] == 20000
    intent_a, out_a = await _checkout(session, ctx, org_a, fee_a, monkeypatch)
    assert intent_a.amount == 10000
    assert out_a["amount"] == 10000
    # The B checkout needs B's owner user, not A's.
    fake = FakeGateway()
    monkeypatch.setattr("app.core.get_payment_gateway", lambda: fake)
    out_b = await create_online_checkout(
        session,
        user=ctx["owner_b"],
        organization_id=org_b.id,
        fee_id=uuid.UUID(fee_b["id"]),
        gateway=fake,
    )
    assert out_b["amount"] == 20000
    intent_b = (
        await session.execute(
            select(PaymentIntent).where(
                PaymentIntent.id == out_b["payment_intent_id"]
            )
        )
    ).scalars().first()
    assert intent_b.amount == 20000


# --- webhook enforces each org's own price -----------------------------------

@pytest.mark.asyncio
async def test_webhook_enforces_each_orgs_own_price(
    client, session, monkeypatch
):
    """The full amount chain, per org: a verified webhook for org
    A's fee records exactly A's price; a webhook claiming org B's
    price for A's fee (and vice versa) is held as amount_mismatch
    with NO payment recorded. The webhook code is untouched — only
    the amount it is fed changed (Step 4's expected amount is
    intent.amount, captured at checkout from the fee row)."""
    ctx = await org_with_roles(session, client)
    org_a, org_b = ctx["org"], ctx["org_b"]
    tokens_a = ctx["tokens"]
    # tokens_b is a flat token dict; the helpers expect role-keyed tokens.
    tokens_b = {"ORGANIZATION_OWNER": ctx["tokens_b"]}
    await _set_pricing(
        client, tokens_a, org_a.id, {"price_prep1_piasters": 10000}
    )
    await _set_pricing(
        client, tokens_b, org_b.id, {"price_prep1_piasters": 20000}
    )
    # Plain ids only from here on: _reload_intent (Step 4 helper)
    # calls session.expire_all(), after which any attribute access
    # on a cached ORM object raises MissingGreenlet. The owner user
    # is re-fetched fresh inside _fee_and_intent for the same reason.
    from app.models import User

    org_a_id, org_b_id = org_a.id, org_b.id
    owner_a_id = ctx["users"]["ORGANIZATION_OWNER"].id
    owner_b_id = ctx["owner_b"].id

    async def _fee_and_intent(org_id, tokens, owner_user_id):
        student = await make_student_via_api(
            client, tokens, org_id, grade_level="prep1"
        )
        fee = await _make_fee(client, tokens, org_id, student["id"])
        fake = FakeGateway()
        owner_user = await session.get(User, owner_user_id)
        out = await create_online_checkout(
            session,
            user=owner_user,
            organization_id=org_id,
            fee_id=uuid.UUID(fee["id"]),
            gateway=fake,
        )
        intent = (
            await session.execute(
                select(PaymentIntent).where(
                    PaymentIntent.id == out["payment_intent_id"]
                )
            )
        ).scalars().first()
        order_id = _unique_order_id()
        intent.gateway_order_id = order_id
        await session.commit()
        return fee, intent, order_id

    async def _post_webhook(intent, order_id, amount):
        gateway = _gateway(
            [],
            inquiry={"amount_cents": amount, "order": {"id": order_id}},
        )
        obj = _webhook_obj(order={"id": order_id}, amount_cents=amount)
        return await handle_paymob_webhook(
            session, _signed_payload(obj), gateway=gateway
        )

    # Org A, correct price: 100 EGP is recorded, exactly once.
    fee_a, intent_a, order_a = await _fee_and_intent(
        org_a_id, tokens_a, owner_a_id
    )
    assert intent_a.amount == 10000
    result = await _post_webhook(intent_a, order_a, 10000)
    assert result["status"] == "succeeded"
    payments_a = await _payments_for_fee(session, uuid.UUID(fee_a["id"]))
    assert [p.amount for p in payments_a] == [10000]
    assert (await _reload_intent(session, intent_a.id)).status == "succeeded"

    # Org B, correct price: 200 EGP is recorded, exactly once.
    fee_b, intent_b, order_b = await _fee_and_intent(
        org_b_id, tokens_b, owner_b_id
    )
    assert intent_b.amount == 20000
    result = await _post_webhook(intent_b, order_b, 20000)
    assert result["status"] == "succeeded"
    payments_b = await _payments_for_fee(session, uuid.UUID(fee_b["id"]))
    assert [p.amount for p in payments_b] == [20000]

    # Org A's fee, but the webhook claims org B's price (200 EGP):
    # held for review, no money recorded.
    fee_a2, intent_a2, order_a2 = await _fee_and_intent(
        org_a_id, tokens_a, owner_a_id
    )
    result = await _post_webhook(intent_a2, order_a2, 20000)
    assert result["status"] == "amount_mismatch"
    assert await _payments_for_fee(session, uuid.UUID(fee_a2["id"])) == []
    assert (await _reload_intent(session, intent_a2.id)).status == (
        "needs_review"
    )

    # Org B's fee, but the webhook claims org A's price (100 EGP):
    # held for review, no money recorded.
    fee_b2, intent_b2, order_b2 = await _fee_and_intent(
        org_b_id, tokens_b, owner_b_id
    )
    result = await _post_webhook(intent_b2, order_b2, 10000)
    assert result["status"] == "amount_mismatch"
    assert await _payments_for_fee(session, uuid.UUID(fee_b2["id"])) == []
    assert (await _reload_intent(session, intent_b2.id)).status == (
        "needs_review"
    )


# --- RBAC ---------------------------------------------------------------------

@pytest.mark.asyncio
async def test_pricing_rbac(client, session):
    """OWNER/ADMIN can read and update their own org's prices.
    TEACHER, ASSISTANT, STUDENT and PARENT cannot (403), and an
    owner of another org cannot touch this org's prices (403)."""
    ctx = await org_with_roles(session, client)
    org, org_b = ctx["org"], ctx["org_b"]
    tokens, tokens_b = ctx["tokens"], ctx["tokens_b"]
    # Owner + admin: read and write work.
    assert (await _get_pricing(client, tokens, org.id)).status_code == 200
    assert (
        await _get_pricing(client, tokens, org.id, role="ADMIN")
    ).status_code == 200
    response = await client.patch(
        f"/api/v1/organizations/{org.id}/pricing",
        json={"price_prep2_piasters": 12000},
        headers=auth_headers(tokens["ADMIN"]),
    )
    assert response.status_code == 200, response.text
    assert response.json()["prices"]["prep2"]["override_piasters"] == 12000
    # Every other role in the org: 403 on read and on write.
    for role in ("TEACHER", "ASSISTANT", "STUDENT", "PARENT"):
        assert (await _get_pricing(client, tokens, org.id, role=role)).status_code == 403
        response = await client.patch(
            f"/api/v1/organizations/{org.id}/pricing",
            json={"price_prep1_piasters": 10000},
            headers=auth_headers(tokens[role]),
        )
        assert response.status_code == 403, response.text
    # Cross-org: org B's owner gets 403 on org A's prices, both ways.
    response = await client.get(
        f"/api/v1/organizations/{org.id}/pricing",
        headers=auth_headers(tokens_b),
    )
    assert response.status_code == 403, response.text
    response = await client.patch(
        f"/api/v1/organizations/{org.id}/pricing",
        json={"price_prep1_piasters": 10000},
        headers=auth_headers(tokens_b),
    )
    assert response.status_code == 403, response.text
    # And org A's prices are untouched by the attempts.
    pricing = await _get_pricing(client, tokens, org.id)
    assert pricing.json()["prices"]["prep1"]["override_piasters"] is None
    assert pricing.json()["prices"]["prep2"]["override_piasters"] == 12000
