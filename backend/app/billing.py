"""Subscription billing (Dec 13 money audit) — invoices, receipts,
Paymob/manual renewal, cancel, lifecycle sweep.

Money separation (the rule everything here obeys): student FEES are
student->teacher money inside an org (app/core.py, Payment rows);
the org's SaaS SUBSCRIPTION is teacher->platform money (this module,
SubscriptionInvoice rows). A fee webhook never renews a subscription
and an invoice payment never touches a fee — the Paymob webhook
routes by gateway order id to exactly one of the two.

Ready-for-owner-keys: checkout goes through the same
``get_payment_gateway()`` as fees. Until the owner sets the four
PAYMOB_* env vars, checkout refuses honestly (503, no fake link, no
orphan state change) and manual renewal by SUPER_ADMIN still works.

Pricing honesty: an invoice amount is either explicit (SUPER_ADMIN
issues it) or the org's plan price — but ONLY for an org-wide plan.
Grade plans price PER STUDENT (130/150 EGP), so deriving an org
subscription charge from them would invent a price; checkout/invoice
creation on a grade plan or a 0-price plan without an explicit amount
is a 422, never a guessed charge. The owner sets the real SaaS price
(plan price or explicit invoice amount) — that decision is his.

Idempotency everywhere:
- create invoice: caller idempotency_key (UNIQUE) replays the
  original; same key + different org/amount = 409.
- checkout: re-asking on an open invoice returns the SAME payment
  URL/order (no second payable checkout); paid/void = 409.
- settlement (webhook or manual): gateway_transaction_id /
  manual idempotency key is recorded once; a replay returns
  already_processed and never extends the period twice. Periods
  STACK: new end = max(now, current_period_end) + BILLING_PERIOD_DAYS,
  so paying early never loses paid days and paying late restarts
  from now (no back-dated period the org could not use).
"""

import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit import log_audit
from app.config import settings
from app.errors import ApiError
from app.models import (
    Organization,
    Subscription,
    SubscriptionInvoice,
    SubscriptionPlan,
    User,
)
from app.payment_gateways import (
    GatewayError,
    GatewayMisconfigured,
    get_payment_gateway,
)
from app.subscriptions import (
    effective_status,
    get_or_create_subscription,
)


def invoice_out(invoice: SubscriptionInvoice) -> dict:
    """Invoice == receipt once paid (receipt_number aliases the
    invoice number; paid_at/provider/transaction prove settlement)."""
    return {
        "id": invoice.id,
        "organization_id": invoice.organization_id,
        "subscription_id": invoice.subscription_id,
        "plan_id": invoice.plan_id,
        "plan_name": invoice.plan_name,
        "invoice_number": invoice.invoice_number,
        "receipt_number": (
            invoice.invoice_number
            if invoice.status == "paid"
            else None
        ),
        "amount_piasters": invoice.amount_piasters,
        "currency": invoice.currency,
        "status": invoice.status,
        "provider": invoice.provider,
        "period_start": invoice.period_start,
        "period_end": invoice.period_end,
        "due_at": invoice.due_at,
        "paid_at": invoice.paid_at,
        "gateway": invoice.gateway,
        "gateway_order_id": invoice.gateway_order_id,
        "gateway_transaction_id": invoice.gateway_transaction_id,
        "payment_url": (
            invoice.payment_url if invoice.status == "open" else None
        ),
        "description": invoice.description,
        "created_at": invoice.created_at,
        "updated_at": invoice.updated_at,
    }


def _invoice_number(invoice_id: uuid.UUID, now: datetime) -> str:
    return f"SUB-{now:%Y%m}-{invoice_id.hex[:8].upper()}"


async def _resolve_amount(
    session: AsyncSession,
    sub: Subscription,
    amount_piasters: int | None,
) -> tuple[int, str, SubscriptionPlan]:
    plan = await session.get(SubscriptionPlan, sub.plan_id)
    if plan is None:
        raise ApiError(404, "not_found", "Plan not found.")
    if amount_piasters is not None:
        if not (0 < amount_piasters <= 100_000_000):
            raise ApiError(
                422, "validation_error", "Amount out of range."
            )
        return amount_piasters, plan.currency, plan
    if plan.grade_level is not None:
        raise ApiError(
            422,
            "billing_price_not_configured",
            "This organization's plan prices students per grade, "
            "not the platform subscription. A platform admin must "
            "issue the invoice with an explicit amount (or move the "
            "organization to an org-wide priced plan) — the amount "
            "is never guessed.",
        )
    if plan.price_monthly_piasters <= 0:
        raise ApiError(
            422,
            "billing_price_not_configured",
            "The subscription price is not configured yet (plan "
            "price is 0). A platform admin must set the price or "
            "issue an invoice with an explicit amount.",
        )
    return plan.price_monthly_piasters, plan.currency, plan


