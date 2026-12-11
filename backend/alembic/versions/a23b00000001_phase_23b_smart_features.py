"""phase 23b: smart features (§23 items 5-10, Worker B)

Revision ID: a23b00000001
Revises: a23a00000001
Create Date: 2026-12-11

Roadmap step 4, Worker B (POST_PUSH_PLAN §23 items 5-10):
- ``homework.model_answer`` + ``model_answer_visible_at`` (§23.8):
  teacher's model answer, revealed to students only after the
  deadline (server-side enforcement in core._homework_out).
- ``scheduled_messages`` (§23.6): write now, surface at send_at as
  in-app notifications + a ready wa.me link for the teacher.
  No automatic WhatsApp send exists (needs WhatsApp Business, step 7).
- ``exam_attempts`` (§23.7): server-stamped start/submit timing and
  a hashed device fingerprint, used only to FLAG possible cheating.
  MERGE NOTE (Phase 23 combined): Worker A (a23a00000001, this
  revision's parent) already created exam_attempts with the exam-mode
  deadline columns + RLS. This revision therefore does NOT re-create
  the table; it adds duration_seconds + device_hash + the duration
  check constraint and relaxes started_at/deadline_at to nullable
  (untimed exams and submit-first attempts have no deadline).
- ``pre_session_alerts`` (§23.10): idempotency log for the 30-minute
  pre-session alert (unique per session + recipient).

Both new tables are tenant tables: Phase 15 RLS
tenant-isolation policy + FORCE, listed in tests/test_rls.py
TENANT_TABLES. Composite FKs include organization_id (D-006).
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

# revision identifiers, used by Alembic.
revision: str = "a23b00000001"
down_revision: Union[str, Sequence[str], None] = "a23a00000001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# exam_attempts RLS was already applied by a23a00000001 (merged table).
_RLS_TABLES = ["scheduled_messages", "pre_session_alerts"]
_SENTINEL = "00000000-0000-0000-0000-000000000000"


def _timestamps() -> list:
    return [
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
    ]


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column("homework", sa.Column("model_answer", sa.Text(), nullable=True))
    op.add_column(
        "homework",
        sa.Column(
            "model_answer_visible_at", sa.DateTime(timezone=True), nullable=True
        ),
    )

    op.create_table(
        "scheduled_messages",
        sa.Column("id", UUID(as_uuid=True), nullable=False),
        *_timestamps(),
        sa.Column("organization_id", UUID(as_uuid=True), nullable=False),
        sa.Column("created_by", UUID(as_uuid=True), nullable=False),
        sa.Column("group_id", UUID(as_uuid=True), nullable=True),
        sa.Column("student_id", UUID(as_uuid=True), nullable=True),
        sa.Column("recipient_phone", sa.Text(), nullable=True),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("send_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "status", sa.Text(), nullable=False, server_default="scheduled"
        ),
        sa.Column("surfaced_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "id", "organization_id", name="uq_scheduled_messages_id_org"
        ),
        sa.CheckConstraint(
            "status IN ('scheduled', 'due', 'sent', 'cancelled')",
            name="ck_scheduled_messages_status",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"], ["organizations.id"],
            name="fk_scheduled_messages_organization",
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name="fk_scheduled_messages_created_by"
        ),
        sa.ForeignKeyConstraint(
            ["group_id", "organization_id"],
            ["groups.id", "groups.organization_id"],
            name="fk_scheduled_messages_group",
        ),
        sa.ForeignKeyConstraint(
            ["student_id", "organization_id"],
            ["students.id", "students.organization_id"],
            name="fk_scheduled_messages_student",
        ),
    )
    op.create_index(
        "ix_scheduled_messages_organization_id",
        "scheduled_messages",
        ["organization_id"],
    )
    op.create_index(
        "ix_scheduled_messages_org_status_send",
        "scheduled_messages",
        ["organization_id", "status", "send_at"],
    )

    # exam_attempts already exists (a23a00000001: deadline columns +
    # RLS + indexes). Add the 23B cheating-signal columns only.
    op.add_column(
        "exam_attempts", sa.Column("duration_seconds", sa.Integer(), nullable=True)
    )
    op.add_column(
        "exam_attempts", sa.Column("device_hash", sa.Text(), nullable=True)
    )
    op.create_check_constraint(
        "ck_exam_attempts_duration_non_negative",
        "exam_attempts",
        "duration_seconds IS NULL OR duration_seconds >= 0",
    )
    # Untimed exams / submit-first attempts have no deadline, and a
    # submit-first attempt may have no start stamp.
    op.alter_column("exam_attempts", "deadline_at", nullable=True)
    op.alter_column("exam_attempts", "started_at", nullable=True)

    op.create_table(
        "pre_session_alerts",
        sa.Column("id", UUID(as_uuid=True), nullable=False),
        *_timestamps(),
        sa.Column("organization_id", UUID(as_uuid=True), nullable=False),
        sa.Column("group_id", UUID(as_uuid=True), nullable=False),
        sa.Column("session_date", sa.Date(), nullable=False),
        sa.Column("start_time", sa.Time(), nullable=False),
        sa.Column("recipient_user_id", UUID(as_uuid=True), nullable=False),
        sa.Column("notification_id", UUID(as_uuid=True), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "id", "organization_id", name="uq_pre_session_alerts_id_org"
        ),
        sa.UniqueConstraint(
            "organization_id",
            "group_id",
            "session_date",
            "start_time",
            "recipient_user_id",
            name="uq_pre_session_alerts_session_recipient",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"], ["organizations.id"],
            name="fk_pre_session_alerts_organization",
        ),
        sa.ForeignKeyConstraint(
            ["group_id", "organization_id"],
            ["groups.id", "groups.organization_id"],
            name="fk_pre_session_alerts_group",
        ),
        sa.ForeignKeyConstraint(
            ["recipient_user_id"], ["users.id"],
            name="fk_pre_session_alerts_recipient",
        ),
    )
    op.create_index(
        "ix_pre_session_alerts_organization_id",
        "pre_session_alerts",
        ["organization_id"],
    )
    op.create_index(
        "ix_pre_session_alerts_group_id", "pre_session_alerts", ["group_id"]
    )

    # RLS (Phase 15 pattern) on the two new tenant tables.
    for table in _RLS_TABLES:
        policy = f"{table}_tenant_isolation"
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
    op.drop_table("pre_session_alerts")
    # exam_attempts belongs to a23a00000001 — only undo this
    # revision's columns/constraint/nullability. Backfill NULLs
    # first (untimed/submit-first rows) so restoring NOT NULL works:
    # start falls back to submit/creation time, deadline to start.
    op.drop_constraint(
        "ck_exam_attempts_duration_non_negative", "exam_attempts", type_="check"
    )
    op.drop_column("exam_attempts", "device_hash")
    op.drop_column("exam_attempts", "duration_seconds")
    # FORCE RLS would hide every row from the backfill UPDATEs;
    # the platform sentinel (Phase 15) makes them visible.
    op.execute(
        "SELECT set_config('app.current_org_id', "
        "'00000000-0000-0000-0000-000000000000', true)"
    )
    op.execute(
        "UPDATE exam_attempts SET started_at = "
        "COALESCE(started_at, submitted_at, created_at) "
        "WHERE started_at IS NULL"
    )
    op.execute(
        "UPDATE exam_attempts SET deadline_at = started_at "
        "WHERE deadline_at IS NULL"
    )
    op.alter_column("exam_attempts", "started_at", nullable=False)
    op.alter_column("exam_attempts", "deadline_at", nullable=False)
    op.drop_table("scheduled_messages")
    op.drop_column("homework", "model_answer_visible_at")
    op.drop_column("homework", "model_answer")
