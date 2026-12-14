"""Owner-approved balanced pricing (Dec 14, 2026).

Silver 399 EGP/mo (250 students, 2 assistants, basic identity,
5 GB, 0 included WhatsApp automation messages, extra student
1 EGP), Gold 699 (800, 5, full identity + reports, 20 GB, 500
messages, extra 0.75 EGP), Platinum 1299 (unlimited
students/assistants, custom domain, priority support, 100 GB,
2000 messages). Term = 4x monthly, school year = 8x (invoice
snapshots; app/billing.py BILLING_CYCLES).

- Plan entitlement columns (NULL = unlimited for legacy/grade
  plans, so existing orgs keep their behaviour; Starter stays the
  free 30-day trial entry plan, unlimited during trial).
- Invoice cycle/overage snapshot columns.
- organizations.custom_domain (Platinum; DNS/TLS is an owner
  step, storing the value never claims it is live).
- Seeds the three priced plans idempotently by slug (an existing
  row with the slug is updated to the approved values — the owner
  approved these numbers; SUPER_ADMIN can reprice afterwards).

Revision ID: price000001
Revises: waaddon00001
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "price000001"
down_revision: Union[str, Sequence[str], None] = "waaddon00001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_PLANS = [
    {
        "name": "Silver", "slug": "silver",
        "description": "للمدرس المستقل: 250 طالب، مساعدان، هوية أساسية.",
        "price_monthly_piasters": 39900, "max_students": 250,
        "max_assistants": 2, "identity_level": "basic",
        "reports_enabled": False, "custom_domain_enabled": False,
        "priority_support": False, "max_storage_mb": 5 * 1024,
        "included_whatsapp_messages": 0,
        "extra_student_price_piasters": 100,
    },
    {
        "name": "Gold", "slug": "gold",
        "description": "للمدرس الكبير: 800 طالب، 5 مساعدين، هوية كاملة وتقارير.",
        "price_monthly_piasters": 69900, "max_students": 800,
        "max_assistants": 5, "identity_level": "full",
        "reports_enabled": True, "custom_domain_enabled": False,
        "priority_support": False, "max_storage_mb": 20 * 1024,
        "included_whatsapp_messages": 500,
        "extra_student_price_piasters": 75,
    },
    {
        "name": "Platinum", "slug": "platinum",
        "description": "بلا حدود للطلاب والمساعدين، دومين خاص، دعم أولوية.",
        "price_monthly_piasters": 129900, "max_students": None,
        "max_assistants": None, "identity_level": "full",
        "reports_enabled": True, "custom_domain_enabled": True,
        "priority_support": True, "max_storage_mb": 100 * 1024,
        "included_whatsapp_messages": 2000,
        "extra_student_price_piasters": None,
    },
]


def upgrade() -> None:
    op.add_column(
        "subscription_plans",
        sa.Column("max_assistants", sa.Integer(), nullable=True),
    )
    op.add_column(
        "subscription_plans",
        sa.Column(
            "identity_level", sa.Text(), nullable=False,
            server_default="full",
        ),
    )
    op.add_column(
        "subscription_plans",
        sa.Column(
            "reports_enabled", sa.Boolean(), nullable=False,
            server_default=sa.true(),
        ),
    )
    op.add_column(
        "subscription_plans",
        sa.Column(
            "custom_domain_enabled", sa.Boolean(), nullable=False,
            server_default=sa.false(),
        ),
    )
    op.add_column(
        "subscription_plans",
        sa.Column(
            "priority_support", sa.Boolean(), nullable=False,
            server_default=sa.false(),
        ),
    )
    op.add_column(
        "subscription_plans",
        sa.Column(
            "included_whatsapp_messages", sa.Integer(), nullable=True
        ),
    )
    op.add_column(
        "subscription_plans",
        sa.Column(
            "extra_student_price_piasters", sa.Integer(), nullable=True
        ),
    )
    op.create_check_constraint(
        "ck_plans_identity_level_allowed", "subscription_plans",
        "identity_level IN ('basic', 'full')",
    )
    op.create_check_constraint(
        "ck_plans_max_assistants_non_negative", "subscription_plans",
        "max_assistants IS NULL OR max_assistants >= 0",
    )
    op.create_check_constraint(
        "ck_plans_included_whatsapp_non_negative",
        "subscription_plans",
        "included_whatsapp_messages IS NULL "
        "OR included_whatsapp_messages >= 0",
    )
    op.create_check_constraint(
        "ck_plans_extra_student_non_negative", "subscription_plans",
        "extra_student_price_piasters IS NULL "
        "OR extra_student_price_piasters >= 0",
    )

    op.add_column(
        "subscription_invoices",
        sa.Column(
            "billing_cycle", sa.Text(), nullable=False,
            server_default="monthly",
        ),
    )
    op.add_column(
        "subscription_invoices",
        sa.Column("period_days", sa.Integer(), nullable=True),
    )
    op.add_column(
        "subscription_invoices",
        sa.Column(
            "extra_students", sa.Integer(), nullable=False,
            server_default="0",
        ),
    )
    op.add_column(
        "subscription_invoices",
        sa.Column(
            "extra_amount_piasters", sa.Integer(), nullable=False,
            server_default="0",
        ),
    )
    op.create_check_constraint(
        "ck_subscription_invoices_billing_cycle",
        "subscription_invoices",
        "billing_cycle IN ('monthly', 'term', 'school_year')",
    )
    op.create_check_constraint(
        "ck_subscription_invoices_period_days",
        "subscription_invoices",
        "period_days IS NULL OR period_days > 0",
    )
    op.create_check_constraint(
        "ck_subscription_invoices_extra_students",
        "subscription_invoices",
        "extra_students >= 0 AND extra_amount_piasters >= 0",
    )

    op.add_column(
        "organizations",
        sa.Column("custom_domain", sa.Text(), nullable=True),
    )

    plans = sa.table(
        "subscription_plans",
        sa.column("id", sa.dialects.postgresql.UUID(as_uuid=True)),
        sa.column("name", sa.Text),
        sa.column("slug", sa.Text),
        sa.column("description", sa.Text),
        sa.column("grade_level", sa.Text),
        sa.column("price_monthly_piasters", sa.Integer),
        sa.column("currency", sa.Text),
        sa.column("trial_days", sa.Integer),
        sa.column("max_students", sa.Integer),
        sa.column("max_groups", sa.Integer),
        sa.column("max_teachers", sa.Integer),
        sa.column("max_video_lessons", sa.Integer),
        sa.column("max_storage_mb", sa.Integer),
        sa.column("max_assistants", sa.Integer),
        sa.column("identity_level", sa.Text),
        sa.column("reports_enabled", sa.Boolean),
        sa.column("custom_domain_enabled", sa.Boolean),
        sa.column("priority_support", sa.Boolean),
        sa.column("included_whatsapp_messages", sa.Integer),
        sa.column("extra_student_price_piasters", sa.Integer),
        sa.column("is_active", sa.Boolean),
        sa.column("is_default", sa.Boolean),
    )
    conn = op.get_bind()
    for plan in _PLANS:
        values = {
            **plan,
            "grade_level": None, "currency": "EGP", "trial_days": 30,
            "max_groups": None, "max_teachers": None,
            "max_video_lessons": None, "is_active": True,
            "is_default": False,
        }
        existing = conn.execute(
            sa.select(plans.c.id).where(plans.c.slug == plan["slug"])
        ).scalar_one_or_none()
        if existing is None:
            conn.execute(plans.insert().values(**values))
        else:
            conn.execute(
                plans.update()
                .where(plans.c.slug == plan["slug"])
                .values(**values)
            )


def downgrade() -> None:
    conn = op.get_bind()
    # RLS (FORCE) hides subscriptions/invoices without a context;
    # the platform sentinel makes the reference check below see
    # every row, so an in-use plan is never deleted.
    conn.execute(
        sa.text(
            "SELECT set_config('app.current_org_id', "
            "'00000000-0000-0000-0000-000000000000', false)"
        )
    )
    # Only remove seeded plans no subscription references; a plan in
    # use stays (its entitlement columns are dropped below anyway).
    conn.execute(
        sa.text(
            "DELETE FROM subscription_plans WHERE slug IN "
            "('silver', 'gold', 'platinum') AND id NOT IN "
            "(SELECT plan_id FROM subscriptions) AND id NOT IN "
            "(SELECT plan_id FROM subscription_invoices "
            "WHERE plan_id IS NOT NULL)"
        )
    )
    op.drop_column("organizations", "custom_domain")
    for name in (
        "ck_subscription_invoices_extra_students",
        "ck_subscription_invoices_period_days",
        "ck_subscription_invoices_billing_cycle",
    ):
        op.drop_constraint(
            name, "subscription_invoices", type_="check"
        )
    for column in (
        "extra_amount_piasters", "extra_students", "period_days",
        "billing_cycle",
    ):
        op.drop_column("subscription_invoices", column)
    for name in (
        "ck_plans_extra_student_non_negative",
        "ck_plans_included_whatsapp_non_negative",
        "ck_plans_max_assistants_non_negative",
        "ck_plans_identity_level_allowed",
    ):
        op.drop_constraint(name, "subscription_plans", type_="check")
    for column in (
        "extra_student_price_piasters",
        "included_whatsapp_messages", "priority_support",
        "custom_domain_enabled", "reports_enabled",
        "identity_level", "max_assistants",
    ):
        op.drop_column("subscription_plans", column)
