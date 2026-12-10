"""phase 18 teacher hub: student codes, assistant jobs, notes, invites, schedules

Revision ID: 44e1351db687
Revises: 5577225bfc3a
Create Date: 2026-12-10

Phase 18 — Teacher Page Upgrade (POST_PUSH_PLAN.md §1, §2, §3, §5, §9.3):

- ``students.code`` TEXT NULL: the teacher-assigned student code
  (owner decision Dec 10: unique per organization, fully manual, no
  forced sequence). Partial unique index (organization_id, code)
  WHERE code IS NOT NULL — two students may both have no code, but
  no two students in one org may share a code. The app validates
  length (1-20 chars) and returns 409 on conflict.
- ``organization_memberships.assistant_job`` TEXT NULL with CHECK
  IN ('attendance','grades','fees','all'): the ONE job an assistant
  account is allowed to do (owner decision Dec 10: one job per
  account, or 'all' when the teacher assigns every task to one
  assistant). NULL for non-assistant rows and for assistants created
  before this column (they keep the old behavior — attendance only —
  until the teacher assigns a job; see app/core.py _assistant_job).
- NEW ``student_notes``: teacher notes on a student, shown in the
  student file and while recording grades/attendance. Composite FK
  (student_id, organization_id) -> students, so a note can never
  point at another org's student.
- NEW ``student_invites``: one unique invite token per student (or
  per group when no student exists yet). The student opens the link,
  registers their data, and is auto-enrolled in the group the invite
  was created from. Token is a random URL-safe string, never
  guessable; expires_at / used_at / revoked_at gate redemption.
- NEW ``group_schedules``: the real weekly schedule (weekday +
  start/end time) per group, replacing the free-text schedule_note
  for "today's sessions in order". weekday follows JS Date.getDay():
  0=Sunday .. 6=Saturday.

Row-Level Security (Phase 15 pattern): the three new tables get the
same tenant-isolation policy (organization_id = app_org_id(), or the
platform sentinel) with FORCE ROW LEVEL SECURITY, and
tests/test_rls.py's TENANT_TABLES list gains them.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "44e1351db687"
down_revision: Union[str, Sequence[str], None] = "5577225bfc3a"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SENTINEL = "00000000-0000-0000-0000-000000000000"

_RLS_TABLES = ("student_notes", "student_invites", "group_schedules")


def upgrade() -> None:
    """Upgrade schema."""
    # Student codes (unique per org, nullable).
    op.add_column(
        "students",
        sa.Column("code", sa.Text(), nullable=True),
    )
    op.create_index(
        "uq_students_org_code",
        "students",
        ["organization_id", "code"],
        unique=True,
        postgresql_where=sa.text("code IS NOT NULL"),
    )
    # Assistant job scope on the membership row.
    op.add_column(
        "organization_memberships",
        sa.Column("assistant_job", sa.Text(), nullable=True),
    )
    op.create_check_constraint(
        "ck_memberships_assistant_job",
        "organization_memberships",
        "assistant_job IS NULL OR assistant_job IN "
        "('attendance', 'grades', 'fees', 'all')",
    )
    # Teacher notes on a student.
    op.create_table(
        "student_notes",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("student_id", sa.Uuid(), nullable=False),
        sa.Column("teacher_user_id", sa.Uuid(), nullable=False),
        sa.Column("note", sa.Text(), nullable=False),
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
            name="fk_student_notes_organization",
        ),
        sa.ForeignKeyConstraint(
            ["student_id", "organization_id"],
            ["students.id", "students.organization_id"],
            name="fk_student_notes_student",
        ),
        sa.ForeignKeyConstraint(
            ["teacher_user_id"],
            ["users.id"],
            name="fk_student_notes_teacher",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "id", "organization_id", name="uq_student_notes_id_organization_id"
        ),
    )
    # Per-student invite links.
    op.create_table(
        "student_invites",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("student_id", sa.Uuid(), nullable=True),
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("token", sa.Text(), nullable=False),
        sa.Column("created_by", sa.Uuid(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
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
            name="fk_student_invites_organization",
        ),
        sa.ForeignKeyConstraint(
            ["student_id", "organization_id"],
            ["students.id", "students.organization_id"],
            name="fk_student_invites_student",
        ),
        sa.ForeignKeyConstraint(
            ["group_id", "organization_id"],
            ["groups.id", "groups.organization_id"],
            name="fk_student_invites_group",
        ),
        sa.ForeignKeyConstraint(
            ["created_by"],
            ["users.id"],
            name="fk_student_invites_created_by",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("token", name="uq_student_invites_token"),
        sa.UniqueConstraint(
            "id",
            "organization_id",
            name="uq_student_invites_id_organization_id",
        ),
    )
    # Real weekly schedule per group.
    op.create_table(
        "group_schedules",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("weekday", sa.Integer(), nullable=False),
        sa.Column("start_time", sa.Time(), nullable=False),
        sa.Column("end_time", sa.Time(), nullable=True),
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
            name="fk_group_schedules_organization",
        ),
        sa.ForeignKeyConstraint(
            ["group_id", "organization_id"],
            ["groups.id", "groups.organization_id"],
            name="fk_group_schedules_group",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "id",
            "organization_id",
            name="uq_group_schedules_id_organization_id",
        ),
        sa.UniqueConstraint(
            "group_id",
            "weekday",
            "start_time",
            name="uq_group_schedules_group_weekday_start",
        ),
        sa.CheckConstraint(
            "weekday BETWEEN 0 AND 6",
            name="ck_group_schedules_weekday_range",
        ),
    )
    # RLS (Phase 15 pattern): tenant isolation on the new tables.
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
    op.drop_table("group_schedules")
    op.drop_table("student_invites")
    op.drop_table("student_notes")
    op.drop_constraint(
        "ck_memberships_assistant_job",
        "organization_memberships",
        type_="check",
    )
    op.drop_column("organization_memberships", "assistant_job")
    op.drop_index("uq_students_org_code", table_name="students")
    op.drop_column("students", "code")
