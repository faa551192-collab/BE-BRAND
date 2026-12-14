"""Paid add-on entitlements (owner decision Dec 14, 2026).

The rule: manual WhatsApp (wa.me links a staff member taps and
sends from their own WhatsApp) is included FREE for every
organization, forever — nothing in this module gates it.
AUTOMATIC WhatsApp sending (Meta Cloud API from the org's own
connected number: absence/fee/receipt/result notifications + OTP)
is an optional PAID add-on per organization.

Activation is deliberately narrow: an entitlement period is
granted ONLY by ``activate_whatsapp_automation`` below, which is
called ONLY from the billing settlement branch for a
``whatsapp_addon`` invoice — and that settlement itself refuses
every provider except a SUPER_ADMIN-confirmed Vodafone Cash /
InstaPay claim (app/billing.py). Submitting a claim, connecting a
number, or paying the main subscription grants nothing. There is
no free-grant endpoint.

Price honesty: the price/period come from env
(WHATSAPP_ADDON_PRICE_PIASTERS / WHATSAPP_ADDON_PERIOD_DAYS). A
0/unset price means the owner has not priced the add-on yet and
purchase is an honest 422 — a price is never invented here.
"""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit import log_audit
from app.config import settings
from app.errors import ApiError
from app.models import (
    Organization,
    OrganizationAddonEntitlement,
    SubscriptionInvoice,
    User,
)

WHATSAPP_AUTOMATION_KEY = "whatsapp_automation"
WHATSAPP_ADDON_INVOICE_KIND = "whatsapp_addon"
# The ONLY rails that may settle an add-on invoice (owner decision:
# Vodafone Cash / InstaPay, confirmed by the platform admin).
ADDON_SETTLEMENT_PROVIDERS = ("vodafone_cash", "instapay")


def addon_price_piasters() -> int:
    return int(getattr(settings, "whatsapp_addon_price_piasters", 0) or 0)


def addon_period_days() -> int:
    return int(getattr(settings, "whatsapp_addon_period_days", 30) or 30)


async def get_entitlement(
    session: AsyncSession, organization_id: uuid.UUID
) -> OrganizationAddonEntitlement | None:
    """The org's WhatsApp-automation entitlement row or None.
    Caller owns the RLS context (endpoint: require_org_role set it;
    send routing: whatsapp_config._org_context). The org filter is
    always applied — RLS is defense in depth, not the only scope."""
    return (
        await session.execute(
            select(OrganizationAddonEntitlement).where(
                OrganizationAddonEntitlement.organization_id
                == organization_id,
                OrganizationAddonEntitlement.addon_key
                == WHATSAPP_AUTOMATION_KEY,
            )
        )
    ).scalars().first()


def entitlement_active(
    row: OrganizationAddonEntitlement | None,
    now: datetime | None = None,
) -> bool:
    """Active is derived from the period, never a stored flag."""
    if row is None or row.current_period_end is None:
        return False
    return row.current_period_end > (now or datetime.now(UTC))


async def whatsapp_automation_active(
    session: AsyncSession, organization_id: uuid.UUID | None
) -> bool:
    if organization_id is None:
        return False
    return entitlement_active(
        await get_entitlement(session, organization_id)
    )


async def _open_addon_invoice(
    session: AsyncSession, organization_id: uuid.UUID
) -> SubscriptionInvoice | None:
    """The org's current open add-on invoice, if any. Purchase
    reuses it instead of stacking duplicate bills (a pending claim
    on it is the state the UI must show)."""
    return (
        await session.execute(
            select(SubscriptionInvoice)
            .where(
                SubscriptionInvoice.organization_id == organization_id,
                SubscriptionInvoice.kind == WHATSAPP_ADDON_INVOICE_KIND,
                SubscriptionInvoice.status == "open",
            )
            .order_by(SubscriptionInvoice.created_at.desc())
        )
    ).scalars().first()


async def addon_view(
    session: AsyncSession, organization_id: uuid.UUID
) -> dict:
    """Owner/admin view: manual is free, automation state is honest
    (active until X / pending confirmation / expired / inactive),
    price only when the owner configured one."""
    now = datetime.now(UTC)
    row = await get_entitlement(session, organization_id)
    active = entitlement_active(row, now)
    open_invoice = await _open_addon_invoice(session, organization_id)
    claim_status = open_invoice.claim_status if open_invoice else None
    if active:
        status = "active"
    elif claim_status == "pending_confirmation":
        status = "pending_confirmation"
    elif row is not None and row.current_period_end is not None:
        status = "expired"
    else:
        status = "inactive"
    price = addon_price_piasters()
    # Included plan messages (Gold 500 / Platinum 2000) stay
    # included, but are usable ONLY while this paid add-on is
    # active (owner clarification Dec 14). Manual wa.me is free
    # always and never counted.
    from app.subscriptions import whatsapp_message_balance

    balance = await whatsapp_message_balance(session, organization_id)
    return {
        "organization_id": organization_id,
        # Manual wa.me: included in every plan, no purchase, ever.
        "manual_included": True,
        "automation": {
            "addon_key": WHATSAPP_AUTOMATION_KEY,
            "active": active,
            "status": status,
            "current_period_start": (
                row.current_period_start if row else None
            ),
            "current_period_end": (
                row.current_period_end if row else None
            ),
            "price_piasters": price if price > 0 else None,
            "price_configured": price > 0,
            "period_days": addon_period_days(),
            "currency": "EGP",
            "open_invoice_id": open_invoice.id if open_invoice else None,
            "open_invoice_number": (
                open_invoice.invoice_number if open_invoice else None
            ),
            "claim_status": claim_status,
            "claim_method": (
                open_invoice.claim_method if open_invoice else None
            ),
            "claim_rejection_reason": (
                open_invoice.claim_rejection_reason
                if open_invoice
                else None
            ),
            "included_messages": balance["limit"],
            "used_messages": balance["used"],
            "remaining_messages": (
                balance["remaining"] if active else 0
            ),
            "included_requires_activation": True,
        },
    }


