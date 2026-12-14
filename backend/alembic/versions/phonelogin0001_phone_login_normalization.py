"""phone login normalization (restored missing revision).

Revision ID: phonelogin0001
Revises: trialapp0001
Create Date: 2026-12-14

phasea000001 revises phonelogin0001, but this file was never
committed, so Alembic could not build the revision map and every
deploy since batch B failed in the pre-deploy migration step.
This restores the missing link as a safe, idempotent data-only
migration: users.phone values that unambiguously normalize to
E.164 (the same rules as app.contacts.normalize_phone) are
rewritten in that form so phone login can find them. Rows whose
normalized form would collide with another account, or that do
not normalize at all, are left untouched. No schema change:
users.phone is already nullable and unique.
"""
import re

from alembic import op
import sqlalchemy as sa

revision = "phonelogin0001"
down_revision = "trialapp0001"
branch_labels = None
depends_on = None

_EGYPTIAN_MOBILE = re.compile(r"^\+20(10|11|12|15)\d{8}$")
_GENERIC_E164 = re.compile(r"^\+\d{8,15}$")


def _normalize_phone(raw):
    if raw is None:
        return None
    cleaned = re.sub(r"[\s\-().]", "", str(raw).strip())
    if not cleaned:
        return None
    if cleaned.startswith("00"):
        cleaned = "+" + cleaned[2:]
    elif cleaned.startswith("20") and len(cleaned) == 12:
        cleaned = "+" + cleaned
    elif cleaned.startswith("01") and len(cleaned) == 11:
        cleaned = "+20" + cleaned[1:]
    if not cleaned.startswith("+"):
        return None
    if cleaned.startswith("+20"):
        return cleaned if _EGYPTIAN_MOBILE.match(cleaned) else None
    return cleaned if _GENERIC_E164.match(cleaned) else None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "users" not in inspector.get_table_names():
        return
    columns = {column["name"] for column in inspector.get_columns("users")}
    if "phone" not in columns or "id" not in columns:
        return
    rows = bind.execute(
        sa.text("SELECT id, phone FROM users WHERE phone IS NOT NULL")
    ).fetchall()
    targets = {}
    for row in rows:
        normalized = _normalize_phone(row[1])
        if normalized is not None:
            targets.setdefault(normalized, []).append(row[0])
    for row in rows:
        normalized = _normalize_phone(row[1])
        if normalized is None or normalized == row[1]:
            continue
        if len(targets.get(normalized, [])) != 1:
            continue
        bind.execute(
            sa.text("UPDATE users SET phone = :phone WHERE id = :id"),
            {"phone": normalized, "id": row[0]},
        )


def downgrade() -> None:
    # Data normalization is not reversible; the original spellings
    # were not recorded. Downgrading only moves the version marker.
    pass
