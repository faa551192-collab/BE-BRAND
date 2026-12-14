"""Owner-approved balanced pricing (Dec 14, 2026): Silver 399 /
Gold 699 / Platinum 1299 EGP per month, term = 4x, school year =
8x, extra students billed (Silver 1 EGP, Gold 0.75 EGP) instead of
a hard stop, entitlements enforced in the backend, WhatsApp safe
consent, and platform collection defaults.

These tests pin the approved numbers so a later edit cannot drift
them silently.
"""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app import billing
from app.config import settings
from app.errors import ApiError
from app.jobs import deliver_notification
from app.models import (
    Notification,
    NotificationDelivery,
    OrganizationAddonEntitlement,
    Student,
    SubscriptionPlan,
)
from app.subscriptions import (
    check_limit,
    check_storage_limit,
    get_or_create_subscription,
    plan_usage,
    require_entitlement,
)
from app.vodafone_cash import platform_payment_config_status
from tests.helpers import (
    _reset_rate_limiter,  # noqa: F401
    auth_headers,
    client,  # noqa: F401
    login,
    make_member,
    make_org,
    make_user,
    org_with_roles,
    unique_email,
)


async def _plan(session, slug):
    return (
        await session.execute(
            select(SubscriptionPlan).where(
                SubscriptionPlan.slug == slug
            )
        )
    ).scalar_one()


async def _activate_on(session, org, slug):
    """Put org on `slug` as an ACTIVE paid subscription."""
    from app.rls import set_platform_context

    await set_platform_context(session)
    plan = await _plan(session, slug)
    sub = await get_or_create_subscription(session, org.id)
    now = datetime.now(UTC)
    sub.plan_id = plan.id
    sub.status = "active"
    sub.trial_ends_at = None
    sub.current_period_start = now
    sub.current_period_end = now + timedelta(days=30)
    org.subscription_status = "active"
    await session.commit()
    return plan, sub


async def _add_students(session, org, count):
    from tests.helpers import make_branch

    branch = await make_branch(session, org=org)
    for i in range(count):
        session.add(
            Student(
                organization_id=org.id,
                branch_id=branch.id,
                full_name=f"Student {uuid.uuid4().hex[:8]} {i}",
                grade_level="prep1",
                parent_phone="01022222222",
                parent_whatsapp_opted_in=True,
            )
        )
    await session.commit()


# --- seeded catalogue --------------------------------------------------------


async def test_approved_plans_seeded_exactly(session):
    silver = await _plan(session, "silver")
    assert silver.price_monthly_piasters == 39900
    assert silver.max_students == 250
    assert silver.max_assistants == 2
    assert silver.identity_level == "basic"
    assert silver.reports_enabled is False
    assert silver.max_storage_mb == 5 * 1024
    assert silver.included_whatsapp_messages == 0
    assert silver.extra_student_price_piasters == 100
    assert silver.is_active is True and silver.grade_level is None

    gold = await _plan(session, "gold")
    assert gold.price_monthly_piasters == 69900
    assert gold.max_students == 800
    assert gold.max_assistants == 5
    assert gold.identity_level == "full"
    assert gold.reports_enabled is True
    assert gold.max_storage_mb == 20 * 1024
    assert gold.included_whatsapp_messages == 500
    assert gold.extra_student_price_piasters == 75

    platinum = await _plan(session, "platinum")
    assert platinum.price_monthly_piasters == 129900
    assert platinum.max_students is None
    assert platinum.max_assistants is None
    assert platinum.identity_level == "full"
    assert platinum.reports_enabled is True
    assert platinum.custom_domain_enabled is True
    assert platinum.priority_support is True
    assert platinum.max_storage_mb == 100 * 1024
    assert platinum.included_whatsapp_messages == 2000
    assert platinum.extra_student_price_piasters is None


# --- billing cycles + extra students ----------------------------------------


async def test_invoice_cycles_and_extra_students(session, client):
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    silver = await _plan(session, "silver")
    # 253 students = 3 over the 250 included, at 1 EGP each.
    await _add_students(session, org, 253)

    monthly, _ = await billing.create_invoice(
        session, organization_id=org.id, plan_id=silver.id,
        billing_cycle="monthly",
    )
    assert monthly.amount_piasters == 39900 + 3 * 100
    assert monthly.billing_cycle == "monthly"
    assert monthly.period_days == 30
    assert monthly.extra_students == 3
    assert monthly.extra_amount_piasters == 300

    term, _ = await billing.create_invoice(
        session, organization_id=org.id, plan_id=silver.id,
        billing_cycle="term",
    )
    assert term.amount_piasters == 4 * (39900 + 300)
    assert term.period_days == 135

    year, _ = await billing.create_invoice(
        session, organization_id=org.id, plan_id=silver.id,
        billing_cycle="school_year",
    )
    assert year.amount_piasters == 8 * (39900 + 300)
    assert year.period_days == 365

    with pytest.raises(ApiError) as exc:
        await billing.create_invoice(
            session, organization_id=org.id, plan_id=silver.id,
            billing_cycle="weekly",
        )
    assert exc.value.status_code == 422


