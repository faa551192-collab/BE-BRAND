"""phase 21c: student ideas — revision quizzes, speaking tasks, leaderboard

Revision ID: 1e3eff1e6acb
Revises: 14e2d999611b
Create Date: 2026-12-10

Roadmap step 2, part C (student ideas):

- ``exams.kind`` TEXT NOT NULL DEFAULT 'exam' CHECK IN ('exam',
  'revision'). A revision quiz IS an exam row — same MCQ builder
  (Phase 19), same Google Forms mode, same take + auto-grade flow —
  so no second builder exists. The kind only decides where the
  student sees it (revision section vs exams section).
- NEW ``revision_quiz_drafts`` + ``revision_quiz_draft_questions``:
  the AI-generation pipeline. The teacher pastes lesson text; the
  draft holds it until questions exist. Generation needs an LLM
  provider key, which the platform does NOT have, so the generate
  endpoint returns an honest 501 and the draft stays in
  'awaiting_generation' — the teacher then writes/edits the
  questions by hand in the MCQ editor and publishes. NOTHING is
  ever auto-published: publish is an explicit teacher action that
  creates a real 'revision'/'mcq' exam from the draft questions.
- NEW ``speaking_tasks`` + ``speaking_submissions``: the teacher
  defines a task (title, instructions, optional time limit);
  creating one deactivates the previous active task in the group,
  so students see exactly one current task per group. Voice
  recording is PARKED by the owner — submissions are TEXT only.
  One row per (task, student); re-submit allowed while unreviewed.
- ``organizations.leaderboard_visible`` / ``leaderboard_top_only``
  (both boolean, default true): the teacher controls whether
  students see the leaderboard and whether they see only the top 3
  or a longer (still capped at 10) list. Leaderboard points are
  NEVER stored — they are computed from the source records
  (attendance, homework submissions, exam results, speaking
  submissions) on every read, so they cannot be gamed or go stale.

Row-Level Security (Phase 15 pattern): the four new tables get the
same tenant-isolation policy with FORCE ROW LEVEL SECURITY;
tests/test_rls.py gains them in TENANT_TABLES.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

# revision identifiers, used by Alembic.
revision: str = "1e3eff1e6acb"
down_revision: Union[str, Sequence[str], None] = "14e2d999611b"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SENTINEL = "00000000-0000-0000-0000-000000000000"

_RLS_TABLES = (
    "revision_quiz_drafts",
    "revision_quiz_draft_questions",
    "speaking_tasks",
    "speaking_submissions",
)


def upgrade() -> None:
    """Upgrade schema."""
    # Revision quizzes: kind on the existing exams table.
    op.add_column(
        "exams",
        sa.Column(
            "kind", sa.Text(), nullable=False, server_default="exam"
        ),
    )
    op.create_check_constraint(
        "ck_exams_kind_valid",
        "exams",
        "kind IN ('exam', 'revision')",
    )
    # Leaderboard visibility, teacher-controlled per org.
    op.add_column(
        "organizations",
        sa.Column(
            "leaderboard_visible",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
    )
    op.add_column(
        "organizations",
        sa.Column(
            "leaderboard_top_only",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
    )
    # AI revision-quiz drafts.
    op.create_table(
        "revision_quiz_drafts",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("group_id", sa.Uuid(), nullable=True),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("lesson_text", sa.Text(), nullable=False),
        sa.Column(
            "status",
            sa.Text(),
            nullable=False,
            server_default="draft",
        ),
        sa.Column(
            "total_marks",
            sa.Numeric(8, 2),
            nullable=False,
            server_default="10",
        ),
        sa.Column("published_exam_id", sa.Uuid(), nullable=True),
        sa.Column("created_by", sa.Uuid(), nullable=False),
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
            name="fk_revision_quiz_drafts_organization",
        ),
        sa.ForeignKeyConstraint(
            ["group_id", "organization_id"],
            ["groups.id", "groups.organization_id"],
            name="fk_revision_quiz_drafts_group",
        ),
        sa.ForeignKeyConstraint(
            ["created_by"],
            ["users.id"],
            name="fk_revision_quiz_drafts_created_by",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "id",
            "organization_id",
            name="uq_revision_quiz_drafts_id_organization_id",
        ),
    )
    op.create_table(
        "revision_quiz_draft_questions",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("draft_id", sa.Uuid(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("question_text", sa.Text(), nullable=False),
        sa.Column(
            "options",
            JSONB(),
            nullable=False,
        ),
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
            name="fk_revision_quiz_draft_questions_organization",
        ),
        sa.ForeignKeyConstraint(
            ["draft_id", "organization_id"],
            [
                "revision_quiz_drafts.id",
                "revision_quiz_drafts.organization_id",
            ],
            name="fk_revision_quiz_draft_questions_draft",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "id",
            "organization_id",
            name="uq_revision_quiz_draft_questions_id_org",
        ),
        sa.UniqueConstraint(
            "draft_id",
            "position",
            name="uq_draft_questions_draft_position",
        ),
        sa.CheckConstraint(
            "position >= 0",
            name="ck_draft_questions_position_non_negative",
        ),
        sa.CheckConstraint(
            "correct_option >= 0",
            name="ck_draft_questions_correct_option_non_negative",
        ),
        sa.Index(
            "ix_revision_quiz_draft_questions_org_draft",
            "organization_id",
            "draft_id",
        ),
    )
    # Speaking tasks + text submissions.
    op.create_table(
        "speaking_tasks",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("instructions", sa.Text(), nullable=True),
        sa.Column("time_limit_minutes", sa.Integer(), nullable=True),
        sa.Column(
            "is_active",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
        sa.Column("created_by", sa.Uuid(), nullable=False),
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
            name="fk_speaking_tasks_organization",
        ),
        sa.ForeignKeyConstraint(
            ["group_id", "organization_id"],
            ["groups.id", "groups.organization_id"],
            name="fk_speaking_tasks_group",
        ),
        sa.ForeignKeyConstraint(
            ["created_by"],
            ["users.id"],
            name="fk_speaking_tasks_created_by",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "id",
            "organization_id",
            name="uq_speaking_tasks_id_organization_id",
        ),
        sa.CheckConstraint(
            "time_limit_minutes IS NULL OR time_limit_minutes > 0",
            name="ck_speaking_tasks_time_limit_positive",
        ),
        sa.Index(
            "ix_speaking_tasks_org_group",
            "organization_id",
            "group_id",
        ),
    )
    op.create_table(
        "speaking_submissions",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("speaking_task_id", sa.Uuid(), nullable=False),
        sa.Column("student_id", sa.Uuid(), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column(
            "status",
            sa.Text(),
            nullable=False,
            server_default="submitted",
        ),
        sa.Column("feedback", sa.Text(), nullable=True),
        sa.Column("reviewed_by", sa.Uuid(), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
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
            name="fk_speaking_submissions_organization",
        ),
        sa.ForeignKeyConstraint(
            ["speaking_task_id", "organization_id"],
            ["speaking_tasks.id", "speaking_tasks.organization_id"],
            name="fk_speaking_submissions_task",
        ),
        sa.ForeignKeyConstraint(
            ["student_id", "organization_id"],
            ["students.id", "students.organization_id"],
            name="fk_speaking_submissions_student",
        ),
        sa.ForeignKeyConstraint(
            ["reviewed_by"],
            ["users.id"],
            name="fk_speaking_submissions_reviewed_by",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "id",
            "organization_id",
            name="uq_speaking_submissions_id_organization_id",
        ),
        sa.UniqueConstraint(
            "speaking_task_id",
            "student_id",
            name="uq_speaking_submissions_task_student",
        ),
        sa.Index(
            "ix_speaking_submissions_org_task",
            "organization_id",
            "speaking_task_id",
        ),
    )
    # RLS (Phase 15 pattern) on the new tables.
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
    op.drop_table("speaking_submissions")
    op.drop_table("speaking_tasks")
    op.drop_table("revision_quiz_draft_questions")
    op.drop_table("revision_quiz_drafts")
    op.drop_column("organizations", "leaderboard_top_only")
    op.drop_column("organizations", "leaderboard_visible")
    op.drop_constraint(
        "ck_exams_kind_valid",
        "exams",
        type_="check",
    )
    op.drop_column("exams", "kind")
