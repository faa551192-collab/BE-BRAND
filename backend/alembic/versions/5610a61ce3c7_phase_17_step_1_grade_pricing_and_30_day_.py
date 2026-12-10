"""phase 17 step 1 grade pricing and 30-day trial

Revision ID: 5610a61ce3c7
Revises: a1b2c3d4e5f6
Create Date: 2026-12-09

Phase 17 Step 1 — Pricing (owner decision Dec 9, 18:45):
- Grade plans replace the Growth 299 / Pro 599 defaults: Prep 1 and
  Prep 2 at 130 EGP/month per student (13000 piasters), Prep 3 at
  150 EGP/month per student (15000 piasters). Money is INTEGER
  piasters (D-007).
- Trial 14 days -> 30 days (1 month free for every user, then
  renews normally): the Starter default plan's trial_days becomes
  30, the new grade plans seed with trial_days 30, and the
  trial_days column default becomes 30.
- New `subscription_plans.grade_level` column (NULL = org-wide
  plan, or 'prep1' / 'prep2' / 'prep3'): the mapping inside the
  existing org-level model. One subscription per org is unchanged;
  after the trial the platform admin moves an org onto the grade
  plan matching its main grade. Grade plans have NULL (unlimited)
  limits — the per-student price is charged through the existing
  fees/payments flow, so a head-count cap would double-count.
- Growth / Pro are deactivated (is_active = false) unless an
  organization is subscribed to one — then the row is left active
  so that org keeps working, and the admin moves it by hand. The
  rows are never deleted: past subscriptions keep their history.
  Orgs on the old plans are NOT moved automatically.
- RLS note: the migration sets the platform sentinel
  (app.current_org_id = all-zero UUID) before any guard that reads
  `subscriptions`, because Phase 15 FORCE RLS hides every
  subscription row from a context-less connection. The grade-plan
  seed is INSERT ... ON CONFLICT (slug) DO UPDATE SET grade_level
  = EXCLUDED.grade_level, so a re-upgrade after a downgrade that
  had to leave a referenced grade plan in place restores the
  grade_level the downgrade dropped (prices/trial/limits are not
  overwritten, so an admin's edits survive).
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = '5610a61ce3c7'
down_revision: Union[str, Sequence[str], None] = 'a1b2c3d4e5f6'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# Owner-approved grade prices (Dec 9, 18:45). price_monthly_piasters
# is integer piasters (D-007): 13000 = 130.00 EGP, 15000 = 150.00 EGP.
_GRADE_PLANS = [
    {
        "name": "Prep 1",
        "slug": "prep1",
        "description": "Prep 1 — 130 EGP/month per student.",
        "grade_level": "prep1",
        "price_monthly_piasters": 13000,
        "currency": "EGP",
        "trial_days": 30,
        "max_students": None,
        "max_groups": None,
        "max_teachers": None,
        "max_video_lessons": None,
        "is_default": False,
    },
    {
        "name": "Prep 2",
        "slug": "prep2",
        "description": "Prep 2 — 130 EGP/month per student.",
        "grade_level": "prep2",
        "price_monthly_piasters": 13000,
        "currency": "EGP",
        "trial_days": 30,
        "max_students": None,
        "max_groups": None,
        "max_teachers": None,
        "max_video_lessons": None,
        "is_default": False,
    },
    {
        "name": "Prep 3",
        "slug": "prep3",
        "description": "Prep 3 — 150 EGP/month per student.",
        "grade_level": "prep3",
        "price_monthly_piasters": 15000,
        "currency": "EGP",
        "trial_days": 30,
        "max_students": None,
        "max_groups": None,
        "max_teachers": None,
        "max_video_lessons": None,
        "is_default": False,
    },
]


def _set_platform_context() -> None:
    """Let this migration see every row of `subscriptions`.

    Phase 15 (RLS) forces row-level security on `subscriptions`
    (even for the table owner): without any session context the
    policy hides every row, so a guard like `id NOT IN (SELECT
    plan_id FROM subscriptions)` would see an empty set and the
    migration could deactivate — or try to delete — a plan an
    organization is actually subscribed to. The platform sentinel
    (the all-zero UUID) is the value the policies let see all rows;
    it is set here only for this migration's own transaction, exactly
    as `app.rls.set_platform_context` does for platform requests.
    """
    op.execute(
        "SELECT set_config("
        "'app.current_org_id', "
        "'00000000-0000-0000-0000-000000000000', false)"
    )


def upgrade() -> None:
    """Upgrade schema."""
    _set_platform_context()
    op.add_column(
        'subscription_plans',
        sa.Column('grade_level', sa.Text(), nullable=True),
    )
    op.create_check_constraint(
        'ck_plans_grade_level_allowed',
        'subscription_plans',
        "grade_level IS NULL OR grade_level IN ('prep1', 'prep2', 'prep3')",
    )
    # Trial default 14 -> 30 days for any plan created without a value.
    op.alter_column(
        'subscription_plans',
        'trial_days',
        server_default='30',
    )
    # Seed the grade plans. ON CONFLICT restores only grade_level:
    # a downgrade leaves a grade plan in place when an organization
    # is subscribed to it (see downgrade()) and drops the
    # grade_level column, so the leftover row comes back with
    # grade_level NULL — the re-upgrade must restore it. Prices,
    # trial days and limits are NOT overwritten here, so a platform
    # admin's edits to a surviving row are kept.
    for plan in _GRADE_PLANS:
        op.execute(
            "INSERT INTO subscription_plans "
            "(name, slug, description, grade_level, "
            "price_monthly_piasters, currency, trial_days, "
            "max_students, max_groups, max_teachers, "
            "max_video_lessons, is_default) "
            "VALUES "
            f"('{plan['name']}', '{plan['slug']}', "
            f"'{plan['description']}', '{plan['grade_level']}', "
            f"{plan['price_monthly_piasters']}, '{plan['currency']}', "
            f"{plan['trial_days']}, NULL, NULL, NULL, NULL, false) "
            "ON CONFLICT (slug) DO UPDATE SET "
            "grade_level = EXCLUDED.grade_level"
        )
    # Starter stays the single default trial-entry plan (free), but
    # its trial is now 30 days. The Starter row has grade_level NULL.
    op.execute(
        "UPDATE subscription_plans SET trial_days = 30 "
        "WHERE slug = 'starter'"
    )
    # Retire Growth / Pro as defaults — deactivate them unless an
    # organization is currently subscribed to one.
    op.execute(
        "UPDATE subscription_plans SET is_active = false "
        "WHERE slug IN ('growth', 'pro') AND id NOT IN "
        "(SELECT plan_id FROM subscriptions)"
    )


def downgrade() -> None:
    """Downgrade schema."""
    _set_platform_context()
    # Remove the grade plans, but only when no subscription uses one.
    # A referenced plan is left in place (its grade_level column is
    # dropped below, so it survives as an org-wide plan) — deleting
    # it would break the subscription that points at it, and the
    # upgrade's ON CONFLICT seed restores the dropped grade_level
    # on the leftover row.
    op.execute(
        "DELETE FROM subscription_plans WHERE slug IN "
        "('prep1', 'prep2', 'prep3') AND id NOT IN "
        "(SELECT plan_id FROM subscriptions)"
    )
    op.execute(
        "UPDATE subscription_plans SET trial_days = 14 "
        "WHERE slug = 'starter'"
    )
    op.execute(
        "UPDATE subscription_plans SET is_active = true "
        "WHERE slug IN ('growth', 'pro')"
    )
    op.alter_column(
        'subscription_plans',
        'trial_days',
        server_default='14',
    )
    op.drop_constraint(
        'ck_plans_grade_level_allowed',
        'subscription_plans',
        type_='check',
    )
    op.drop_column('subscription_plans', 'grade_level')
