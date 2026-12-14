"""WhatsApp automation paid add-on (owner decision Dec 14, 2026).

Manual wa.me sending is included free for every organization.
AUTOMATIC WhatsApp sending is an optional paid add-on per org,
activated only after a platform admin confirms a Vodafone Cash /
InstaPay payment claim.

- ``subscription_invoices.kind``: 'subscription' (default; every
  existing row) or 'whatsapp_addon'. Settlement branches on it —
  an add-on invoice never renews the main subscription, and only a
  confirmed manual-rail claim may settle it.
  ``addon_period_days`` snapshots the period bought at issue time.
- ``organization_addon_entitlements``: one row per org+add-on with
  the paid period (active is derived: current_period_end > now)
  and the invoice that bought the latest extension. Tenant table:
  Phase 15 RLS policy + FORCE, listed in tests/test_rls.py.

No entitlement is backfilled: nobody is grandfathered into paid
automation by this migration (manual wa.me keeps working for all).

Revision ID: waaddon00001
Revises: phasea000001
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision: str = "waaddon00001"
down_revision: Union[str, Sequence[str], None] = "phasea000001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SENTINEL = "00000000-0000-0000-0000-000000000000"
_TABLE = "organization_addon_entitlements"


def upgrade() -> None:
    op.add_column(
        "subscription_invoices",
        sa.Column(
            "kind", sa.Text(), nullable=False,
            server_default="subscription",
        ),
    )
    op.add_column(
        "subscription_invoices",
        sa.Column("addon_period_days", sa.Integer(), nullable=True),
    )
    op.create_check_constraint(
        "ck_subscription_invoices_kind",
        "subscription_invoices",
        "kind IN ('subscription', 'whatsapp_addon')",
    )
    op.create_check_constraint(
        "ck_subscription_invoices_addon_period",
        "subscription_invoices",
        "addon_period_days IS NULL OR addon_period_days > 0",
    )

    op.create_table(
        _TABLE,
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
        sa.Column("addon_key", sa.Text(), nullable=False),
        sa.Column(
            "current_period_start", sa.DateTime(timezone=True),
            nullable=True,
        ),
        sa.Column(
            "current_period_end", sa.DateTime(timezone=True),
            nullable=True,
        ),
        sa.Column("last_invoice_id", UUID(as_uuid=True), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "id", "organization_id",
            name="uq_org_addon_entitlements_id_org",
        ),
        sa.UniqueConstraint(
            "organization_id", "addon_key",
            name="uq_org_addon_entitlements_org_key",
        ),
        sa.CheckConstraint(
            "addon_key IN ('whatsapp_automation')",
            name="ck_org_addon_entitlements_key",
        ),
        sa.CheckConstraint(
            "current_period_start IS NULL "
            "OR current_period_end IS NULL "
            "OR current_period_end > current_period_start",
            name="ck_org_addon_entitlements_period",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"], ["organizations.id"],
            name="fk_org_addon_entitlements_organization",
        ),
        sa.ForeignKeyConstraint(
            ["last_invoice_id", "organization_id"],
            ["subscription_invoices.id",
             "subscription_invoices.organization_id"],
            name="fk_org_addon_entitlements_invoice",
        ),
    )
    op.create_index(
        "ix_organization_addon_entitlements_organization_id",
        _TABLE, ["organization_id"],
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
                  AND tablename = '{_TABLE}'
                  AND policyname = '{_TABLE}_tenant_isolation'
            ) THEN
                CREATE POLICY {_TABLE}_tenant_isolation
                    ON {_TABLE}
                    USING ({using})
                    WITH CHECK ({using});
            END IF;
        END $$;
        """
    )
    op.execute(f"ALTER TABLE {_TABLE} ENABLE ROW LEVEL SECURITY;")
    op.execute(f"ALTER TABLE {_TABLE} FORCE ROW LEVEL SECURITY;")


def downgrade() -> None:
    op.execute(
        f"DROP POLICY IF EXISTS {_TABLE}_tenant_isolation ON {_TABLE};"
    )
    op.execute(f"ALTER TABLE {_TABLE} DISABLE ROW LEVEL SECURITY;")
    op.drop_table(_TABLE)
    op.drop_constraint(
        "ck_subscription_invoices_addon_period",
        "subscription_invoices", type_="check",
    )
    op.drop_constraint(
        "ck_subscription_invoices_kind",
        "subscription_invoices", type_="check",
    )
    op.drop_column("subscription_invoices", "addon_period_days")
    op.drop_column("subscription_invoices", "kind")
