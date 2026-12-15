"""Blue theme preset (Dec 15 identity).

- ``organizations.theme_preset`` CHECK gains ``'blue'`` (blue
  identity preset, alongside ``'mono'`` from mono00000001).

Idempotent, like the mono migration: the CHECK is only touched
when ``'blue'`` is not in it yet, so re-running against an
environment that already has it (manual fix, partial deploy,
fresh ``create_all`` schema) is a no-op instead of an error.
Downgrade clears ``blue`` presets before restoring the previous
CHECK (which keeps ``'mono'``), so it cannot fail on rows written
under the new schema.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "blue00000001"
down_revision: Union[str, Sequence[str], None] = "mono00000001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_THEME_OLD = (
    "theme_preset IS NULL OR theme_preset IN "
    "('be-brand', 'heritage', 'ocean', 'sunset', 'custom', 'mono')"
)
_THEME_NEW = (
    "theme_preset IS NULL OR theme_preset IN "
    "('be-brand', 'heritage', 'ocean', 'sunset', 'custom', "
    "'mono', 'blue')"
)


def _check_constraints(table: str) -> dict[str, str]:
    inspector = sa.inspect(op.get_bind())
    if table not in inspector.get_table_names():
        return {}
    return {
        constraint["name"]: constraint.get("sqltext") or ""
        for constraint in inspector.get_check_constraints(table)
    }


def _replace_check(table: str, name: str, condition: str) -> None:
    existing = _check_constraints(table)
    if name in existing:
        op.drop_constraint(name, table, type_="check")
    op.create_check_constraint(name, table, condition)


def upgrade() -> None:
    # Theme preset: only touch the CHECK when 'blue' is not in it yet.
    theme_checks = _check_constraints("organizations")
    current = theme_checks.get("ck_organizations_theme_preset_valid", "")
    if "'blue'" not in current:
        _replace_check(
            "organizations",
            "ck_organizations_theme_preset_valid",
            _THEME_NEW,
        )


def downgrade() -> None:
    # Rows written under the new schema must not block the old CHECK.
    op.execute(
        "UPDATE organizations SET theme_preset = NULL "
        "WHERE theme_preset = 'blue'"
    )
    _replace_check(
        "organizations", "ck_organizations_theme_preset_valid", _THEME_OLD
    )
