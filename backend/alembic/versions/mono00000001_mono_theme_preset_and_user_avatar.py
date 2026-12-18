"""Mono theme preset + user avatar (Dec 15 identity).

- ``organizations.theme_preset`` CHECK gains ``'mono'`` (white/black
  identity from the owner's references; no purple, no orange).
- ``users.avatar_path`` / ``users.avatar_organization_id``: the
  user's own avatar, bytes in ``stored_files`` under the org whose
  storage row holds them (that table is org-scoped + RLS).
- ``stored_files.kind`` CHECK gains ``'user_avatar'``.
- Indexes for the new reads (roster, activity feed, fee_status
  filter) so they stay fast at centre scale — no N+1, no org scan.

Idempotent: every step checks the live schema first, so re-running
against an environment that already has part of this (manual fix,
partial deploy) is a no-op instead of an error. Downgrade clears
``mono`` presets and avatar pointers before restoring the old
CHECKs, so it cannot fail on rows written under the new schema.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "mono00000001"
down_revision: Union[str, Sequence[str], None] = "memberfix0001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_THEME_OLD = (
    "theme_preset IS NULL OR theme_preset IN "
    "('be-brand', 'heritage', 'ocean', 'sunset', 'custom')"
)
_THEME_NEW = (
    "theme_preset IS NULL OR theme_preset IN "
    "('be-brand', 'heritage', 'ocean', 'sunset', 'custom', 'mono')"
)
_KIND_OLD = (
    "kind IN ('logo', 'signature', 'student_photo', 'homework', "
    "'payment_screenshot')"
)
_KIND_NEW = (
    "kind IN ('logo', 'signature', 'student_photo', 'homework', "
    "'payment_screenshot', 'user_avatar')"
)


def _columns(table: str) -> set[str]:
    inspector = sa.inspect(op.get_bind())
    if table not in inspector.get_table_names():
        return set()
    return {column["name"] for column in inspector.get_columns(table)}


def _check_constraints(table: str) -> dict[str, str]:
    inspector = sa.inspect(op.get_bind())
    if table not in inspector.get_table_names():
        return {}
    return {
        constraint["name"]: constraint.get("sqltext") or ""
        for constraint in inspector.get_check_constraints(table)
    }


_INDEXES = (
    ("ix_attendance_org_group_date", "attendance_records",
     "organization_id, group_id, session_date"),
    ("ix_attendance_org_updated", "attendance_records",
     "organization_id, updated_at DESC"),
    ("ix_exam_results_org_updated", "exam_results",
     "organization_id, updated_at DESC"),
    ("ix_homework_submissions_org_status_updated", "homework_submissions",
     "organization_id, status, updated_at DESC"),
    ("ix_fees_org_student_due", "fees",
     "organization_id, student_id, due_date"),
)


def _replace_check(table: str, name: str, condition: str) -> None:
    existing = _check_constraints(table)
    if name in existing:
        op.drop_constraint(name, table, type_="check")
    op.create_check_constraint(name, table, condition)


def upgrade() -> None:
    # Theme preset: only touch the CHECK when 'mono' is not in it yet.
    theme_checks = _check_constraints("organizations")
    current = theme_checks.get("ck_organizations_theme_preset_valid", "")
    if "'mono'" not in current:
        _replace_check(
            "organizations",
            "ck_organizations_theme_preset_valid",
            _THEME_NEW,
        )

    user_columns = _columns("users")
    if "avatar_path" not in user_columns:
        op.add_column(
            "users", sa.Column("avatar_path", sa.Text(), nullable=True)
        )
    if "avatar_organization_id" not in user_columns:
        op.add_column(
            "users",
            sa.Column(
                "avatar_organization_id",
                sa.UUID(as_uuid=True),
                sa.ForeignKey("organizations.id"),
                nullable=True,
            ),
        )

    kind_checks = _check_constraints("stored_files")
    current_kind = kind_checks.get("ck_stored_files_kind", "")
    if current_kind and "'user_avatar'" not in current_kind:
        _replace_check("stored_files", "ck_stored_files_kind", _KIND_NEW)

    tables = set(sa.inspect(op.get_bind()).get_table_names())
    for index_name, table, columns in _INDEXES:
        if table in tables:
            op.execute(
                f"CREATE INDEX IF NOT EXISTS {index_name} "
                f"ON {table} ({columns})"
            )


def downgrade() -> None:
    # NB: loop var must not shadow the _columns() helper used below
    # (Wave 2A: downgrade crashed with "'str' object is not callable").
    for index_name, _table, _index_columns in _INDEXES:
        op.execute(f"DROP INDEX IF EXISTS {index_name}")
    # Rows written under the new schema must not block the old CHECKs.
    op.execute(
        "UPDATE organizations SET theme_preset = NULL "
        "WHERE theme_preset = 'mono'"
    )
    _replace_check(
        "organizations", "ck_organizations_theme_preset_valid", _THEME_OLD
    )
    op.execute("DELETE FROM stored_files WHERE kind = 'user_avatar'")
    if "ck_stored_files_kind" in _check_constraints("stored_files"):
        _replace_check("stored_files", "ck_stored_files_kind", _KIND_OLD)
    user_columns = _columns("users")
    if "avatar_organization_id" in user_columns:
        op.drop_column("users", "avatar_organization_id")
    if "avatar_path" in user_columns:
        op.drop_column("users", "avatar_path")
