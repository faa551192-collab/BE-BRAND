"""phase 23a: smart features (roadmap step 4, plan §22)

Revision ID: a23a00000001
Revises: 3569c891621f

- exams.time_limit_minutes (exam mode), support_tickets.message/reply/
  replied_at (in-app support user side).
- push_subscriptions, substitute_delegations, voice_feedback
  (audio in DB, capped in app), exam_attempts — all tenant tables
  with Phase 15 RLS policy + FORCE.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

revision: str = "a23a00000001"
down_revision: Union[str, Sequence[str], None] = "3569c891621f"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_RLS_TABLES = [
    "push_subscriptions",
    "substitute_delegations",
    "voice_feedback",
    "exam_attempts",
]
_SENTINEL = "00000000-0000-0000-0000-000000000000"


def _base_cols():
    return [
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("organization_id", UUID(as_uuid=True), sa.ForeignKey("organizations.id"), nullable=False, index=True),
    ]


def upgrade() -> None:
    op.add_column("exams", sa.Column("time_limit_minutes", sa.Integer(), nullable=True))
    op.add_column("support_tickets", sa.Column("message", sa.Text(), nullable=True))
    op.add_column("support_tickets", sa.Column("reply", sa.Text(), nullable=True))
    op.add_column("support_tickets", sa.Column("replied_at", sa.DateTime(timezone=True), nullable=True))

    op.create_table(
        "push_subscriptions",
        *_base_cols(),
        sa.Column("user_id", UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=False, index=True),
        sa.Column("endpoint", sa.Text(), nullable=False),
        sa.Column("p256dh", sa.Text(), nullable=False),
        sa.Column("auth", sa.Text(), nullable=False),
        sa.UniqueConstraint("id", "organization_id", name="uq_push_subscriptions_id_org"),
        sa.UniqueConstraint("endpoint", name="uq_push_subscriptions_endpoint"),
    )
    op.create_index("ix_push_subscriptions_org_user", "push_subscriptions", ["organization_id", "user_id"])

    op.create_table(
        "substitute_delegations",
        *_base_cols(),
        sa.Column("group_id", UUID(as_uuid=True), nullable=False, index=True),
        sa.Column("substitute_user_id", UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("granted_by", UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("id", "organization_id", name="uq_substitute_delegations_id_org"),
        sa.CheckConstraint("ends_at > starts_at", name="ck_substitute_delegations_window"),
        sa.ForeignKeyConstraint(["group_id", "organization_id"], ["groups.id", "groups.organization_id"]),
    )
    op.create_index("ix_substitute_delegations_org_sub", "substitute_delegations", ["organization_id", "substitute_user_id"])

    op.create_table(
        "voice_feedback",
        *_base_cols(),
        sa.Column("homework_submission_id", UUID(as_uuid=True), nullable=True, index=True),
        sa.Column("speaking_submission_id", UUID(as_uuid=True), nullable=True, index=True),
        sa.Column("student_id", UUID(as_uuid=True), nullable=False, index=True),
        sa.Column("created_by", UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("mime_type", sa.Text(), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("audio", sa.LargeBinary(), nullable=False),
        sa.UniqueConstraint("id", "organization_id", name="uq_voice_feedback_id_org"),
        sa.CheckConstraint("(homework_submission_id IS NULL) <> (speaking_submission_id IS NULL)", name="ck_voice_feedback_one_target"),
        sa.ForeignKeyConstraint(["homework_submission_id", "organization_id"], ["homework_submissions.id", "homework_submissions.organization_id"]),
        sa.ForeignKeyConstraint(["speaking_submission_id", "organization_id"], ["speaking_submissions.id", "speaking_submissions.organization_id"]),
        sa.ForeignKeyConstraint(["student_id", "organization_id"], ["students.id", "students.organization_id"]),
    )

    op.create_table(
        "exam_attempts",
        *_base_cols(),
        sa.Column("exam_id", UUID(as_uuid=True), nullable=False, index=True),
        sa.Column("student_id", UUID(as_uuid=True), nullable=False, index=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deadline_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("id", "organization_id", name="uq_exam_attempts_id_org"),
        sa.UniqueConstraint("exam_id", "student_id", name="uq_exam_attempts_exam_student"),
        sa.ForeignKeyConstraint(["exam_id", "organization_id"], ["exams.id", "exams.organization_id"]),
        sa.ForeignKeyConstraint(["student_id", "organization_id"], ["students.id", "students.organization_id"]),
    )

    for table in _RLS_TABLES:
        policy = f"{table}_tenant_isolation"
        using = f"organization_id = app_org_id() OR app_org_id() = '{_SENTINEL}'::uuid"
        op.execute(
            f"""
            DO $$
            BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public'
                  AND tablename='{table}' AND policyname='{policy}') THEN
                    CREATE POLICY {policy} ON {table} USING ({using}) WITH CHECK ({using});
                END IF;
            END $$;
            """
        )
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY;")


def downgrade() -> None:
    for table in _RLS_TABLES:
        op.execute(f"DROP POLICY IF EXISTS {table}_tenant_isolation ON {table};")
        op.execute(f"ALTER TABLE {table} DISABLE ROW LEVEL SECURITY;")
    op.drop_table("exam_attempts")
    op.drop_table("voice_feedback")
    op.drop_table("substitute_delegations")
    op.drop_table("push_subscriptions")
    op.drop_column("support_tickets", "replied_at")
    op.drop_column("support_tickets", "reply")
    op.drop_column("support_tickets", "message")
    op.drop_column("exams", "time_limit_minutes")
