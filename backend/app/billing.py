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
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit import log_audit
from app.config import settings
from app.errors import ApiError
from app.models import (
    Organization,
    Student,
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

# Owner-approved billing cycles (Dec 14, 2026): term = 4x monthly
# covering a full term (~4.5 months), school year = 8x covering
# Sep-Jun with the summer months not charged — implemented as a
# 365-day entitlement priced at 8x (access is never cut in summer;
# a pause-the-clock freeze is NOT built, see the pricing report).
BILLING_CYCLES = {
    "monthly": {"multiplier": 1, "period_days": 30},
    "term": {"multiplier": 4, "period_days": 135},
    "school_year": {"multiplier": 8, "period_days": 365},
}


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
        # Dec 14: 'subscription' | 'whatsapp_addon' (+ the add-on
        # period snapshot) so every invoice list can label what
        # the money buys.
        "kind": getattr(invoice, "kind", "subscription"),
        "addon_period_days": getattr(
            invoice, "addon_period_days", None
        ),
        "billing_cycle": getattr(
            invoice, "billing_cycle", "monthly"
        ),
        "period_days": getattr(invoice, "period_days", None),
        "extra_students": getattr(invoice, "extra_students", 0),
        "extra_amount_piasters": getattr(
            invoice, "extra_amount_piasters", 0
        ),
        # Manual rail claim (Dec 13, additive): the org's
        # Vodafone Cash / InstaPay claim state on this invoice.
        "claim_method": getattr(invoice, "claim_method", None),
        "claim_reference": getattr(invoice, "claim_reference", None),
        "claim_status": getattr(invoice, "claim_status", None),
        "claim_rejection_reason": getattr(
            invoice, "claim_rejection_reason", None
        ),
        "has_claim_screenshot": bool(
            getattr(invoice, "claim_screenshot_storage_key", None)
        ),
        "created_at": invoice.created_at,
        "updated_at": invoice.updated_at,
    }


def _invoice_number(invoice_id: uuid.UUID, now: datetime) -> str:
    return f"SUB-{now:%Y%m}-{invoice_id.hex[:8].upper()}"


async def _resolve_amount(
    session: AsyncSession,
    sub: Subscription,
    amount_piasters: int | None,
    *,
    plan_id: uuid.UUID | None = None,
    billing_cycle: str = "monthly",
) -> tuple[int, str, SubscriptionPlan, dict]:
    """Resolve (amount, currency, plan, snapshot) for a new
    subscription invoice. The org may CHOOSE a priced org-wide
    plan + cycle (Dec 14); it never chooses the amount. Extra
    students above the plan's included count are billed per
    extra student per month, times the cycle multiplier."""
    if billing_cycle not in BILLING_CYCLES:
        raise ApiError(
            422,
            "validation_error",
            "billing_cycle must be one of: "
            + ", ".join(sorted(BILLING_CYCLES)) + ".",
        )
    if plan_id is not None:
        plan = await session.get(SubscriptionPlan, plan_id)
        if plan is None or not plan.is_active:
            raise ApiError(404, "not_found", "Plan not found.")
        if plan.grade_level is not None or (
            plan.price_monthly_piasters <= 0
        ):
            raise ApiError(
                422,
                "billing_price_not_configured",
                "That plan cannot be bought as a platform "
                "subscription (grade plans price per student; a "
                "0-price plan is the free trial entry).",
            )
    else:
        plan = await session.get(SubscriptionPlan, sub.plan_id)
        if plan is None:
            raise ApiError(404, "not_found", "Plan not found.")
    cycle = BILLING_CYCLES[billing_cycle]
    snapshot = {
        "billing_cycle": billing_cycle,
        "period_days": cycle["period_days"],
        "extra_students": 0,
        "extra_amount_piasters": 0,
    }
    if amount_piasters is not None:
        if not (0 < amount_piasters <= 100_000_000):
            raise ApiError(
                422, "validation_error", "Amount out of range."
            )
        return amount_piasters, plan.currency, plan, snapshot
    if plan.grade_level is not None:
        raise ApiError(
            422,
            "billing_price_not_configured",
            "This organization's plan prices students per grade, "
            "not the platform subscription. Choose a priced plan "
            "(Silver / Gold / Platinum) or a platform admin must "
            "issue the invoice with an explicit amount — the "
            "amount is never guessed.",
        )
    if plan.price_monthly_piasters <= 0:
        raise ApiError(
            422,
            "billing_price_not_configured",
            "The subscription price is not configured yet (plan "
            "price is 0). Choose a priced plan (Silver / Gold / "
            "Platinum) or a platform admin must issue the invoice "
            "with an explicit amount.",
        )
    monthly = plan.price_monthly_piasters
    extra_price = getattr(
        plan, "extra_student_price_piasters", None
    )
    if plan.max_students is not None and extra_price:
        from sqlalchemy import func

        students = (
            await session.execute(
                select(func.count())
                .select_from(Student)
                .where(
                    Student.organization_id == sub.organization_id,
                    Student.deleted_at.is_(None),
                )
            )
        ).scalar_one()
        extra = max(0, students - plan.max_students)
        if extra:
            snapshot["extra_students"] = extra
            snapshot["extra_amount_piasters"] = (
                extra * extra_price * cycle["multiplier"]
            )
            monthly += extra * extra_price
    return (
        monthly * cycle["multiplier"],
        plan.currency,
        plan,
        snapshot,
    )


