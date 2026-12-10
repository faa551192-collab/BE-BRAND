"""phase 17 step 7 homework router fields + rls for homework tables

Revision ID: 5577225bfc3a
Revises: 528c7529d71c
Create Date: 2026-12-09

Phase 17 Step 7 — D-06 (homework has no router). The Homework /
HomeworkSubmission tables existed since the Phase 3 foundation, but
the spec's submit/grade flow needs fields the models never had:

- ``homework.total_marks`` NUMERIC(8,2) NOT NULL (server default 10,
  so pre-existing rows get a value): the grade bound — a submission's
  grade is validated 0 <= grade <= total_marks, following the exam
  _validate_marks pattern. CHECK (total_marks > 0), as with exams.
- ``homework_submissions.content`` TEXT NULL: the student's answer,
  set on submit.
- ``homework_submissions.grade`` NUMERIC(8,2) NULL, CHECK
  (grade >= 0): the teacher's grade, set on grade; NULL until graded.
- ``homework_submissions.feedback`` TEXT NULL: the teacher's written
  feedback on the submission.
- ``homework_submissions.graded_by`` UUID NULL (FK users.id) and
  ``graded_at`` TIMESTAMPTZ NULL: who graded and when.

Row-Level Security (Phase 15, defense in depth): the homework tables
were the only tenant tables WITHOUT an RLS policy — the Phase 15
migration's list never included them, so this step adds the same
tenant-isolation policy (organization_id = app_org_id(), or the
platform sentinel) with FORCE ROW LEVEL SECURITY, and
tests/test_rls.py's TENANT_TABLES list gains both tables so the
coverage is verified, not assumed.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "5577225bfc3a"
down_revision: Union[str, Sequence[str], None] = "528c7529d71c"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SENTINEL = "00000000-0000-0000-0000-000000000000"

_RLS_TABLES = ("homework", "homework_submissions")


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column(
        "homework",
        sa.Column(
            "total_marks",
            sa.Numeric(8, 2),
            nullable=False,
            server_default="10",
        ),
    )
    op.create_check_constraint(
        "ck_homework_total_marks_positive",
        "homework",
        "total_marks > 0",
    )
    op.add_column(
        "homework_submissions",
        sa.Column("content", sa.Text(), nullable=True),
    )
    op.add_column(
        "homework_submissions",
        sa.Column("grade", sa.Numeric(8, 2), nullable=True),
    )
    op.create_check_constraint(
        "ck_homework_submissions_grade_non_negative",
        "homework_submissions",
        "grade >= 0",
    )
    op.add_column(
        "homework_submissions",
        sa.Column("feedback", sa.Text(), nullable=True),
    )
    op.add_column(
        "homework_submissions",
        sa.Column("graded_by", sa.Uuid(), nullable=True),
    )
    op.create_foreign_key(
        "fk_homework_submissions_graded_by_users",
        "homework_submissions",
        "users",
        ["graded_by"],
        ["id"],
    )
    op.add_column(
        "homework_submissions",
        sa.Column("graded_at", sa.DateTime(timezone=True), nullable=True),
    )
    # RLS (Phase 15 pattern): tenant isolation on both homework tables.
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
    op.drop_column("homework_submissions", "graded_at")
    op.drop_constraint(
        "fk_homework_submissions_graded_by_users",
        "homework_submissions",
        type_="foreignkey",
    )
    op.drop_column("homework_submissions", "graded_by")
    op.drop_column("homework_submissions", "feedback")
    op.drop_constraint(
        "ck_homework_submissions_grade_non_negative",
        "homework_submissions",
        type_="check",
    )
    op.drop_column("homework_submissions", "grade")
    op.drop_column("homework_submissions", "content")
    op.drop_constraint(
        "ck_homework_total_marks_positive", "homework", type_="check"
    )
    op.drop_column("homework", "total_marks")
