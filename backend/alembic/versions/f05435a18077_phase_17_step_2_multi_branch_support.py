"""phase 17 step 2 multi-branch support

Revision ID: f05435a18077
Revises: 5610a61ce3c7
Create Date: 2026-12-09

Phase 17 Step 2 — Multi-branch support (owner decision Dec 9, ~19:22:
"I'm not leaving anything for after launch — I want everything ready
before launch"). See docs/PHASE17_STEP2_BRANCHES.md and DECISION_LOG
D-013 for the design; terms are explained there at first use.

What changes:
- New `branches` table: one physical location per organization
  (name, optional address/phone, is_active, is_default). UNIQUE
  (id, organization_id) like every other tenant table, plus a
  partial unique index so an organization has exactly one default
  branch.
- `students.branch_id` + `groups.branch_id` (NOT NULL after the
  backfill), each a composite foreign key (branch_id,
  organization_id) -> branches — a row can never point at another
  organization's branch (D-006/D-008).
- Backfill: every existing organization gets one default branch
  named "Main branch", and all its existing students and groups are
  assigned to it, so nothing that worked before breaks.
- RLS: `branches` gets the same org-scoped policy + FORCE ROW LEVEL
  SECURITY as the other tenant tables (Phase 15 pattern), so the
  database itself enforces the org boundary even if app code forgets
  a filter. The migration sets the platform sentinel first, because
  FORCE RLS hides every row from a context-less connection — without
  it the backfill UPDATEs would touch zero rows.

Downgrade: drops the RLS policy, the branch_id columns and the
branches table. The backfilled branch assignments are lost with the
columns (the branch rows themselves are dropped too); re-upgrading
re-creates a fresh default branch per org.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "f05435a18077"
down_revision: Union[str, Sequence[str], None] = "5610a61ce3c7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SENTINEL = "00000000-0000-0000-0000-000000000000"
_DEFAULT_BRANCH_NAME = "Main branch"


def _set_platform_context() -> None:
    """Let this migration see every tenant row.

    Phase 15 (RLS) forces row-level security on students/groups
    (even for the table owner): without any session context the
    policy hides every row, so the backfill UPDATEs below would
    affect zero rows. The platform sentinel (the all-zero UUID) is
    the value the policies let see all rows; it is set here only
    for this migration's own transaction, exactly as
    `app.rls.set_platform_context` does for platform requests.
    """
    op.execute(
        "SELECT set_config("
        "'app.current_org_id', "
        f"'{_SENTINEL}', false)"
    )


def upgrade() -> None:
    """Upgrade schema."""
    _set_platform_context()
    op.create_table(
        "branches",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            nullable=False,
        ),
        sa.Column(
            "organization_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("organizations.id"),
            nullable=False,
        ),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("address", sa.Text(), nullable=True),
        sa.Column("phone", sa.Text(), nullable=True),
        sa.Column(
            "is_active",
            sa.Boolean(),
            nullable=False,
            server_default="true",
        ),
        sa.Column(
            "is_default",
            sa.Boolean(),
            nullable=False,
            server_default="false",
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.UniqueConstraint(
            "id", "organization_id",
            name="uq_branches_id_organization_id",
        ),
    )
    op.create_index(
        "ix_branches_organization_id",
        "branches",
        ["organization_id"],
    )
    # Exactly one default branch per organization.
    op.create_index(
        "uq_branches_one_default_per_org",
        "branches",
        ["organization_id"],
        unique=True,
        postgresql_where=sa.text("is_default"),
    )
    # branch_id starts nullable so the backfill can run, then becomes
    # NOT NULL once every row has a branch.
    op.add_column(
        "students",
        sa.Column(
            "branch_id", postgresql.UUID(as_uuid=True), nullable=True
        ),
    )
    op.add_column(
        "groups",
        sa.Column(
            "branch_id", postgresql.UUID(as_uuid=True), nullable=True
        ),
    )
    # One default branch per existing organization (idempotent: an org
    # that already has a branch — e.g. a re-upgrade after a downgrade
    # that left rows behind — is skipped).
    op.execute(
        "INSERT INTO branches "
        "(id, organization_id, name, is_default, is_active, "
        "created_at, updated_at) "
        "SELECT gen_random_uuid(), o.id, "
        f"'{_DEFAULT_BRANCH_NAME}', true, true, now(), now() "
        "FROM organizations o "
        "WHERE NOT EXISTS ("
        "SELECT 1 FROM branches b "
        "WHERE b.organization_id = o.id)"
    )
    op.execute(
        "UPDATE students s SET branch_id = b.id "
        "FROM branches b "
        "WHERE b.organization_id = s.organization_id "
        "AND b.is_default AND s.branch_id IS NULL"
    )
    op.execute(
        "UPDATE groups g SET branch_id = b.id "
        "FROM branches b "
        "WHERE b.organization_id = g.organization_id "
        "AND b.is_default AND g.branch_id IS NULL"
    )
    op.alter_column("students", "branch_id", nullable=False)
    op.alter_column("groups", "branch_id", nullable=False)
    op.create_foreign_key(
        "fk_students_branch",
        "students",
        "branches",
        ["branch_id", "organization_id"],
        ["id", "organization_id"],
    )
    op.create_foreign_key(
        "fk_groups_branch",
        "groups",
        "branches",
        ["branch_id", "organization_id"],
        ["id", "organization_id"],
    )
    op.create_index("ix_students_branch_id", "students", ["branch_id"])
    op.create_index("ix_groups_branch_id", "groups", ["branch_id"])
    # RLS (Phase 15 pattern): the plain org-scoped policy, FORCED so
    # it applies to the table owner too.
    op.execute(
        """
        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM pg_policies
                WHERE schemaname = 'public'
                  AND tablename = 'branches'
                  AND policyname = 'branches_tenant_isolation'
            ) THEN
                CREATE POLICY branches_tenant_isolation ON branches
                    USING (organization_id = app_org_id()
                           OR app_org_id() = '00000000-0000-0000-0000-000000000000'::uuid)
                    WITH CHECK (organization_id = app_org_id()
                           OR app_org_id() = '00000000-0000-0000-0000-000000000000'::uuid);
            END IF;
        END $$;
        """
    )
    op.execute("ALTER TABLE branches ENABLE ROW LEVEL SECURITY;")
    op.execute("ALTER TABLE branches FORCE ROW LEVEL SECURITY;")


def downgrade() -> None:
    """Downgrade schema."""
    op.execute(
        "DROP POLICY IF EXISTS branches_tenant_isolation ON branches;"
    )
    op.execute("ALTER TABLE branches DISABLE ROW LEVEL SECURITY;")
    op.drop_index("ix_groups_branch_id", table_name="groups")
    op.drop_index("ix_students_branch_id", table_name="students")
    op.drop_constraint("fk_groups_branch", "groups", type_="foreignkey")
    op.drop_constraint("fk_students_branch", "students", type_="foreignkey")
    op.drop_column("groups", "branch_id")
    op.drop_column("students", "branch_id")
    op.drop_index("uq_branches_one_default_per_org", table_name="branches")
    op.drop_index("ix_branches_organization_id", table_name="branches")
    op.drop_table("branches")
