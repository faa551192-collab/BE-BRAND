"""phase 17 step 1b per-org configurable pricing

Revision ID: ed3cdc9f9299
Revises: e7a8b9c0d1e2
Create Date: 2026-12-09

Phase 17 Step 1b — per-organization configurable pricing (owner
decision Dec 9, 22:03, correcting Step 1). See
docs/PHASE17_STEP1B_PER_ORG_PRICING.md; terms are explained there
at first use.

What changes:
- ``organizations`` gains three nullable price columns,
  ``price_prep1_piasters`` / ``price_prep2_piasters`` /
  ``price_prep3_piasters`` (integer piasters; NULL = no override,
  the fee default falls back to the platform default grade-plan
  price — 130 EGP for Prep 1/2, 150 EGP for Prep 3). Each column
  carries a CHECK (NULL or > 0): a derived fee amount of 0 or
  less is never valid. Existing orgs get NULL on all three, so
  their fee defaults are unchanged (platform default).

Downgrade: drops the three columns (and their checks). No data
is lost that cannot be re-entered: the values are org settings,
not money already charged — charged money lives on Fee rows,
which this migration never touches.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "ed3cdc9f9299"
down_revision: Union[str, Sequence[str], None] = "e7a8b9c0d1e2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column(
        "organizations",
        sa.Column("price_prep1_piasters", sa.Integer(), nullable=True),
    )
    op.add_column(
        "organizations",
        sa.Column("price_prep2_piasters", sa.Integer(), nullable=True),
    )
    op.add_column(
        "organizations",
        sa.Column("price_prep3_piasters", sa.Integer(), nullable=True),
    )
    op.create_check_constraint(
        "ck_organizations_price_prep1_positive",
        "organizations",
        sa.text(
            "price_prep1_piasters IS NULL OR price_prep1_piasters > 0"
        ),
    )
    op.create_check_constraint(
        "ck_organizations_price_prep2_positive",
        "organizations",
        sa.text(
            "price_prep2_piasters IS NULL OR price_prep2_piasters > 0"
        ),
    )
    op.create_check_constraint(
        "ck_organizations_price_prep3_positive",
        "organizations",
        sa.text(
            "price_prep3_piasters IS NULL OR price_prep3_piasters > 0"
        ),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint(
        "ck_organizations_price_prep3_positive",
        "organizations",
        type_="check",
    )
    op.drop_constraint(
        "ck_organizations_price_prep2_positive",
        "organizations",
        type_="check",
    )
    op.drop_constraint(
        "ck_organizations_price_prep1_positive",
        "organizations",
        type_="check",
    )
    op.drop_column("organizations", "price_prep3_piasters")
    op.drop_column("organizations", "price_prep2_piasters")
    op.drop_column("organizations", "price_prep1_piasters")