async def create_invoice(
    session: AsyncSession,
    *,
    organization_id: uuid.UUID,
    amount_piasters: int | None = None,
    idempotency_key: str | None = None,
    created_by: User | None = None,
    description: str | None = None,
) -> tuple[SubscriptionInvoice, bool]:
    """Issue an open renewal invoice. Returns (invoice, created);
    an idempotency replay returns the original with created=False."""
    if idempotency_key:
        existing = (
            await session.execute(
                select(SubscriptionInvoice).where(
                    SubscriptionInvoice.idempotency_key
                    == idempotency_key
                )
            )
        ).scalar_one_or_none()
        if existing is not None:
            if existing.organization_id != organization_id or (
                amount_piasters is not None
                and existing.amount_piasters != amount_piasters
            ):
                raise ApiError(
                    409,
                    "conflict",
                    "Idempotency-Key was already used for a "
                    "different invoice.",
                )
            return existing, False
    org = await session.get(Organization, organization_id)
    if org is None:
        raise ApiError(404, "not_found", "Organization not found.")
    sub = await get_or_create_subscription(session, organization_id)
    amount, currency, plan = await _resolve_amount(
        session, sub, amount_piasters
    )
    now = datetime.now(timezone.utc)
    invoice = SubscriptionInvoice(
        id=uuid.uuid4(),
        organization_id=organization_id,
        subscription_id=sub.id,
        plan_id=plan.id,
        plan_name=plan.name,
        invoice_number="pending",  # replaced below, needs the id
        amount_piasters=amount,
        currency=currency,
        status="open",
        due_at=now + timedelta(days=settings.billing_grace_days),
        idempotency_key=idempotency_key or None,
        created_by_user_id=created_by.id if created_by else None,
        description=description,
    )
    invoice.invoice_number = _invoice_number(invoice.id, now)
    session.add(invoice)
    await session.flush()
    await log_audit(
        session,
        action="billing.invoice_created",
        actor_user_id=created_by.id if created_by else None,
        organization_id=organization_id,
        target_type="subscription_invoice",
        target_id=invoice.id,
        details={
            "invoice_number": invoice.invoice_number,
            "amount_piasters": amount,
            "currency": currency,
        },
    )
    await session.commit()
    await session.refresh(invoice)
    return invoice, True


