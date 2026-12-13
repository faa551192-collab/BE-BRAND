"""Dec 13 backend review: composite indexes for paginated lists.

Each index matches a real filtered+sorted list query that now
paginates at 20-50/page (tenant + filter + sort columns), so a page
read is an index scan instead of a scan+sort of the whole org.

Revision ID: sec130000001
Revises: qa0000000001
"""

from alembic import op

revision = "sec130000001"
down_revision = "qa0000000001"
branch_labels = None
depends_on = None

_INDEXES = [
    ("ix_student_notes_org_student_created", "student_notes",
     ["organization_id", "student_id", "created_at"]),
    ("ix_student_invites_org_created", "student_invites",
     ["organization_id", "created_at"]),
    ("ix_student_invites_org_group_created", "student_invites",
     ["organization_id", "group_id", "created_at"]),
    ("ix_student_invites_org_student_created", "student_invites",
     ["organization_id", "student_id", "created_at"]),
    ("ix_groups_org_created", "groups",
     ["organization_id", "created_at"]),
    ("ix_groups_org_name", "groups", ["organization_id", "name"]),
    ("ix_group_enrollments_org_group_active_enrolled",
     "group_enrollments",
     ["organization_id", "group_id", "ended_at", "enrolled_at"]),
    ("ix_payment_claims_org_status_created", "payment_claims",
     ["organization_id", "status", "created_at"]),
    ("ix_audit_logs_action_created", "audit_logs",
     ["action", "created_at"]),
    ("ix_support_tickets_org_creator_created", "support_tickets",
     ["organization_id", "created_by", "created_at"]),
    ("ix_platform_announcements_active_created",
     "platform_announcements", ["is_active", "created_at"]),
    ("ix_background_jobs_org_updated", "background_jobs",
     ["organization_id", "updated_at"]),
    ("ix_background_jobs_org_requester_updated", "background_jobs",
     ["organization_id", "requested_by_user_id", "updated_at"]),
    ("ix_substitute_delegations_org_created",
     "substitute_delegations", ["organization_id", "created_at"]),
    ("ix_voice_feedback_org_homework_created", "voice_feedback",
     ["organization_id", "homework_submission_id", "created_at"]),
    ("ix_voice_feedback_org_speaking_created", "voice_feedback",
     ["organization_id", "speaking_submission_id", "created_at"]),
    ("ix_scheduled_messages_org_send", "scheduled_messages",
     ["organization_id", "send_at"]),
]


def upgrade() -> None:
    for name, table, columns in _INDEXES:
        op.create_index(name, table, columns, if_not_exists=True)


def downgrade() -> None:
    for name, table, _columns in reversed(_INDEXES):
        op.drop_index(name, table_name=table, if_exists=True)
