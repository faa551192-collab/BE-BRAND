"""Exam lifecycle status (Phase 3.5 Batch B).

Adds exams.status draft/published/scheduled. Existing exams were
visible immediately on creation, so they backfill to 'published' —
no existing exam disappears from students on upgrade.

Revision ID: examstatus0001
Revises: fix300000001
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "examstatus0001"
down_revision: Union[str, Sequence[str], None] = "fix300000001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "exams",
        sa.Column(
            "status", sa.Text(), nullable=False,
            server_default="published",
        ),
    )
    op.create_check_constraint(
        "ck_exams_status_valid", "exams",
        "status IN ('draft', 'published', 'scheduled')",
    )


def downgrade() -> None:
    op.drop_constraint("ck_exams_status_valid", "exams", type_="check")
    op.drop_column("exams", "status")
