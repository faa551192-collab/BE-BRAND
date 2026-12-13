"""Upload cost control: subscription_plans.max_storage_mb.

Nullable: NULL = unlimited (all existing plans keep working);
trial orgs are unlimited regardless. Enforced byte-accurately in
app/subscriptions.check_storage_limit via app/storage.py.

Revision ID: stor00000001
Revises: sec130000001
"""

import sqlalchemy as sa
from alembic import op

revision = "stor00000001"
down_revision = "sec130000001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "subscription_plans",
        sa.Column("max_storage_mb", sa.Integer(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("subscription_plans", "max_storage_mb")
