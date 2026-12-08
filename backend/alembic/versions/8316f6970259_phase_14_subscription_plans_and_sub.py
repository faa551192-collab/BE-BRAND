"""phase 14 subscription plans and subscriptions

Revision ID: 8316f6970259
Revises: 9c4d2e6f8a1b
Create Date: 2026-12-09

Phase 14 — Subscriptions & Commercial Readiness:
- subscription_plans: platform-level plan catalogue (SUPER_ADMIN manages).
  Money is INTEGER piasters (D-007). Limits are NULL = unlimited.
  The three seeded plans are CONFIGURABLE DEFAULTS only — the owner has
  NOT decided final pricing or the payment provider. Do not present
  these prices as his decisions; he sets them (see DECISION_LOG D-010).
- subscriptions: one current subscription per organization (UNIQUE
  organization_id). Status mirrors organizations.subscription_status
  (trial / active / past_due / suspended) plus 'cancelled'. The
  provider field is 'manual' by default; Stripe ids are nullable
  columns ready for a future test-mode wiring — no live Stripe call
  is made in this phase.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = '8316f6970259'
down_revision: Union[str, Sequence[str], None] = '9c4d2e6f8a1b'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# Configurable default plans (see module docstring — NOT owner-approved
# final prices). price_monthly_piasters is integer piasters (D-007).
_SEED_PLANS = [
    {
        "name": "Starter",
        "slug": "starter",
        "description": "Trial plan for new organizations.",
        "price_monthly_piasters": 0,
        "currency": "EGP",
        "trial_days": 14,
        "max_students": 50,
        "max_groups": 5,
        "max_teachers": 2,
        "max_video_lessons": 10,
        "is_default": True,
    },
    {
        "name": "Growth",
        "slug": "growth",
        "description": "For growing centers.",
        "price_monthly_piasters": 29900,
        "currency": "EGP",
        "trial_days": 14,
        "max_students": 300,
        "max_groups": 20,
        "max_teachers": 10,
        "max_video_lessons": 100,
        "is_default": False,
    },
    {
        "name": "Pro",
        "slug": "pro",
        "description": "Unlimited plan for large centers.",
        "price_monthly_piasters": 59900,
        "currency": "EGP",
        "trial_days": 14,
        "max_students": None,
        "max_groups": None,
        "max_teachers": None,
        "max_video_lessons": None,
        "is_default": False,
    },
]


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        'subscription_plans',
        sa.Column('id', postgresql.UUID(as_uuid=True), nullable=False,
                  primary_key=True,
                  server_default=sa.text('gen_random_uuid()')),
        sa.Column('name', sa.Text(), nullable=False),
        sa.Column('slug', sa.Text(), nullable=False),
        sa.Column('description', sa.Text(), nullable=True),
        sa.Column('price_monthly_piasters', sa.Integer(), nullable=False,
                  server_default='0'),
        sa.Column('currency', sa.Text(), nullable=False,
                  server_default='EGP'),
        sa.Column('trial_days', sa.Integer(), nullable=False,
                  server_default='14'),
        sa.Column('max_students', sa.Integer(), nullable=True),
        sa.Column('max_groups', sa.Integer(), nullable=True),
        sa.Column('max_teachers', sa.Integer(), nullable=True),
        sa.Column('max_video_lessons', sa.Integer(), nullable=True),
        sa.Column('is_active', sa.Boolean(), nullable=False,
                  server_default=sa.text('true')),
        sa.Column('is_default', sa.Boolean(), nullable=False,
                  server_default=sa.text('false')),
        sa.Column('created_at', sa.DateTime(timezone=True),
                  server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True),
                  server_default=sa.text('now()'), nullable=False),
        sa.CheckConstraint('price_monthly_piasters >= 0',
                           name='ck_plans_price_non_negative'),
        sa.CheckConstraint('trial_days >= 0',
                           name='ck_plans_trial_days_non_negative'),
        sa.UniqueConstraint('slug', name='uq_subscription_plans_slug'),
    )
    op.create_table(
        'subscriptions',
        sa.Column('id', postgresql.UUID(as_uuid=True), nullable=False,
                  primary_key=True,
                  server_default=sa.text('gen_random_uuid()')),
        sa.Column('organization_id', postgresql.UUID(as_uuid=True),
                  nullable=False),
        sa.Column('plan_id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('status', sa.Text(), nullable=False,
                  server_default='trial'),
        sa.Column('provider', sa.Text(), nullable=False,
                  server_default='manual'),
        sa.Column('provider_customer_id', sa.Text(), nullable=True),
        sa.Column('provider_subscription_id', sa.Text(), nullable=True),
        sa.Column('trial_ends_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('current_period_start', sa.DateTime(timezone=True),
                  nullable=True),
        sa.Column('current_period_end', sa.DateTime(timezone=True),
                  nullable=True),
        sa.Column('cancelled_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True),
                  server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True),
                  server_default=sa.text('now()'), nullable=False),
        sa.CheckConstraint(
            "status IN ('trial', 'active', 'past_due', 'cancelled', "
            "'suspended')",
            name='ck_subscriptions_status_allowed',
        ),
        sa.ForeignKeyConstraint(['organization_id'], ['organizations.id']),
        sa.ForeignKeyConstraint(['plan_id'], ['subscription_plans.id']),
        sa.UniqueConstraint('organization_id',
                            name='uq_subscriptions_organization_id'),
    )
    op.create_index('ix_subscriptions_organization_id', 'subscriptions',
                    ['organization_id'])
    op.create_index('ix_subscriptions_plan_id', 'subscriptions',
                    ['plan_id'])
    # Seed the configurable default plans.
    plans_table = sa.table(
        'subscription_plans',
        sa.column('name', sa.Text()),
        sa.column('slug', sa.Text()),
        sa.column('description', sa.Text()),
        sa.column('price_monthly_piasters', sa.Integer()),
        sa.column('currency', sa.Text()),
        sa.column('trial_days', sa.Integer()),
        sa.column('max_students', sa.Integer()),
        sa.column('max_groups', sa.Integer()),
        sa.column('max_teachers', sa.Integer()),
        sa.column('max_video_lessons', sa.Integer()),
        sa.column('is_default', sa.Boolean()),
    )
    op.bulk_insert(plans_table, _SEED_PLANS)


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index('ix_subscriptions_plan_id', table_name='subscriptions')
    op.drop_index('ix_subscriptions_organization_id',
                  table_name='subscriptions')
    op.drop_table('subscriptions')
    op.drop_table('subscription_plans')
