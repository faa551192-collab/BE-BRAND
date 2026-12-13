"""Launch blocker: parent/guardian consent for minor students.

One row per grant (app/consent.py owns the versioned text);
withdrawal stamps withdrawn_at, history is never deleted. Tenant
table: Phase 15 RLS policy + FORCE, listed in tests/test_rls.py
TENANT_TABLES.

Revision ID: launch000001
Revises: gapret000001
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision: str = "launch000001"
down_revision: Union[str, Sequence[str], None] = "gapret000001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SENTINEL = "00000000-0000-0000-0000-000000000000"


def upgrade() -> None:
    op.create_table(
        "guardian_consents",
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
        sa.Column("student_id", UUID(as_uuid=True), nullable=False),
        sa.Column("parent_user_id", UUID(as_uuid=True), nullable=True),
        sa.Column("guardian_name", sa.Text(), nullable=False),
        sa.Column("guardian_phone", sa.Text(), nullable=False),
        sa.Column("relationship", sa.Text(), nullable=True),
        sa.Column("consent_version", sa.Text(), nullable=False),
        sa.Column(
            "whatsapp_opt_in", sa.Boolean(),
            server_default=sa.text("false"), nullable=False,
        ),
        sa.Column("source", sa.Text(), nullable=False),
        sa.Column("recorded_by", UUID(as_uuid=True), nullable=True),
        sa.Column(
            "granted_at", sa.DateTime(timezone=True),
            server_default=sa.text("now()"), nullable=False,
        ),
        sa.Column(
            "withdrawn_at", sa.DateTime(timezone=True), nullable=True
        ),
        sa.Column("withdrawn_by", UUID(as_uuid=True), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "id", "organization_id", name="uq_guardian_consents_id_org"
        ),
        sa.CheckConstraint(
            "source IN ('invite', 'parent_account', 'staff_recorded')",
            name="ck_guardian_consents_source",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"], ["organizations.id"],
            name="fk_guardian_consents_organization",
        ),
        sa.ForeignKeyConstraint(
            ["student_id", "organization_id"],
            ["students.id", "students.organization_id"],
            name="fk_guardian_consents_student",
        ),
        sa.ForeignKeyConstraint(
            ["parent_user_id"], ["users.id"],
            name="fk_guardian_consents_parent_user",
        ),
        sa.ForeignKeyConstraint(
            ["recorded_by"], ["users.id"],
            name="fk_guardian_consents_recorded_by",
        ),
        sa.ForeignKeyConstraint(
            ["withdrawn_by"], ["users.id"],
            name="fk_guardian_consents_withdrawn_by",
        ),
    )
    op.create_index(
        "ix_guardian_consents_organization_id",
        "guardian_consents", ["organization_id"],
    )
    op.create_index(
        "ix_guardian_consents_student_id",
        "guardian_consents", ["student_id"],
    )
    op.create_index(
        "ix_guardian_consents_parent_user_id",
        "guardian_consents", ["parent_user_id"],
    )
    op.create_index(
        "ix_guardian_consents_org_student",
        "guardian_consents", ["organization_id", "student_id"],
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
                  AND tablename = 'guardian_consents'
                  AND policyname =
                      'guardian_consents_tenant_isolation'
            ) THEN
                CREATE POLICY guardian_consents_tenant_isolation
                    ON guardian_consents
                    USING ({using})
                    WITH CHECK ({using});
            END IF;
        END $$;
        """
    )
    op.execute(
        "ALTER TABLE guardian_consents ENABLE ROW LEVEL SECURITY;"
    )
    op.execute(
        "ALTER TABLE guardian_consents FORCE ROW LEVEL SECURITY;"
    )


def downgrade() -> None:
    op.execute(
        "DROP POLICY IF EXISTS guardian_consents_tenant_isolation "
        "ON guardian_consents;"
    )
    op.execute(
        "ALTER TABLE guardian_consents DISABLE ROW LEVEL SECURITY;"
    )
    op.drop_table("guardian_consents")
