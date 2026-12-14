"""WhatsApp automation paid add-on (owner decision Dec 14, 2026).

Manual wa.me is included FREE for every org and never gated.
AUTOMATIC sending (Cloud API from the org's own connected number)
is an optional paid add-on per org, activated ONLY after a
platform admin (SUPER_ADMIN) confirms a Vodafone Cash / InstaPay
payment claim on a whatsapp_addon invoice:

- price comes from env (WHATSAPP_ADDON_PRICE_PIASTERS); unset =
  honest 422, never an invented price;
- purchase creates/reuses ONE open add-on invoice (double tap =
  same bill); the claim flow is the existing invoice-claim rail;
- submitting a claim activates NOTHING; the org owner cannot
  confirm their own claim; card checkout / manual-pay / Paymob
  settlement cannot settle an add-on invoice;
- confirmation stacks the period and does NOT renew the main
  subscription; paying the main subscription does NOT activate
  the add-on;
- the send gate is provider_for_organization +
  organization_can_send (notifications + OTP choke points);
  expired entitlement blocks again; manual fallback stays.
"""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app import addons, billing
from app import whatsapp_config as wa
from app.config import settings
from app.errors import ApiError
from app.messaging import (
    ProviderMisconfigured,
    WhatsAppCloudProvider,
    manual_fallback_payload,
)
from app.models import (
    OrganizationAddonEntitlement,
    OrganizationWhatsAppConfig,
)
from app.subscriptions import get_or_create_subscription
from tests.helpers import (
    _reset_rate_limiter,  # noqa: F401
    auth_headers,
    client,  # noqa: F401
    login,
    make_user,
    org_with_roles,
    unique_email,
)

PRICE = 39900
PLATFORM_NUMBER = "01012345678"


def _ref(prefix="VC"):
    return f"{prefix}{uuid.uuid4().hex[:12].upper()}"


def _configure(monkeypatch, price=PRICE):
    monkeypatch.setattr(
        settings, "whatsapp_addon_price_piasters", price
    )
    monkeypatch.setattr(settings, "whatsapp_addon_period_days", 30)
    monkeypatch.setattr(
        settings, "platform_vodafone_cash_number", PLATFORM_NUMBER
    )
    monkeypatch.setattr(
        settings, "platform_instapay_handle", "bebrand@instapay"
    )
    monkeypatch.setattr(settings, "platform_instapay_link", None)
    monkeypatch.setattr(settings, "app_environment", "production")
    monkeypatch.setattr(settings, "messaging_allow_log_only", False)


async def _sa(client, session):
    user = await make_user(
        session, email=unique_email("sa"), is_super_admin=True
    )
    return user, await login(client, user.email)


async def _seed_connected(session, org):
    session.add(
        OrganizationWhatsAppConfig(
            organization_id=org.id,
            phone_number_id="123456789012345",
            waba_id="987654321098765",
            display_number="+201155795190",
            access_token_encrypted=wa.encrypt_token("tok-addon-test"),
            status="connected",
            connection_method="manual",
            templates_status={},
        )
    )
    await session.commit()