async def test_paid_invoice_switches_plan_and_stacks_cycle(session, client):
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    gold = await _plan(session, "gold")
    invoice, _ = await billing.create_invoice(
        session, organization_id=org.id, plan_id=gold.id,
        billing_cycle="term",
    )
    assert invoice.amount_piasters == 4 * 69900
    sa = await make_user(
        session, email=unique_email("sa"), is_super_admin=True
    )
    result = await billing.record_manual_payment(
        session, super_admin=sa, organization_id=org.id,
        invoice_id=invoice.id,
    )
    assert result["settlement"] == "succeeded"
    sub = await get_or_create_subscription(session, org.id)
    assert sub.plan_id == gold.id
    assert sub.status == "active"
    span = sub.current_period_end - sub.current_period_start
    assert span.days == 135


async def test_org_can_choose_plan_via_api(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    owner = auth_headers(tokens["ORGANIZATION_OWNER"])
    r = await client.get(
        f"/api/v1/organizations/{org.id}/subscription/plans",
        headers=owner,
    )
    assert r.status_code == 200, r.text
    plans = {p["slug"]: p for p in r.json()}
    assert set(plans) >= {"silver", "gold", "platinum"}
    assert plans["silver"]["cycles"]["term"]["amount_piasters"] == 4 * 39900
    assert plans["gold"]["cycles"]["school_year"]["amount_piasters"] == 8 * 69900
    assert plans["platinum"]["included_whatsapp_messages"] == 2000

    r = await client.post(
        f"/api/v1/organizations/{org.id}/subscription/invoices",
        json={
            "plan_id": plans["gold"]["id"],
            "billing_cycle": "monthly",
        },
        headers=owner,
    )
    assert r.status_code == 201, r.text
    assert r.json()["amount_piasters"] == 69900
    assert r.json()["billing_cycle"] == "monthly"


# --- entitlement enforcement -------------------------------------------------


async def test_assistant_cap_and_student_overage_not_blocked(
    session, client
):
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    await _activate_on(session, org, "silver")
    # org_with_roles already has 1 assistant; Silver allows 2.
    for _ in range(1):
        user = await make_user(session, email=unique_email("asst"))
        await make_member(session, org=org, user=user, role="ASSISTANT")
    with pytest.raises(ApiError) as exc:
        await check_limit(session, org.id, "assistants")
    assert exc.value.code == "plan_limit_reached"
    # Students over 250 are billed, never blocked (extra price set).
    await _add_students(session, org, 251)
    await check_limit(session, org.id, "students")  # no raise
    usage = await plan_usage(session, org.id)
    assert usage["assistants"] == {"used": 2, "limit": 2}
    assert usage["students"]["used"] == 251
    assert usage["students"]["limit"] == 250
    assert usage["storage_mb"]["limit"] == 5 * 1024
    assert usage["whatsapp_messages"]["limit"] == 0


async def test_storage_cap_fails_honestly(session, client):
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    await _activate_on(session, org, "silver")
    with pytest.raises(ApiError) as exc:
        await check_storage_limit(
            session, org.id, 5 * 1024 * 1024 * 1024 + 1
        )
    assert exc.value.code == "plan_limit_reached"


async def test_feature_entitlements(session, client):
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    await _activate_on(session, org, "silver")
    for feature in ("full_identity", "reports", "custom_domain"):
        with pytest.raises(ApiError) as exc:
            await require_entitlement(session, org.id, feature)
        assert exc.value.status_code == 403
        assert exc.value.code == "plan_entitlement_required"
    await _activate_on(session, org, "platinum")
    for feature in ("full_identity", "reports", "custom_domain"):
        await require_entitlement(session, org.id, feature)


async def test_trial_keeps_full_access(session, client):
    ctx = await org_with_roles(session, client)
    org = ctx["org"]  # trial on Starter
    await require_entitlement(session, org.id, "reports")
    await require_entitlement(session, org.id, "full_identity")


async def test_reports_and_identity_gated_for_silver(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    owner = auth_headers(tokens["ORGANIZATION_OWNER"])
    await _activate_on(session, org, "silver")
    r = await client.get(
        f"/api/v1/reports/at-risk?organization_id={org.id}",
        headers=owner,
    )
    assert r.status_code == 403, r.text
    # Basic identity (logo/colors) still works on Silver.
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/identity",
        json={"primary_color": "#112233"},
        headers=owner,
    )
    assert r.status_code == 200, r.text
    # Full identity (signature / public links) needs Gold+.
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/identity",
        json={"signature_name": "Mr X"},
        headers=owner,
    )
    assert r.status_code == 403, r.text
    # Custom domain is Platinum only.
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/identity",
        json={"custom_domain": "learn.example.com"},
        headers=owner,
    )
    assert r.status_code == 403, r.text
    await _activate_on(session, org, "platinum")
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/identity",
        json={"custom_domain": "learn.example.com"},
        headers=owner,
    )
    assert r.status_code == 200, r.text


