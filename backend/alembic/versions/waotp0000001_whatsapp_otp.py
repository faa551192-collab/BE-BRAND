"""WhatsApp OTP: users.phone_verified_at + OTP code/request tables.

Platform-level tables like password_resets (no organization_id, no
RLS): a code belongs to a user account + phone, not to a tenant.
Codes are stored only as HMAC hashes (app/otp.py); the request
ledger stores only HMAC hashes of phone/IP for DB-counted rate
limits.

Revision ID: waotp0000001
Revises: bill00000001 (parallel Dec 13 billing migration; rebase to stor00000001 if pushed without it)
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "waotp0000001"
down_revision = "bill00000001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column(
            "phone_verified_at", sa.DateTime(timezone=True), nullable=True
        ),
    )
    op.create_table(
        "whatsapp_otp_codes",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id"),
            nullable=False,
        ),
        sa.Column("phone_e164", sa.Text(), nullable=False),
        sa.Column("purpose", sa.Text(), nullable=False),
        sa.Column("code_hmac", sa.Text(), nullable=False),
        sa.Column(
            "expires_at", sa.DateTime(timezone=True), nullable=False
        ),
        sa.Column(
            "consumed_at", sa.DateTime(timezone=True), nullable=True
        ),
        sa.Column(
            "attempts",
            sa.Integer(),
            nullable=False,
            server_default="0",
        ),
        sa.Column(
            "delivery_status",
            sa.Text(),
            nullable=False,
            server_default="pending",
        ),
        sa.Column("provider_message_id", sa.Text(), nullable=True),
        sa.CheckConstraint(
            "purpose IN ('password_reset', 'account_activation')",
            name="ck_whatsapp_otp_codes_purpose",
        ),
        sa.CheckConstraint(
            "delivery_status IN ('pending', 'sent', 'failed', "
            "'log_only', 'provider_off')",
            name="ck_whatsapp_otp_codes_delivery_status",
        ),
        sa.CheckConstraint(
            "attempts >= 0", name="ck_whatsapp_otp_codes_attempts"
        ),
    )
    op.create_index(
        "ix_whatsapp_otp_codes_user_id", "whatsapp_otp_codes", ["user_id"]
    )
    op.create_index(
        "ix_whatsapp_otp_codes_user_purpose_created",
        "whatsapp_otp_codes",
        ["user_id", "purpose", "created_at"],
    )
    op.create_table(
        "whatsapp_otp_requests",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("phone_hash", sa.Text(), nullable=False),
        sa.Column("ip_hash", sa.Text(), nullable=False),
        sa.Column("purpose", sa.Text(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.CheckConstraint(
            "purpose IN ('password_reset', 'account_activation')",
            name="ck_whatsapp_otp_requests_purpose",
        ),
        sa.CheckConstraint(
            "kind IN ('request', 'verify_failed')",
            name="ck_whatsapp_otp_requests_kind",
        ),
    )
    op.create_index(
        "ix_whatsapp_otp_requests_phone_created",
        "whatsapp_otp_requests",
        ["phone_hash", "purpose", "kind", "created_at"],
    )
    op.create_index(
        "ix_whatsapp_otp_requests_ip_created",
        "whatsapp_otp_requests",
        ["ip_hash", "kind", "created_at"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_whatsapp_otp_requests_ip_created",
        table_name="whatsapp_otp_requests",
    )
    op.drop_index(
        "ix_whatsapp_otp_requests_phone_created",
        table_name="whatsapp_otp_requests",
    )
    op.drop_table("whatsapp_otp_requests")
    op.drop_index(
        "ix_whatsapp_otp_codes_user_purpose_created",
        table_name="whatsapp_otp_codes",
    )
    op.drop_index(
        "ix_whatsapp_otp_codes_user_id", table_name="whatsapp_otp_codes"
    )
    op.drop_table("whatsapp_otp_codes")
    op.drop_column("users", "phone_verified_at")
