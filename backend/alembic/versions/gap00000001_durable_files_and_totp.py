"""Gap-audit fix wave: durable DB file storage + TOTP 2FA.

- ``stored_files``: uploaded logo/signature/student-photo/homework
  bytes in Postgres (bytea) instead of the ephemeral container
  disk, keyed by the existing *_path / file_storage_key values.
  Tenant table: Phase 15 RLS policy + FORCE, listed in
  tests/test_rls.py TENANT_TABLES.
- ``user_totp``: TOTP 2FA enrollment per user (secret encrypted at
  rest). User-keyed like refresh_tokens/password_resets — no tenant
  RLS (it has no organization_id; access is only ever by the
  authenticated user's own id in app/totp.py).

Revision ID: gap00000001
Revises: logo00000001
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB, UUID

revision: str = "gap00000001"
down_revision: Union[str, Sequence[str], None] = "logo00000001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SENTINEL = "00000000-0000-0000-0000-000000000000"


def _timestamps() -> list:
    return [
        sa.Column(
            "created_at", sa.DateTime(timezone=True),
            server_default=sa.text("now()"), nullable=False,
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True),
            server_default=sa.text("now()"), nullable=False,
        ),
    ]


def upgrade() -> None:
    op.create_table(
        "stored_files",
        sa.Column("id", UUID(as_uuid=True), nullable=False),
        *_timestamps(),
        sa.Column("organization_id", UUID(as_uuid=True), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("storage_key", sa.Text(), nullable=False),
        sa.Column("mime_type", sa.Text(), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("data", sa.LargeBinary(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "id", "organization_id", name="uq_stored_files_id_org"
        ),
        sa.UniqueConstraint(
            "organization_id", "storage_key",
            name="uq_stored_files_org_key",
        ),
        sa.CheckConstraint(
            "kind IN ('logo', 'signature', 'student_photo', 'homework')",
            name="ck_stored_files_kind",
        ),
        sa.CheckConstraint(
            "size_bytes > 0 AND size_bytes <= 10485760",
            name="ck_stored_files_size_cap",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"], ["organizations.id"],
            name="fk_stored_files_organization",
        ),
    )
    op.create_index(
        "ix_stored_files_organization_id", "stored_files",
        ["organization_id"],
    )
    # RLS (Phase 15 pattern): tenant isolation + FORCE.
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
                  AND tablename = 'stored_files'
                  AND policyname = 'stored_files_tenant_isolation'
            ) THEN
                CREATE POLICY stored_files_tenant_isolation
                    ON stored_files
                    USING ({using})
                    WITH CHECK ({using});
            END IF;
        END $$;
        """
    )
    op.execute("ALTER TABLE stored_files ENABLE ROW LEVEL SECURITY;")
    op.execute("ALTER TABLE stored_files FORCE ROW LEVEL SECURITY;")

    op.create_table(
        "user_totp",
        sa.Column("id", UUID(as_uuid=True), nullable=False),
        *_timestamps(),
        sa.Column("user_id", UUID(as_uuid=True), nullable=False),
        sa.Column("secret_encrypted", sa.Text(), nullable=False),
        sa.Column(
            "enabled", sa.Boolean(), nullable=False,
            server_default="false",
        ),
        sa.Column(
            "confirmed_at", sa.DateTime(timezone=True), nullable=True
        ),
        sa.Column("last_used_counter", sa.BigInteger(), nullable=True),
        sa.Column(
            "recovery_code_hashes", JSONB(), nullable=False,
            server_default="[]",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", name="uq_user_totp_user"),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name="fk_user_totp_user"
        ),
    )
    op.create_index("ix_user_totp_user_id", "user_totp", ["user_id"])


def downgrade() -> None:
    op.drop_table("user_totp")
    op.execute(
        "DROP POLICY IF EXISTS stored_files_tenant_isolation "
        "ON stored_files;"
    )
    op.execute("ALTER TABLE stored_files DISABLE ROW LEVEL SECURITY;")
    op.drop_table("stored_files")
