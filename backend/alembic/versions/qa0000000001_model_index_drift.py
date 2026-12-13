"""QA Dec 13: create model-declared indexes missing from migrations.

`alembic check` at launch000001 reported 46 index operations of drift:
35 indexes declared in app/models.py (index=True) that no migration
ever created, and 11 migration-only indexes not declared in the
models (now declared in models.py so autogenerate cannot propose
dropping them — incl. the uq_students_org_code uniqueness index).
This migration creates the 35 missing indexes; no columns change.

Revision ID: qa0000000001
Revises: launch000001
"""

from alembic import op

revision = "qa0000000001"
down_revision = "launch000001"
branch_labels = None
depends_on = None

# (index name, table, [columns]) — exactly the `add_index` set from
# `alembic check` at launch000001.
_INDEXES = [
    ("ix_exam_answers_exam_id", "exam_answers", ["exam_id"]),
    ("ix_exam_answers_organization_id", "exam_answers", ["organization_id"]),
    ("ix_exam_answers_question_id", "exam_answers", ["question_id"]),
    ("ix_exam_answers_student_id", "exam_answers", ["student_id"]),
    ("ix_exam_questions_exam_id", "exam_questions", ["exam_id"]),
    ("ix_exam_questions_organization_id", "exam_questions", ["organization_id"]),
    ("ix_group_schedules_group_id", "group_schedules", ["group_id"]),
    ("ix_group_schedules_organization_id", "group_schedules", ["organization_id"]),
    ("ix_learning_materials_organization_id", "learning_materials", ["organization_id"]),
    ("ix_lesson_watch_segments_material_id", "lesson_watch_segments", ["material_id"]),
    ("ix_lesson_watch_segments_organization_id", "lesson_watch_segments", ["organization_id"]),
    ("ix_lesson_watch_segments_student_id", "lesson_watch_segments", ["student_id"]),
    ("ix_notification_deliveries_notification_id", "notification_deliveries", ["notification_id"]),
    ("ix_notification_deliveries_organization_id", "notification_deliveries", ["organization_id"]),
    ("ix_notification_preferences_organization_id", "notification_preferences", ["organization_id"]),
    ("ix_notification_preferences_user_id", "notification_preferences", ["user_id"]),
    ("ix_notifications_organization_id", "notifications", ["organization_id"]),
    ("ix_notifications_user_id", "notifications", ["user_id"]),
    ("ix_payment_intents_fee_id", "payment_intents", ["fee_id"]),
    ("ix_payment_intents_organization_id", "payment_intents", ["organization_id"]),
    ("ix_payment_intents_student_id", "payment_intents", ["student_id"]),
    ("ix_revision_quiz_draft_questions_draft_id", "revision_quiz_draft_questions", ["draft_id"]),
    ("ix_revision_quiz_draft_questions_organization_id", "revision_quiz_draft_questions", ["organization_id"]),
    ("ix_revision_quiz_drafts_organization_id", "revision_quiz_drafts", ["organization_id"]),
    ("ix_speaking_submissions_organization_id", "speaking_submissions", ["organization_id"]),
    ("ix_speaking_submissions_speaking_task_id", "speaking_submissions", ["speaking_task_id"]),
    ("ix_speaking_submissions_student_id", "speaking_submissions", ["student_id"]),
    ("ix_speaking_tasks_group_id", "speaking_tasks", ["group_id"]),
    ("ix_speaking_tasks_organization_id", "speaking_tasks", ["organization_id"]),
    ("ix_student_invites_group_id", "student_invites", ["group_id"]),
    ("ix_student_invites_organization_id", "student_invites", ["organization_id"]),
    ("ix_student_links_organization_id", "student_links", ["organization_id"]),
    ("ix_student_notes_organization_id", "student_notes", ["organization_id"]),
    ("ix_student_notes_student_id", "student_notes", ["student_id"]),
    ("ix_support_tickets_organization_id", "support_tickets", ["organization_id"]),
]


def upgrade() -> None:
    for name, table, columns in _INDEXES:
        op.create_index(
            name, table, columns, if_not_exists=True
        )


def downgrade() -> None:
    for name, table, _columns in reversed(_INDEXES):
        op.drop_index(
            name, table_name=table, if_exists=True
        )
