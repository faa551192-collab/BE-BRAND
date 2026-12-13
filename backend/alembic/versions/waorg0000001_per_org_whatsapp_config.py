"""Per-organization WhatsApp config (owner decision).

WhatsApp must send from EACH TEACHER/org's own number, never from a
platform number. This creates ``organization_whatsapp_configs`` — one
row per organization holding that org's Meta phone_number_id,
waba_id, display number, Fernet-encrypted access token, connection
status (disconnected/pending/connected/error), connection method
(manual/embedded_signup) and per-WABA template approval status.

Tenant table: Phase 15 RLS policy + FORCE, listed in
tests/test_rls.py TENANT_TABLES. The token column only ever holds
ciphertext (app/whatsapp_config.py); no endpoint returns it.

Also adds ``whatsapp_otp_codes.organization_id``: which org's own
number sends a minted code (resolved from the user's memberships at
mint time, so background dispatch routes to the same org).

Revision ID: waorg0000001
Revises: waotp0000001
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB, UUID

revision: str = "waorg0000001"
down_revision: Union[str, Sequence[str], None] = "waotp0000001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SENTINEL = "00000000-0000-0000-0000-000000000000"
_TABLE = "organization_whatsapp_configs"


def upgrade() -> None:
    op.create_table(
        _TABLE,
        sa.Column("id", UUID(as_uuid=True), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True),
            server_default=sa.text("now()"), nullable=False,
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True),
            server_default=sa.text("now()"), nullable=False,
        ),
        sa.Column("organization_id", UUID(as_uuid=True), nullable=False),
        sa.Column("phone_number_id", sa.Text(), nullable=True),
        sa.Column("waba_id", sa.Text(), nullable=True),
        sa.Column("display_number", sa.Text(), nullable=True),
        sa.Column("access_token_encrypted", sa.Text(), nullable=True),
        sa.Column(
            "status", sa.Text(), nullable=False,
            server_default="disconnected",
        ),
        sa.Column("connection_method", sa.Text(), nullable=True),
        sa.Column(
            "token_expires_at", sa.DateTime(timezone=True),
            nullable=True,
        ),
        sa.Column(
            "templates_status", JSONB(), nullable=False,
            server_default="{}",
        ),
        sa.Column(
            "templates_checked_at", sa.DateTime(timezone=True),
            nullable=True,
        ),
        sa.Column(
            "connected_at", sa.DateTime(timezone=True), nullable=True
        ),
        sa.Column(
            "last_verified_at", sa.DateTime(timezone=True),
            nullable=True,
        ),
        sa.Column("last_error", sa.Text(), nullable=True),
        sa.Column("connected_by_user_id", UUID(as_uuid=True),
                  nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "id", "organization_id",
            name="uq_org_whatsapp_configs_id_org",
        ),
        sa.UniqueConstraint(
            "organization_id", name="uq_org_whatsapp_configs_org"
        ),
        sa.CheckConstraint(
            "status IN ('disconnected', 'pending', 'connected', "
            "'error')",
            name="ck_org_whatsapp_configs_status",
        ),
        sa.CheckConstraint(
            "connection_method IS NULL OR connection_method IN "
            "('manual', 'embedded_signup')",
            name="ck_org_whatsapp_configs_method",
        ),
        sa.CheckConstraint(
            "status <> 'connected' OR (phone_number_id IS NOT NULL "
            "AND access_token_encrypted IS NOT NULL)",
            name="ck_org_whatsapp_configs_connected_has_creds",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"], ["organizations.id"],
            name="fk_org_whatsapp_configs_organization",
        ),
        sa.ForeignKeyConstraint(
            ["connected_by_user_id"], ["users.id"],
            name="fk_org_whatsapp_configs_connected_by",
        ),
    )
    op.create_index(
        "ix_organization_whatsapp_configs_organization_id",
        _TABLE, ["organization_id"],
    )
    # RLS (Phase 15 pattern): tenant isolation + FORCE. The token
    # ciphertext is only ever visible inside its own org's context
    # (or the server-side platform sentinel for job/OTP routing).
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
                  AND tablename = '{_TABLE}'
                  AND policyname = '{_TABLE}_tenant_isolation'
            ) THEN
                CREATE POLICY {_TABLE}_tenant_isolation
                    ON {_TABLE}
                    USING ({using})
                    WITH CHECK ({using});
            END IF;
        END $$;
        """
    )
    op.execute(f"ALTER TABLE {_TABLE} ENABLE ROW LEVEL SECURITY;")
    op.execute(f"ALTER TABLE {_TABLE} FORCE ROW LEVEL SECURITY;")

    # Which org's own number sends a minted OTP code.
    op.add_column(
        "whatsapp_otp_codes",
        sa.Column(
            "organization_id", UUID(as_uuid=True), nullable=True
        ),
    )
    op.create_foreign_key(
        "fk_whatsapp_otp_codes_organization",
        "whatsapp_otp_codes", "organizations",
        ["organization_id"], ["id"],
    )
    op.create_index(
        "ix_whatsapp_otp_codes_organization_id",
        "whatsapp_otp_codes", ["organization_id"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_whatsapp_otp_codes_organization_id",
        table_name="whatsapp_otp_codes",
    )
    op.drop_constraint(
        "fk_whatsapp_otp_codes_organization",
        "whatsapp_otp_codes", type_="foreignkey",
    )
    op.drop_column("whatsapp_otp_codes", "organization_id")
    op.execute(
        f"DROP POLICY IF EXISTS {_TABLE}_tenant_isolation ON {_TABLE};"
    )
    op.execute(f"ALTER TABLE {_TABLE} DISABLE ROW LEVEL SECURITY;")
    op.drop_table(_TABLE)
