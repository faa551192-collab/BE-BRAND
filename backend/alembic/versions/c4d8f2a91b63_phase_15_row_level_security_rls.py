"""phase 15 row level security (rls) defense-in-depth

Revision ID: c4d8f2a91b63
Revises: 8316f6970259
Create Date: 2026-12-09

Phase 15 — Independent QA & Security Audit (D-07 / R1):
Enable PostgreSQL Row Level Security as Layer 3 defense-in-depth
(D-006: app checks first, composite FKs second, RLS third — never the
only layer). The app is the table owner, so plain RLS would not apply
to it; every tenant table therefore gets FORCE ROW LEVEL SECURITY.

Context is carried per-session in two settings (see backend/app/rls.py):
- app.current_org_id: the request's organization (UUID text).
- app.current_user_id: the authenticated user (UUID text).
A session with no context sees NOTHING (fail closed).

The platform sentinel is the all-zero UUID. It is set ONLY by
server-side code for verified SUPER_ADMIN platform operations —
never from a client — and lets platform reads/writes bypass the
per-org filter (e.g. the platform subscription list, org creation).

Policies:
- Plain org-scoped tables (students, groups, group_enrollments,
  attendance_records, exams, exam_results, fees, payments,
  learning_materials, subscriptions): organization_id must equal the
  session org, or the session org must be the sentinel.
- organizations: id must equal the session org, or sentinel.
- organization_memberships: as above, OR the row is the caller's own
  membership (user_id = session user) — so /auth/me works before an
  org is selected.
- student_links: as above, OR user_id = session user.
- guardian_links: as above, OR parent_user_id = session user.
- notifications: as above, OR user_id = session user.
- audit_logs: as above, OR actor_user_id = session user (so support
  grants can be checked by the granting admin). WITH CHECK additionally
  allows organization_id IS NULL, because auth events (login,
  refresh-token reuse) are logged with no organization. The USING
  clause ALSO allows organization_id IS NULL: SQLAlchemy inserts with
  INSERT ... RETURNING, and PostgreSQL checks the USING clause for the
  returned row — without this, a login audit event (no org, no user
  context yet) could never be inserted. The app never lists NULL-org
  rows to anyone (list_audit_logs filters by organization_id), so the
  residual exposure is limited to a buggy unfiltered query seeing
  login/reuse event metadata (user ids + timestamps, never secrets —
  SEC-LOG-02).

No RLS on: users, refresh_tokens, password_resets (auth primitives
keyed by email/token hash, no org data), subscription_plans (platform
catalogue), alembic_version.

All policy creation is idempotent (pg_policies guard), so the
migration is safe to re-run. Downgrade drops the policies, disables
RLS and drops the helper functions.
"""

from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "c4d8f2a91b63"
down_revision: Union[str, Sequence[str], None] = "8316f6970259"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SENTINEL = "00000000-0000-0000-0000-000000000000"

# (table, using_clause, with_check_clause)
_POLICIES: list[tuple[str, str, str]] = [
    (
        "organizations",
        f"id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid",
        f"id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid",
    ),
    (
        "organization_memberships",
        f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid "
        "OR user_id = app_user_id()",
        f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid",
    ),
    (
        "students",
        f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid",
        f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid",
    ),
    (
        "groups",
        f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid",
        f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid",
    ),
    (
        "group_enrollments",
        f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid",
        f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid",
    ),
    (
        "attendance_records",
        f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid",
        f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid",
    ),
    (
        "exams",
        f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid",
        f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid",
    ),
    (
        "exam_results",
        f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid",
        f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid",
    ),
    (
        "fees",
        f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid",
        f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid",
    ),
    (
        "payments",
        f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid",
        f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid",
    ),
    (
        "learning_materials",
        f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid",
        f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid",
    ),
    (
        "student_links",
        f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid "
        "OR user_id = app_user_id()",
        f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid",
    ),
    (
        "guardian_links",
        f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid "
        "OR parent_user_id = app_user_id()",
        f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid",
    ),
    (
        "notifications",
        f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid "
        "OR user_id = app_user_id()",
        f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid",
    ),
    (
        "audit_logs",
        f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid "
        "OR actor_user_id = app_user_id() OR organization_id IS NULL",
        f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid "
        "OR organization_id IS NULL",
    ),
    (
        "subscriptions",
        f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid",
        f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid",
    ),
]


def upgrade() -> None:
    """Upgrade schema."""
    # Helper functions: read the session context (NULL when unset).
    op.execute(
        """
        CREATE OR REPLACE FUNCTION app_org_id() RETURNS uuid AS $$
            SELECT NULLIF(current_setting('app.current_org_id', true), '')::uuid;
        $$ LANGUAGE sql STABLE;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION app_user_id() RETURNS uuid AS $$
            SELECT NULLIF(current_setting('app.current_user_id', true), '')::uuid;
        $$ LANGUAGE sql STABLE;
        """
    )
    for table, using_clause, check_clause in _POLICIES:
        policy = f"{table}_tenant_isolation"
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
                        USING ({using_clause})
                        WITH CHECK ({check_clause});
                END IF;
            END $$;
            """
        )
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY;")


def downgrade() -> None:
    """Downgrade schema."""
    for table, _, _ in _POLICIES:
        policy = f"{table}_tenant_isolation"
        op.execute(f"DROP POLICY IF EXISTS {policy} ON {table};")
        op.execute(f"ALTER TABLE {table} DISABLE ROW LEVEL SECURITY;")
    op.execute("DROP FUNCTION IF EXISTS app_org_id();")
    op.execute("DROP FUNCTION IF EXISTS app_user_id();")
