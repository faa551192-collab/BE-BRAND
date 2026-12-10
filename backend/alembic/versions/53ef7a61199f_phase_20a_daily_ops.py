"""phase 20a: daily-operation page improvements (students / groups / finance)

Revision ID: 53ef7a61199f
Revises: 78dde795d522
Create Date: 2026-12-10

Phase 20A — Workstream A (daily-operation page improvements):

- ``students.photo_path`` TEXT NULL: relative path of the student's
  photo under backend/storage/student_photos/<org_id>/<student_id>.<ext>
  (see app/core.py upload_student_photo). The file is served only
  through the authenticated GET /students/{id}/photo endpoint, never
  directly. HONEST LIMIT: files live on the container's ephemeral
  disk and vanish on redeploy — same as existing video uploads.
- ``students.archived_at`` TIMESTAMPTZ NULL: archive instead of
  delete. Archived students are hidden from the active list
  (list_students filters them unless include_archived=true), group
  rosters and student counts, but all data and grades are kept and
  the student can be unarchived. No RLS change (columns, not tables).
- ``groups.price_piasters`` INTEGER NULL: the group's own per-student
  price override. NULL means "use the org's per-grade price"
  (Phase 17 Step 1b) for the group's grade; the API resolves it as
  ``effective_price_piasters``. CHECK price > 0 when set.
- ``groups.capacity`` INTEGER NULL: max students in the group.
  NULL = unlimited. CHECK capacity > 0 when set. Enrollments past
  capacity are BLOCKED (409) — the warn-and-confirm alternative was
  rejected so a full group can never be over-enrolled by two
  concurrent requests racing a warning.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "53ef7a61199f"
down_revision: Union[str, Sequence[str], None] = "78dde795d522"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column(
        "students",
        sa.Column("photo_path", sa.Text(), nullable=True),
    )
    op.add_column(
        "students",
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index(
        "ix_students_archived_at",
        "students",
        ["archived_at"],
    )
    op.add_column(
        "groups",
        sa.Column("price_piasters", sa.Integer(), nullable=True),
    )
    op.create_check_constraint(
        "ck_groups_price_positive",
        "groups",
        "price_piasters IS NULL OR price_piasters > 0",
    )
    op.add_column(
        "groups",
        sa.Column("capacity", sa.Integer(), nullable=True),
    )
    op.create_check_constraint(
        "ck_groups_capacity_positive",
        "groups",
        "capacity IS NULL OR capacity > 0",
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint(
        "ck_groups_capacity_positive", "groups", type_="check"
    )
    op.drop_column("groups", "capacity")
    op.drop_constraint(
        "ck_groups_price_positive", "groups", type_="check"
    )
    op.drop_column("groups", "price_piasters")
    op.drop_index("ix_students_archived_at", "students")
    op.drop_column("students", "archived_at")
    op.drop_column("students", "photo_path")