async def _purchase(client, ctx):
    org = ctx["org"]
    r = await client.post(
        f"/api/v1/organizations/{org.id}/whatsapp/addon/purchase",
        headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    return r.json()


async def _claim(client, ctx, invoice_id, method="vodafone_cash",
                 reference=None):
    org = ctx["org"]
    r = await client.post(
        f"/api/v1/organizations/{org.id}/subscription/invoices"
        f"/{invoice_id}/payment-claim",
        data={
            "method": method,
            "transaction_reference": reference or _ref(),
        },
        headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    return r.json()


async def _confirm(client, ctx, sa_tokens, invoice_id):
    org = ctx["org"]
    return await client.post(
        f"/api/v1/platform/organizations/{org.id}/subscription"
        f"/invoices/{invoice_id}/payment-claim/confirm",
        headers=auth_headers(sa_tokens),
    )


async def _addon_view(client, ctx):
    org = ctx["org"]
    r = await client.get(
        f"/api/v1/organizations/{org.id}/whatsapp/addon",
        headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 200, r.text
    return r.json()


# --- view / price honesty / role gate ---------------------------------------


async def test_addon_view_manual_free_inactive_and_price_honesty(
    client, session, monkeypatch
):
    _configure(monkeypatch, price=0)
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    view = await _addon_view(client, ctx)
    assert view["manual_included"] is True
    auto = view["automation"]
    assert auto["active"] is False
    assert auto["status"] == "inactive"
    assert auto["price_configured"] is False
    assert auto["price_piasters"] is None
    # Unpriced: purchase is an honest 422, no invoice invented.
    r = await client.post(
        f"/api/v1/organizations/{org.id}/whatsapp/addon/purchase",
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 422, r.text
    assert (
        r.json()["error"]["code"]
        == "whatsapp_addon_price_not_configured"
    )
    # Teacher/student/cross-org cannot view or buy.
    for headers in (
        auth_headers(tokens["TEACHER"]),
        auth_headers(tokens["STUDENT"]),
        auth_headers(ctx["tokens_b"]),
    ):
        r = await client.get(
            f"/api/v1/organizations/{org.id}/whatsapp/addon",
            headers=headers,
        )
        assert r.status_code == 403, r.text
        r = await client.post(
            f"/api/v1/organizations/{org.id}/whatsapp/addon/purchase",
            headers=headers,
        )
        assert r.status_code == 403, r.text
    # The WhatsApp settings view carries the same honest state.
    r = await client.get(
        f"/api/v1/organizations/{org.id}/whatsapp",
        headers=auth_headers(tokens["ADMIN"]),
    )
    assert r.status_code == 200, r.text
    assert r.json()["manual_included"] is True
    assert r.json()["automation_addon"]["status"] == "inactive"


# --- purchase -> claim -> admin confirm -> active ---------------------------


async def test_purchase_claim_confirm_activates_only_after_admin(
    client, session, monkeypatch
):
    _configure(monkeypatch)
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    owner = auth_headers(tokens["ORGANIZATION_OWNER"])
    sa, sa_tokens = await _sa(client, session)
    await _seed_connected(session, org)

    # Connected number alone does NOT send: automation is paid.
    with pytest.raises(ProviderMisconfigured, match="add-on"):
        await wa.provider_for_organization(session, org.id)
    assert await wa.organization_can_send(session, org.id) is False
    # Manual wa.me fallback is free and unaffected.
    payload = manual_fallback_payload(
        to="+201012345678",
        template="be_absence_alert",
        params={
            "student_name": "Ali",
            "group_name": "Prep 1",
            "session_date": "2026-12-14",
        },
        opted_in=True,
    )
    assert payload["whatsapp_url"].startswith("https://wa.me/")

    # Purchase: one open add-on invoice at the configured price;
    # buying again reuses the same bill.
    bought = await _purchase(client, ctx)
    invoice = bought["invoice"]
    assert bought["created"] is True
    assert invoice["kind"] == "whatsapp_addon"
    assert invoice["amount_piasters"] == PRICE
    assert invoice["addon_period_days"] == 30
    assert invoice["status"] == "open"
    again = await _purchase(client, ctx)
    assert again["created"] is False
    assert again["invoice"]["id"] == invoice["id"]

    # Claim submitted: pending, NOT active, still cannot send.
    claimed = await _claim(client, ctx, invoice["id"])
    assert claimed["claim_status"] == "pending_confirmation"
    view = await _addon_view(client, ctx)
    assert view["automation"]["status"] == "pending_confirmation"
    assert view["automation"]["active"] is False
    with pytest.raises(ProviderMisconfigured, match="add-on"):
        await wa.provider_for_organization(session, org.id)

    # The org owner cannot confirm their own payment.
    r = await client.post(
        f"/api/v1/platform/organizations/{org.id}/subscription"
        f"/invoices/{invoice['id']}/payment-claim/confirm",
        headers=owner,
    )
    assert r.status_code == 403, r.text

    # Platform admin confirms the Vodafone Cash payment: active.
    sub_before = await get_or_create_subscription(session, org.id)
    await session.refresh(sub_before)
    status_before = sub_before.status
    period_end_before = sub_before.current_period_end
    r = await _confirm(client, ctx, sa_tokens, invoice["id"])
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["status"] == "paid"
    assert body["provider"] == "vodafone_cash"
    assert body["kind"] == "whatsapp_addon"
    assert body["receipt_number"] == body["invoice_number"]

    view = await _addon_view(client, ctx)
    auto = view["automation"]
    assert auto["active"] is True
    assert auto["status"] == "active"
    end = datetime.fromisoformat(auto["current_period_end"])
    assert end > datetime.now(UTC) + timedelta(days=29)
    # Main subscription untouched by add-on money.
    sub = await get_or_create_subscription(session, org.id)
    await session.refresh(sub)
    assert sub.status == status_before
    assert sub.current_period_end == period_end_before
    # Now the real provider resolves and OTP may mint.
    provider = await wa.provider_for_organization(session, org.id)
    assert isinstance(provider, WhatsAppCloudProvider)
    assert await wa.organization_can_send(session, org.id) is True
    # Confirming again cannot double-grant (no pending claim).
    r = await _confirm(client, ctx, sa_tokens, invoice["id"])
    assert r.status_code == 409, r.text
    view = await _addon_view(client, ctx)
    assert view["automation"]["current_period_end"] == (
        auto["current_period_end"]
    )


async def test_reject_keeps_inactive_resubmit_instapay_activates(
    client, session, monkeypatch
):
    _configure(monkeypatch)
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    sa, sa_tokens = await _sa(client, session)
    invoice = (await _purchase(client, ctx))["invoice"]
    reference = _ref("IP")
    await _claim(
        client, ctx, invoice["id"], method="instapay",
        reference=reference,
    )
    r = await client.post(
        f"/api/v1/platform/organizations/{org.id}/subscription"
        f"/invoices/{invoice['id']}/payment-claim/reject",
        json={"reason": "الرقم المرجعي مش موجود"},
        headers=auth_headers(sa_tokens),
    )
    assert r.status_code == 200, r.text
    view = await _addon_view(client, ctx)
    assert view["automation"]["active"] is False
    assert view["automation"]["claim_status"] == "rejected"
    assert view["automation"]["claim_rejection_reason"]
    # Reference freed: same reference resubmits, admin confirms.
    await _claim(
        client, ctx, invoice["id"], method="instapay",
        reference=reference,
    )
    r = await _confirm(client, ctx, sa_tokens, invoice["id"])
    assert r.status_code == 200, r.text
    assert r.json()["provider"] == "instapay"
    view = await _addon_view(client, ctx)
    assert view["automation"]["active"] is True


# --- no other rail may settle / activate ------------------------------------


async def test_no_other_rail_settles_addon_or_activates_it(
    client, session, monkeypatch
):
    _configure(monkeypatch)
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    sa, sa_tokens = await _sa(client, session)
    invoice = (await _purchase(client, ctx))["invoice"]
    invoice_id = uuid.UUID(invoice["id"])

    # Card checkout refuses an add-on invoice outright.
    monkeypatch.setattr(settings, "card_payments_enabled", True)
    r = await client.post(
        f"/api/v1/organizations/{org.id}/subscription/invoices"
        f"/{invoice['id']}/checkout-online",
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 409, r.text
    assert r.json()["error"]["code"] == "whatsapp_addon_claim_only"
    # Super-admin manual-pay (offline cash) refuses too: only a
    # confirmed Vodafone/InstaPay claim activates.
    r = await client.post(
        f"/api/v1/platform/organizations/{org.id}/subscription"
        f"/invoices/{invoice['id']}/pay-manual",
        json={},
        headers=auth_headers(sa_tokens),
    )
    assert r.status_code == 409, r.text
    # Direct settlement with any other provider raises.
    row = await billing.get_invoice(
        session, organization_id=org.id, invoice_id=invoice_id
    )
    sa_id = sa.id
    for provider in ("paymob", "manual", "stripe"):
        with pytest.raises(ApiError) as exc:
            await billing.settle_invoice_paid(
                session, invoice=row, provider=provider,
                actor_user_id=sa_id,
            )
        assert exc.value.status_code == 409, provider
        await session.rollback()
        await session.refresh(row)
    await session.refresh(org)
    view = await _addon_view(client, ctx)
    assert view["automation"]["active"] is False

    # Paying the MAIN subscription does not activate the add-on.
    await session.refresh(sa)
    main_invoice, _ = await billing.create_invoice(
        session, organization_id=org.id, amount_piasters=29900,
        created_by=sa,
    )
    assert main_invoice.kind == "subscription"
    await _claim(client, ctx, str(main_invoice.id))
    r = await _confirm(client, ctx, sa_tokens, str(main_invoice.id))
    assert r.status_code == 200, r.text
    sub = await get_or_create_subscription(session, org.id)
    await session.refresh(sub)
    assert sub.status == "active"  # main renewed...
    view = await _addon_view(client, ctx)
    assert view["automation"]["active"] is False  # ...add-on not


# --- stacking + expiry --------------------------------------------------------


async def test_renewal_stacks_and_expiry_blocks_again(
    client, session, monkeypatch
):
    _configure(monkeypatch)
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    sa, sa_tokens = await _sa(client, session)
    await _seed_connected(session, org)

    first = (await _purchase(client, ctx))["invoice"]
    await _claim(client, ctx, first["id"])
    assert (await _confirm(
        client, ctx, sa_tokens, first["id"]
    )).status_code == 200
    end1 = datetime.fromisoformat(
        (await _addon_view(client, ctx))["automation"]
        ["current_period_end"]
    )

    # Renew while active: new invoice, period stacks on the end.
    second = (await _purchase(client, ctx))["invoice"]
    assert second["id"] != first["id"]
    await _claim(client, ctx, second["id"])
    assert (await _confirm(
        client, ctx, sa_tokens, second["id"]
    )).status_code == 200
    end2 = datetime.fromisoformat(
        (await _addon_view(client, ctx))["automation"]
        ["current_period_end"]
    )
    assert end2 - end1 == timedelta(days=30)
    rows = (
        await session.execute(
            select(OrganizationAddonEntitlement).where(
                OrganizationAddonEntitlement.organization_id == org.id
            )
        )
    ).scalars().all()
    assert len(rows) == 1  # one entitlement row, extended
    assert str(rows[0].last_invoice_id) == second["id"]

    # Expiry: derived inactive, sends blocked, manual still free.
    rows[0].current_period_start = datetime.now(UTC) - timedelta(
        days=31
    )
    rows[0].current_period_end = datetime.now(UTC) - timedelta(
        days=1
    )
    await session.commit()
    view = await _addon_view(client, ctx)
    assert view["automation"]["status"] == "expired"
    assert view["automation"]["active"] is False
    assert view["manual_included"] is True
    with pytest.raises(ProviderMisconfigured, match="add-on"):
        await wa.provider_for_organization(session, org.id)
    assert await addons.whatsapp_automation_active(
        session, org.id
    ) is False
