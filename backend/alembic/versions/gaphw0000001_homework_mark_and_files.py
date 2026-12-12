"""Gap wave homework (owner spec Dec 12): pass/fail mark + multi-file
submissions.

- ``homework_submissions.mark`` ('pass' = ناجح ويعدي / 'fail' =
  فاشل, CHECK-bounded) + marked_by/marked_at. NULL = not marked;
  "missing" (never submitted) is derived, never stored.
- ``homework_submission_files``: one row per submitted photo/PDF
  (bytes in stored_files, kind='homework' — durable). The legacy
  single file_* columns are backfilled into this table so existing
  submissions keep their file; the columns stay (no longer written)
  to keep the downgrade lossless.
- Tenant table: Phase 15 RLS policy + FORCE, listed in
  tests/test_rls.py TENANT_TABLES.

Revision ID: gaphw0000001
Revises: gap00000001
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision: str = "gaphw0000001"
down_revision: Union[str, Sequence[str], None] = "gap00000001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SENTINEL = "00000000-0000-0000-0000-000000000000"


def upgrade() -> None:
    op.add_column(
        "homework_submissions", sa.Column("mark", sa.Text(), nullable=True)
    )
    op.add_column(
        "homework_submissions",
        sa.Column("marked_by", UUID(as_uuid=True), nullable=True),
    )
    op.add_column(
        "homework_submissions",
        sa.Column(
            "marked_at", sa.DateTime(timezone=True), nullable=True
        ),
    )
    op.create_foreign_key(
        "fk_homework_submissions_marked_by",
        "homework_submissions",
        "users",
        ["marked_by"],
        ["id"],
    )
    op.create_check_constraint(
        "ck_homework_submissions_mark",
        "homework_submissions",
        "mark IS NULL OR mark IN ('pass', 'fail')",
    )

    op.create_table(
        "homework_submission_files",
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
        sa.Column("submission_id", UUID(as_uuid=True), nullable=False),
        sa.Column("storage_key", sa.Text(), nullable=False),
        sa.Column("mime_type", sa.Text(), nullable=False),
        sa.Column("original_name", sa.Text(), nullable=True),
        sa.Column("size_bytes", sa.BigInteger(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "id", "organization_id",
            name="uq_homework_submission_files_id_org",
        ),
        sa.ForeignKeyConstraint(
            ["submission_id", "organization_id"],
            ["homework_submissions.id",
             "homework_submissions.organization_id"],
        ),
        sa.CheckConstraint(
            "size_bytes > 0 AND size_bytes <= 10485760",
            name="ck_homework_submission_files_size_cap",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"], ["organizations.id"],
            name="fk_homework_submission_files_organization",
        ),
    )
    op.create_index(
        "ix_homework_submission_files_organization_id",
        "homework_submission_files",
        ["organization_id"],
    )
    op.create_index(
        "ix_homework_submission_files_submission_id",
        "homework_submission_files",
        ["submission_id"],
    )
    # Backfill the legacy single file (Phase 20C) as the first file
    # of each submission that has one. gen_random_uuid() is core
    # Postgres 13+.
    op.execute(
        """
        INSERT INTO homework_submission_files
            (id, organization_id, submission_id, storage_key,
             mime_type, original_name, size_bytes)
        SELECT gen_random_uuid(), organization_id, id,
               file_storage_key,
               COALESCE(file_mime_type, 'application/octet-stream'),
               file_original_name,
               COALESCE(file_size_bytes, 1)
        FROM homework_submissions
        WHERE file_storage_key IS NOT NULL
        """
    )
    # RLS (Phase 15 pattern): tenant isolation + FORCE.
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
                  AND tablename = 'homework_submission_files'
                  AND policyname =
                      'homework_submission_files_tenant_isolation'
            ) THEN
                CREATE POLICY homework_submission_files_tenant_isolation
                    ON homework_submission_files
                    USING ({using})
                    WITH CHECK ({using});
            END IF;
        END $$;
        """
    )
    op.execute(
        "ALTER TABLE homework_submission_files "
        "ENABLE ROW LEVEL SECURITY;"
    )
    op.execute(
        "ALTER TABLE homework_submission_files "
        "FORCE ROW LEVEL SECURITY;"
    )


def downgrade() -> None:
    op.execute(
        "DROP POLICY IF EXISTS "
        "homework_submission_files_tenant_isolation "
        "ON homework_submission_files;"
    )
    op.execute(
        "ALTER TABLE homework_submission_files "
        "DISABLE ROW LEVEL SECURITY;"
    )
    op.drop_table("homework_submission_files")
    op.drop_constraint(
        "ck_homework_submissions_mark",
        "homework_submissions",
        type_="check",
    )
    op.drop_constraint(
        "fk_homework_submissions_marked_by",
        "homework_submissions",
        type_="foreignkey",
    )
    op.drop_column("homework_submissions", "marked_at")
    op.drop_column("homework_submissions", "marked_by")
    op.drop_column("homework_submissions", "mark")
