"""phase e notification preferences and deliveries

Revision ID: 7f3e2a1b9c4d
Revises: 6e7c55bf6c2b
Create Date: 2026-12-09

Phase E — Notifications / WhatsApp:
- New ``notification_preferences`` table: one row per user per
  organization per channel. ``opted_in`` is False by default — the
  delivery job sends WhatsApp only when the recipient explicitly
  opted in. Unique (user_id, organization_id, channel).
- New ``notification_deliveries`` table: one row per notification
  per channel, recording the provider outcome (sent + provider
  message id, failed + error, or skipped + reason). Unique
  (notification_id, channel).
- ``notifications.student_id`` (nullable): the delivery job needs
  to know WHICH student a notification is about (student name,
  parent phone). The creation helper already knows the student id;
  this column records it. Composite FK [student_id, organization_id]
  so a notification can never point at another org's student.
- All three are tenant tables: RLS policy (org = session org, or
  the platform sentinel) + FORCE ROW LEVEL SECURITY, same pattern
  as Phase 15. The app_org_id() helper comes from the Phase 15
  migration, which always runs before this one.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "7f3e2a1b9c4d"
down_revision: Union[str, Sequence[str], None] = "6e7c55bf6c2b"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SENTINEL = "00000000-0000-0000-0000-000000000000"


def _rls_policy(table: str) -> None:
    op.execute(
        f"""
        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM pg_policies
                WHERE schemaname = 'public'
                  AND tablename = '{table}'
                  AND policyname = '{table}_tenant_isolation'
            ) THEN
                CREATE POLICY {table}_tenant_isolation
                    ON {table}
                    USING (organization_id = app_org_id()
                           OR app_org_id() = '{_SENTINEL}'::uuid)
                    WITH CHECK (organization_id = app_org_id()
                                OR app_org_id() = '{_SENTINEL}'::uuid);
            END IF;
        END $$;
        """
    )
    op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;")
    op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY;")


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "notification_preferences",
        sa.Column("id", sa.UUID(), nullable=False),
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
        sa.Column("organization_id", sa.UUID(), nullable=False),
        sa.Column("user_id", sa.UUID(), nullable=False),
        sa.Column(
            "channel", sa.Text(), nullable=False, server_default="whatsapp"
        ),
        sa.Column(
            "opted_in", sa.Boolean(), nullable=False, server_default="false"
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            name="fk_notification_preferences_organization",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name="fk_notification_preferences_user"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_notification_preferences"),
        sa.UniqueConstraint(
            "id",
            "organization_id",
            name="uq_notification_preferences_id_org",
        ),
        sa.UniqueConstraint(
            "user_id",
            "organization_id",
            "channel",
            name="uq_notification_preferences_user_org_channel",
        ),
    )
    op.create_index(
        "ix_notification_preferences_org_user",
        "notification_preferences",
        ["organization_id", "user_id"],
    )
    _rls_policy("notification_preferences")

    op.create_table(
        "notification_deliveries",
        sa.Column("id", sa.UUID(), nullable=False),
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
        sa.Column("organization_id", sa.UUID(), nullable=False),
        sa.Column("notification_id", sa.UUID(), nullable=False),
        sa.Column(
            "channel", sa.Text(), nullable=False, server_default="whatsapp"
        ),
        sa.Column(
            "status", sa.Text(), nullable=False, server_default="pending"
        ),
        sa.Column("provider_message_id", sa.Text(), nullable=True),
        sa.Column("error", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            name="fk_notification_deliveries_organization",
        ),
        # Composite FK: notifications has no single-column PK — its
        # unique key is (id, organization_id) (Phase 13 migration).
        sa.ForeignKeyConstraint(
            ["notification_id", "organization_id"],
            ["notifications.id", "notifications.organization_id"],
            name="fk_notification_deliveries_notification",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_notification_deliveries"),
        sa.UniqueConstraint(
            "id",
            "organization_id",
            name="uq_notification_deliveries_id_org",
        ),
        sa.UniqueConstraint(
            "notification_id",
            "channel",
            name="uq_notification_deliveries_notification_channel",
        ),
        sa.CheckConstraint(
            "status IN ('pending', 'sent', 'failed', 'skipped')",
            name="ck_notification_deliveries_status",
        ),
    )
    op.create_index(
        "ix_notification_deliveries_org_status",
        "notification_deliveries",
        ["organization_id", "status"],
    )
    _rls_policy("notification_deliveries")

    # The delivery job needs the student a notification is about.
    op.add_column(
        "notifications", sa.Column("student_id", sa.UUID(), nullable=True)
    )
    op.create_foreign_key(
        "fk_notifications_student",
        "notifications",
        "students",
        ["student_id", "organization_id"],
        ["id", "organization_id"],
    )
    op.create_index(
        "ix_notifications_student_id", "notifications", ["student_id"]
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index("ix_notifications_student_id", table_name="notifications")
    op.drop_constraint(
        "fk_notifications_student", "notifications", type_="foreignkey"
    )
    op.drop_column("notifications", "student_id")
    op.execute(
        "DROP POLICY IF EXISTS notification_deliveries_tenant_isolation "
        "ON notification_deliveries;"
    )
    op.execute(
        "ALTER TABLE notification_deliveries DISABLE ROW LEVEL SECURITY;"
    )
    op.drop_index(
        "ix_notification_deliveries_org_status",
        table_name="notification_deliveries",
    )
    op.drop_table("notification_deliveries")
    op.execute(
        "DROP POLICY IF EXISTS notification_preferences_tenant_isolation "
        "ON notification_preferences;"
    )
    op.execute(
        "ALTER TABLE notification_preferences DISABLE ROW LEVEL SECURITY;"
    )
    op.drop_index(
        "ix_notification_preferences_org_user",
        table_name="notification_preferences",
    )
    op.drop_table("notification_preferences")
