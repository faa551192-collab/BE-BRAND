"""phase 19: QR attendance, student transfer, exams two modes

Revision ID: 78dde795d522
Revises: 44e1351db687
Create Date: 2026-12-10

Phase 19 — POST_PUSH_PLAN.md §2 (QR attendance), §7 (student
transfer), §4 (exams two modes):

- ``group_enrollments.ended_at`` TIMESTAMPTZ NULL: a transfer ENDS
  the old enrollment instead of deleting it, so the student's
  history (old attendance under the old group) is preserved and the
  student counts in the new group only from the transfer date. The
  (group_id, student_id) unique constraint becomes a PARTIAL unique
  index on active enrollments only (WHERE ended_at IS NULL), so a
  student can be re-enrolled in a group they left. Every
  "currently enrolled" query in app code gains an
  ``ended_at IS NULL`` filter (see app/core.py + app/teacher.py).
- ``exams.mode`` TEXT NOT NULL DEFAULT 'manual' with CHECK IN
  ('manual', 'forms', 'mcq') + ``exams.forms_url`` TEXT NULL:
  mode 'forms' = Google Forms link exam (teacher pastes the link,
  students take it on Google Forms, grades are recorded through the
  existing bulk grade entry — the Forms import/manual-recording
  path); mode 'mcq' = built-in MCQ builder, auto-graded.
- NEW ``exam_questions``: one row per MCQ question (position,
  question_text, options JSONB list, correct_option index).
  Options are 2-6 strings; correct_option is the 0-based index.
- NEW ``exam_answers``: one row per student answer per question
  (selected_option, is_correct denormalized at submit time); the
  auto-graded marks live on the existing ``exam_results`` row
  (UNIQUE exam_id/student_id), computed as
  correct/total * exam.total_marks.

Row-Level Security (Phase 15 pattern): the two new tables get the
same tenant-isolation policy (organization_id = app_org_id(), or
the platform sentinel) with FORCE ROW LEVEL SECURITY, and
tests/test_rls.py's TENANT_TABLES list gains them.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

# revision identifiers, used by Alembic.
revision: str = "78dde795d522"
down_revision: Union[str, Sequence[str], None] = "44e1351db687"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SENTINEL = "00000000-0000-0000-0000-000000000000"

_RLS_TABLES = ("exam_questions", "exam_answers")


def upgrade() -> None:
    """Upgrade schema."""
    # Student transfer: end the old enrollment instead of deleting it.
    op.add_column(
        "group_enrollments",
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.drop_constraint(
        "uq_group_enrollments_group_student",
        "group_enrollments",
        type_="unique",
    )
    op.create_index(
        "uq_group_enrollments_group_student_active",
        "group_enrollments",
        ["group_id", "student_id"],
        unique=True,
        postgresql_where=sa.text("ended_at IS NULL"),
    )
    # Exams two modes.
    op.add_column(
        "exams",
        sa.Column(
            "mode",
            sa.Text(),
            nullable=False,
            server_default="manual",
        ),
    )
    op.create_check_constraint(
        "ck_exams_mode",
        "exams",
        "mode IN ('manual', 'forms', 'mcq')",
    )
    op.add_column(
        "exams",
        sa.Column("forms_url", sa.Text(), nullable=True),
    )
    # Built-in MCQ questions.
    op.create_table(
        "exam_questions",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("exam_id", sa.Uuid(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("question_text", sa.Text(), nullable=False),
        sa.Column("options", JSONB(), nullable=False),
        sa.Column("correct_option", sa.Integer(), nullable=False),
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
            name="fk_exam_questions_organization",
        ),
        sa.ForeignKeyConstraint(
            ["exam_id", "organization_id"],
            ["exams.id", "exams.organization_id"],
            name="fk_exam_questions_exam",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "id",
            "organization_id",
            name="uq_exam_questions_id_organization_id",
        ),
        sa.UniqueConstraint(
            "exam_id",
            "position",
            name="uq_exam_questions_exam_position",
        ),
        sa.CheckConstraint(
            "position >= 0",
            name="ck_exam_questions_position_non_negative",
        ),
        sa.CheckConstraint(
            "correct_option >= 0",
            name="ck_exam_questions_correct_option_non_negative",
        ),
    )
    # One answer row per student per question.
    op.create_table(
        "exam_answers",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("exam_id", sa.Uuid(), nullable=False),
        sa.Column("student_id", sa.Uuid(), nullable=False),
        sa.Column("question_id", sa.Uuid(), nullable=False),
        sa.Column("selected_option", sa.Integer(), nullable=False),
        sa.Column(
            "is_correct",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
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
            name="fk_exam_answers_organization",
        ),
        sa.ForeignKeyConstraint(
            ["exam_id", "organization_id"],
            ["exams.id", "exams.organization_id"],
            name="fk_exam_answers_exam",
        ),
        sa.ForeignKeyConstraint(
            ["student_id", "organization_id"],
            ["students.id", "students.organization_id"],
            name="fk_exam_answers_student",
        ),
        sa.ForeignKeyConstraint(
            ["question_id", "organization_id"],
            ["exam_questions.id", "exam_questions.organization_id"],
            name="fk_exam_answers_question",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "id",
            "organization_id",
            name="uq_exam_answers_id_organization_id",
        ),
        sa.UniqueConstraint(
            "exam_id",
            "student_id",
            "question_id",
            name="uq_exam_answers_exam_student_question",
        ),
        sa.CheckConstraint(
            "selected_option >= 0",
            name="ck_exam_answers_selected_option_non_negative",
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


def _set_platform_context() -> None:
    """Set the platform sentinel (all-zero UUID) as the RLS org
    context for this migration's connection — the Phase 17 Step 1
    pattern. Phase 15 forces RLS on ``group_enrollments`` (even for
    the table owner): without any session context the policy hides
    every row, so the duplicate-cleanup DELETE below would see an
    empty set and delete nothing, and the unique constraint
    re-added after it would still fail on the hidden duplicates.
    The sentinel is set here only for this migration, exactly as
    ``app.rls.set_platform_context`` does for platform requests."""
    op.execute(
        "SELECT set_config("
        "'app.current_org_id', "
        "'00000000-0000-0000-0000-000000000000', false)"
    )


def downgrade() -> None:
    """Downgrade schema."""
    for table in _RLS_TABLES:
        policy = f"{table}_tenant_isolation"
        op.execute(f"DROP POLICY IF EXISTS {policy} ON {table};")
        op.execute(f"ALTER TABLE {table} DISABLE ROW LEVEL SECURITY;")
    op.drop_table("exam_answers")
    op.drop_table("exam_questions")
    op.drop_column("exams", "forms_url")
    op.drop_constraint("ck_exams_mode", "exams", type_="check")
    op.drop_column("exams", "mode")
    op.drop_index(
        "uq_group_enrollments_group_student_active",
        "group_enrollments",
    )
    # A transfer that moved a student out and back leaves two rows
    # for the same (group_id, student_id) — one ended, one active —
    # and the old full unique constraint cannot be re-added over
    # them. A downgrade is a rollback, so drop the superseded ended
    # rows first, keeping exactly one row per pair: the active one
    # if there is one, else the most recently ended one.
    # NOTE: the DELETE must run with the platform sentinel set (see
    # _set_platform_context above) — without it, FORCE RLS hides
    # every row from the migration connection and the DELETE is a
    # no-op while the constraint build below still sees the
    # duplicates.
    _set_platform_context()
    op.execute(
        """
        DELETE FROM group_enrollments e
        WHERE e.ended_at IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM group_enrollments o
            WHERE o.group_id = e.group_id
              AND o.student_id = e.student_id
              AND o.id <> e.id
              AND (
                o.ended_at IS NULL
                OR o.ended_at > e.ended_at
                OR (o.ended_at = e.ended_at AND o.id > e.id)
              )
          );
        """
    )
    op.create_unique_constraint(
        "uq_group_enrollments_group_student",
        "group_enrollments",
        ["group_id", "student_id"],
    )
    op.drop_column("group_enrollments", "ended_at")
