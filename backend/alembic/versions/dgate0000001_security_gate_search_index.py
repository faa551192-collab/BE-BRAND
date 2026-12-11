"""Security gate (Worker D) — student search expression index.

The Phase G trigram index is on plain ``full_name``, but the real
search query (core.list_students / export_students_csv, Phase 22C)
matches on ``translate(full_name, 'أإآةى', 'اااهي') ILIKE ...`` —
the function wrapper means the plain index can never be used, so
search scanned every student row in the org (EXPLAIN ANALYZE on a
seeded 2,000-student org: Bitmap Heap Scan, 1,989 rows removed by
filter, 1.94 ms; with this index: Bitmap Index Scan on the
expression, 0.38 ms, and 0.03 ms for a no-match Arabic query).
The mapping literals must stay in sync with
``_ARABIC_SEARCH_FROM`` / ``_ARABIC_SEARCH_TO`` in app/core.py.
pg_trgm is already created by the Phase G migration; the
CREATE EXTENSION guard keeps this migration self-sufficient.

Revision ID: dgate0000001
Revises: s5code000001
"""

from alembic import op

revision = "dgate0000001"
down_revision = "s5code000001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
    op.execute(
        "CREATE INDEX ix_students_name_search_trgm ON students "
        "USING gin (translate(full_name, 'أإآةى', 'اااهي') gin_trgm_ops)"
    )


def downgrade() -> None:
    op.drop_index("ix_students_name_search_trgm", table_name="students")
