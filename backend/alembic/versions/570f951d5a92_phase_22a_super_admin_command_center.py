"""phase 22a: super admin command center — support inbox + announcements

Revision ID: 570f951d5a92
Revises: 1e3eff1e6acb
Create Date: 2026-12-11

Roadmap step 3, workstream A (POST_PUSH_PLAN §20, "غرفة عمليات
السوبر أدمن"). Only two new tables — everything else in this
workstream reads existing tables (organizations, subscriptions,
subscription_plans, students, groups, attendance_records, exams,
homework, learning_materials, payments, fees, audit_logs,
background_jobs, organization_memberships):

- NEW ``support_tickets``: the support inbox (org, subject, status
  open/in_progress/resolved, note). TENANT table — Phase 15 RLS
  tenant-isolation policy + FORCE, added to
  tests/test_rls.py TENANT_TABLES.
- NEW ``platform_announcements``: broadcast messages to all orgs.
  Platform-wide: NO organization_id, NO tenant rows — exempt from
  RLS and TENANT_TABLES, same precedent as ``subscription_plans``;
  the only gate is backend RBAC (require_super_admin). ``audience``
  is 'all' only, kept as a column so a per-org audience can be added
  later without a schema change. Retract = is_active false; rows are
  never deleted.

No other schema change: org warn/suspend reuse the existing
subscription status + audit log (``org_warned`` /
``subscription.changed`` + ``org_suspended`` audit events); the
per-org price override reuses the existing
``organizations.price_prep*_piasters`` columns; support access
reuses the existing audit-log grant design (``support_access_granted``
/ ``support_access_revoked``, 8h max — see app/auth.py).
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "570f951d5a92"
down_revision: Union[str, Sequence[str], None] = "1e3eff1e6acb"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SENTINEL = "00000000-0000-0000-0000-000000000000"

# Tenant tables get the Phase 15 RLS pattern. platform_announcements
# is deliberately NOT here: it holds no tenant rows (see docstring).
_RLS_TABLES = ("support_tickets",)


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "support_tickets",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("subject", sa.Text(), nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column(
            "status", sa.Text(), nullable=False, server_default="open"
        ),
        sa.Column("created_by", sa.Uuid(), nullable=True),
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
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            name="fk_support_tickets_organization",
        ),
        sa.ForeignKeyConstraint(
            ["created_by"],
            ["users.id"],
            name="fk_support_tickets_created_by",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "id",
            "organization_id",
            name="uq_support_tickets_id_org",
        ),
        sa.CheckConstraint(
            "status IN ('open', 'in_progress', 'resolved')",
            name="ck_support_tickets_status_allowed",
        ),
        sa.Index(
            "ix_support_tickets_org_status",
            "organization_id",
            "status",
        ),
    )
    op.create_table(
        "platform_announcements",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column(
            "audience", sa.Text(), nullable=False, server_default="all"
        ),
        sa.Column(
            "is_active", sa.Boolean(), nullable=False,
            server_default=sa.text("true"),
        ),
        sa.Column("created_by", sa.Uuid(), nullable=True),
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
        sa.ForeignKeyConstraint(
            ["created_by"],
            ["users.id"],
            name="fk_platform_announcements_created_by",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.CheckConstraint(
            "audience IN ('all')",
            name="ck_announcements_audience_allowed",
        ),
    )
    # RLS (Phase 15 pattern) on the tenant table only.
    for table in _RLS_TABLES:
        policy = f"{table}_tenant_isolation"
        using = (
            f"organization_id = app_org_id() "
            f"OR app_org_id() = '{_SENTINEL}'::uuid"
        )
        op.execute(
            f"""
            DO $$
            BEGIN
                IF NOT EXISTS (
                    SELECT 1 FROM pg_policies
                    WHERE schemaname = 'public'
                      AND tablename = '{table}'
                      AND policyname = '{policy}'
                ) THEN
                    CREATE POLICY {policy} ON {table}
                        USING ({using})
                        WITH CHECK ({using});
                END IF;
            END $$;
            """
        )
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY;")


def downgrade() -> None:
    """Downgrade schema."""
    for table in _RLS_TABLES:
        policy = f"{table}_tenant_isolation"
        op.execute(f"DROP POLICY IF EXISTS {policy} ON {table};")
        op.execute(f"ALTER TABLE {table} DISABLE ROW LEVEL SECURITY;")
    op.drop_table("platform_announcements")
    op.drop_table("support_tickets")
