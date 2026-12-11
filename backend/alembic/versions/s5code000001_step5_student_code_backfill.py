"""step 5: backfill auto student codes for codeless students

Revision ID: s5code000001
Revises: a23b00000001
Create Date: 2026-12-11

Dec 11 A-to-Z review: every demo student was codeless, so QR cards
failed with "This student has no code yet". New students now get an
auto code at creation (app.core.generate_student_codes); this
migration backfills the existing codeless rows with the same scheme:
numeric codes per organization, starting at 1001 and continuing
after the largest numeric code already in that org, oldest student
first. Teacher-typed codes are never touched. Soft-deleted students
are backfilled too so their codes stay reserved under the partial
unique index.
"""

from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "s5code000001"
down_revision: Union[str, Sequence[str], None] = "a23b00000001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SENTINEL = "00000000-0000-0000-0000-000000000000"


def upgrade() -> None:
    # Phase 15 RLS forces row-level security on students even for
    # the table owner; the platform sentinel lets this migration's
    # transaction see every tenant row (same pattern as f05435a18077).
    op.execute(
        "SELECT set_config("
        "'app.current_org_id', "
        f"'{_SENTINEL}', false)"
    )
    op.execute(
        """
        WITH bases AS (
            SELECT organization_id,
                   GREATEST(
                       1000,
                       COALESCE(
                           MAX(
                               CASE
                                   WHEN code ~ '^[0-9]{1,12}$'
                                   THEN code::bigint
                               END
                           ),
                           1000
                       )
                   ) AS base
            FROM students
            GROUP BY organization_id
        ),
        numbered AS (
            SELECT s.id,
                   b.base + ROW_NUMBER() OVER (
                       PARTITION BY s.organization_id
                       ORDER BY s.created_at, s.id
                   ) AS n
            FROM students s
            JOIN bases b ON b.organization_id = s.organization_id
            WHERE s.code IS NULL OR btrim(s.code) = ''
        )
        UPDATE students s
        SET code = numbered.n::text
        FROM numbered
        WHERE s.id = numbered.id
        """
    )


def downgrade() -> None:
    # Data backfill only: auto codes cannot be told apart from
    # teacher-typed numeric codes afterwards, so removing them on
    # downgrade would destroy real codes. Intentional no-op.
    pass