async def create_invoice(
    session: AsyncSession,
    *,
    organization_id: uuid.UUID,
    amount_piasters: int | None = None,
    idempotency_key: str | None = None,
    created_by: User | None = None,
    description: str | None = None,
    plan_id: uuid.UUID | None = None,
    billing_cycle: str = "monthly",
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
                getattr(existing, "kind", "subscription")
                != "subscription"
            ) or (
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
    amount, currency, plan, snapshot = await _resolve_amount(
        session, sub, amount_piasters,
        plan_id=plan_id, billing_cycle=billing_cycle,
    )
    now = datetime.now(UTC)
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
        billing_cycle=snapshot["billing_cycle"],
        period_days=snapshot["period_days"],
        extra_students=snapshot["extra_students"],
        extra_amount_piasters=snapshot["extra_amount_piasters"],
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
    if getattr(invoice, "kind", "subscription") == "whatsapp_addon":
        # Owner decision Dec 14: the add-on activates ONLY after a
        # platform admin confirms a Vodafone Cash / InstaPay claim.
        # No card checkout may settle it, even if cards return.
        raise ApiError(
            409,
            "whatsapp_addon_claim_only",
            "The WhatsApp automation add-on is paid by Vodafone "
            "Cash / InstaPay claim, confirmed by the platform.",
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
        days=(
            getattr(invoice, "period_days", None)
            or settings.billing_period_days
        )
    )
    # A chosen-plan invoice moves the org onto that plan when paid
    # (never before: an unpaid invoice changes nothing).
    if invoice.plan_id is not None:
        sub.plan_id = invoice.plan_id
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
    now = now or datetime.now(UTC)
    if invoice.status == "paid":
        return {"status": "already_processed", "invoice_id": invoice.id}
    if invoice.status == "void":
        raise ApiError(
            409, "conflict", "A void invoice cannot be paid."
        )
    is_addon = (
        getattr(invoice, "kind", "subscription") == "whatsapp_addon"
    )
    if is_addon:
        from app.addons import ADDON_SETTLEMENT_PROVIDERS

        if provider not in ADDON_SETTLEMENT_PROVIDERS:
            # Last line of defense for the owner rule: NOTHING but
            # a SUPER_ADMIN-confirmed Vodafone Cash / InstaPay
            # claim (confirm_invoice_claim passes provider=rail)
            # may activate automation — not Paymob, not manual-pay.
            raise ApiError(
                409,
                "whatsapp_addon_claim_only",
                "The WhatsApp automation add-on activates only "
                "after a platform admin confirms a Vodafone Cash "
                "/ InstaPay payment.",
            )
    invoice.status = "paid"
    invoice.paid_at = now
    invoice.provider = provider
    if gateway_transaction_id:
        invoice.gateway_transaction_id = gateway_transaction_id
    period_end = None
    if is_addon:
        # Add-on money buys ONLY the add-on period: the main
        # subscription (status/period/provider) is untouched.
        from app.addons import activate_whatsapp_automation

        entitlement = await activate_whatsapp_automation(
            session,
            invoice=invoice,
            now=now,
            actor_user_id=actor_user_id,
        )
        period_end = entitlement.current_period_end
    else:
        sub = (
            await session.execute(
                select(Subscription)
                .where(Subscription.id == invoice.subscription_id)
                .with_for_update()
            )
        ).scalar_one()
        _apply_paid_period(sub, invoice, now)
        sub.provider = provider
        period_end = sub.current_period_end
        org = await session.get(
            Organization, invoice.organization_id
        )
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
            "period_end": period_end.isoformat()
            if period_end else None,
            "kind": getattr(invoice, "kind", "subscription"),
        },
    )
    await session.flush()
    return {
        "status": "succeeded",
        "invoice_id": invoice.id,
        "invoice_number": invoice.invoice_number,
        "current_period_end": period_end,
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
    if getattr(invoice, "kind", "subscription") == "whatsapp_addon":
        raise ApiError(
            409,
            "whatsapp_addon_claim_only",
            "The WhatsApp automation add-on activates only after "
            "a platform admin confirms a Vodafone Cash / InstaPay "
            "payment claim.",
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
    now = datetime.now(UTC)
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


# --- manual rails for subscription invoices (Dec 13) -----------------------
# The org OWNER/ADMIN transfers to the PLATFORM's Vodafone Cash /
# InstaPay (env PLATFORM_*, app/config.py) and submits the
# reference; a SUPER_ADMIN confirms (settle + renew, provider =
# the rail) or rejects with a reason. A claim is NOT money: the
# invoice stays open until confirmation. Card/Paymob checkout is
# dormant (CARD_PAYMENTS_ENABLED=false, router gate).

async def invoice_payment_methods(
    session: AsyncSession,
    *,
    organization_id: uuid.UUID,
    invoice_id: uuid.UUID,
) -> dict:
    """Platform destinations + claim state for one invoice.
    Caller (router) already gated OWNER/ADMIN of the org."""
    from app import vodafone_cash as vc

    invoice = await get_invoice(
        session, organization_id=organization_id, invoice_id=invoice_id
    )
    return {
        "invoice_id": invoice.id,
        "organization_id": invoice.organization_id,
        "status": invoice.status,
        "amount_piasters": invoice.amount_piasters,
        "currency": invoice.currency,
        "methods": vc.platform_payment_methods(),
        "claim_method": invoice.claim_method,
        "claim_reference": invoice.claim_reference,
        "claim_status": invoice.claim_status,
        "claim_rejection_reason": invoice.claim_rejection_reason,
        "has_claim_screenshot": bool(
            invoice.claim_screenshot_storage_key
        ),
    }


async def _locked_invoice(session, organization_id, invoice_id):
    invoice = await get_invoice(
        session, organization_id=organization_id, invoice_id=invoice_id
    )
    await session.execute(
        select(SubscriptionInvoice)
        .where(
            SubscriptionInvoice.id == invoice.id,
            SubscriptionInvoice.organization_id == organization_id,
        )
        .with_for_update()
    )
    await session.refresh(invoice)
    return invoice


async def submit_invoice_claim(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    invoice_id: uuid.UUID,
    method: str,
    transaction_reference: str,
    screenshot: tuple[bytes, str] | None = None,
) -> dict:
    """Org OWNER/ADMIN (router-gated) submits a manual-rail
    claim. Invoice open only, one pending claim, one live
    reference across all invoices."""
    from sqlalchemy.exc import IntegrityError

    from app import vodafone_cash as vc

    method = vc.validate_method(method)
    invoice = await _locked_invoice(session, organization_id, invoice_id)
    if invoice.status != "open":
        raise ApiError(
            409,
            "invoice_not_open",
            f"Invoice is {invoice.status}; it cannot be paid again.",
        )
    if invoice.claim_status == "pending_confirmation":
        raise ApiError(
            409,
            "claim_already_pending",
            "A payment claim for this invoice is already waiting "
            "for confirmation.",
        )
    configured = {
        m["method"]: m["configured"]
        for m in vc.platform_payment_methods()
    }
    if not configured.get(method):
        raise ApiError(
            409,
            "payment_method_not_configured",
            f"{vc.method_label(method)} is not set up yet for "
            "subscription payments — contact the platform.",
        )
    reference = vc.normalize_reference(transaction_reference)
    duplicate = (
        await session.execute(
            select(SubscriptionInvoice.id).where(
                SubscriptionInvoice.claim_reference == reference,
                SubscriptionInvoice.claim_status != "rejected",
                SubscriptionInvoice.id != invoice.id,
            )
        )
    ).scalar_one_or_none()
    if duplicate is not None:
        raise ApiError(
            409,
            "duplicate_reference",
            "This transaction reference was already submitted.",
        )
    screenshot_key, screenshot_mime = await vc.store_screenshot(
        session,
        organization_id=organization_id,
        screenshot=screenshot,
        key_prefix="subscription_claims",
    )
    now = datetime.now(UTC)
    invoice.claim_method = method
    invoice.claim_reference = reference
    invoice.claim_status = "pending_confirmation"
    invoice.claim_screenshot_storage_key = screenshot_key
    invoice.claim_screenshot_mime_type = screenshot_mime
    invoice.claim_submitted_by_user_id = user.id
    invoice.claim_submitted_at = now
    invoice.claim_reviewed_by_user_id = None
    invoice.claim_reviewed_at = None
    invoice.claim_rejection_reason = None
    await log_audit(
        session,
        action="billing.invoice_claim_submitted",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="subscription_invoice",
        target_id=invoice.id,
        details={
            "invoice_number": invoice.invoice_number,
            "method": method,
            "amount_piasters": invoice.amount_piasters,
            "transaction_reference": reference,
        },
    )
    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()
        raise ApiError(
            409,
            "duplicate_reference",
            "This transaction reference was already submitted.",
        )
    await session.refresh(invoice)
    return invoice_out(invoice)


def _require_super_admin(user: User) -> None:
    if not user.is_super_admin:
        raise ApiError(
            403, "forbidden", "Only a platform admin can do this."
        )


async def _pending_invoice_claim(session, organization_id, invoice_id):
    invoice = await _locked_invoice(session, organization_id, invoice_id)
    if invoice.claim_status != "pending_confirmation":
        raise ApiError(
            409,
            "claim_not_pending",
            "This invoice has no payment claim waiting for "
            "confirmation.",
        )
    return invoice


async def confirm_invoice_claim(
    session: AsyncSession,
    *,
    super_admin: User,
    organization_id: uuid.UUID,
    invoice_id: uuid.UUID,
) -> dict:
    """SUPER_ADMIN confirms the platform received the money:
    settle + renew with provider = the claim's rail."""
    _require_super_admin(super_admin)
    invoice = await _pending_invoice_claim(
        session, organization_id, invoice_id
    )
    method = invoice.claim_method or "vodafone_cash"
    result = await settle_invoice_paid(
        session,
        invoice=invoice,
        provider=method,
        gateway_transaction_id=f"{method}-claim:{invoice.id}",
        actor_user_id=super_admin.id,
    )
    invoice.claim_status = "confirmed"
    invoice.claim_reviewed_by_user_id = super_admin.id
    invoice.claim_reviewed_at = datetime.now(UTC)
    invoice.claim_rejection_reason = None
    await log_audit(
        session,
        action="billing.invoice_claim_confirmed",
        actor_user_id=super_admin.id,
        organization_id=organization_id,
        target_type="subscription_invoice",
        target_id=invoice.id,
        details={
            "invoice_number": invoice.invoice_number,
            "method": method,
            "amount_piasters": invoice.amount_piasters,
            "transaction_reference": invoice.claim_reference,
        },
    )
    await session.commit()
    await session.refresh(invoice)
    return {**invoice_out(invoice), "settlement": result["status"]}


async def reject_invoice_claim(
    session: AsyncSession,
    *,
    super_admin: User,
    organization_id: uuid.UUID,
    invoice_id: uuid.UUID,
    reason: str,
) -> dict:
    """SUPER_ADMIN rejects with a reason; the invoice stays open
    and the reference is freed for a corrected resubmission."""
    _require_super_admin(super_admin)
    clean = (reason or "").strip()
    if not clean or len(clean) > 300:
        raise ApiError(
            422,
            "validation_error",
            "A rejection reason (1-300 characters) is required.",
        )
    invoice = await _pending_invoice_claim(
        session, organization_id, invoice_id
    )
    invoice.claim_status = "rejected"
    invoice.claim_reviewed_by_user_id = super_admin.id
    invoice.claim_reviewed_at = datetime.now(UTC)
    invoice.claim_rejection_reason = clean
    await log_audit(
        session,
        action="billing.invoice_claim_rejected",
        actor_user_id=super_admin.id,
        organization_id=organization_id,
        target_type="subscription_invoice",
        target_id=invoice.id,
        details={
            "invoice_number": invoice.invoice_number,
            "method": invoice.claim_method,
            "amount_piasters": invoice.amount_piasters,
            "transaction_reference": invoice.claim_reference,
            "reason": clean,
        },
    )
    await session.commit()
    await session.refresh(invoice)
    return invoice_out(invoice)


async def invoice_claim_screenshot(
    session: AsyncSession,
    *,
    super_admin: User,
    organization_id: uuid.UUID,
    invoice_id: uuid.UUID,
) -> tuple[bytes, str]:
    """Claim screenshot bytes: SUPER_ADMIN only (it can carry
    the platform destination + amounts)."""
    from app.storage import get_stored_file

    _require_super_admin(super_admin)
    invoice = await get_invoice(
        session, organization_id=organization_id, invoice_id=invoice_id
    )
    if not invoice.claim_screenshot_storage_key:
        raise ApiError(404, "not_found", "This claim has no screenshot.")
    found = await get_stored_file(
        session,
        organization_id=organization_id,
        storage_key=invoice.claim_screenshot_storage_key,
        kind="payment_screenshot",
        mime_type=invoice.claim_screenshot_mime_type,
    )
    if found is None:
        raise ApiError(404, "not_found", "Screenshot not found.")
    return found


async def payment_config_status(session: AsyncSession) -> dict:
    """SUPER_ADMIN money-config readiness in one read: platform
    destinations (masked, invalid-env visible), whether a real
    org-wide subscription price exists (grade plans price per
    student and a 0-price plan is NOT a price — neither counts),
    and the card rail state. Never invents a price."""
    from app import vodafone_cash as vc

    plans = (
        await session.execute(
            select(SubscriptionPlan).where(
                SubscriptionPlan.is_active.is_(True),
                SubscriptionPlan.grade_level.is_(None),
                SubscriptionPlan.price_monthly_piasters > 0,
            )
        )
    ).scalars().all()
    destinations = vc.platform_payment_config_status()
    from app.addons import addon_period_days, addon_price_piasters

    return {
        **destinations,
        "whatsapp_addon_price_configured": addon_price_piasters() > 0,
        "whatsapp_addon_price_piasters": (
            addon_price_piasters() or None
        ),
        "whatsapp_addon_period_days": addon_period_days(),
        "card_payments_enabled": settings.card_payments_enabled,
        "subscription_price_configured": bool(plans),
        "priced_org_wide_plans": [
            {
                "id": plan.id,
                "name": plan.name,
                "slug": plan.slug,
                "price_monthly_piasters": plan.price_monthly_piasters,
                "currency": plan.currency,
                "is_default": plan.is_default,
            }
            for plan in plans
        ],
        "ready_to_collect": bool(
            destinations["any_configured"] and plans
        ),
    }


async def list_pending_invoice_claims(
    session: AsyncSession, *, limit: int = 50
) -> list[dict]:
    """SUPER_ADMIN review queue: every invoice claim waiting for
    platform confirmation, oldest first, with the org name.
    Confirm/reject stay on the per-org endpoints."""
    rows = (
        await session.execute(
            select(SubscriptionInvoice, Organization.name)
            .join(
                Organization,
                Organization.id
                == SubscriptionInvoice.organization_id,
            )
            .where(
                SubscriptionInvoice.claim_status
                == "pending_confirmation",
                SubscriptionInvoice.status == "open",
            )
            .order_by(
                SubscriptionInvoice.claim_submitted_at.asc(),
                SubscriptionInvoice.created_at.asc(),
            )
            .limit(max(1, min(limit, 200)))
        )
    ).all()
    return [
        {
            **invoice_out(invoice),
            "organization_name": org_name,
            "claim_submitted_at": invoice.claim_submitted_at,
        }
        for invoice, org_name in rows
    ]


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
    now = now or datetime.now(UTC)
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
