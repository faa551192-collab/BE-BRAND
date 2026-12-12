"""Retention (owner spec Dec 12): homework month closures.

One row per (group, month) whose homework is closed/archived — see
app/retention.py. Tenant table: Phase 15 RLS policy + FORCE, listed
in tests/test_rls.py TENANT_TABLES.

Also merges the two gap-wave heads (gappay000001 payments,
gaphw0000001 homework) so `upgrade head` stays single-headed.

Revision ID: gapret000001
Revises: gappay000001, gaphw0000001
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision: str = "gapret000001"
down_revision: Union[str, Sequence[str], None] = (
    "gappay000001",
    "gaphw0000001",
)
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SENTINEL = "00000000-0000-0000-0000-000000000000"


def upgrade() -> None:
    op.create_table(
        "homework_month_closures",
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
        sa.Column("group_id", UUID(as_uuid=True), nullable=False),
        sa.Column("month_key", sa.Text(), nullable=False),
        sa.Column(
            "closed_at", sa.DateTime(timezone=True),
            server_default=sa.text("now()"), nullable=False,
        ),
        sa.Column(
            "archived_at", sa.DateTime(timezone=True), nullable=True
        ),
        sa.Column("closed_by", UUID(as_uuid=True), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "id", "organization_id",
            name="uq_homework_month_closures_id_org",
        ),
        sa.UniqueConstraint(
            "group_id", "month_key",
            name="uq_homework_month_closures_group_month",
        ),
        sa.CheckConstraint(
            "month_key ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'",
            name="ck_homework_month_closures_month_key",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"], ["organizations.id"],
            name="fk_homework_month_closures_organization",
        ),
        sa.ForeignKeyConstraint(
            ["group_id", "organization_id"],
            ["groups.id", "groups.organization_id"],
            name="fk_homework_month_closures_group",
        ),
        sa.ForeignKeyConstraint(
            ["closed_by"], ["users.id"],
            name="fk_homework_month_closures_closed_by",
        ),
    )
    op.create_index(
        "ix_homework_month_closures_organization_id",
        "homework_month_closures", ["organization_id"],
    )
    op.create_index(
        "ix_homework_month_closures_group_id",
        "homework_month_closures", ["group_id"],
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
                  AND tablename = 'homework_month_closures'
                  AND policyname =
                      'homework_month_closures_tenant_isolation'
            ) THEN
                CREATE POLICY homework_month_closures_tenant_isolation
                    ON homework_month_closures
                    USING ({using})
                    WITH CHECK ({using});
            END IF;
        END $$;
        """
    )
    op.execute(
        "ALTER TABLE homework_month_closures "
        "ENABLE ROW LEVEL SECURITY;"
    )
    op.execute(
        "ALTER TABLE homework_month_closures "
        "FORCE ROW LEVEL SECURITY;"
    )


def downgrade() -> None:
    op.execute(
        "DROP POLICY IF EXISTS "
        "homework_month_closures_tenant_isolation "
        "ON homework_month_closures;"
    )
    op.execute(
        "ALTER TABLE homework_month_closures "
        "DISABLE ROW LEVEL SECURITY;"
    )
    op.drop_table("homework_month_closures")
