"""phase 22b: white label — per-org identity columns

Revision ID: 3569c891621f
Revises: 1e3eff1e6acb
Create Date: 2026-12-11

Roadmap step 3, workstream B (white label, owner-approved Dec 10):
every organization carries its own identity inside the app — logo,
colors, welcome line, teacher signature, login theme, one-click
theme preset, public contact links, and a public landing page flag.

- ``organizations.logo_url`` (TEXT NULL): a hosted image link the
  teacher pastes — the DURABLE way to set a logo.
- ``organizations.logo_upload_path`` (TEXT NULL): an optional file
  uploaded to the container's ephemeral disk
  (``storage/org-logos/<org_id>/logo.<ext>``). It VANISHES on
  redeploy — there is still no durable file storage (open decision,
  step 7). The UI says so next to the upload; nothing here pretends
  otherwise. ``logo_url`` wins when both are set.
- ``organizations.primary_color`` / ``accent_color`` (TEXT NULL,
  #RRGGBB, DB CHECK enforces the shape).
- ``organizations.welcome_line`` / ``signature_url`` /
  ``signature_name`` (TEXT NULL): the landing/login welcome line,
  and the teacher's signature (image link + printed name) shown on
  grade cards and receipts.
- ``organizations.login_theme`` (TEXT NOT NULL DEFAULT 'branded',
  CHECK IN ('branded', 'lamp', 'cinematic')): 'branded' = org
  colors + logo; 'lamp' = the pull-lamp login; 'cinematic' is
  reserved for the platform's own brand org (``is_brand_org``) —
  the service rejects it for every other org with a 422.
- ``organizations.theme_preset`` (TEXT NULL, CHECK IN
  ('be-brand', 'heritage', 'ocean', 'sunset', 'custom')): which
  one-click ready theme the colors came from; 'custom' when the
  teacher hand-edits colors. Heritage green/gold is one preset.
- ``organizations.landing_public`` (BOOLEAN NOT NULL DEFAULT true):
  the super admin hides an abusive org's public page by flipping
  this off (the public landing endpoint then 404s; login still
  works for the org's own students).
- ``organizations.is_brand_org`` (BOOLEAN NOT NULL DEFAULT false):
  marks the platform's own brand org (Be Brand) — only it gets
  the cinematic login. Super admin only.
- ``organizations.public_links`` (JSONB NOT NULL DEFAULT {}):
  the teacher's public contact links for the landing page
  (whatsapp/facebook/youtube/telegram/phone/location).

No new tables, so no RLS changes: ``organizations`` is already in
tests/test_rls.py TENANT_TABLES with policy + FORCE. Public reads
run under the platform sentinel, exactly like the public invite
preview (Phase 18).
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

# revision identifiers, used by Alembic.
revision: str = "3569c891621f"
down_revision: Union[str, Sequence[str], None] = "570f951d5a92"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column(
        "organizations",
        sa.Column("logo_url", sa.Text(), nullable=True),
    )
    op.add_column(
        "organizations",
        sa.Column("logo_upload_path", sa.Text(), nullable=True),
    )
    op.add_column(
        "organizations",
        sa.Column("primary_color", sa.Text(), nullable=True),
    )
    op.add_column(
        "organizations",
        sa.Column("accent_color", sa.Text(), nullable=True),
    )
    op.add_column(
        "organizations",
        sa.Column("welcome_line", sa.Text(), nullable=True),
    )
    op.add_column(
        "organizations",
        sa.Column("signature_url", sa.Text(), nullable=True),
    )
    op.add_column(
        "organizations",
        sa.Column("signature_name", sa.Text(), nullable=True),
    )
    op.add_column(
        "organizations",
        sa.Column(
            "login_theme",
            sa.Text(),
            nullable=False,
            server_default="branded",
        ),
    )
    op.add_column(
        "organizations",
        sa.Column("theme_preset", sa.Text(), nullable=True),
    )
    op.add_column(
        "organizations",
        sa.Column(
            "landing_public",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
    )
    op.add_column(
        "organizations",
        sa.Column(
            "is_brand_org",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )
    op.add_column(
        "organizations",
        sa.Column(
            "public_links",
            JSONB(),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
    )
    op.create_check_constraint(
        "ck_organizations_login_theme_valid",
        "organizations",
        "login_theme IN ('branded', 'lamp', 'cinematic')",
    )
    op.create_check_constraint(
        "ck_organizations_theme_preset_valid",
        "organizations",
        "theme_preset IS NULL OR theme_preset IN "
        "('be-brand', 'heritage', 'ocean', 'sunset', 'custom')",
    )
    op.create_check_constraint(
        "ck_organizations_primary_color_hex",
        "organizations",
        "primary_color IS NULL OR primary_color ~ '^#[0-9a-fA-F]{6}$'",
    )
    op.create_check_constraint(
        "ck_organizations_accent_color_hex",
        "organizations",
        "accent_color IS NULL OR accent_color ~ '^#[0-9a-fA-F]{6}$'",
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint(
        "ck_organizations_accent_color_hex", "organizations", type_="check"
    )
    op.drop_constraint(
        "ck_organizations_primary_color_hex", "organizations", type_="check"
    )
    op.drop_constraint(
        "ck_organizations_theme_preset_valid", "organizations", type_="check"
    )
    op.drop_constraint(
        "ck_organizations_login_theme_valid", "organizations", type_="check"
    )
    op.drop_column("organizations", "public_links")
    op.drop_column("organizations", "is_brand_org")
    op.drop_column("organizations", "landing_public")
    op.drop_column("organizations", "theme_preset")
    op.drop_column("organizations", "login_theme")
    op.drop_column("organizations", "signature_name")
    op.drop_column("organizations", "signature_url")
    op.drop_column("organizations", "welcome_line")
    op.drop_column("organizations", "accent_color")
    op.drop_column("organizations", "primary_color")
    op.drop_column("organizations", "logo_upload_path")
    op.drop_column("organizations", "logo_url")
