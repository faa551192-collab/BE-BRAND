"""phase 13 notifications table

Revision ID: 9c4d2e6f8a1b
Revises: 7f3a9c1e5b2d
Create Date: 2026-12-08

Phase 13 — Notifications & Reports:
- notifications: in-app notifications for one recipient user inside one
  organization. Rows are created server-side only, by domain events
  (grade posted, exam created, absence marked, fee created, payment
  received/reversed) — there is no public POST endpoint, so a client
  can never spoof a notification for someone else. A notification is
  addressed to a student (via student_links) and/or their parents (via
  guardian_links); the recipient reads only their own rows. WhatsApp /
  out-of-band delivery is NOT in this migration: the approved docs do
  not specify a WhatsApp provider, and in-app delivery is the Phase 13
  scope.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = '9c4d2e6f8a1b'
down_revision: Union[str, Sequence[str], None] = '7f3a9c1e5b2d'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        'notifications',
        sa.Column('id', postgresql.UUID(as_uuid=True), nullable=False,
                  server_default=sa.text('gen_random_uuid()')),
        sa.Column('organization_id', postgresql.UUID(as_uuid=True),
                  nullable=False),
        sa.Column('user_id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('type', sa.Text(), nullable=False),
        sa.Column('title', sa.Text(), nullable=False),
        sa.Column('body', sa.Text(), nullable=False,
                  server_default=''),
        sa.Column('entity_type', sa.Text(), nullable=True),
        sa.Column('entity_id', postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column('is_read', sa.Boolean(), nullable=False,
                  server_default=sa.text('false')),
        sa.Column('read_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True),
                  server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True),
                  server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['organization_id'], ['organizations.id']),
        sa.ForeignKeyConstraint(['user_id'], ['users.id']),
        sa.UniqueConstraint('id', 'organization_id',
                            name='uq_notifications_id_organization_id'),
    )
    op.create_index('ix_notifications_org_user_created', 'notifications',
                    ['organization_id', 'user_id', 'created_at'])
    op.create_index('ix_notifications_user_unread', 'notifications',
                    ['user_id', 'is_read'])


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index('ix_notifications_user_unread', table_name='notifications')
    op.drop_index('ix_notifications_org_user_created',
                  table_name='notifications')
    op.drop_table('notifications')
