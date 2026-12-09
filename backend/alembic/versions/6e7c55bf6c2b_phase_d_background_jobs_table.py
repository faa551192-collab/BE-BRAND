"""phase d background jobs table

Revision ID: 6e7c55bf6c2b
Revises: c4d8f2a91b63
Create Date: 2026-12-09

Phase D — Background jobs (Redis queue):
- New ``background_jobs`` table: one row per queued unit of work
  (status queued → running → succeeded, or failed = dead-letter
  after all retries, with the error kept on the row).
- The table is a tenant table, so it gets the same RLS treatment as
  the Phase 15 tables: one policy (org = session org, or the platform
  sentinel) + FORCE ROW LEVEL SECURITY. The app_org_id() helper comes
  from the Phase 15 migration, which always runs before this one.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

# revision identifiers, used by Alembic.
revision: str = "6e7c55bf6c2b"
down_revision: Union[str, Sequence[str], None] = "c4d8f2a91b63"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SENTINEL = "00000000-0000-0000-0000-000000000000"


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "background_jobs",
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
        sa.Column("requested_by_user_id", sa.UUID(), nullable=True),
        sa.Column("job_name", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False, server_default="queued"),
        sa.Column(
            "payload", JSONB(), nullable=False, server_default="{}"
        ),
        sa.Column("result", JSONB(), nullable=True),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.ForeignKeyConstraint(
            ["organization_id"], ["organizations.id"], name="fk_jobs_organization"
        ),
        sa.ForeignKeyConstraint(
            ["requested_by_user_id"], ["users.id"], name="fk_jobs_user"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_background_jobs"),
        sa.UniqueConstraint(
            "id", "organization_id", name="uq_background_jobs_id_org"
        ),
        sa.CheckConstraint("attempts >= 0", name="ck_jobs_attempts_non_negative"),
        sa.CheckConstraint(
            "status IN ('queued', 'running', 'succeeded', 'failed')",
            name="ck_jobs_status",
        ),
    )
    op.create_index(
        "ix_background_jobs_org_status",
        "background_jobs",
        ["organization_id", "status"],
    )
    op.create_index(
        "ix_background_jobs_organization_id",
        "background_jobs",
        ["organization_id"],
    )
    # RLS (same pattern as Phase 15): only the job's org — or the
    # platform sentinel — can see a row. Rows with no org are visible
    # to the sentinel only.
    op.execute(
        f"""
        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM pg_policies
                WHERE schemaname = 'public'
                  AND tablename = 'background_jobs'
                  AND policyname = 'background_jobs_tenant_isolation'
            ) THEN
                CREATE POLICY background_jobs_tenant_isolation
                    ON background_jobs
                    USING (organization_id = app_org_id()
                           OR app_org_id() = '{_SENTINEL}'::uuid)
                    WITH CHECK (organization_id = app_org_id()
                                OR app_org_id() = '{_SENTINEL}'::uuid);
            END IF;
        END $$;
        """
    )
    op.execute("ALTER TABLE background_jobs ENABLE ROW LEVEL SECURITY;")
    op.execute("ALTER TABLE background_jobs FORCE ROW LEVEL SECURITY;")


def downgrade() -> None:
    """Downgrade schema."""
    op.execute(
        "DROP POLICY IF EXISTS background_jobs_tenant_isolation "
        "ON background_jobs;"
    )
    op.execute("ALTER TABLE background_jobs DISABLE ROW LEVEL SECURITY;")
    op.drop_index("ix_background_jobs_organization_id", table_name="background_jobs")
    op.drop_index("ix_background_jobs_org_status", table_name="background_jobs")
    op.drop_table("background_jobs")
