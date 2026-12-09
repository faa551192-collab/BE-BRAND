"""phase f payment intents table

Revision ID: b3c4d5e6f7a8
Revises: 7f3e2a1b9c4d
Create Date: 2026-12-09

Phase F — Payments (Paymob):
- New ``payment_intents`` table: one row per online checkout
  attempt (gateway order id, transaction id, status, payment URL,
  last webhook payload). The money itself is recorded ONLY as an
  append-only Payment row (created by the webhook handler); this
  table is bookkeeping, never money.
- Tenant table: RLS policy (org = session org, or the platform
  sentinel) + FORCE ROW LEVEL SECURITY, same pattern as Phase 15.
  The app_org_id() helper comes from the Phase 15 migration, which
  always runs before this one.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

# revision identifiers, used by Alembic.
revision: str = "b3c4d5e6f7a8"
down_revision: Union[str, Sequence[str], None] = "7f3e2a1b9c4d"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SENTINEL = "00000000-0000-0000-0000-000000000000"


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "payment_intents",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("organization_id", sa.UUID(), nullable=False),
        sa.Column("fee_id", sa.UUID(), nullable=False),
        sa.Column("student_id", sa.UUID(), nullable=False),
        sa.Column("amount", sa.Integer(), nullable=False),
        sa.Column(
            "currency", sa.Text(), nullable=False, server_default="EGP"
        ),
        sa.Column(
            "gateway", sa.Text(), nullable=False, server_default="paymob"
        ),
        sa.Column("gateway_order_id", sa.Text(), nullable=True),
        sa.Column("gateway_transaction_id", sa.Text(), nullable=True),
        sa.Column(
            "status", sa.Text(), nullable=False, server_default="pending"
        ),
        sa.Column("payment_url", sa.Text(), nullable=True),
        sa.Column("requested_by_user_id", sa.UUID(), nullable=True),
        sa.Column("webhook_payload", JSONB(), nullable=True),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            name="fk_payment_intents_organization",
        ),
        sa.ForeignKeyConstraint(
            ["fee_id", "organization_id"],
            ["fees.id", "fees.organization_id"],
            name="fk_payment_intents_fee",
        ),
        sa.ForeignKeyConstraint(
            ["student_id", "organization_id"],
            ["students.id", "students.organization_id"],
            name="fk_payment_intents_student",
        ),
        sa.ForeignKeyConstraint(
            ["requested_by_user_id"],
            ["users.id"],
            name="fk_payment_intents_user",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_payment_intents"),
        sa.UniqueConstraint(
            "id", "organization_id", name="uq_payment_intents_id_org"
        ),
        sa.UniqueConstraint(
            "gateway",
            "gateway_order_id",
            name="uq_payment_intents_gateway_order",
        ),
        sa.CheckConstraint(
            "amount > 0", name="ck_payment_intents_amount_positive"
        ),
        sa.CheckConstraint(
            "status IN ('pending', 'succeeded', 'failed', 'cancelled')",
            name="ck_payment_intents_status",
        ),
    )
    op.create_index(
        "ix_payment_intents_org_status",
        "payment_intents",
        ["organization_id", "status"],
    )
    op.create_index(
        "ix_payment_intents_gateway_order_id",
        "payment_intents",
        ["gateway_order_id"],
    )
    op.execute(
        f"""
        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM pg_policies
                WHERE schemaname = 'public'
                  AND tablename = 'payment_intents'
                  AND policyname = 'payment_intents_tenant_isolation'
            ) THEN
                CREATE POLICY payment_intents_tenant_isolation
                    ON payment_intents
                    USING (organization_id = app_org_id()
                           OR app_org_id() = '{_SENTINEL}'::uuid)
                    WITH CHECK (organization_id = app_org_id()
                                OR app_org_id() = '{_SENTINEL}'::uuid);
            END IF;
        END $$;
        """
    )
    op.execute("ALTER TABLE payment_intents ENABLE ROW LEVEL SECURITY;")
    op.execute("ALTER TABLE payment_intents FORCE ROW LEVEL SECURITY;")


def downgrade() -> None:
    """Downgrade schema."""
    op.execute(
        "DROP POLICY IF EXISTS payment_intents_tenant_isolation "
        "ON payment_intents;"
    )
    op.execute("ALTER TABLE payment_intents DISABLE ROW LEVEL SECURITY;")
    op.drop_index(
        "ix_payment_intents_gateway_order_id", table_name="payment_intents"
    )
    op.drop_index(
        "ix_payment_intents_org_status", table_name="payment_intents"
    )
    op.drop_table("payment_intents")
