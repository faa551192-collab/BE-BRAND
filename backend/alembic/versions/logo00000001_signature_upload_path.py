"""Signature phone-upload path (logo-upload fix batch).

Revision ID: logo00000001
Revises: dgate0000001
"""

import sqlalchemy as sa
from alembic import op

revision = "logo00000001"
down_revision = "dgate0000001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "organizations",
        sa.Column("signature_upload_path", sa.Text(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("organizations", "signature_upload_path")
