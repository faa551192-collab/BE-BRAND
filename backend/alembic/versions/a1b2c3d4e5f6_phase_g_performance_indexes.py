"""Phase G — performance indexes.

Adds the four indexes the EXPLAIN ANALYZE audit (docs/PHASE_G_PERFORMANCE.md)
showed were missing on a seeded 2000-student dataset:

* students (organization_id, created_at DESC) — the students list page
  scanned all 2000 rows and sorted them for every page (2.8 ms).
* students full_name GIN trigram index — substring search
  (``full_name ILIKE '%...%'``) scanned all 2000 rows (3.7 ms). Needs
  the pg_trgm extension (a "trusted" extension, so the database owner
  can create it without superuser rights).
* payments (organization_id, received_at DESC) — collection history
  scanned all 1500 payments and sorted them (1.9 ms).
* fees (organization_id, due_date, created_at DESC) — the arrears page
  orders by due_date/created_at; the fees scan + sort was the slowest
  hot query (10.9 ms with the payments aggregation).

All four indexes are created concurrently-safe in the migration
(``CREATE INDEX`` inside Alembic runs in a transaction; the tables are
small at this stage, so no CONCURRENTLY split is needed).

Revision ID: a1b2c3d4e5f6
Revises: b3c4d5e6f7a8
Create Date: 2026-12-09
"""

from alembic import op

revision = "a1b2c3d4e5f6"
down_revision = "b3c4d5e6f7a8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
    op.create_index(
        "ix_students_org_created",
        "students",
        ["organization_id", "created_at"],
        postgresql_ops={"created_at": "DESC"},
    )
    op.create_index(
        "ix_students_full_name_trgm",
        "students",
        ["full_name"],
        postgresql_using="gin",
        postgresql_ops={"full_name": "gin_trgm_ops"},
    )
    op.create_index(
        "ix_payments_org_received",
        "payments",
        ["organization_id", "received_at"],
        postgresql_ops={"received_at": "DESC"},
    )
    op.create_index(
        "ix_fees_org_due_created",
        "fees",
        ["organization_id", "due_date", "created_at"],
        postgresql_ops={"created_at": "DESC"},
    )


def downgrade() -> None:
    op.drop_index("ix_fees_org_due_created", table_name="fees")
    op.drop_index("ix_payments_org_received", table_name="payments")
    op.drop_index("ix_students_full_name_trgm", table_name="students")
    op.drop_index("ix_students_org_created", table_name="students")
    op.execute("DROP EXTENSION IF EXISTS pg_trgm")