# --- WhatsApp consent + send gate -------------------------------------------


async def test_student_cannot_self_disable_whatsapp(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    for role in ("STUDENT", "PARENT"):
        r = await client.put(
            "/api/v1/me/notification-preferences",
            json={
                "organization_id": str(org.id),
                "channel": "whatsapp",
                "opted_in": False,
            },
            headers=auth_headers(tokens[role]),
        )
        assert r.status_code == 403, (role, r.text)
        assert "whatsapp_consent_staff_managed" in r.text
    # Parent may still opt IN from their account.
    r = await client.put(
        "/api/v1/me/notification-preferences",
        json={
            "organization_id": str(org.id),
            "channel": "whatsapp",
            "opted_in": True,
        },
        headers=auth_headers(tokens["PARENT"]),
    )
    assert r.status_code == 200, r.text


class _FakeProvider:
    def __init__(self):
        self.sent = []

    async def send(self, *, to, template, params):
        self.sent.append((to, template))
        return {"provider_message_id": "fake-1"}


async def _notification_for(session, org, student):
    parent = await make_user(session, email=unique_email("parent"))
    await make_member(session, org=org, user=parent, role="PARENT")
    row = Notification(
        organization_id=org.id,
        user_id=parent.id,
        student_id=student.id,
        type="absence",
        title="غياب",
        body="",
    )
    session.add(row)
    await session.commit()
    await session.refresh(row)
    return row


async def _one_student(session, org):
    await _add_students(session, org, 1)
    return (
        await session.execute(
            select(Student).where(Student.organization_id == org.id)
        )
    ).scalars().first()


async def test_whatsapp_gate_addon_and_balance(session, client, monkeypatch):
    monkeypatch.setattr(settings, "whatsapp_addon_included_messages", 0)
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    student = await _one_student(session, org)
    await _activate_on(session, org, "gold")

    # Consent recorded, but automation add-on inactive: no send.
    note = await _notification_for(session, org, student)
    fake = _FakeProvider()
    result = await deliver_notification(session, note.id, provider=fake)
    assert result["status"] == "skipped"
    assert fake.sent == []

    # Add-on active + 500 included: sends.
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
    note2 = await _notification_for(session, org, student)
    result = await deliver_notification(session, note2.id, provider=fake)
    assert result["status"] == "sent"
    assert len(fake.sent) == 1

    # Silver includes 0 messages: balance exhausted, honest skip.
    await _activate_on(session, org, "silver")
    note3 = await _notification_for(session, org, student)
    result = await deliver_notification(session, note3.id, provider=fake)
    assert result["status"] == "skipped"
    assert len(fake.sent) == 1
    delivery = (
        await session.execute(
            select(NotificationDelivery).where(
                NotificationDelivery.notification_id == note3.id
            )
        )
    ).scalar_one()
    assert "balance" in (delivery.error or "")


# --- platform collection ------------------------------------------------------


def test_platform_vodafone_default_masked(monkeypatch):
    monkeypatch.setattr(
        settings, "platform_vodafone_cash_number", "01155795190"
    )
    monkeypatch.setattr(settings, "platform_instapay_handle", None)
    monkeypatch.setattr(settings, "platform_instapay_link", None)
    status = platform_payment_config_status()
    rails = {r["method"]: r for r in status["rails"]}
    assert rails["vodafone_cash"]["configured"] is True
    assert rails["vodafone_cash"]["masked_tail"] == "190"
    assert "01155795190" not in str(status)
    assert rails["instapay"]["configured"] is False
    # The shipped default (env unset) is the owner's number.
    from app.config import Settings

    assert Settings.model_fields[
        "platform_vodafone_cash_number"
    ].default == "01155795190"
