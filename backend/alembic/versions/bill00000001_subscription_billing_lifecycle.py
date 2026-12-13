"""Subscription billing lifecycle (Dec 13 money audit).

- subscriptions.cancel_at_period_end: cancel keeps access until the
  trial/paid anchor, then effectively cancelled (live computation).
- subscriptions (id, organization_id) unique: composite-FK target.
- subscription_invoices: platform-subscription bills/receipts,
  Paymob checkout + settlement ids, idempotency key. Tenant table:
  RLS policy + FORCE, listed in tests/test_rls.py TENANT_TABLES.
- payment_intents.idempotency_key: retried fee checkout returns the
  original intent instead of a second payable checkout.

Revision ID: bill00000001
Revises: stor00000001
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision: str = "bill00000001"
down_revision: Union[str, Sequence[str], None] = "stor00000001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SENTINEL = "00000000-0000-0000-0000-000000000000"


def upgrade() -> None:
    op.add_column(
        "subscriptions",
        sa.Column(
            "cancel_at_period_end",
            sa.Boolean(),
            nullable=False,
            server_default="false",
        ),
    )
    op.create_unique_constraint(
        "uq_subscriptions_id_org",
        "subscriptions",
        ["id", "organization_id"],
    )
    op.add_column(
        "payment_intents",
        sa.Column("idempotency_key", sa.Text(), nullable=True),
    )
    op.create_unique_constraint(
        "uq_payment_intents_idempotency_key",
        "payment_intents",
        ["idempotency_key"],
    )
    op.create_table(
        "subscription_invoices",
        sa.Column("id", UUID(as_uuid=True), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True),
            server_default=sa.text("now()"), nullable=False,
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True),
            server_default=sa.text("now()"), nullable=False,
        ),
        sa.Column("organization_id", UUID(as_uuid=True), nullable=False),
        sa.Column("subscription_id", UUID(as_uuid=True), nullable=False),
        sa.Column("plan_id", UUID(as_uuid=True), nullable=True),
        sa.Column("plan_name", sa.Text(), nullable=True),
        sa.Column("invoice_number", sa.Text(), nullable=False),
        sa.Column("amount_piasters", sa.Integer(), nullable=False),
        sa.Column(
            "currency", sa.Text(), nullable=False, server_default="EGP"
        ),
        sa.Column(
            "status", sa.Text(), nullable=False, server_default="open"
        ),
        sa.Column("provider", sa.Text(), nullable=True),
        sa.Column("period_start", sa.DateTime(timezone=True), nullable=True),
        sa.Column("period_end", sa.DateTime(timezone=True), nullable=True),
        sa.Column("due_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("paid_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("gateway", sa.Text(), nullable=True),
        sa.Column("gateway_order_id", sa.Text(), nullable=True),
        sa.Column("gateway_transaction_id", sa.Text(), nullable=True),
        sa.Column("payment_url", sa.Text(), nullable=True),
        sa.Column("idempotency_key", sa.Text(), nullable=True),
        sa.Column("created_by_user_id", UUID(as_uuid=True), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "id", "organization_id",
            name="uq_subscription_invoices_id_org",
        ),
        sa.UniqueConstraint(
            "invoice_number", name="uq_subscription_invoices_number"
        ),
        sa.UniqueConstraint(
            "idempotency_key",
            name="uq_subscription_invoices_idempotency_key",
        ),
        sa.CheckConstraint(
            "amount_piasters > 0",
            name="ck_subscription_invoices_amount_positive",
        ),
        sa.CheckConstraint(
            "status IN ('open', 'paid', 'void')",
            name="ck_subscription_invoices_status",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"], ["organizations.id"],
            name="fk_subscription_invoices_organization",
        ),
        sa.ForeignKeyConstraint(
            ["subscription_id", "organization_id"],
            ["subscriptions.id", "subscriptions.organization_id"],
            name="fk_subscription_invoices_subscription",
        ),
        sa.ForeignKeyConstraint(
            ["plan_id"], ["subscription_plans.id"],
            name="fk_subscription_invoices_plan",
        ),
        sa.ForeignKeyConstraint(
            ["created_by_user_id"], ["users.id"],
            name="fk_subscription_invoices_created_by",
        ),
    )
    op.create_index(
        "ix_subscription_invoices_organization_id",
        "subscription_invoices", ["organization_id"],
    )
    op.create_index(
        "ix_subscription_invoices_subscription_id",
        "subscription_invoices", ["subscription_id"],
    )
    op.create_index(
        "ix_subscription_invoices_org_status",
        "subscription_invoices", ["organization_id", "status"],
    )
    op.execute(
        "CREATE UNIQUE INDEX uq_subscription_invoices_gateway_order "
        "ON subscription_invoices (gateway, gateway_order_id) "
        "WHERE gateway_order_id IS NOT NULL"
    )
    op.execute(
        "CREATE UNIQUE INDEX "
        "uq_subscription_invoices_gateway_transaction "
        "ON subscription_invoices (gateway, gateway_transaction_id) "
        "WHERE gateway_transaction_id IS NOT NULL"
    )
    using = (
        "organization_id = app_org_id() "
        f"OR app_org_id() = '{_SENTINEL}'::uuid"
    )
    op.execute(
        f"""
        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM pg_policies
                WHERE schemaname = 'public'
                  AND tablename = 'subscription_invoices'
                  AND policyname =
                    'subscription_invoices_tenant_isolation'
            ) THEN
                CREATE POLICY subscription_invoices_tenant_isolation
                    ON subscription_invoices
                    USING ({using})
                    WITH CHECK ({using});
            END IF;
        END $$;
        """
    )
    op.execute(
        "ALTER TABLE subscription_invoices ENABLE ROW LEVEL SECURITY;"
    )
    op.execute(
        "ALTER TABLE subscription_invoices FORCE ROW LEVEL SECURITY;"
    )


def downgrade() -> None:
    op.execute(
        "DROP POLICY IF EXISTS "
        "subscription_invoices_tenant_isolation "
        "ON subscription_invoices;"
    )
    op.execute(
        "ALTER TABLE subscription_invoices DISABLE ROW LEVEL SECURITY;"
    )
    op.drop_table("subscription_invoices")
    op.drop_constraint(
        "uq_payment_intents_idempotency_key",
        "payment_intents",
        type_="unique",
    )
    op.drop_column("payment_intents", "idempotency_key")
    op.drop_constraint(
        "uq_subscriptions_id_org", "subscriptions", type_="unique"
    )
    op.drop_column("subscriptions", "cancel_at_period_end")
