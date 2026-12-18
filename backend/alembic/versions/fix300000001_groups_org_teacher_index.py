"""Groups org+teacher index (Backend Fix Round 3, item 04).

``_teacher_group_ids`` filters groups by (organization_id,
teacher_user_id) on every teacher-scoped request; the audit found
zero indexes on teacher columns. student_notes.teacher_user_id is
deliberately NOT indexed: notes are always queried by
(organization_id, student_id) which already has a composite index,
never by teacher.

Idempotent: CREATE INDEX IF NOT EXISTS / DROP INDEX IF EXISTS.
"""

from collections.abc import Sequence

from alembic import op

revision: str = "fix300000001"
down_revision: str | Sequence[str] | None = "blue00000001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_groups_org_teacher "
        "ON groups (organization_id, teacher_user_id)"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_groups_org_teacher")
