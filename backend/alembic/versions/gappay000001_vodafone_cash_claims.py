"""Payment privacy + Vodafone Cash (owner decision Dec 12, 2026).

- ``organizations.vodafone_cash_number``: the owner's own Vodafone
  Cash number (owner-set; NULL until he sets it).
- ``payment_claims``: student/parent Vodafone Cash claims pending
  owner confirmation. Tenant table: Phase 15 RLS policy + FORCE,
  listed in tests/test_rls.py TENANT_TABLES. Partial unique index
  stops one transaction reference backing two live claims.
- ``stored_files`` kind check gains 'payment_screenshot' (optional
  claim screenshot bytes, same DB-storage pattern as logo/photo).

Revision ID: gappay000001
Revises: gap00000001
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision: str = "gappay000001"
down_revision: Union[str, Sequence[str], None] = "gap00000001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SENTINEL = "00000000-0000-0000-0000-000000000000"


def upgrade() -> None:
    op.add_column(
        "organizations",
        sa.Column("vodafone_cash_number", sa.Text(), nullable=True),
    )
    op.create_table(
        "payment_claims",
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
        sa.Column("fee_id", UUID(as_uuid=True), nullable=False),
        sa.Column("student_id", UUID(as_uuid=True), nullable=False),
        sa.Column("submitted_by_user_id", UUID(as_uuid=True), nullable=False),
        sa.Column("amount_piasters", sa.Integer(), nullable=False),
        sa.Column("transaction_reference", sa.Text(), nullable=False),
        sa.Column("screenshot_storage_key", sa.Text(), nullable=True),
        sa.Column("screenshot_mime_type", sa.Text(), nullable=True),
        sa.Column(
            "status", sa.Text(), nullable=False,
            server_default="pending_confirmation",
        ),
        sa.Column("reviewed_by_user_id", UUID(as_uuid=True), nullable=True),
        sa.Column(
            "reviewed_at", sa.DateTime(timezone=True), nullable=True
        ),
        sa.Column("rejection_reason", sa.Text(), nullable=True),
        sa.Column("payment_id", UUID(as_uuid=True), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "id", "organization_id", name="uq_payment_claims_id_org"
        ),
        sa.CheckConstraint(
            "amount_piasters > 0",
            name="ck_payment_claims_amount_positive",
        ),
        sa.CheckConstraint(
            "status IN ('pending_confirmation', 'confirmed', 'rejected')",
            name="ck_payment_claims_status_valid",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"], ["organizations.id"],
            name="fk_payment_claims_organization",
        ),
        sa.ForeignKeyConstraint(
            ["fee_id", "organization_id"],
            ["fees.id", "fees.organization_id"],
            name="fk_payment_claims_fee_org",
        ),
        sa.ForeignKeyConstraint(
            ["student_id", "organization_id"],
            ["students.id", "students.organization_id"],
            name="fk_payment_claims_student_org",
        ),
        sa.ForeignKeyConstraint(
            ["submitted_by_user_id"], ["users.id"],
            name="fk_payment_claims_submitted_by",
        ),
        sa.ForeignKeyConstraint(
            ["reviewed_by_user_id"], ["users.id"],
            name="fk_payment_claims_reviewed_by",
        ),
        sa.ForeignKeyConstraint(
            ["payment_id"], ["payments.id"],
            name="fk_payment_claims_payment",
        ),
    )
    op.create_index(
        "ix_payment_claims_organization_id", "payment_claims",
        ["organization_id"],
    )
    op.create_index(
        "ix_payment_claims_fee_id", "payment_claims", ["fee_id"]
    )
    op.create_index(
        "ix_payment_claims_student_id", "payment_claims", ["student_id"]
    )
    op.create_index(
        "ix_payment_claims_org_status", "payment_claims",
        ["organization_id", "status"],
    )
    # One transaction reference = at most one live (pending or
    # confirmed) claim per org; rejected frees the reference.
    op.execute(
        "CREATE UNIQUE INDEX uq_payment_claims_org_reference_live "
        "ON payment_claims (organization_id, transaction_reference) "
        "WHERE status <> 'rejected'"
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
                  AND tablename = 'payment_claims'
                  AND policyname = 'payment_claims_tenant_isolation'
            ) THEN
                CREATE POLICY payment_claims_tenant_isolation
                    ON payment_claims
                    USING ({using})
                    WITH CHECK ({using});
            END IF;
        END $$;
        """
    )
    op.execute(
        "ALTER TABLE payment_claims ENABLE ROW LEVEL SECURITY;"
    )
    op.execute(
        "ALTER TABLE payment_claims FORCE ROW LEVEL SECURITY;"
    )
    op.execute(
        "ALTER TABLE stored_files DROP CONSTRAINT ck_stored_files_kind"
    )
    op.execute(
        "ALTER TABLE stored_files ADD CONSTRAINT ck_stored_files_kind "
        "CHECK (kind IN ('logo', 'signature', 'student_photo', "
        "'homework', 'payment_screenshot'))"
    )


def downgrade() -> None:
    # Rows written under the new schema must not block the old CHECK
    # (same rule as mono00000001 downgrade; Wave 2A full-suite run).
    op.execute(
        "DELETE FROM stored_files WHERE kind = 'payment_screenshot'"
    )
    op.execute(
        "ALTER TABLE stored_files DROP CONSTRAINT ck_stored_files_kind"
    )
    op.execute(
        "ALTER TABLE stored_files ADD CONSTRAINT ck_stored_files_kind "
        "CHECK (kind IN ('logo', 'signature', 'student_photo', "
        "'homework'))"
    )
    op.execute(
        "DROP POLICY IF EXISTS payment_claims_tenant_isolation "
        "ON payment_claims;"
    )
    op.execute(
        "ALTER TABLE payment_claims DISABLE ROW LEVEL SECURITY;"
    )
    op.drop_table("payment_claims")
    op.drop_column("organizations", "vodafone_cash_number")
