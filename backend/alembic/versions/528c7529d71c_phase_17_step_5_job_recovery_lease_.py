"""phase 17 step 5 job recovery lease columns

Revision ID: 528c7529d71c
Revises: ed3cdc9f9299
Create Date: 2026-12-09

Phase 17 Step 5 — background-job recovery (reaper) + hosted Redis
wiring:
- ``background_jobs.lease_expires_at``: the worker's lease on a
  ``running`` job. While a job runs, the worker renews the lease
  every 30s (heartbeat); if the worker process dies, the lease
  expires and the reaper may recover the job. NULL on rows created
  before this migration (and on jobs that never started) — the
  reaper treats those by ``updated_at`` age instead.
- ``background_jobs.last_heartbeat_at``: when the worker last
  renewed the lease — the observable proof the worker is alive.
- Index on (status, lease_expires_at) so the reaper's "stuck
  running jobs" scan is an index lookup, not a table scan.
- No RLS change: the columns live on the existing tenant table.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "528c7529d71c"
down_revision: Union[str, Sequence[str], None] = "ed3cdc9f9299"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column(
        "background_jobs",
        sa.Column("lease_expires_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "background_jobs",
        sa.Column("last_heartbeat_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index(
        "ix_background_jobs_stuck",
        "background_jobs",
        ["status", "lease_expires_at"],
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index("ix_background_jobs_stuck", table_name="background_jobs")
    op.drop_column("background_jobs", "last_heartbeat_at")
    op.drop_column("background_jobs", "lease_expires_at")
