"""Vodafone Cash + InstaPay only (owner decision Dec 13, 2026).

Payments are ONLY the two manual rails — no card/Paymob (that
code stays dormant behind CARD_PAYMENTS_ENABLED=false).

- ``organizations.instapay_handle`` / ``instapay_link``: the
  owner's own InstaPay destination for student fees (same
  privacy as ``vodafone_cash_number``; NULL = not configured).
- ``payment_claims.method``: 'vodafone_cash' | 'instapay',
  NOT NULL, server default 'vodafone_cash'; existing claims are
  backfilled to 'vodafone_cash' (the only rail that existed).
- ``subscription_invoices.claim_*``: the org's manual claim for
  a subscription invoice (transfer to the PLATFORM's Vodafone
  Cash / InstaPay, env-configured), pending SUPER_ADMIN
  confirmation. A live (pending/confirmed) claim reference
  cannot back two invoices (partial unique index; a rejected
  claim frees its reference).

Revision ID: payrail00001
Revises: waorg0000001
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision: str = "payrail00001"
down_revision: Union[str, Sequence[str], None] = "waorg0000001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "organizations",
        sa.Column("instapay_handle", sa.Text(), nullable=True),
    )
    op.add_column(
        "organizations",
        sa.Column("instapay_link", sa.Text(), nullable=True),
    )

    op.add_column(
        "payment_claims",
        sa.Column(
            "method", sa.Text(), nullable=False,
            server_default="vodafone_cash",
        ),
    )
    # Backfill is implicit via the server default on existing
    # rows; make it explicit so the intent survives review.
    op.execute(
        "UPDATE payment_claims SET method = 'vodafone_cash' "
        "WHERE method IS NULL OR method = ''"
    )
    op.create_check_constraint(
        "ck_payment_claims_method_valid",
        "payment_claims",
        "method IN ('vodafone_cash', 'instapay')",
    )

    op.add_column(
        "subscription_invoices",
        sa.Column("claim_method", sa.Text(), nullable=True),
    )
    op.add_column(
        "subscription_invoices",
        sa.Column("claim_reference", sa.Text(), nullable=True),
    )
    op.add_column(
        "subscription_invoices",
        sa.Column("claim_status", sa.Text(), nullable=True),
    )
    op.add_column(
        "subscription_invoices",
        sa.Column(
            "claim_screenshot_storage_key", sa.Text(), nullable=True
        ),
    )
    op.add_column(
        "subscription_invoices",
        sa.Column(
            "claim_screenshot_mime_type", sa.Text(), nullable=True
        ),
    )
    op.add_column(
        "subscription_invoices",
        sa.Column(
            "claim_submitted_by_user_id", UUID(as_uuid=True),
            nullable=True,
        ),
    )
    op.add_column(
        "subscription_invoices",
        sa.Column(
            "claim_submitted_at",
            sa.DateTime(timezone=True), nullable=True,
        ),
    )
    op.add_column(
        "subscription_invoices",
        sa.Column(
            "claim_reviewed_by_user_id", UUID(as_uuid=True),
            nullable=True,
        ),
    )
    op.add_column(
        "subscription_invoices",
        sa.Column(
            "claim_reviewed_at",
            sa.DateTime(timezone=True), nullable=True,
        ),
    )
    op.add_column(
        "subscription_invoices",
        sa.Column(
            "claim_rejection_reason", sa.Text(), nullable=True
        ),
    )
    op.create_check_constraint(
        "ck_subscription_invoices_claim_method",
        "subscription_invoices",
        "claim_method IS NULL OR claim_method IN "
        "('vodafone_cash', 'instapay')",
    )
    op.create_check_constraint(
        "ck_subscription_invoices_claim_status",
        "subscription_invoices",
        "claim_status IS NULL OR claim_status IN "
        "('pending_confirmation', 'confirmed', 'rejected')",
    )
    op.create_foreign_key(
        "fk_subscription_invoices_claim_submitted_by",
        "subscription_invoices", "users",
        ["claim_submitted_by_user_id"], ["id"],
    )
    op.create_foreign_key(
        "fk_subscription_invoices_claim_reviewed_by",
        "subscription_invoices", "users",
        ["claim_reviewed_by_user_id"], ["id"],
    )
    # One live reference = at most one invoice claim (pending or
    # confirmed); rejected frees it for a corrected resubmission.
    op.execute(
        "CREATE UNIQUE INDEX "
        "uq_subscription_invoices_claim_reference_live "
        "ON subscription_invoices (claim_reference) "
        "WHERE claim_reference IS NOT NULL "
        "AND claim_status <> 'rejected'"
    )


def downgrade() -> None:
    op.execute(
        "DROP INDEX IF EXISTS "
        "uq_subscription_invoices_claim_reference_live"
    )
    op.drop_constraint(
        "fk_subscription_invoices_claim_reviewed_by",
        "subscription_invoices", type_="foreignkey",
    )
    op.drop_constraint(
        "fk_subscription_invoices_claim_submitted_by",
        "subscription_invoices", type_="foreignkey",
    )
    op.drop_constraint(
        "ck_subscription_invoices_claim_status",
        "subscription_invoices", type_="check",
    )
    op.drop_constraint(
        "ck_subscription_invoices_claim_method",
        "subscription_invoices", type_="check",
    )
    for column in (
        "claim_rejection_reason",
        "claim_reviewed_at",
        "claim_reviewed_by_user_id",
        "claim_submitted_at",
        "claim_submitted_by_user_id",
        "claim_screenshot_mime_type",
        "claim_screenshot_storage_key",
        "claim_status",
        "claim_reference",
        "claim_method",
    ):
        op.drop_column("subscription_invoices", column)
    op.drop_constraint(
        "ck_payment_claims_method_valid",
        "payment_claims", type_="check",
    )
    op.drop_column("payment_claims", "method")
    op.drop_column("organizations", "instapay_link")
    op.drop_column("organizations", "instapay_handle")
