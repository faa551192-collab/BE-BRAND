"""phase 17 step 4 paymob verification + webhook hardening

Revision ID: e7a8b9c0d1e2
Revises: d4e2cea3b2f9
Create Date: 2026-12-09

Phase 17 Step 4 — Paymob verification + hardening. See
docs/PHASE17_STEP4_PAYMOB.md; terms are explained there at first
use.

What changes:
- New ``webhook_events`` table: one row per received gateway
  webhook (raw payload, signature result, processing outcome,
  last-seen transaction state). Partial unique index on
  (gateway, gateway_transaction_id) WHERE signature_valid, so a
  forged delivery can never squat on a real transaction id and a
  verified delivery can never be stored twice. Tenant table: RLS
  policy mirroring audit_logs (org = session org, or the platform
  sentinel, or organization_id IS NULL for webhooks that cannot be
  tied to an org yet) + FORCE ROW LEVEL SECURITY.
- ``payment_intents`` status vocabulary grows 'needs_review': the
  money's state is unclear (amount mismatch, or Paymob's own
  records disagree with the webhook), so a human must look before
  anything is recorded. No existing rows use the new value.

Downgrade: drops the webhook_events table (and its policy) and
restores the old payment_intents status check. Rows held as
'needs_review' are normalized to 'failed' first — the old
vocabulary has no equivalent, and recreating the check over a
'needs_review' row would fail.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

# revision identifiers, used by Alembic.
revision: str = "e7a8b9c0d1e2"
down_revision: Union[str, Sequence[str], None] = "d4e2cea3b2f9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SENTINEL = "00000000-0000-0000-0000-000000000000"
_OLD_STATUSES = "'pending', 'succeeded', 'failed', 'cancelled'"
_NEW_STATUSES = (
    "'pending', 'succeeded', 'failed', 'cancelled', 'needs_review'"
)


def _set_platform_context() -> None:
    """Let this migration see every tenant row (Phase 15 pattern:
    FORCE RLS hides rows from a context-less connection — without
    this, the downgrade's UPDATE below would match zero rows and
    the old check would fail on leftover 'needs_review' rows)."""
    op.execute(
        "SELECT set_config("
        "'app.current_org_id', "
        f"'{_SENTINEL}', false)"
    )


def upgrade() -> None:
    """Upgrade schema."""
    _set_platform_context()
    op.create_table(
        "webhook_events",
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
        sa.Column("organization_id", sa.UUID(), nullable=True),
        sa.Column("gateway", sa.Text(), nullable=False),
        sa.Column("gateway_transaction_id", sa.Text(), nullable=True),
        sa.Column("gateway_order_id", sa.Text(), nullable=True),
        sa.Column(
            "raw_payload",
            JSONB(),
            nullable=False,
            server_default="{}",
        ),
        sa.Column(
            "signature_valid",
            sa.Boolean(),
            nullable=False,
            server_default="false",
        ),
        sa.Column(
            "outcome",
            sa.Text(),
            nullable=False,
            server_default="received",
        ),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("last_success", sa.Boolean(), nullable=True),
        sa.Column("last_pending", sa.Boolean(), nullable=True),
        sa.Column("last_is_refunded", sa.Boolean(), nullable=True),
        sa.Column("last_is_voided", sa.Boolean(), nullable=True),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            name="fk_webhook_events_organization",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_webhook_events"),
    )
    # Partial unique index: only verified deliveries are unique per
    # transaction id — a forged delivery can never block the real one.
    op.create_index(
        "uq_webhook_events_gateway_transaction",
        "webhook_events",
        ["gateway", "gateway_transaction_id"],
        unique=True,
        postgresql_where=sa.text("signature_valid"),
    )
    op.create_index(
        "ix_webhook_events_org_created",
        "webhook_events",
        ["organization_id", "created_at"],
    )
    op.create_index(
        "ix_webhook_events_gateway_order_id",
        "webhook_events",
        ["gateway_order_id"],
    )
    op.execute(
        f"""
        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM pg_policies
                WHERE schemaname = 'public'
                  AND tablename = 'webhook_events'
                  AND policyname = 'webhook_events_tenant_isolation'
            ) THEN
                CREATE POLICY webhook_events_tenant_isolation
                    ON webhook_events
                    USING (organization_id = app_org_id()
                           OR app_org_id() = '{_SENTINEL}'::uuid
                           OR organization_id IS NULL)
                    WITH CHECK (organization_id = app_org_id()
                                OR app_org_id() = '{_SENTINEL}'::uuid
                                OR organization_id IS NULL);
            END IF;
        END $$;
        """
    )
    op.execute("ALTER TABLE webhook_events ENABLE ROW LEVEL SECURITY;")
    op.execute("ALTER TABLE webhook_events FORCE ROW LEVEL SECURITY;")
    # 'needs_review' joins the payment-intent status vocabulary.
    op.drop_constraint(
        "ck_payment_intents_status",
        "payment_intents",
        type_="check",
    )
    op.create_check_constraint(
        "ck_payment_intents_status",
        "payment_intents",
        sa.text(f"status IN ({_NEW_STATUSES})"),
    )


def downgrade() -> None:
    """Downgrade schema."""
    _set_platform_context()
    op.drop_constraint(
        "ck_payment_intents_status",
        "payment_intents",
        type_="check",
    )
    # Rows held for review have no equivalent in the old vocabulary:
    # normalize them to 'failed' (the closest old value — "no money
    # recorded") BEFORE the old check is recreated, or the ADD
    # CONSTRAINT fails on those rows (caught by the RLS round-trip
    # test: Step 4 tests leave needs_review rows behind).
    op.execute(
        "UPDATE payment_intents SET status = 'failed' "
        "WHERE status = 'needs_review'"
    )
    op.create_check_constraint(
        "ck_payment_intents_status",
        "payment_intents",
        sa.text(f"status IN ({_OLD_STATUSES})"),
    )
    op.execute(
        "DROP POLICY IF EXISTS webhook_events_tenant_isolation "
        "ON webhook_events;"
    )
    op.execute("ALTER TABLE webhook_events DISABLE ROW LEVEL SECURITY;")
    op.drop_index(
        "ix_webhook_events_gateway_order_id", table_name="webhook_events"
    )
    op.drop_index(
        "ix_webhook_events_org_created", table_name="webhook_events"
    )
    op.drop_index(
        "uq_webhook_events_gateway_transaction",
        table_name="webhook_events",
    )
    op.drop_table("webhook_events")
