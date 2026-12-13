"""Teacher trial applications (owner decision Dec 13, 22:47 EET).

The free trial month is by application only: a teacher applies
(name, WhatsApp, email + chosen password hash, subject, grades,
area, student count, identity/proof note), the platform owner
approves or rejects from the Super Admin queue, and approval
creates the organization + owner + unlimited trial month.

Platform-level table (like platform_announcements): no tenant RLS —
access is app-layer enforced (SUPER_ADMIN queue, or the applicant's
hashed status token). password_hash / status_token_hash are never
returned by any endpoint.

Revision ID: trialapp0001
Revises: payrail00001
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import CITEXT, JSONB, UUID

revision: str = "trialapp0001"
down_revision: Union[str, Sequence[str], None] = "payrail00001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "trial_applications",
        sa.Column("id", UUID(as_uuid=True), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True),
            server_default=sa.text("now()"), nullable=False,
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True),
            server_default=sa.text("now()"), nullable=False,
        ),
        sa.Column("full_name", sa.Text(), nullable=False),
        sa.Column("phone", sa.Text(), nullable=False),
        sa.Column("email", CITEXT(), nullable=False),
        sa.Column("password_hash", sa.Text(), nullable=False),
        sa.Column("subject", sa.Text(), nullable=False),
        sa.Column(
            "grades", JSONB(), nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column("area", sa.Text(), nullable=False),
        sa.Column(
            "student_count", sa.Integer(), nullable=False,
            server_default="0",
        ),
        sa.Column("identity_note", sa.Text(), nullable=False),
        sa.Column("org_name", sa.Text(), nullable=True),
        sa.Column(
            "status", sa.Text(), nullable=False,
            server_default="pending",
        ),
        sa.Column("rejection_reason", sa.Text(), nullable=True),
        sa.Column("reviewed_by_user_id", UUID(as_uuid=True), nullable=True),
        sa.Column(
            "reviewed_at", sa.DateTime(timezone=True), nullable=True
        ),
        sa.Column("organization_id", UUID(as_uuid=True), nullable=True),
        sa.Column("owner_user_id", UUID(as_uuid=True), nullable=True),
        sa.Column("status_token_hash", sa.Text(), nullable=False),
        sa.Column("submitter_ip_hash", sa.Text(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(
            ["reviewed_by_user_id"], ["users.id"],
            name="fk_trial_applications_reviewed_by",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"], ["organizations.id"],
            name="fk_trial_applications_organization",
        ),
        sa.ForeignKeyConstraint(
            ["owner_user_id"], ["users.id"],
            name="fk_trial_applications_owner_user",
        ),
        sa.CheckConstraint(
            "status IN ('pending', 'approved', 'rejected')",
            name="ck_trial_applications_status",
        ),
        sa.CheckConstraint(
            "student_count >= 0 AND student_count <= 100000",
            name="ck_trial_applications_student_count",
        ),
    )
    op.create_index(
        "ix_trial_applications_status_created",
        "trial_applications", ["status", "created_at"],
    )
    op.create_index(
        "ix_trial_applications_phone", "trial_applications", ["phone"]
    )
    op.create_index(
        "ix_trial_applications_email", "trial_applications", ["email"]
    )


def downgrade() -> None:
    op.drop_index(
        "ix_trial_applications_email", table_name="trial_applications"
    )
    op.drop_index(
        "ix_trial_applications_phone", table_name="trial_applications"
    )
    op.drop_index(
        "ix_trial_applications_status_created",
        table_name="trial_applications",
    )
    op.drop_table("trial_applications")