async def purchase_whatsapp_addon(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
) -> dict:
    """Start (or resume) buying the add-on: returns the addon view
    plus the open invoice to pay by Vodafone Cash / InstaPay claim.

    Idempotent by reuse: while an open add-on invoice exists it is
    returned as-is (same bill, same pending claim) — a double tap
    never creates a second charge. Renewing while active is
    allowed; the confirmed period stacks on the current end.
    The caller (router) already gated OWNER/ADMIN of the org; the
    org can never choose the amount."""
    from app.billing import invoice_out
    from app.subscriptions import get_or_create_subscription

    price = addon_price_piasters()
    if price <= 0:
        raise ApiError(
            422,
            "whatsapp_addon_price_not_configured",
            "The WhatsApp automation add-on price is not configured "
            "yet — contact the platform. Manual WhatsApp (wa.me) "
            "remains included free.",
        )
    org = await session.get(Organization, organization_id)
    if org is None:
        raise ApiError(404, "not_found", "Organization not found.")
    existing = await _open_addon_invoice(session, organization_id)
    if existing is not None:
        view = await addon_view(session, organization_id)
        return {**view, "invoice": invoice_out(existing),
                "created": False}
    sub = await get_or_create_subscription(session, organization_id)
    now = datetime.now(UTC)
    invoice = SubscriptionInvoice(
        id=uuid.uuid4(),
        organization_id=organization_id,
        subscription_id=sub.id,
        plan_id=None,
        plan_name="WhatsApp automation add-on",
        invoice_number="pending",  # replaced below, needs the id
        amount_piasters=price,
        currency="EGP",
        status="open",
        due_at=now + timedelta(days=settings.billing_grace_days),
        created_by_user_id=user.id,
        description=(
            "WhatsApp automation add-on "
            f"({addon_period_days()} days). Manual wa.me is "
            "included free; this buys automatic sending only."
        ),
        kind=WHATSAPP_ADDON_INVOICE_KIND,
        addon_period_days=addon_period_days(),
    )
    invoice.invoice_number = (
        f"WA-{now:%Y%m}-{invoice.id.hex[:8].upper()}"
    )
    session.add(invoice)
    await session.flush()
    await log_audit(
        session,
        action="billing.whatsapp_addon_invoice_created",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="subscription_invoice",
        target_id=invoice.id,
        details={
            "invoice_number": invoice.invoice_number,
            "amount_piasters": price,
            "period_days": invoice.addon_period_days,
        },
    )
    await session.commit()
    await session.refresh(invoice)
    view = await addon_view(session, organization_id)
    return {**view, "invoice": invoice_out(invoice), "created": True}


async def activate_whatsapp_automation(
    session: AsyncSession,
    *,
    invoice: SubscriptionInvoice,
    now: datetime,
    actor_user_id: uuid.UUID | None,
) -> OrganizationAddonEntitlement:
    """Grant/stack one add-on period from a PAID add-on invoice.

    Called ONLY by billing.settle_invoice_paid's add-on branch,
    inside the caller's transaction (invoice + entitlement + audit
    commit atomically). Stacking mirrors subscription renewal:
    still-active periods extend from their end (paying early loses
    nothing), expired/absent periods restart from confirmation.
    The invoice's own period fields record what this payment bought.
    """
    days = invoice.addon_period_days or addon_period_days()
    row = (
        await session.execute(
            select(OrganizationAddonEntitlement)
            .where(
                OrganizationAddonEntitlement.organization_id
                == invoice.organization_id,
                OrganizationAddonEntitlement.addon_key
                == WHATSAPP_AUTOMATION_KEY,
            )
            .with_for_update()
        )
    ).scalars().first()
    if row is None:
        row = OrganizationAddonEntitlement(
            organization_id=invoice.organization_id,
            addon_key=WHATSAPP_AUTOMATION_KEY,
        )
        session.add(row)
        await session.flush()
    base = now
    if row.current_period_end is not None and row.current_period_end > now:
        base = row.current_period_end
    else:
        row.current_period_start = now
    row.current_period_end = base + timedelta(days=days)
    row.last_invoice_id = invoice.id
    invoice.period_start = base
    invoice.period_end = row.current_period_end
    await log_audit(
        session,
        action="billing.whatsapp_addon_activated",
        actor_user_id=actor_user_id,
        organization_id=invoice.organization_id,
        target_type="organization_addon_entitlement",
        target_id=row.id,
        details={
            "invoice_number": invoice.invoice_number,
            "amount_piasters": invoice.amount_piasters,
            "period_days": days,
            "period_end": row.current_period_end.isoformat(),
        },
    )
    await session.flush()
    return row