async def list_invoices(
    session: AsyncSession,
    *,
    organization_id: uuid.UUID,
    status: str | None = None,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[dict], int]:
    from sqlalchemy import func

    stmt = select(SubscriptionInvoice).where(
        SubscriptionInvoice.organization_id == organization_id
    )
    if status is not None:
        if status not in ("open", "paid", "void"):
            raise ApiError(
                422, "validation_error", "Unknown invoice status."
            )
        stmt = stmt.where(SubscriptionInvoice.status == status)
    total = (
        await session.execute(
            select(func.count()).select_from(stmt.subquery())
        )
    ).scalar_one()
    rows = (
        await session.execute(
            stmt.order_by(SubscriptionInvoice.created_at.desc())
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).scalars().all()
    return [invoice_out(r) for r in rows], total


async def get_invoice(
    session: AsyncSession,
    *,
    organization_id: uuid.UUID,
    invoice_id: uuid.UUID,
) -> SubscriptionInvoice:
    invoice = (
        await session.execute(
            select(SubscriptionInvoice).where(
                SubscriptionInvoice.id == invoice_id,
                SubscriptionInvoice.organization_id == organization_id,
            )
        )
    ).scalar_one_or_none()
    if invoice is None:
        raise ApiError(404, "not_found", "Invoice not found.")
    return invoice


async def create_invoice_checkout(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    invoice_id: uuid.UUID,
    gateway=None,
) -> dict:
    """Start (or replay) the Paymob checkout for an open invoice.
    Gateway first, row updated only on success — a misconfigured
    gateway is an honest 503 and leaves the invoice untouched."""
    invoice = await get_invoice(
        session, organization_id=organization_id, invoice_id=invoice_id
    )
    if invoice.status != "open":
        raise ApiError(
            409,
            "conflict",
            f"Invoice is {invoice.status}; it cannot be paid again.",
        )
    if invoice.payment_url and invoice.gateway_order_id:
        # Idempotent replay: same payable checkout, never a second.
        return {
            "invoice_id": invoice.id,
            "amount_piasters": invoice.amount_piasters,
            "currency": invoice.currency,
            "gateway": invoice.gateway,
            "payment_url": invoice.payment_url,
            "gateway_order_id": invoice.gateway_order_id,
            "already_created": True,
        }
    org = await session.get(Organization, organization_id)
    chosen = gateway if gateway is not None else get_payment_gateway()
    try:
        checkout = await chosen.create_checkout(
            amount_piasters=invoice.amount_piasters,
            currency=invoice.currency,
            order_ref=f"sub-invoice-{invoice.id}",
            customer_name=org.name if org else user.full_name,
            customer_email=user.email,
            customer_phone=user.phone,
        )
    except GatewayMisconfigured as exc:
        raise ApiError(
            503,
            "payment_gateway_not_configured",
            "Online payments are not configured.",
        ) from exc
    except GatewayError as exc:
        raise ApiError(
            502,
            "gateway_error",
            "Payment gateway failed. Try again later.",
        ) from exc
    invoice.gateway = chosen.name
    invoice.gateway_order_id = checkout.gateway_order_id
    invoice.payment_url = checkout.payment_url
    await log_audit(
        session,
        action="billing.checkout_created",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="subscription_invoice",
        target_id=invoice.id,
        details={"gateway": chosen.name},
    )
    await session.commit()
    return {
        "invoice_id": invoice.id,
        "amount_piasters": invoice.amount_piasters,
        "currency": invoice.currency,
        "gateway": chosen.name,
        "payment_url": checkout.payment_url,
        "gateway_order_id": checkout.gateway_order_id,
        "already_created": False,
    }


def _apply_paid_period(
    sub: Subscription, invoice: SubscriptionInvoice, now: datetime
) -> None:
    """Stack one paid period onto the subscription (see module
    docstring). Caller owns the commit + audit."""
    base = now
    if (
        sub.current_period_end is not None
        and sub.current_period_end > now
        and sub.status in ("active", "past_due")
    ):
        base = sub.current_period_end
    period_start = (
        sub.current_period_start
        if base != now and sub.current_period_start is not None
        else now
    )
    sub.status = "active"
    sub.current_period_start = period_start
    sub.current_period_end = base + timedelta(
        days=settings.billing_period_days
    )
    sub.trial_ends_at = None
    sub.cancel_at_period_end = False
    sub.cancelled_at = None
    invoice.period_start = base
    invoice.period_end = sub.current_period_end


async def settle_invoice_paid(
    session: AsyncSession,
    *,
    invoice: SubscriptionInvoice,
    provider: str,
    gateway_transaction_id: str | None = None,
    actor_user_id: uuid.UUID | None = None,
    now: datetime | None = None,
) -> dict:
    """Mark an invoice paid + renew the subscription, in the
    CALLER's transaction (the webhook commits invoice + subscription
    + webhook event + audit atomically; manual pay commits here via
    record_manual_payment). Idempotent: already-paid returns
    already_processed without extending again."""
    now = now or datetime.now(timezone.utc)
    if invoice.status == "paid":
        return {"status": "already_processed", "invoice_id": invoice.id}
    if invoice.status == "void":
        raise ApiError(
            409, "conflict", "A void invoice cannot be paid."
        )
    sub = (
        await session.execute(
            select(Subscription)
            .where(Subscription.id == invoice.subscription_id)
            .with_for_update()
        )
    ).scalar_one()
    invoice.status = "paid"
    invoice.paid_at = now
    invoice.provider = provider
    if gateway_transaction_id:
        invoice.gateway_transaction_id = gateway_transaction_id
    _apply_paid_period(sub, invoice, now)
    sub.provider = provider
    org = await session.get(Organization, invoice.organization_id)
    if org is not None:
        org.subscription_status = "active"
    await log_audit(
        session,
        action="billing.invoice_paid",
        actor_user_id=actor_user_id,
        organization_id=invoice.organization_id,
        target_type="subscription_invoice",
        target_id=invoice.id,
        details={
            "invoice_number": invoice.invoice_number,
            "amount_piasters": invoice.amount_piasters,
            "provider": provider,
            "gateway_transaction_id": gateway_transaction_id,
            "period_end": sub.current_period_end.isoformat(),
        },
    )
    await session.flush()
    return {
        "status": "succeeded",
        "invoice_id": invoice.id,
        "invoice_number": invoice.invoice_number,
        "current_period_end": sub.current_period_end,
    }


async def record_manual_payment(
    session: AsyncSession,
    *,
    super_admin: User,
    organization_id: uuid.UUID,
    invoice_id: uuid.UUID,
    idempotency_key: str | None = None,
) -> dict:
    """SUPER_ADMIN records an offline subscription payment (cash /
    transfer to the platform). Same settlement path as Paymob;
    replaying on a paid invoice is already_processed, never a
    second period."""
    if not super_admin.is_super_admin:
        raise ApiError(
            403, "forbidden", "Only a platform admin can do this."
        )
    invoice = await get_invoice(
        session, organization_id=organization_id, invoice_id=invoice_id
    )
    result = await settle_invoice_paid(
        session,
        invoice=invoice,
        provider="manual",
        gateway_transaction_id=(
            f"manual:{idempotency_key}" if idempotency_key else None
        ),
        actor_user_id=super_admin.id,
    )
    await session.commit()
    await session.refresh(invoice)
    return {**invoice_out(invoice), "settlement": result["status"]}


async def void_invoice(
    session: AsyncSession,
    *,
    super_admin: User,
    organization_id: uuid.UUID,
    invoice_id: uuid.UUID,
) -> dict:
    if not super_admin.is_super_admin:
        raise ApiError(
            403, "forbidden", "Only a platform admin can do this."
        )
    invoice = await get_invoice(
        session, organization_id=organization_id, invoice_id=invoice_id
    )
    if invoice.status == "paid":
        raise ApiError(
            409, "conflict", "A paid invoice cannot be voided."
        )
    if invoice.status == "open":
        invoice.status = "void"
        invoice.payment_url = None
        await log_audit(
            session,
            action="billing.invoice_voided",
            actor_user_id=super_admin.id,
            organization_id=organization_id,
            target_type="subscription_invoice",
            target_id=invoice.id,
            details={"invoice_number": invoice.invoice_number},
        )
        await session.commit()
        await session.refresh(invoice)
    return invoice_out(invoice)


async def cancel_subscription(
    session: AsyncSession,
    *,
    organization_id: uuid.UUID,
    at_period_end: bool = True,
    actor: User,
) -> dict:
    """Cancel the org subscription. at_period_end=True keeps access
    until the trial/paid anchor, then effective_status reports
    cancelled; False cancels now. Idempotent: repeating the same
    cancel is a no-op success. A later paid renewal revives it."""
    from app.subscriptions import org_subscription_detail

    sub = await get_or_create_subscription(session, organization_id)
    now = datetime.now(timezone.utc)
    if effective_status(sub, now) == "cancelled" and not at_period_end:
        return await org_subscription_detail(session, organization_id)
    if at_period_end and sub.status in ("trial", "active", "past_due"):
        if not sub.cancel_at_period_end:
            sub.cancel_at_period_end = True
            await log_audit(
                session,
                action="billing.cancel_at_period_end",
                actor_user_id=actor.id,
                organization_id=organization_id,
                target_type="subscription",
                target_id=sub.id,
                details={},
            )
    else:
        sub.status = "cancelled"
        sub.cancelled_at = now
        sub.cancel_at_period_end = False
        org = await session.get(Organization, organization_id)
        if org is not None:
            org.subscription_status = "suspended"
        await log_audit(
            session,
            action="billing.cancelled",
            actor_user_id=actor.id,
            organization_id=organization_id,
            target_type="subscription",
            target_id=sub.id,
            details={"at_period_end": False},
        )
    await session.commit()
    return await org_subscription_detail(session, organization_id)


async def sweep_lifecycle(
    session: AsyncSession, *, now: datetime | None = None
) -> dict:
    """Sync stored status/org cache with the live effective status
    (expired grace -> suspended, cancel-at-period-end -> cancelled,
    expired trial/period -> past_due). Enforcement never waits for
    this (gates compute live); the sweep keeps reports/cache honest
    and audit-logs each transition. Idempotent: a second run
    transitions nothing."""
    from app.rls import set_platform_context

    await set_platform_context(session)
    now = now or datetime.now(timezone.utc)
    subs = (await session.execute(select(Subscription))).scalars().all()
    transitions = []
    for sub in subs:
        eff = effective_status(sub, now)
        if eff == sub.status:
            continue
        old = sub.status
        sub.status = eff
        if eff == "cancelled":
            sub.cancelled_at = sub.cancelled_at or now
            sub.cancel_at_period_end = False
        org = await session.get(Organization, sub.organization_id)
        if org is not None:
            org.subscription_status = (
                "suspended" if eff == "cancelled" else eff
            )
        await log_audit(
            session,
            action="billing.lifecycle_transition",
            actor_user_id=None,
            organization_id=sub.organization_id,
            target_type="subscription",
            target_id=sub.id,
            details={"old_status": old, "new_status": eff},
        )
        transitions.append(
            {
                "organization_id": sub.organization_id,
                "old_status": old,
                "new_status": eff,
            }
        )
    await session.commit()
    return {"transitioned": len(transitions), "transitions": transitions}
