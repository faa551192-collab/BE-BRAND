"""phase 20c: homework file uploads + lesson video sources + watch tracking

Revision ID: 14e2d999611b
Revises: 53ef7a61199f (re-chained at Phase 20 merge: originally 78dde795d522; A and C were built in parallel from the same base, so C now follows A to keep a single linear chain)
Create Date: 2026-12-10

Phase 20 Workstream C — plan items 11, 12:

- ``homework_submissions`` gains file fields: ``file_storage_key``
  (path under backend/storage/homework_submissions/, never exposed
  directly — served only through the auth-checked download endpoint),
  ``file_mime_type``, ``file_original_name``, ``file_size_bytes``.
  All NULL until a student uploads a photo/PDF; text submissions are
  unchanged.
- ``learning_materials`` gains ``source_type`` TEXT NOT NULL DEFAULT
  'upload' CHECK IN ('upload', 'drive', 'youtube') and ``source_url``
  TEXT NULL (the teacher-pasted Drive/YouTube link). For link
  materials there is no file on disk, so ``storage_key``,
  ``mime_type`` and ``file_size_bytes`` become nullable (upload rows
  always set them; link rows leave them NULL).
- NEW ``lesson_watch_segments``: one row per actually-played
  interval per student per lesson (segment_start_seconds /
  segment_end_seconds, playback_rate, high_speed flag). Watch %
  is computed server-side from the UNION of segments, so skipped
  parts never count; playbackRate > 1.5 is flagged high speed.
  Composite FKs keep a segment from ever pointing at another
  org's material or student.

Row-Level Security (Phase 15 pattern): the new table gets the same
tenant-isolation policy (organization_id = app_org_id(), or the
platform sentinel) with FORCE ROW LEVEL SECURITY; tests/test_rls.py
gains it in TENANT_TABLES.

HONEST LIMIT: files stored under backend/storage/ live on ephemeral
container disk and vanish on redeploy — same as existing video
uploads (see docs/PHASE20C_HOMEWORK_VIDEOS.md).
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "14e2d999611b"
down_revision: Union[str, Sequence[str], None] = "53ef7a61199f"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SENTINEL = "00000000-0000-0000-0000-000000000000"

_RLS_TABLES = ("lesson_watch_segments",)


def upgrade() -> None:
    """Upgrade schema."""
    # Homework file submissions.
    op.add_column(
        "homework_submissions",
        sa.Column("file_storage_key", sa.Text(), nullable=True),
    )
    op.add_column(
        "homework_submissions",
        sa.Column("file_mime_type", sa.Text(), nullable=True),
    )
    op.add_column(
        "homework_submissions",
        sa.Column("file_original_name", sa.Text(), nullable=True),
    )
    op.add_column(
        "homework_submissions",
        sa.Column("file_size_bytes", sa.BigInteger(), nullable=True),
    )
    # Lesson video sources: upload (existing) / drive / youtube.
    op.add_column(
        "learning_materials",
        sa.Column(
            "source_type",
            sa.Text(),
            nullable=False,
            server_default="upload",
        ),
    )
    op.create_check_constraint(
        "ck_learning_materials_source_type",
        "learning_materials",
        "source_type IN ('upload', 'drive', 'youtube')",
    )
    op.add_column(
        "learning_materials",
        sa.Column("source_url", sa.Text(), nullable=True),
    )
    # Link materials have no file on disk: the file columns become
    # nullable (upload rows always set them; link rows leave NULL).
    op.alter_column(
        "learning_materials", "storage_key", nullable=True
    )
    op.alter_column(
        "learning_materials", "mime_type", nullable=True
    )
    op.alter_column(
        "learning_materials", "file_size_bytes", nullable=True
    )
    # Watch segments: real played intervals per student per lesson.
    op.create_table(
        "lesson_watch_segments",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("material_id", sa.Uuid(), nullable=False),
        sa.Column("student_id", sa.Uuid(), nullable=False),
        sa.Column("segment_start_seconds", sa.Float(), nullable=False),
        sa.Column("segment_end_seconds", sa.Float(), nullable=False),
        sa.Column(
            "playback_rate",
            sa.Float(),
            nullable=False,
            server_default="1",
        ),
        sa.Column(
            "high_speed",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            name="fk_lesson_watch_segments_organization",
        ),
        sa.ForeignKeyConstraint(
            ["material_id", "organization_id"],
            ["learning_materials.id", "learning_materials.organization_id"],
            name="fk_lesson_watch_segments_material",
        ),
        sa.ForeignKeyConstraint(
            ["student_id", "organization_id"],
            ["students.id", "students.organization_id"],
            name="fk_lesson_watch_segments_student",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "id",
            "organization_id",
            name="uq_lesson_watch_segments_id_organization_id",
        ),
        sa.CheckConstraint(
            "segment_start_seconds >= 0",
            name="ck_watch_segments_start_non_negative",
        ),
        sa.CheckConstraint(
            "segment_end_seconds > segment_start_seconds",
            name="ck_watch_segments_end_after_start",
        ),
        sa.CheckConstraint(
            "playback_rate > 0",
            name="ck_watch_segments_rate_positive",
        ),
        sa.Index(
            "ix_lesson_watch_segments_org_material_student",
            "organization_id",
            "material_id",
            "student_id",
        ),
    )
    # RLS (Phase 15 pattern) on the new table.
    for table in _RLS_TABLES:
        policy = f"{table}_tenant_isolation"
        using = (
            f"organization_id = app_org_id() "
            f"OR app_org_id() = '{_SENTINEL}'::uuid"
        )
        op.execute(
            f"""
            DO $$
            BEGIN
                IF NOT EXISTS (
                    SELECT 1 FROM pg_policies
                    WHERE schemaname = 'public'
                      AND tablename = '{table}'
                      AND policyname = '{policy}'
                ) THEN
                    CREATE POLICY {policy} ON {table}
                        USING ({using})
                        WITH CHECK ({using});
                END IF;
            END $$;
            """
        )
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY;")


def _set_platform_context() -> None:
    """Set the platform sentinel (all-zero UUID) as the RLS org
    context for this migration's connection — the Phase 17 Step 1 /
    Phase 19 pattern. Phase 15 forces RLS on ``learning_materials``
    (even for the table owner): without any session context the
    policy hides every row, so the link-row DELETE in downgrade()
    would see an empty set and delete nothing, and the
    SET NOT NULL below would still fail on the hidden rows."""
    op.execute(
        "SELECT set_config("
        "'app.current_org_id', "
        "'00000000-0000-0000-0000-000000000000', false)"
    )


def downgrade() -> None:
    """Downgrade schema."""
    for table in _RLS_TABLES:
        policy = f"{table}_tenant_isolation"
        op.execute(f"DROP POLICY IF EXISTS {policy} ON {table};")
        op.execute(f"ALTER TABLE {table} DISABLE ROW LEVEL SECURITY;")
    op.drop_table("lesson_watch_segments")
    # Link materials cannot exist in the pre-20C schema (no source
    # columns, and the file columns were NOT NULL): delete them
    # before re-adding NOT NULL, or the ALTER fails on their NULLs.
    # (Their watch segments are already gone with the table above.)
    _set_platform_context()
    op.execute(
        "DELETE FROM learning_materials "
        "WHERE source_type IN ('drive', 'youtube')"
    )
    op.alter_column(
        "learning_materials", "file_size_bytes", nullable=False
    )
    op.alter_column("learning_materials", "mime_type", nullable=False)
    op.alter_column(
        "learning_materials", "storage_key", nullable=False
    )
    op.drop_column("learning_materials", "source_url")
    op.drop_constraint(
        "ck_learning_materials_source_type",
        "learning_materials",
        type_="check",
    )
    op.drop_column("learning_materials", "source_type")
    op.drop_column("homework_submissions", "file_size_bytes")
    op.drop_column("homework_submissions", "file_original_name")
    op.drop_column("homework_submissions", "file_mime_type")
    op.drop_column("homework_submissions", "file_storage_key")
