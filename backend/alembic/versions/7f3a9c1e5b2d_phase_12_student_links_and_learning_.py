"""phase 12 student links and learning materials

Revision ID: 7f3a9c1e5b2d
Revises: de01f7c135e7
Create Date: 2026-12-08

Phase 12 — Student & Parent Experience:
- student_links: one login user <-> one student record, mirroring
  guardian_links (D-008). This is what gives a STUDENT-role user a
  resolvable identity so self-service stops returning 403 (Phases 6-8
  documented the gap: "no user<->student link exists in the schema").
- learning_materials: video/lesson files for a group (PRD Phase 2 scope:
  "Homework files / learning materials"). Files live on local storage
  under backend/storage/<organization_id>/; delivery is through
  signed, expiring watch URLs (see app/signed_urls.py), never a direct
  file path.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = '7f3a9c1e5b2d'
down_revision: Union[str, Sequence[str], None] = 'de01f7c135e7'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        'student_links',
        sa.Column('id', postgresql.UUID(as_uuid=True), nullable=False,
                  server_default=sa.text('gen_random_uuid()')),
        sa.Column('organization_id', postgresql.UUID(as_uuid=True),
                  nullable=False),
        sa.Column('user_id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('student_id', postgresql.UUID(as_uuid=True),
                  nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True),
                  server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True),
                  server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['organization_id'], ['organizations.id']),
        sa.ForeignKeyConstraint(['user_id'], ['users.id']),
        sa.ForeignKeyConstraint(
            ['student_id', 'organization_id'],
            ['students.id', 'students.organization_id'],
        ),
        sa.UniqueConstraint('id', 'organization_id',
                            name='uq_student_links_id_organization_id'),
        sa.UniqueConstraint('user_id', 'student_id',
                            name='uq_student_links_user_student'),
    )
    op.create_index('ix_student_links_user_id', 'student_links', ['user_id'])
    op.create_index('ix_student_links_student_id', 'student_links',
                    ['student_id'])

    op.create_table(
        'learning_materials',
        sa.Column('id', postgresql.UUID(as_uuid=True), nullable=False,
                  server_default=sa.text('gen_random_uuid()')),
        sa.Column('organization_id', postgresql.UUID(as_uuid=True),
                  nullable=False),
        sa.Column('group_id', postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column('title', sa.Text(), nullable=False),
        sa.Column('storage_key', sa.Text(), nullable=False),
        sa.Column('mime_type', sa.Text(), nullable=False),
        sa.Column('file_size_bytes', sa.BigInteger(), nullable=False),
        sa.Column('duration_seconds', sa.Integer(), nullable=True),
        sa.Column('created_by', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True),
                  server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True),
                  server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['organization_id'], ['organizations.id']),
        sa.ForeignKeyConstraint(['created_by'], ['users.id']),
        sa.ForeignKeyConstraint(
            ['group_id', 'organization_id'],
            ['groups.id', 'groups.organization_id'],
        ),
        sa.UniqueConstraint('id', 'organization_id',
                            name='uq_learning_materials_id_organization_id'),
    )
    op.create_index('ix_learning_materials_group_id', 'learning_materials',
                    ['group_id'])


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index('ix_learning_materials_group_id',
                  table_name='learning_materials')
    op.drop_table('learning_materials')
    op.drop_index('ix_student_links_student_id', table_name='student_links')
    op.drop_index('ix_student_links_user_id', table_name='student_links')
    op.drop_table('student_links')
