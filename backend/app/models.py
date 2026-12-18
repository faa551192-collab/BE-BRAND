"""SQLAlchemy 2.0 models for the Phase 2 schema (docs/DATABASE_SCHEMA.md).

Rules implemented here (D-006, D-007, D-008):
- Money is INTEGER minor units (piasters for EGP) — never float, never NUMERIC.
- Payments are append-only: the app has no UPDATE/DELETE code path for them;
  a correction is a new row with a negative amount and `reversal_of` set.
- Composite foreign keys include `organization_id`, so a row can never
  reference another organization's row. Every tenant table carries
  UNIQUE (id, organization_id) so the composite reference is legal.
- refresh_tokens has replaced_by / rotated_at for reuse detection.
- No auth logic lives here (Phase 4). password_hash is just a TEXT column.
"""

import uuid
from datetime import date, datetime, time
from decimal import Decimal

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    LargeBinary,
    Numeric,
    Text,
    Time,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import CITEXT, JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class BaseMixin:
    """id + created_at + updated_at (the default for most tables)."""

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )


class CreatedOnlyMixin:
    """id + created_at only (append-only tables: audit_logs, refresh_tokens,
    password_resets)."""

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class Organization(Base, BaseMixin):
    __tablename__ = "organizations"
    __table_args__ = (
        # Phase 17 Step 1b: an org's own per-grade student prices, in
        # integer piasters. NULL = no override — the fee default falls
        # back to the platform default grade-plan price (130/150 EGP,
        # Step 1). A set price must be positive: a derived fee amount
        # of 0 or less is never valid (fees require amount > 0).
        CheckConstraint(
            "price_prep1_piasters IS NULL OR price_prep1_piasters > 0",
            name="ck_organizations_price_prep1_positive",
        ),
        CheckConstraint(
            "price_prep2_piasters IS NULL OR price_prep2_piasters > 0",
            name="ck_organizations_price_prep2_positive",
        ),
        CheckConstraint(
            "price_prep3_piasters IS NULL OR price_prep3_piasters > 0",
            name="ck_organizations_price_prep3_positive",
        ),
        # Phase 22B (white label): identity columns. Colors are
        # #RRGGBB hex; login_theme 'cinematic' is reserved for the
        # platform's own brand org (enforced in the service, not
        # here — the CHECK only bounds the value set).
        CheckConstraint(
            "login_theme IN ('branded', 'lamp', 'cinematic')",
            name="ck_organizations_login_theme_valid",
        ),
        CheckConstraint(
            "theme_preset IS NULL OR theme_preset IN "
            "('be-brand', 'heritage', 'ocean', 'sunset', 'custom', "
            "'mono', 'blue')",
            name="ck_organizations_theme_preset_valid",
        ),
        CheckConstraint(
            "primary_color IS NULL OR primary_color ~ "
            "'^#[0-9a-fA-F]{6}$'",
            name="ck_organizations_primary_color_hex",
        ),
        CheckConstraint(
            "accent_color IS NULL OR accent_color ~ "
            "'^#[0-9a-fA-F]{6}$'",
            name="ck_organizations_accent_color_hex",
        ),
    )

    name: Mapped[str] = mapped_column(Text, nullable=False)
    slug: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    phone: Mapped[str | None] = mapped_column(Text, nullable=True)
    address: Mapped[str | None] = mapped_column(Text, nullable=True)
    subscription_status: Mapped[str] = mapped_column(
        Text, nullable=False, server_default="trial"
    )
    settings: Mapped[dict] = mapped_column(
        JSONB, nullable=False, default=dict, server_default="{}"
    )
    # Phase 17 Step 1b (owner decision Dec 9, 22:03): pricing is
    # PER-ORGANIZATION, not global. Each org owner sets their own
    # per-grade student price; 130 EGP (Prep 1/2) and 150 EGP
    # (Prep 3) are BE BRAND's own org prices and live on the
    # platform grade plans as the DEFAULT, not here. NULL on any
    # of these three columns means "use the platform default for
    # that grade" (see subscriptions.org_grade_price_piasters).
    price_prep1_piasters: Mapped[int | None] = mapped_column(
        Integer, nullable=True
    )
    price_prep2_piasters: Mapped[int | None] = mapped_column(
        Integer, nullable=True
    )
    price_prep3_piasters: Mapped[int | None] = mapped_column(
        Integer, nullable=True
    )
    # Phase 21C (student ideas — leaderboard): the teacher controls
    # whether students see the leaderboard at all, and whether they
    # see only the top 3 or a longer (still capped) list. Defaults:
    # visible, top 3 only. Students never see a full ranking.
    leaderboard_visible: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )
    leaderboard_top_only: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )
    # Phase 22B (white label — per-org identity, owner-approved
    # Dec 10): the org's own brand inside the app. logo_url is a
    # hosted image link the teacher pastes (durable);
    # logo_upload_path is the stored_files key of an uploaded logo
    # (bytes in Postgres, survives redeploys; see app/storage.py).
    # Colors are #RRGGBB hex.
    # login_theme: 'branded' (org colors + logo) or 'lamp'
    # (pull-lamp login); 'cinematic' is reserved for the
    # platform's own brand org (is_brand_org) and rejected for
    # every other org. theme_preset names the one-click preset
    # the colors came from ('custom' when hand-edited).
    # landing_public lets the super admin hide an abusive org's
    # public page. public_links holds the teacher's public
    # contact links (whatsapp/facebook/youtube/telegram/phone/
    # location) for the public landing page.
    logo_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    logo_upload_path: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    primary_color: Mapped[str | None] = mapped_column(Text, nullable=True)
    accent_color: Mapped[str | None] = mapped_column(Text, nullable=True)
    welcome_line: Mapped[str | None] = mapped_column(Text, nullable=True)
    signature_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Phone-uploaded signature image key (stored_files, like the logo).
    signature_upload_path: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    signature_name: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    login_theme: Mapped[str] = mapped_column(
        Text, nullable=False, default="branded", server_default="branded"
    )
    theme_preset: Mapped[str | None] = mapped_column(Text, nullable=True)
    landing_public: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )
    is_brand_org: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    public_links: Mapped[dict] = mapped_column(
        JSONB, nullable=False, default=dict, server_default="{}"
    )
    # Vodafone Cash (owner decision Dec 12, 2026): the OWNER's own
    # Vodafone Cash number students/parents transfer fees to. Set
    # by the owner only (identity/settings); NULL = rail not
    # configured yet. Deliberately NOT part of the public identity
    # or the generic org payload — it is served only to the owner
    # and to a student/parent paying their own fee (see
    # app/vodafone_cash.py), never to supervision or the public.
    vodafone_cash_number: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    # InstaPay (owner decision Dec 13, 2026): the OWNER's own
    # InstaPay handle (username / username@instapay / mobile) and
    # optional ipn.eg payment link students/parents transfer fees
    # to. Same privacy as vodafone_cash_number above: owner-set,
    # NULL = rail not configured, served only to the owner and to
    # a student/parent paying their own fee — never to supervision
    # or the public (see app/vodafone_cash.py).
    instapay_handle: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    instapay_link: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    # Platinum entitlement (owner-approved pricing Dec 14): the
    # org's own custom domain, recorded here. DNS/TLS provisioning
    # is an owner/platform step — storing the value never claims
    # the domain is live (see docs/PILOT_BLOCKERS_CHECKLIST.md).
    custom_domain: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )


class Branch(Base, BaseMixin):
    """One physical location of an organization (Phase 17 Step 2).

    A branch belongs to exactly one organization; students and groups
    each belong to exactly one branch (branch_id, NOT NULL after the
    backfill in migration f05435a18077). Memberships stay org-level:
    there are no branch-scoped roles in this step, so every member of
    the org sees every branch — a branch is a label/filter, not a
    visibility boundary (see docs/PHASE17_STEP2_BRANCHES.md).

    `is_default`: exactly one default branch per organization (a
    partial unique index enforces it); new students/groups created
    without a branch_id land on the default branch. The default
    branch cannot be deactivated. `is_active = false` is a soft
    deactivate: existing rows keep their branch, new creates cannot
    use it."""

    __tablename__ = "branches"
    __table_args__ = (
        UniqueConstraint(
            "id", "organization_id", name="uq_branches_id_organization_id"
        ),
        # Exactly one default branch per organization (partial unique
        # index — NULL/False rows are unrestricted).
        Index(
            "uq_branches_one_default_per_org",
            "organization_id",
            unique=True,
            postgresql_where=text("is_default"),
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(Text, nullable=False)
    address: Mapped[str | None] = mapped_column(Text, nullable=True)
    phone: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="true"
    )
    is_default: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="false"
    )


class SubscriptionPlan(Base, BaseMixin):
    """Platform-level plan catalogue (Phase 14, repriced Phase 17
    Step 1). Money is INTEGER piasters (D-007). A NULL limit means
    unlimited. `grade_level` is NULL for org-wide plans (e.g. the
    Starter trial entry plan) or 'prep1' / 'prep2' / 'prep3' for a
    grade plan: the owner's per-student monthly prices are 130 EGP
    for Prep 1 and Prep 2 and 150 EGP for Prep 3 (see DECISION_LOG
    D-011). SUPER_ADMIN manages plans; organizations never write
    this table."""

    __tablename__ = "subscription_plans"
    __table_args__ = (
        UniqueConstraint("slug", name="uq_subscription_plans_slug"),
        CheckConstraint(
            "price_monthly_piasters >= 0",
            name="ck_plans_price_non_negative",
        ),
        CheckConstraint(
            "trial_days >= 0", name="ck_plans_trial_days_non_negative"
        ),
        CheckConstraint(
            "grade_level IS NULL OR grade_level IN "
            "('prep1', 'prep2', 'prep3')",
            name="ck_plans_grade_level_allowed",
        ),
        CheckConstraint(
            "identity_level IN ('basic', 'full')",
            name="ck_plans_identity_level_allowed",
        ),
        CheckConstraint(
            "max_assistants IS NULL OR max_assistants >= 0",
            name="ck_plans_max_assistants_non_negative",
        ),
        CheckConstraint(
            "included_whatsapp_messages IS NULL "
            "OR included_whatsapp_messages >= 0",
            name="ck_plans_included_whatsapp_non_negative",
        ),
        CheckConstraint(
            "extra_student_price_piasters IS NULL "
            "OR extra_student_price_piasters >= 0",
            name="ck_plans_extra_student_non_negative",
        ),
    )

    name: Mapped[str] = mapped_column(Text, nullable=False)
    slug: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Grade this plan prices, or NULL for an org-wide plan. A grade
    # plan's price is the per-student monthly price for that grade.
    grade_level: Mapped[str | None] = mapped_column(Text, nullable=True)
    # INTEGER piasters per month. 13000 = 130.00 EGP.
    price_monthly_piasters: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default="0"
    )
    currency: Mapped[str] = mapped_column(
        Text, nullable=False, server_default="EGP"
    )
    trial_days: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default="30"
    )
    max_students: Mapped[int | None] = mapped_column(Integer, nullable=True)
    max_groups: Mapped[int | None] = mapped_column(Integer, nullable=True)
    max_teachers: Mapped[int | None] = mapped_column(Integer, nullable=True)
    max_video_lessons: Mapped[int | None] = mapped_column(
        Integer, nullable=True
    )
    # Upload cost control (Dec 13): total stored-file bytes budget
    # per organization, in MB. NULL = unlimited (existing plans);
    # trial is unlimited regardless (see subscriptions.check_limit).
    max_storage_mb: Mapped[int | None] = mapped_column(
        Integer, nullable=True
    )
    # Owner-approved balanced pricing (Dec 14, 2026): Silver 399 /
    # Gold 699 / Platinum 1299 EGP. Entitlements are plan DATA.
    # NULL max_assistants / included_whatsapp_messages = unlimited
    # (legacy + grade plans keep their old behaviour; the priced
    # plans set explicit values, Silver included = 0).
    max_assistants: Mapped[int | None] = mapped_column(
        Integer, nullable=True
    )
    # 'basic' (logo + colors) or 'full' (signature, login theme,
    # public links, landing). Legacy default 'full'.
    identity_level: Mapped[str] = mapped_column(
        Text, nullable=False, default="full", server_default="full"
    )
    reports_enabled: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )
    custom_domain_enabled: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False,
        server_default="false",
    )
    priority_support: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False,
        server_default="false",
    )
    included_whatsapp_messages: Mapped[int | None] = mapped_column(
        Integer, nullable=True
    )
    # Per extra student above max_students, per month, piasters.
    # Set = overage is BILLED on the invoice, never a hard stop
    # (Silver 100 = 1 EGP, Gold 75 = 0.75 EGP). NULL = hard cap
    # when max_students is set, unlimited when it is not.
    extra_student_price_piasters: Mapped[int | None] = mapped_column(
        Integer, nullable=True
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="true"
    )
    is_default: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="false"
    )


class Subscription(Base, BaseMixin):
    """One current subscription per organization (Phase 14). The
    `status` mirrors organizations.subscription_status (trial / active
    / past_due / suspended) plus 'cancelled'; the service keeps the two
    in sync. `provider` is 'manual' by default; Stripe ids are nullable
    columns ready for a future test-mode wiring — no live Stripe call
    is made in this phase."""

    __tablename__ = "subscriptions"
    __table_args__ = (
        UniqueConstraint(
            "organization_id", name="uq_subscriptions_organization_id"
        ),
        UniqueConstraint(
            "id", "organization_id", name="uq_subscriptions_id_org"
        ),
        CheckConstraint(
            "status IN ('trial', 'active', 'past_due', 'cancelled', "
            "'suspended')",
            name="ck_subscriptions_status_allowed",
        ),
        Index("ix_subscriptions_plan_id", "plan_id"),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    plan_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("subscription_plans.id"), nullable=False, index=True
    )
    status: Mapped[str] = mapped_column(
        Text, nullable=False, server_default="trial"
    )
    # manual / stripe (future)
    provider: Mapped[str] = mapped_column(
        Text, nullable=False, server_default="manual"
    )
    provider_customer_id: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    provider_subscription_id: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    trial_ends_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    current_period_start: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    current_period_end: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    cancelled_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # Cancel-at-period-end (Dec 13 money audit): True = the org keeps
    # full access until trial/period end, then effectively cancelled
    # (computed live in subscriptions.effective_status). A paid
    # renewal clears it. Immediate cancel sets status='cancelled'.
    cancel_at_period_end: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="false"
    )


class SubscriptionInvoice(Base, BaseMixin):
    """One platform-subscription invoice (Dec 13 money audit) — the
    bill for renewing an organization's SaaS subscription, and, once
    paid, its receipt (same row, status='paid', paid_at stamped;
    invoice_number is the receipt number). SEPARATE money from
    student fees: a fee Payment never pays an invoice and an invoice
    payment never touches a fee.

    - amount_piasters: INTEGER piasters snapshot at issue time; a
      later plan reprice never changes an issued invoice.
    - status: open (payable) -> paid | void. No other transitions;
      a paid invoice is terminal (refund = manual SUPER_ADMIN
      decision, never an auto-reversal).
    - period_start/period_end: the subscription period this invoice
      buys (set on payment, stacking on a still-live period).
    - gateway_*: the Paymob checkout for this invoice (order id the
      webhook routes on, transaction id that settled it,
      payment_url of the live checkout). Re-asking for checkout on
      an open invoice returns the SAME url (idempotent).
    - idempotency_key: caller-supplied creation key (UNIQUE) — a
      retried create returns the original invoice, never a second
      bill. Settlement idempotency is gateway_transaction_id
      (partial UNIQUE) + the webhook_events record.
    Tenant table: RLS policy + FORCE, in tests/test_rls.py.
    """

    __tablename__ = "subscription_invoices"
    __table_args__ = (
        UniqueConstraint(
            "id", "organization_id",
            name="uq_subscription_invoices_id_org",
        ),
        UniqueConstraint(
            "invoice_number", name="uq_subscription_invoices_number"
        ),
        UniqueConstraint(
            "idempotency_key",
            name="uq_subscription_invoices_idempotency_key",
        ),
        CheckConstraint(
            "amount_piasters > 0",
            name="ck_subscription_invoices_amount_positive",
        ),
        CheckConstraint(
            "status IN ('open', 'paid', 'void')",
            name="ck_subscription_invoices_status",
        ),
        # Manual payment claim (Vodafone Cash / InstaPay to the
        # platform, Dec 13): NULL = no claim ever submitted.
        CheckConstraint(
            "claim_method IS NULL OR claim_method IN "
            "('vodafone_cash', 'instapay')",
            name="ck_subscription_invoices_claim_method",
        ),
        CheckConstraint(
            "claim_status IS NULL OR claim_status IN "
            "('pending_confirmation', 'confirmed', 'rejected')",
            name="ck_subscription_invoices_claim_status",
        ),
        # What this invoice buys (Dec 14 WhatsApp add-on): the SaaS
        # subscription itself, or the paid WhatsApp-automation
        # add-on. Settlement branches on this — an add-on invoice
        # NEVER renews the main subscription.
        CheckConstraint(
            "kind IN ('subscription', 'whatsapp_addon')",
            name="ck_subscription_invoices_kind",
        ),
        CheckConstraint(
            "addon_period_days IS NULL OR addon_period_days > 0",
            name="ck_subscription_invoices_addon_period",
        ),
        # Billing cycle snapshot (Dec 14 pricing): monthly 1x/30d,
        # term 4x/135d, school_year 8x/365d (summer not charged).
        CheckConstraint(
            "billing_cycle IN ('monthly', 'term', 'school_year')",
            name="ck_subscription_invoices_billing_cycle",
        ),
        CheckConstraint(
            "period_days IS NULL OR period_days > 0",
            name="ck_subscription_invoices_period_days",
        ),
        CheckConstraint(
            "extra_students >= 0 AND extra_amount_piasters >= 0",
            name="ck_subscription_invoices_extra_students",
        ),
        ForeignKeyConstraint(
            ["subscription_id", "organization_id"],
            ["subscriptions.id", "subscriptions.organization_id"],
            name="fk_subscription_invoices_subscription",
        ),
        Index(
            "ix_subscription_invoices_org_status",
            "organization_id", "status",
        ),
        Index(
            "uq_subscription_invoices_gateway_order",
            "gateway", "gateway_order_id",
            unique=True,
            postgresql_where=text("gateway_order_id IS NOT NULL"),
        ),
        Index(
            "uq_subscription_invoices_gateway_transaction",
            "gateway", "gateway_transaction_id",
            unique=True,
            postgresql_where=text(
                "gateway_transaction_id IS NOT NULL"
            ),
        ),
        # One live claim reference = at most one invoice (a
        # rejected claim frees its reference).
        Index(
            "uq_subscription_invoices_claim_reference_live",
            "claim_reference",
            unique=True,
            postgresql_where=text(
                "claim_reference IS NOT NULL "
                "AND claim_status <> 'rejected'"
            ),
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    subscription_id: Mapped[uuid.UUID] = mapped_column(
        nullable=False, index=True
    )
    plan_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("subscription_plans.id"), nullable=True
    )
    # Snapshot so a renamed/repriced plan never rewrites history.
    plan_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    invoice_number: Mapped[str] = mapped_column(Text, nullable=False)
    amount_piasters: Mapped[int] = mapped_column(
        Integer, nullable=False
    )
    currency: Mapped[str] = mapped_column(
        Text, nullable=False, server_default="EGP"
    )
    status: Mapped[str] = mapped_column(
        Text, nullable=False, server_default="open"
    )
    # manual / paymob (how it was settled; NULL while open)
    provider: Mapped[str | None] = mapped_column(Text, nullable=True)
    period_start: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    period_end: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    due_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    paid_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    gateway: Mapped[str | None] = mapped_column(Text, nullable=True)
    gateway_order_id: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    gateway_transaction_id: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    payment_url: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    idempotency_key: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    created_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )
    description: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    # 'subscription' (default, all pre-Dec-14 rows) or
    # 'whatsapp_addon'. addon_period_days snapshots the add-on
    # period this invoice buys at issue time (NULL for plain
    # subscription invoices), so a later env change never rewrites
    # an issued bill.
    kind: Mapped[str] = mapped_column(
        Text, nullable=False, default="subscription",
        server_default="subscription",
    )
    addon_period_days: Mapped[int | None] = mapped_column(
        Integer, nullable=True
    )
    # Cycle + overage snapshot at issue time (Dec 14 pricing):
    # a later reprice / head-count change never rewrites a bill.
    billing_cycle: Mapped[str] = mapped_column(
        Text, nullable=False, default="monthly",
        server_default="monthly",
    )
    period_days: Mapped[int | None] = mapped_column(
        Integer, nullable=True
    )
    extra_students: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    extra_amount_piasters: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    # Manual rail claim (owner decision Dec 13, 2026): the org
    # OWNER/ADMIN transfers the invoice amount to the PLATFORM's
    # Vodafone Cash number / InstaPay handle (env-configured,
    # app/config.py) and submits the reference here. A claim is
    # NOT money: the invoice stays open until a SUPER_ADMIN
    # confirms (settle_invoice_paid, provider = claim_method) or
    # rejects with a reason (reference freed). One pending claim
    # per invoice; a live reference cannot back two invoices.
    claim_method: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    claim_reference: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    claim_status: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    # Optional screenshot: stored_files key (kind
    # payment_screenshot, org-scoped like fee claims).
    claim_screenshot_storage_key: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    claim_screenshot_mime_type: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    claim_submitted_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )
    claim_submitted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    claim_reviewed_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )
    claim_reviewed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    claim_rejection_reason: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )


class User(Base, BaseMixin):
    __tablename__ = "users"

    # CITEXT: login lookup is case-insensitive; unique index is created by
    # unique=True. Passwords are Argon2id hashes (Phase 4) — never plain text.
    # Phone is the primary login identifier (owner Dec 13); email is
    # optional legacy login, kept unique when present.
    email: Mapped[str | None] = mapped_column(CITEXT, nullable=True, unique=True)
    phone: Mapped[str | None] = mapped_column(Text, nullable=True, unique=True)
    # WhatsApp OTP activation: set when the user proves they own
    # ``phone`` by entering the code sent to it (app/otp.py). NULL =
    # never verified. Verification never flips ``is_active`` — a
    # deactivated account stays deactivated.
    phone_verified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    full_name: Mapped[str] = mapped_column(Text, nullable=False)
    password_hash: Mapped[str] = mapped_column(Text, nullable=False)
    # Mono identity (Dec 15): the user's own avatar. Bytes live in
    # stored_files (kind='user_avatar') under avatar_path; that table
    # is org-scoped, so avatar_organization_id records WHICH org's
    # storage row holds the bytes (the org selected at upload, where
    # membership was verified). NULL/NULL = no avatar; the frontend
    # falls back to the name initial. Served only to the user
    # themself via GET /auth/me/avatar.
    avatar_path: Mapped[str | None] = mapped_column(Text, nullable=True)
    avatar_organization_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("organizations.id"), nullable=True
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="true"
    )
    is_super_admin: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="false"
    )


class OrganizationMembership(Base, BaseMixin):
    """One row = one user's role inside one organization."""

    __tablename__ = "organization_memberships"
    __table_args__ = (
        UniqueConstraint(
            "organization_id",
            "user_id",
            name="uq_memberships_organization_user",
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id"), nullable=False, index=True
    )
    # ORGANIZATION_OWNER / ADMIN / TEACHER / ASSISTANT / STUDENT / PARENT
    role: Mapped[str] = mapped_column(Text, nullable=False)
    # Phase 18: the ONE job an ASSISTANT account may do —
    # 'attendance' / 'grades' / 'fees' / 'all'. NULL for every other
    # role and for assistants created before this column (they keep
    # the pre-Phase-18 behavior — attendance only — until the teacher
    # assigns a job; see app/core.py _assistant_job).
    assistant_job: Mapped[str | None] = mapped_column(Text, nullable=True)


class Student(Base, BaseMixin):
    __tablename__ = "students"
    __table_args__ = (
        UniqueConstraint(
            "id", "organization_id", name="uq_students_id_organization_id"
        ),
        Index(
            "ix_students_organization_grade",
            "organization_id",
            "grade_level",
        ),
        # Composite FK (D-006/D-008): a student can never point at
        # another org's branch. Phase 17 Step 2.
        ForeignKeyConstraint(
            ["branch_id", "organization_id"],
            ["branches.id", "branches.organization_id"],
            name="fk_students_branch",
        ),
        Index("ix_students_branch_id", "branch_id"),
        # Migration-only indexes declared here so autogenerate never
        # proposes dropping them (QA Dec 13: uq_students_org_code is
        # the per-org student-code uniqueness guarantee).
        Index(
            "uq_students_org_code",
            "organization_id",
            "code",
            unique=True,
            postgresql_where=text("code IS NOT NULL"),
        ),
        Index(
            "ix_students_org_created",
            "organization_id",
            text("created_at DESC"),
        ),
        Index(
            "ix_students_full_name_trgm",
            "full_name",
            postgresql_using="gin",
            postgresql_ops={"full_name": "gin_trgm_ops"},
        ),
        Index(
            "ix_students_name_search_trgm",
            text("translate(full_name, 'أإآةى', 'اااهي') gin_trgm_ops"),
            postgresql_using="gin",
        ),
        Index("ix_students_archived_at", "archived_at"),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    # The branch this student belongs to. NOT NULL in the database
    # (migration f05435a18077 backfills every existing student onto
    # its org's default branch); the column is nullable=False here
    # so the model and the schema agree.
    branch_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    # Phase 18: the teacher-assigned student code — unique per
    # organization, fully manual (any number the teacher wants, no
    # forced sequence). NULL until the teacher sets one; the partial
    # unique index enforces one student per code per org.
    code: Mapped[str | None] = mapped_column(Text, nullable=True)
    full_name: Mapped[str] = mapped_column(Text, nullable=False)
    phone: Mapped[str | None] = mapped_column(Text, nullable=True)
    parent_phone: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Phase 17 Step 3: consent for WhatsApp messages sent to
    # parent_phone. A bare number on the student row belongs to no
    # user account, so no NotificationPreference row can cover it —
    # the consent is recorded here instead, set by org staff when
    # the parent agrees in person / at the center. Default False:
    # no consent on file = no WhatsApp to this number, ever.
    parent_whatsapp_opted_in: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )
    # prep1 / prep2 / prep3 (+ later stages)
    grade_level: Mapped[str] = mapped_column(Text, nullable=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Phase 20A: the student's photo key
    # (student_photos/<org_id>/<student_id>.<ext>; bytes in
    # stored_files since the gap-audit fix, served only via the
    # authenticated GET /students/{id}/photo endpoint).
    # NULL = no photo yet.
    photo_path: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Phase 20A: archive instead of delete. An archived student is
    # hidden from the active list, rosters and counts, but all data
    # and grades are kept; unarchive restores them.
    archived_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class GuardianLink(Base, BaseMixin):
    """Parent/guardian <-> student links (replaces a parent column on
    students). One parent linked once per student."""

    __tablename__ = "guardian_links"
    __table_args__ = (
        UniqueConstraint(
            "id", "organization_id", name="uq_guardian_links_id_organization_id"
        ),
        UniqueConstraint(
            "parent_user_id",
            "student_id",
            name="uq_guardian_links_parent_student",
        ),
        ForeignKeyConstraint(
            ["student_id", "organization_id"],
            ["students.id", "students.organization_id"],
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    parent_user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id"), nullable=False, index=True
    )
    student_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)


class StudentLink(Base, BaseMixin):
    """Student login <-> student record link (Phase 12). Mirrors
    guardian_links (D-008): a STUDENT-role user account is linked to
    exactly one student record, which is what makes student
    self-service resolvable. One user linked once per student."""

    __tablename__ = "student_links"
    __table_args__ = (
        UniqueConstraint(
            "id", "organization_id", name="uq_student_links_id_organization_id"
        ),
        UniqueConstraint(
            "user_id",
            "student_id",
            name="uq_student_links_user_student",
        ),
        ForeignKeyConstraint(
            ["student_id", "organization_id"],
            ["students.id", "students.organization_id"],
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id"), nullable=False, index=True
    )
    student_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)


class StudentNote(Base, BaseMixin):
    """A teacher's note on a student (Phase 18). Shown in the student
    file and while recording grades/attendance. The composite FK keeps
    a note from ever pointing at another org's student."""

    __tablename__ = "student_notes"
    __table_args__ = (
        UniqueConstraint(
            "id", "organization_id", name="uq_student_notes_id_organization_id"
        ),
        ForeignKeyConstraint(
            ["student_id", "organization_id"],
            ["students.id", "students.organization_id"],
        ),
        Index(
            "ix_student_notes_org_student_created",
            "organization_id", "student_id", "created_at",
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    student_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    teacher_user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )
    note: Mapped[str] = mapped_column(Text, nullable=False)


class StudentInvite(Base, BaseMixin):
    """One unique invite link per student (Phase 18). The teacher
    sends it via WhatsApp; the student opens it, registers their
    data, and is auto-enrolled in the group the invite was created
    from. ``student_id`` NULL means a group-level invite for a
    student who has no record yet — redemption creates the record.
    The raw token is a random URL-safe string, never guessable;
    only its SHA-256 hash (``token_hash``) is stored."""

    __tablename__ = "student_invites"
    __table_args__ = (
        UniqueConstraint(
            "id",
            "organization_id",
            name="uq_student_invites_id_organization_id",
        ),
        UniqueConstraint("token_hash", name="uq_student_invites_token_hash"),
        ForeignKeyConstraint(
            ["student_id", "organization_id"],
            ["students.id", "students.organization_id"],
        ),
        ForeignKeyConstraint(
            ["group_id", "organization_id"],
            ["groups.id", "groups.organization_id"],
        ),
        Index(
            "ix_student_invites_org_created",
            "organization_id", "created_at",
        ),
        Index(
            "ix_student_invites_org_group_created",
            "organization_id", "group_id", "created_at",
        ),
        Index(
            "ix_student_invites_org_student_created",
            "organization_id", "student_id", "created_at",
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    student_id: Mapped[uuid.UUID | None] = mapped_column(nullable=True)
    group_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    # Phase A (security M1): only the SHA-256 hash is stored, like
    # refresh/reset tokens. The raw token is shown once at creation;
    # a DB/backup leak no longer yields redeemable invite links.
    token_hash: Mapped[str] = mapped_column(
        Text, nullable=False, unique=True
    )
    created_by: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )
    expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    used_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    revoked_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class Group(Base, BaseMixin):
    __tablename__ = "groups"
    __table_args__ = (
        UniqueConstraint(
            "id", "organization_id", name="uq_groups_id_organization_id"
        ),
        # Composite FK (D-006/D-008): a group can never point at
        # another org's branch. Phase 17 Step 2.
        ForeignKeyConstraint(
            ["branch_id", "organization_id"],
            ["branches.id", "branches.organization_id"],
            name="fk_groups_branch",
        ),
        Index("ix_groups_branch_id", "branch_id"),
        # Teacher scope lookup (_teacher_group_ids filters org +
        # teacher_user_id on every teacher request).
        Index("ix_groups_org_teacher", "organization_id", "teacher_user_id"),
        Index("ix_groups_org_created", "organization_id", "created_at"),
        Index("ix_groups_org_name", "organization_id", "name"),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    # The branch this group meets at. NOT NULL in the database
    # (migration f05435a18077 backfills onto the default branch).
    branch_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    teacher_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )
    name: Mapped[str] = mapped_column(Text, nullable=False)
    grade_level: Mapped[str] = mapped_column(Text, nullable=False)
    schedule_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Phase 20A: the group's own per-student price (integer
    # piasters). NULL = use the org's per-grade price for this
    # group's grade (Phase 17 Step 1b); the API resolves it as
    # effective_price_piasters.
    price_piasters: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Phase 20A: max students in the group. NULL = unlimited.
    # Enrollments past capacity are BLOCKED (409).
    capacity: Mapped[int | None] = mapped_column(Integer, nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class GroupEnrollment(Base, BaseMixin):
    __tablename__ = "group_enrollments"
    __table_args__ = (
        UniqueConstraint(
            "id",
            "organization_id",
            name="uq_group_enrollments_id_organization_id",
        ),
        # Phase 19: one ACTIVE enrollment per (group, student) — the
        # partial index (not a plain unique constraint) lets a student
        # be re-enrolled in a group they left via transfer.
        Index(
            "uq_group_enrollments_group_student_active",
            "group_id",
            "student_id",
            unique=True,
            postgresql_where=text("ended_at IS NULL"),
        ),
        Index(
            "ix_group_enrollments_org_group_active_enrolled",
            "organization_id", "group_id", "ended_at", "enrolled_at",
        ),
        ForeignKeyConstraint(
            ["group_id", "organization_id"],
            ["groups.id", "groups.organization_id"],
        ),
        ForeignKeyConstraint(
            ["student_id", "organization_id"],
            ["students.id", "students.organization_id"],
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    group_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    student_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    enrolled_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    # Phase 19: a transfer ENDS the enrollment (sets ended_at) instead
    # of deleting it — the student's history stays under the old group
    # and they count in the new group only from the transfer date. An
    # enrollment is active while ended_at IS NULL; the partial unique
    # index enforces one ACTIVE enrollment per (group, student).
    ended_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class GroupSchedule(Base, BaseMixin):
    """The real weekly schedule of a group (Phase 18) — one row per
    weekday + start time. Powers "today's sessions in order".
    ``weekday`` follows JS Date.getDay(): 0=Sunday .. 6=Saturday."""

    __tablename__ = "group_schedules"
    __table_args__ = (
        UniqueConstraint(
            "id",
            "organization_id",
            name="uq_group_schedules_id_organization_id",
        ),
        UniqueConstraint(
            "group_id",
            "weekday",
            "start_time",
            name="uq_group_schedules_group_weekday_start",
        ),
        CheckConstraint(
            "weekday BETWEEN 0 AND 6",
            name="ck_group_schedules_weekday_range",
        ),
        ForeignKeyConstraint(
            ["group_id", "organization_id"],
            ["groups.id", "groups.organization_id"],
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    group_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    weekday: Mapped[int] = mapped_column(Integer, nullable=False)
    start_time: Mapped[time] = mapped_column(Time, nullable=False)
    end_time: Mapped[time | None] = mapped_column(Time, nullable=True)


class AttendanceRecord(Base, BaseMixin):
    __tablename__ = "attendance_records"
    __table_args__ = (
        UniqueConstraint(
            "id",
            "organization_id",
            name="uq_attendance_records_id_organization_id",
        ),
        UniqueConstraint(
            "group_id",
            "student_id",
            "session_date",
            name="uq_attendance_group_student_date",
        ),
        Index(
            "ix_attendance_group_date",
            "group_id",
            "session_date",
        ),
        # Mono identity: roster (org+group+date) and activity feed
        # (org, newest first) without scanning the org's history.
        Index(
            "ix_attendance_org_group_date",
            "organization_id",
            "group_id",
            "session_date",
        ),
        Index(
            "ix_attendance_org_updated",
            "organization_id",
            text("updated_at DESC"),
        ),
        ForeignKeyConstraint(
            ["group_id", "organization_id"],
            ["groups.id", "groups.organization_id"],
        ),
        ForeignKeyConstraint(
            ["student_id", "organization_id"],
            ["students.id", "students.organization_id"],
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    group_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    student_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    session_date: Mapped[date] = mapped_column(Date, nullable=False)
    # present / absent / late
    status: Mapped[str] = mapped_column(Text, nullable=False)
    recorded_by: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )


class Exam(Base, BaseMixin):
    __tablename__ = "exams"
    __table_args__ = (
        UniqueConstraint(
            "id", "organization_id", name="uq_exams_id_organization_id"
        ),
        CheckConstraint("total_marks > 0", name="ck_exams_total_marks_positive"),
        # Phase 21C: kind is 'exam' (regular) or 'revision' (quiz).
        CheckConstraint(
            "kind IN ('exam', 'revision')",
            name="ck_exams_kind_valid",
        ),
        # Phase 3.5 Batch B: lifecycle. Existing rows default to
        # 'published' (they were visible immediately before).
        CheckConstraint(
            "status IN ('draft', 'published', 'scheduled')",
            name="ck_exams_status_valid",
        ),
        ForeignKeyConstraint(
            ["group_id", "organization_id"],
            ["groups.id", "groups.organization_id"],
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    # NULL = organization-wide exam
    group_id: Mapped[uuid.UUID | None] = mapped_column(nullable=True)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    total_marks: Mapped[Decimal] = mapped_column(Numeric(8, 2), nullable=False)
    exam_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    # Phase 19: two modes alongside manual grade entry.
    # 'manual' = teacher enters grades (Phase 8 behavior, unchanged);
    # 'forms' = Google Forms link exam (forms_url required; grades are
    # recorded through the existing bulk grade entry — the Forms
    # import/manual-recording path); 'mcq' = built-in MCQ builder,
    # auto-graded from exam_questions/exam_answers.
    mode: Mapped[str] = mapped_column(Text, nullable=False, default="manual")
    forms_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Phase 21C (student ideas — revision quizzes): 'exam' is a
    # regular exam; 'revision' is a revision quiz. Same table, same
    # MCQ builder / Forms link / take + auto-grade flow — the kind
    # only decides where the student sees it (revision section vs
    # exams section). Default 'exam' keeps every existing exam one.
    kind: Mapped[str] = mapped_column(
        Text, nullable=False, default="exam", server_default="exam"
    )
    # Phase 23A (exam mode): optional per-exam time limit in minutes.
    # NULL = untimed (old behavior). When set, the first student take
    # starts an ExamAttempt with a server deadline; late submits 422.
    time_limit_minutes: Mapped[int | None] = mapped_column(
        Integer, nullable=True
    )
    # Phase 3.5 Batch B: draft (staff only, no notifications) /
    # published (available now) / scheduled (available from
    # exam_date, checked at read time — no job needed).
    status: Mapped[str] = mapped_column(
        Text, nullable=False, default="published",
        server_default="published",
    )


class ExamResult(Base, BaseMixin):
    __tablename__ = "exam_results"
    __table_args__ = (
        UniqueConstraint(
            "id",
            "organization_id",
            name="uq_exam_results_id_organization_id",
        ),
        UniqueConstraint(
            "exam_id", "student_id", name="uq_exam_results_exam_student"
        ),
        CheckConstraint("marks >= 0", name="ck_exam_results_marks_non_negative"),
        # Mono identity: activity feed reads newest grading first.
        Index(
            "ix_exam_results_org_updated",
            "organization_id",
            text("updated_at DESC"),
        ),
        ForeignKeyConstraint(
            ["exam_id", "organization_id"],
            ["exams.id", "exams.organization_id"],
        ),
        ForeignKeyConstraint(
            ["student_id", "organization_id"],
            ["students.id", "students.organization_id"],
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    exam_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    student_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    # App enforces marks <= exam.total_marks (Phase 8).
    marks: Mapped[Decimal] = mapped_column(Numeric(8, 2), nullable=False)


class ExamQuestion(Base, BaseMixin):
    """One MCQ question of a built-in ('mcq') exam (Phase 19).
    ``options`` is a JSONB list of 2-6 answer strings;
    ``correct_option`` is the 0-based index of the right one.
    The correct answer is NEVER sent to students — the take endpoint
    strips it; only the teacher/review endpoints include it."""

    __tablename__ = "exam_questions"
    __table_args__ = (
        UniqueConstraint(
            "id",
            "organization_id",
            name="uq_exam_questions_id_organization_id",
        ),
        UniqueConstraint(
            "exam_id",
            "position",
            name="uq_exam_questions_exam_position",
        ),
        CheckConstraint(
            "position >= 0",
            name="ck_exam_questions_position_non_negative",
        ),
        CheckConstraint(
            "correct_option >= 0",
            name="ck_exam_questions_correct_option_non_negative",
        ),
        ForeignKeyConstraint(
            ["exam_id", "organization_id"],
            ["exams.id", "exams.organization_id"],
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    exam_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    question_text: Mapped[str] = mapped_column(Text, nullable=False)
    options: Mapped[list] = mapped_column(JSONB, nullable=False)
    correct_option: Mapped[int] = mapped_column(Integer, nullable=False)


class ExamAnswer(Base, BaseMixin):
    """One student's answer to one MCQ question (Phase 19).
    ``is_correct`` is denormalized at submit time. The auto-graded
    marks live on the ``exam_results`` row, computed as
    correct/total * exam.total_marks."""

    __tablename__ = "exam_answers"
    __table_args__ = (
        UniqueConstraint(
            "id",
            "organization_id",
            name="uq_exam_answers_id_organization_id",
        ),
        UniqueConstraint(
            "exam_id",
            "student_id",
            "question_id",
            name="uq_exam_answers_exam_student_question",
        ),
        CheckConstraint(
            "selected_option >= 0",
            name="ck_exam_answers_selected_option_non_negative",
        ),
        ForeignKeyConstraint(
            ["exam_id", "organization_id"],
            ["exams.id", "exams.organization_id"],
        ),
        ForeignKeyConstraint(
            ["student_id", "organization_id"],
            ["students.id", "students.organization_id"],
        ),
        ForeignKeyConstraint(
            ["question_id", "organization_id"],
            ["exam_questions.id", "exam_questions.organization_id"],
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    exam_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    student_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    question_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    selected_option: Mapped[int] = mapped_column(Integer, nullable=False)
    is_correct: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )


class RevisionQuizDraft(Base, BaseMixin):
    """An AI-revision-quiz draft (Phase 21C). The teacher pastes
    lesson text; the draft holds it until questions exist. The
    generation step itself needs an LLM provider key, which the
    platform does NOT have — so generation returns an honest 501
    and the draft stays in 'awaiting_generation' until the teacher
    writes/edits the questions by hand in the MCQ editor and
    publishes. NOTHING is ever auto-published: publish only happens
    through the teacher's explicit publish call, which creates a
    real 'revision'/'mcq' exam from the draft questions.

    status: 'draft' (lesson text only) / 'awaiting_generation'
    (generation was requested but no provider is configured) /
    'ready' (questions edited, waiting for publish) / 'published'.
    """

    __tablename__ = "revision_quiz_drafts"
    __table_args__ = (
        UniqueConstraint(
            "id",
            "organization_id",
            name="uq_revision_quiz_drafts_id_organization_id",
        ),
        ForeignKeyConstraint(
            ["group_id", "organization_id"],
            ["groups.id", "groups.organization_id"],
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    group_id: Mapped[uuid.UUID | None] = mapped_column(nullable=True)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    lesson_text: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(
        Text, nullable=False, default="draft", server_default="draft"
    )
    total_marks: Mapped[Decimal] = mapped_column(
        Numeric(8, 2), nullable=False, server_default="10"
    )
    published_exam_id: Mapped[uuid.UUID | None] = mapped_column(
        nullable=True
    )
    created_by: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )


class RevisionQuizDraftQuestion(Base, BaseMixin):
    """One draft MCQ question of a revision-quiz draft (Phase 21C).
    Same shape as ExamQuestion (2-6 options, correct_option index);
    the teacher reviews/edits these before publishing. Correct
    answers are NEVER sent to students — drafts are teacher-only."""

    __tablename__ = "revision_quiz_draft_questions"
    __table_args__ = (
        UniqueConstraint(
            "id",
            "organization_id",
            name="uq_revision_quiz_draft_questions_id_org",
        ),
        UniqueConstraint(
            "draft_id",
            "position",
            name="uq_draft_questions_draft_position",
        ),
        CheckConstraint(
            "position >= 0",
            name="ck_draft_questions_position_non_negative",
        ),
        CheckConstraint(
            "correct_option >= 0",
            name="ck_draft_questions_correct_option_non_negative",
        ),
        ForeignKeyConstraint(
            ["draft_id", "organization_id"],
            ["revision_quiz_drafts.id", "revision_quiz_drafts.organization_id"],
        ),
        Index(
            "ix_revision_quiz_draft_questions_org_draft",
            "organization_id",
            "draft_id",
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    draft_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    question_text: Mapped[str] = mapped_column(Text, nullable=False)
    options: Mapped[list] = mapped_column(JSONB, nullable=False)
    correct_option: Mapped[int] = mapped_column(Integer, nullable=False)


class SpeakingTask(Base, BaseMixin):
    """A speaking task (Phase 21C). The teacher defines it (title,
    instructions, optional time limit in minutes) and can change it
    each time by creating a new task — creating one deactivates the
    previous active task in the same group, so students always see
    exactly one current task per group. Voice recording is PARKED
    by the owner (Dec 10): submissions are TEXT responses only."""

    __tablename__ = "speaking_tasks"
    __table_args__ = (
        UniqueConstraint(
            "id",
            "organization_id",
            name="uq_speaking_tasks_id_organization_id",
        ),
        CheckConstraint(
            "time_limit_minutes IS NULL OR time_limit_minutes > 0",
            name="ck_speaking_tasks_time_limit_positive",
        ),
        ForeignKeyConstraint(
            ["group_id", "organization_id"],
            ["groups.id", "groups.organization_id"],
        ),
        Index("ix_speaking_tasks_org_group", "organization_id", "group_id"),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    group_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    instructions: Mapped[str | None] = mapped_column(Text, nullable=True)
    time_limit_minutes: Mapped[int | None] = mapped_column(
        Integer, nullable=True
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )
    created_by: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )


class SpeakingSubmission(Base, BaseMixin):
    """One student's TEXT response to a speaking task (Phase 21C).
    One row per (task, student). The student may re-submit while
    the submission is unreviewed; once the teacher reviews it
    (status 'reviewed', with optional feedback) it is final.
    status: 'submitted' / 'reviewed'."""

    __tablename__ = "speaking_submissions"
    __table_args__ = (
        UniqueConstraint(
            "id",
            "organization_id",
            name="uq_speaking_submissions_id_organization_id",
        ),
        UniqueConstraint(
            "speaking_task_id",
            "student_id",
            name="uq_speaking_submissions_task_student",
        ),
        Index(
            "ix_speaking_submissions_org_task",
            "organization_id",
            "speaking_task_id",
        ),
        ForeignKeyConstraint(
            ["speaking_task_id", "organization_id"],
            ["speaking_tasks.id", "speaking_tasks.organization_id"],
        ),
        ForeignKeyConstraint(
            ["student_id", "organization_id"],
            ["students.id", "students.organization_id"],
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    speaking_task_id: Mapped[uuid.UUID] = mapped_column(
        nullable=False, index=True
    )
    student_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(
        Text, nullable=False, default="submitted", server_default="submitted"
    )
    feedback: Mapped[str | None] = mapped_column(Text, nullable=True)
    reviewed_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class Homework(Base, BaseMixin):
    __tablename__ = "homework"
    __table_args__ = (
        UniqueConstraint(
            "id", "organization_id", name="uq_homework_id_organization_id"
        ),
        ForeignKeyConstraint(
            ["group_id", "organization_id"],
            ["groups.id", "groups.organization_id"],
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    group_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    # Total marks the homework is graded out of (NUMERIC(8,2), same as
    # exams — Phase 17 Step 7, D-06). A submission's grade is validated
    # 0 <= grade <= total_marks, following _validate_marks.
    total_marks: Mapped[Decimal] = mapped_column(
        Numeric(8, 2), nullable=False, server_default="10"
    )
    # Phase 23B (§23.8): the teacher's model answer. Students/parents
    # only ever receive it after the deadline — enforced server-side
    # in core._homework_out, never by UI hiding alone.
    # model_answer_visible_at NULL = reveal when due_date has passed
    # (Africa/Cairo); no due_date + no visible_at = never revealed
    # to students (staff still see it).
    model_answer: Mapped[str | None] = mapped_column(Text, nullable=True)
    model_answer_visible_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_by: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )


class HomeworkSubmission(Base, BaseMixin):
    __tablename__ = "homework_submissions"
    __table_args__ = (
        UniqueConstraint(
            "id",
            "organization_id",
            name="uq_homework_submissions_id_organization_id",
        ),
        UniqueConstraint(
            "homework_id",
            "student_id",
            name="uq_homework_submissions_homework_student",
        ),
        ForeignKeyConstraint(
            ["homework_id", "organization_id"],
            ["homework.id", "homework.organization_id"],
        ),
        ForeignKeyConstraint(
            ["student_id", "organization_id"],
            ["students.id", "students.organization_id"],
        ),
        # Gap wave: exactly two mark states (see mark column).
        CheckConstraint(
            "mark IS NULL OR mark IN ('pass', 'fail')",
            name="ck_homework_submissions_mark",
        ),
        # Mono identity: activity feed (org + status, newest first).
        Index(
            "ix_homework_submissions_org_status_updated",
            "organization_id",
            "status",
            text("updated_at DESC"),
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    homework_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    student_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    # pending / submitted / graded
    status: Mapped[str] = mapped_column(Text, nullable=False, server_default="pending")
    # Phase 17 Step 7 (D-06): the student's answer text, set on submit.
    content: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Grade out of the homework's total_marks (NUMERIC(8,2), CHECK
    # grade >= 0; the upper bound is enforced by the app, as with exams).
    grade: Mapped[Decimal | None] = mapped_column(
        Numeric(8, 2), nullable=True
    )
    # Phase 20C: file submission (photo of handwritten homework or
    # PDF). NULL for text-only submissions. The file lives under
    # backend/storage/homework_submissions/ and is served only
    # through the auth-checked download endpoint — the storage key
    # is never exposed to clients.
    file_storage_key: Mapped[str | None] = mapped_column(Text, nullable=True)
    file_mime_type: Mapped[str | None] = mapped_column(Text, nullable=True)
    file_original_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    file_size_bytes: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    # Teacher's written feedback on the submission.
    feedback: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Gap wave (owner spec Dec 12): the teacher's mark is exactly
    # two states — 'pass' (ناجح ويعدي) or 'fail' (فاشل: solved
    # poorly, anything wrong, or not solved). NULL = not marked
    # yet; a student with no submission at all is derived as
    # 'missing' (لم يسلّم) by core.homework_roster, never stored.
    # The numeric grade above stays for compatibility/history.
    mark: Mapped[str | None] = mapped_column(Text, nullable=True)
    marked_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )
    marked_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    graded_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )
    graded_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class HomeworkSubmissionFile(Base, BaseMixin):
    """One file of a homework submission (gap wave, owner spec
    Dec 12): a student submits MULTIPLE photos from the phone
    (camera or gallery) and/or a PDF. Each file's bytes live in
    Postgres (stored_files, kind='homework') under storage_key —
    durable across redeploys, served only through the auth-checked
    download endpoint; the key is never exposed. The legacy single
    file_* columns on HomeworkSubmission were backfilled into this
    table by migration gaphw0000001 and are no longer written."""

    __tablename__ = "homework_submission_files"
    __table_args__ = (
        UniqueConstraint(
            "id",
            "organization_id",
            name="uq_homework_submission_files_id_org",
        ),
        ForeignKeyConstraint(
            ["submission_id", "organization_id"],
            ["homework_submissions.id", "homework_submissions.organization_id"],
        ),
        CheckConstraint(
            "size_bytes > 0 AND size_bytes <= 10485760",
            name="ck_homework_submission_files_size_cap",
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    submission_id: Mapped[uuid.UUID] = mapped_column(
        nullable=False, index=True
    )
    storage_key: Mapped[str] = mapped_column(Text, nullable=False)
    mime_type: Mapped[str] = mapped_column(Text, nullable=False)
    original_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    size_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False)


class LearningMaterial(Base, BaseMixin):
    """A video/lesson file for a group (Phase 12, PRD Phase 2 scope:
    "Homework files / learning materials"). The file itself lives on
    local storage under backend/storage/<organization_id>/ and is
    addressed by `storage_key` — never exposed directly. Delivery is
    only through a signed, expiring watch URL (see app/signed_urls.py),
    so a shared link dies on its own and the file cannot be hot-linked.
    `group_id` NULL means organization-wide (every student in the org)."""

    __tablename__ = "learning_materials"
    __table_args__ = (
        UniqueConstraint(
            "id",
            "organization_id",
            name="uq_learning_materials_id_organization_id",
        ),
        ForeignKeyConstraint(
            ["group_id", "organization_id"],
            ["groups.id", "groups.organization_id"],
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    group_id: Mapped[uuid.UUID | None] = mapped_column(nullable=True, index=True)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    # Phase 20C: three sources. 'upload' = file on disk (storage_key
    # set, served via the signed watch URL); 'drive' / 'youtube' =
    # teacher-pasted link in source_url, no file on disk (storage_key,
    # mime_type and file_size_bytes are NULL — see the 20C migration).
    source_type: Mapped[str] = mapped_column(
        Text, nullable=False, default="upload"
    )
    source_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    storage_key: Mapped[str | None] = mapped_column(Text, nullable=True)
    mime_type: Mapped[str | None] = mapped_column(Text, nullable=True)
    file_size_bytes: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    duration_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_by: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )


class LessonWatchSegment(Base, BaseMixin):
    """One actually-played interval of one lesson for one student
    (Phase 20C). The player reports [start, end) intervals it really
    played; skips never produce a segment, so the union of segments
    is the honest watched time. ``playback_rate`` is the rate the
    interval was played at; ``high_speed`` is set when it exceeds
    1.5x. Watch % is computed server-side from the union of segments
    (see app/core.py _watch_union_seconds) — never trusted from the
    client. Composite FKs keep a segment from ever pointing at
    another org's material or student."""

    __tablename__ = "lesson_watch_segments"
    __table_args__ = (
        UniqueConstraint(
            "id",
            "organization_id",
            name="uq_lesson_watch_segments_id_organization_id",
        ),
        CheckConstraint(
            "segment_start_seconds >= 0",
            name="ck_watch_segments_start_non_negative",
        ),
        CheckConstraint(
            "segment_end_seconds > segment_start_seconds",
            name="ck_watch_segments_end_after_start",
        ),
        CheckConstraint(
            "playback_rate > 0",
            name="ck_watch_segments_rate_positive",
        ),
        ForeignKeyConstraint(
            ["material_id", "organization_id"],
            ["learning_materials.id", "learning_materials.organization_id"],
        ),
        ForeignKeyConstraint(
            ["student_id", "organization_id"],
            ["students.id", "students.organization_id"],
        ),
        Index(
            "ix_lesson_watch_segments_org_material_student",
            "organization_id",
            "material_id",
            "student_id",
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    material_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    student_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    segment_start_seconds: Mapped[float] = mapped_column(nullable=False)
    segment_end_seconds: Mapped[float] = mapped_column(nullable=False)
    playback_rate: Mapped[float] = mapped_column(nullable=False, default=1.0)
    high_speed: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )


class Fee(Base, BaseMixin):
    __tablename__ = "fees"
    __table_args__ = (
        UniqueConstraint(
            "id", "organization_id", name="uq_fees_id_organization_id"
        ),
        CheckConstraint("amount > 0", name="ck_fees_amount_positive"),
        Index(
            "ix_fees_org_due_created",
            "organization_id",
            "due_date",
            text("created_at DESC"),
        ),
        # Mono identity: students fee_status/late filter aggregates
        # fees per student within the org.
        Index(
            "ix_fees_org_student_due",
            "organization_id",
            "student_id",
            "due_date",
        ),
        ForeignKeyConstraint(
            ["student_id", "organization_id"],
            ["students.id", "students.organization_id"],
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    student_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    # INTEGER piasters (minor units). 15000 = 150.00 EGP.
    amount: Mapped[int] = mapped_column(Integer, nullable=False)
    currency: Mapped[str] = mapped_column(
        Text, nullable=False, server_default="EGP"
    )
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    # unpaid / partial / paid — derived from the sum of payments (Phase 9).
    status: Mapped[str] = mapped_column(Text, nullable=False, server_default="unpaid")
    description: Mapped[str | None] = mapped_column(Text, nullable=True)


class Payment(Base, BaseMixin):
    """APPEND-ONLY. The app never UPDATEs or DELETEs a payment row; a
    correction is a new row with a negative amount and `reversal_of` set."""

    __tablename__ = "payments"
    __table_args__ = (
        UniqueConstraint(
            "id", "organization_id", name="uq_payments_id_organization_id"
        ),
        CheckConstraint("amount <> 0", name="ck_payments_amount_nonzero"),
        ForeignKeyConstraint(
            ["fee_id", "organization_id"],
            ["fees.id", "fees.organization_id"],
        ),
        ForeignKeyConstraint(
            ["student_id", "organization_id"],
            ["students.id", "students.organization_id"],
        ),
        Index("ix_payments_fee_id", "fee_id"),
        Index(
            "ix_payments_org_received",
            "organization_id",
            text("received_at DESC"),
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    fee_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    student_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    # INTEGER piasters; positive = received, negative = reversal/refund.
    amount: Mapped[int] = mapped_column(Integer, nullable=False)
    currency: Mapped[str] = mapped_column(
        Text, nullable=False, server_default="EGP"
    )
    # cash / transfer / other (MVP: manual)
    method: Mapped[str] = mapped_column(Text, nullable=False)
    received_by: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )
    # Prevents double-charging on retry (Phase 9).
    idempotency_key: Mapped[str | None] = mapped_column(
        Text, nullable=True, unique=True
    )
    received_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    reversal_of: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("payments.id"), nullable=True
    )


class PaymentClaim(Base, BaseMixin):
    """A student's/parent's Vodafone Cash payment claim (Dec 12).

    The student transfers to the owner's Vodafone Cash number in
    the Vodafone app, then submits the transaction reference here.
    A claim is NOT money: status starts 'pending_confirmation' and
    the fee stays unpaid until the OWNER confirms (which creates
    the append-only Payment row, method='vodafone_cash', linked by
    payment_id) or rejects with a reason. Manual confirmation only
    — there is no gateway. The same transaction reference can
    never back two live claims in one org (partial unique index:
    pending + confirmed; a rejected claim frees its reference so a
    corrected resubmission works). Tenant table: RLS policy +
    FORCE, listed in tests/test_rls.py TENANT_TABLES.
    """

    __tablename__ = "payment_claims"
    __table_args__ = (
        UniqueConstraint(
            "id", "organization_id", name="uq_payment_claims_id_org"
        ),
        CheckConstraint(
            "amount_piasters > 0", name="ck_payment_claims_amount_positive"
        ),
        CheckConstraint(
            "status IN ('pending_confirmation', 'confirmed', 'rejected')",
            name="ck_payment_claims_status_valid",
        ),
        CheckConstraint(
            "method IN ('vodafone_cash', 'instapay')",
            name="ck_payment_claims_method_valid",
        ),
        ForeignKeyConstraint(
            ["fee_id", "organization_id"],
            ["fees.id", "fees.organization_id"],
        ),
        ForeignKeyConstraint(
            ["student_id", "organization_id"],
            ["students.id", "students.organization_id"],
        ),
        Index(
            "uq_payment_claims_org_reference_live",
            "organization_id",
            "transaction_reference",
            unique=True,
            postgresql_where=text("status <> 'rejected'"),
        ),
        Index(
            "ix_payment_claims_org_status",
            "organization_id",
            "status",
        ),
        Index(
            "ix_payment_claims_org_status_created",
            "organization_id", "status", "created_at",
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    fee_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    student_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    submitted_by_user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )
    # Which manual rail the money moved on (Dec 13: Vodafone Cash
    # or InstaPay only — no card/Paymob). Legacy rows are
    # 'vodafone_cash' (server default + migration backfill).
    method: Mapped[str] = mapped_column(
        Text, nullable=False, default="vodafone_cash",
        server_default="vodafone_cash",
    )
    # INTEGER piasters the student says they transferred.
    amount_piasters: Mapped[int] = mapped_column(Integer, nullable=False)
    # Normalized (digits/letters, upper-case) transfer reference.
    transaction_reference: Mapped[str] = mapped_column(
        Text, nullable=False
    )
    # Optional screenshot: stored_files key (kind payment_screenshot).
    screenshot_storage_key: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    screenshot_mime_type: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    status: Mapped[str] = mapped_column(
        Text, nullable=False, server_default="pending_confirmation"
    )
    reviewed_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    rejection_reason: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    # The Payment row created on confirmation (NULL until then).
    payment_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("payments.id"), nullable=True
    )


class AuditLog(Base, CreatedOnlyMixin):
    """APPEND-ONLY. The application has no code path that updates or
    deletes audit rows."""

    __tablename__ = "audit_logs"
    __table_args__ = (
        Index(
            "ix_audit_logs_organization_created",
            "organization_id",
            "created_at",
        ),
        Index(
            "ix_audit_logs_action_created", "action", "created_at"
        ),
    )

    # NULL = platform-level action
    organization_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("organizations.id"), nullable=True, index=True
    )
    # NULL = system
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )
    action: Mapped[str] = mapped_column(Text, nullable=False)
    target_type: Mapped[str | None] = mapped_column(Text, nullable=True)
    target_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), nullable=True
    )
    # Never contains passwords or tokens.
    details: Mapped[dict] = mapped_column(
        JSONB, nullable=False, default=dict, server_default="{}"
    )


class SupportTicket(Base, BaseMixin):
    """One support request in the SUPER_ADMIN inbox (Phase 22A —
    Super Admin command center, POST_PUSH_PLAN §20).

    A TENANT row (organization_id): Phase 15 RLS tenant-isolation
    policy + FORCE, listed in tests/test_rls.py TENANT_TABLES.
    SUPER_ADMIN-only — no org-member endpoint exists, so an org can
    never read another org's tickets even if RLS were bypassed.
    Status: open / in_progress / resolved. `note` is the admin's
    working note, not the requester's message (requests arrive
    outside the app — WhatsApp/phone — and the admin logs them here).
    """

    __tablename__ = "support_tickets"
    __table_args__ = (
        UniqueConstraint(
            "id", "organization_id", name="uq_support_tickets_id_org"
        ),
        CheckConstraint(
            "status IN ('open', 'in_progress', 'resolved')",
            name="ck_support_tickets_status_allowed",
        ),
        Index(
            "ix_support_tickets_org_status", "organization_id", "status"
        ),
        Index(
            "ix_support_tickets_org_creator_created",
            "organization_id", "created_by", "created_at",
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    subject: Mapped[str] = mapped_column(Text, nullable=False)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(
        Text, nullable=False, server_default="open"
    )
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )
    # Phase 23A (in-app support): the requester's own message and the
    # super admin's reply, shown back to the requester. `note` stays
    # the admin's working note (Phase 22A semantics unchanged).
    message: Mapped[str | None] = mapped_column(Text, nullable=True)
    reply: Mapped[str | None] = mapped_column(Text, nullable=True)
    replied_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class PlatformAnnouncement(Base, BaseMixin):
    """A broadcast message from the SUPER_ADMIN to ALL organizations
    (Phase 22A). Platform-wide: NO organization_id, NO tenant rows —
    so (like subscription_plans) it is exempt from Phase 15 RLS and
    from tests/test_rls.py TENANT_TABLES; the only gate is backend
    RBAC (require_super_admin on every endpoint that touches it).
    `is_active = false` retracts it; rows are never deleted, so the
    history of what was announced stays auditable."""

    __tablename__ = "platform_announcements"
    __table_args__ = (
        CheckConstraint(
            "audience IN ('all')",
            name="ck_announcements_audience_allowed",
        ),
        Index(
            "ix_platform_announcements_active_created",
            "is_active", "created_at",
        ),
    )

    title: Mapped[str] = mapped_column(Text, nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    # 'all' today — the only audience the command center supports.
    # Kept as a column (not hardcoded) so a per-org audience can be
    # added later without a schema change.
    audience: Mapped[str] = mapped_column(
        Text, nullable=False, server_default="all"
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="true"
    )
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )


class Notification(Base, BaseMixin):
    """In-app notification for one recipient user in one organization
    (Phase 13). Rows are created server-side only by domain events
    (grade posted, exam created, absence, fee created, payment
    received/reversed) — there is no public POST endpoint, so a client
    can never spoof a notification for someone else. A recipient reads
    only their own rows; marking another user's notification read is a
    404, never a leak. Types: grade_posted, exam_created, absence,
    fee_due, payment_received, payment_reversed."""

    __tablename__ = "notifications"
    __table_args__ = (
        UniqueConstraint(
            "id", "organization_id", name="uq_notifications_id_organization_id"
        ),
        Index(
            "ix_notifications_org_user_created",
            "organization_id",
            "user_id",
            "created_at",
        ),
        Index("ix_notifications_user_unread", "user_id", "is_read"),
        # Composite FK so a notification can never point at another
        # org's student (Layer 2, D-006).
        ForeignKeyConstraint(
            ["student_id", "organization_id"],
            ["students.id", "students.organization_id"],
            name="fk_notifications_student",
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    # The recipient user (a student account via student_links, or a
    # parent account via guardian_links).
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id"), nullable=False, index=True
    )
    type: Mapped[str] = mapped_column(Text, nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False, default="")
    entity_type: Mapped[str | None] = mapped_column(Text, nullable=True)
    entity_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), nullable=True
    )
    # The student this notification is about (Phase E). The delivery
    # job needs it for the student's name and the parent's phone.
    # NULL for notifications not tied to a student.
    student_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), nullable=True, index=True
    )
    is_read: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )
    read_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class NotificationPreference(Base, BaseMixin):
    """One user's opt-in for one channel in one organization
    (Phase E). Opt-in (موافقة مسبقة): a parent must explicitly agree
    to receive WhatsApp messages before anything is sent to them.
    No row = opted OUT (the delivery job treats a missing preference
    as False). One row per (user, org, channel)."""

    __tablename__ = "notification_preferences"
    __table_args__ = (
        UniqueConstraint(
            "id",
            "organization_id",
            name="uq_notification_preferences_id_org",
        ),
        UniqueConstraint(
            "user_id",
            "organization_id",
            "channel",
            name="uq_notification_preferences_user_org_channel",
        ),
        Index(
            "ix_notification_preferences_org_user",
            "organization_id",
            "user_id",
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id"), nullable=False, index=True
    )
    channel: Mapped[str] = mapped_column(
        Text, nullable=False, default="whatsapp"
    )
    opted_in: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )


class NotificationDelivery(Base, BaseMixin):
    """The provider outcome of one notification on one channel
    (Phase E). One row per (notification, channel): sent (with the
    provider's message id), failed (with the error), or skipped
    (with the reason — no opt-in, no phone, no template). The
    background job's retries are tracked on the background_jobs row;
    this row records what the provider actually did.

    Phase 17 Step 3 (delivery integrity): every send ATTEMPT is
    counted here (``attempts`` + ``last_attempt_at``), capped by
    ``MAX_DELIVERY_ATTEMPTS`` in app/jobs.py — a failed delivery is
    retried only while attempts remain, and a delivery already
    ``sent`` is never sent again (idempotency: the same
    notification maps to exactly one send, keyed by
    ``idempotency_key``). Status ``queued`` = a delivery job is
    waiting in Redis; ``delivered`` = the provider later confirmed
    delivery (webhook — not built yet, reserved)."""

    __tablename__ = "notification_deliveries"
    __table_args__ = (
        UniqueConstraint(
            "id",
            "organization_id",
            name="uq_notification_deliveries_id_org",
        ),
        UniqueConstraint(
            "notification_id",
            "channel",
            name="uq_notification_deliveries_notification_channel",
        ),
        Index(
            "ix_notification_deliveries_org_status",
            "organization_id",
            "status",
        ),
        CheckConstraint(
            "status IN ('pending', 'queued', 'sent', 'delivered', "
            "'failed', 'skipped')",
            name="ck_notification_deliveries_status",
        ),
        # Composite FK: notifications has no single-column PK — its
        # unique key is (id, organization_id) (Phase 13 migration).
        ForeignKeyConstraint(
            ["notification_id", "organization_id"],
            ["notifications.id", "notifications.organization_id"],
            name="fk_notification_deliveries_notification",
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    notification_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), nullable=False, index=True
    )
    channel: Mapped[str] = mapped_column(
        Text, nullable=False, default="whatsapp"
    )
    status: Mapped[str] = mapped_column(
        Text, nullable=False, default="pending"
    )
    provider_message_id: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Phase 17 Step 3: how many real send attempts were made for
    # this notification (incremented BEFORE each attempt, so a
    # crash mid-send still counts). Capped — see MAX_DELIVERY_ATTEMPTS.
    attempts: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0
    )
    # Phase 17 Step 3: idempotency key (مفتاح منع التكرار) — a
    # unique key for this notification+channel (``whatsapp:<id>``)
    # so a retried job can recognise a send that already happened
    # instead of sending the same message twice.
    idempotency_key: Mapped[str | None] = mapped_column(
        Text, nullable=True, unique=True
    )
    # Phase 17 Step 3: when the last send attempt started.
    last_attempt_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class RefreshToken(Base, CreatedOnlyMixin):
    """Rotating refresh tokens, stored hashed (SHA-256). Reuse detection:
    presenting a token whose row already has `rotated_at` set revokes the
    whole token family for that user (Phase 4)."""

    __tablename__ = "refresh_tokens"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id"), nullable=False, index=True
    )
    token_hash: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    replaced_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("refresh_tokens.id"), nullable=True
    )
    rotated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class PasswordReset(Base, CreatedOnlyMixin):
    """Single-use, short-lived (<= 1 hour) hashed reset tokens."""

    __tablename__ = "password_resets"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id"), nullable=False, index=True
    )
    token_hash: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class BackgroundJob(Base, BaseMixin):
    """One row per background job (Phase D) — the queue's record of work.

    - status: queued → running → succeeded, or failed. ``failed`` is
      the dead-letter state: all retries are exhausted and the error
      is kept here (``error``) — a failed job is never silently
      dropped, and an operator can see exactly what went wrong.
    - payload: the job's inputs (org, user, filename, ...).
    - result: the job's outputs once it succeeds (import counts, or
      the generated report) — JSON, so it is readable via GET /jobs.
    - attempts: how many times the worker has run it (max 3).
    - lease_expires_at / last_heartbeat_at (Phase 17 Step 5): the
      worker's lease on a ``running`` job. The worker renews the
      lease every 30s (heartbeat) while it runs; if the worker
      process dies, the lease expires and the reaper
      (``app.jobs.reap_stuck_jobs``) may recover the job. NULL on
      rows created before the Step 5 migration.
    - organization_id is nullable for platform jobs; the RLS policy
      (see the Phase D migration) lets only the job's org — or the
      platform sentinel — see a row.
    """

    __tablename__ = "background_jobs"
    __table_args__ = (
        UniqueConstraint(
            "id", "organization_id", name="uq_background_jobs_id_org"
        ),
        CheckConstraint("attempts >= 0", name="ck_jobs_attempts_non_negative"),
        CheckConstraint(
            "status IN ('queued', 'running', 'succeeded', 'failed')",
            name="ck_jobs_status",
        ),
        Index(
            "ix_background_jobs_org_status", "organization_id", "status"
        ),
        Index(
            "ix_background_jobs_org_updated",
            "organization_id", "updated_at",
        ),
        Index(
            "ix_background_jobs_org_requester_updated",
            "organization_id", "requested_by_user_id", "updated_at",
        ),
        Index("ix_background_jobs_stuck", "status", "lease_expires_at"),
    )

    organization_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("organizations.id"), nullable=True, index=True
    )
    requested_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )
    job_name: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(
        Text, nullable=False, default="queued"
    )
    payload: Mapped[dict] = mapped_column(
        JSONB, nullable=False, default=dict, server_default="{}"
    )
    result: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    attempts: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    # Phase 17 Step 5 — worker lease / heartbeat (recovery).
    lease_expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    last_heartbeat_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class PaymentIntent(Base, BaseMixin):
    """One online checkout attempt (Phase F). A customer pays a fee
    through a gateway (Paymob); this row tracks the attempt from
    checkout to settlement.

    - status: pending → succeeded (webhook confirmed the money) or
      failed (gateway said no / the customer abandoned it), or
      needs_review (Phase 17 Step 4: the money's state is unclear —
      amount mismatch, or Paymob's own records disagree with the
      webhook — so a human must look before anything is recorded;
      never auto-activate from this state).
    - gateway_order_id: the gateway's order id (Paymob order id).
      The webhook finds this row by it.
    - gateway_transaction_id: the gateway's transaction id (Paymob
      transaction id), set on the webhook. The append-only Payment
      row created from it carries idempotency key
      ``paymob:<transaction id>`` — a replayed webhook can never
      create a second payment.
    - webhook_payload: the last webhook body, kept for audit.
    - The money itself is recorded ONLY as an append-only Payment
      row (created by the webhook handler); this row is bookkeeping,
      never money.
    """

    __tablename__ = "payment_intents"
    __table_args__ = (
        UniqueConstraint(
            "id", "organization_id", name="uq_payment_intents_id_org"
        ),
        UniqueConstraint(
            "gateway",
            "gateway_order_id",
            name="uq_payment_intents_gateway_order",
        ),
        CheckConstraint("amount > 0", name="ck_payment_intents_amount_positive"),
        CheckConstraint(
            "status IN ('pending', 'succeeded', 'failed', 'cancelled',"
            " 'needs_review')",
            name="ck_payment_intents_status",
        ),
        ForeignKeyConstraint(
            ["fee_id", "organization_id"],
            ["fees.id", "fees.organization_id"],
            name="fk_payment_intents_fee",
        ),
        ForeignKeyConstraint(
            ["student_id", "organization_id"],
            ["students.id", "students.organization_id"],
            name="fk_payment_intents_student",
        ),
        Index(
            "ix_payment_intents_org_status", "organization_id", "status"
        ),
        Index(
            "ix_payment_intents_gateway_order_id", "gateway_order_id"
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    fee_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    student_id: Mapped[uuid.UUID] = mapped_column(
        nullable=False, index=True
    )
    # INTEGER piasters. 15000 = 150.00 EGP (same as fees/payments).
    amount: Mapped[int] = mapped_column(Integer, nullable=False)
    currency: Mapped[str] = mapped_column(
        Text, nullable=False, default="EGP"
    )
    gateway: Mapped[str] = mapped_column(Text, nullable=False, default="paymob")
    gateway_order_id: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    gateway_transaction_id: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    status: Mapped[str] = mapped_column(
        Text, nullable=False, default="pending"
    )
    payment_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    requested_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )
    # Caller Idempotency-Key (Dec 13 money audit): a retried checkout
    # POST returns the original intent/URL instead of minting a
    # second payable checkout for the same fee. UNIQUE when set.
    idempotency_key: Mapped[str | None] = mapped_column(
        Text, nullable=True, unique=True
    )
    webhook_payload: Mapped[dict | None] = mapped_column(
        JSONB, nullable=True
    )


class WebhookEvent(Base, BaseMixin):
    """One received gateway webhook, stored for audit + idempotency
    (Phase 17 Step 4). A webhook is a claim from outside the system,
    so every delivery is recorded — including rejected ones — with
    its raw payload, whether its signature verified, and what the
    handler did with it.

    - organization_id: NULL when the webhook cannot be tied to an
      org yet (unknown gateway order, forged signature).
    - gateway_transaction_id: the gateway's transaction id. The
      PARTIAL unique index below covers only rows whose signature
      verified: a forged delivery can never block the real one from
      being stored, and a real delivery can never be stored twice.
    - outcome: what happened — received (not processed yet),
      succeeded, already_processed, failed, pending (still
      processing at the gateway), amount_mismatch,
      verification_mismatch (Paymob's own records disagree with the
      webhook), verification_failed (the server-to-server check
      could not run — Paymob will redeliver), verification_not_found
      (Paymob has no such transaction), refunded, voided,
      needs_review (held for a human), unknown_order, malformed,
      unsupported_type, rejected_invalid_signature.
    - last_success / last_pending / last_is_refunded / last_is_voided:
      the transaction state the last processed delivery reported.
      Paymob reuses the SAME transaction id when a transaction is
      later refunded or voided, so a redelivery is a duplicate ONLY
      when this stored state matches the new delivery; a changed
      state (e.g. is_refunded flipping to true) is a new event to
      handle, not a replay.
    - The row is append-only in spirit: the handler INSERTs it once
      and only ever updates `outcome` + the last-state columns as
      processing proceeds; it never deletes rows.
    """

    __tablename__ = "webhook_events"
    __table_args__ = (
        # One verified event per gateway transaction id. Forged rows
        # (signature_valid = false) are excluded so a forgery can
        # never squat on a real transaction id.
        Index(
            "uq_webhook_events_gateway_transaction",
            "gateway",
            "gateway_transaction_id",
            unique=True,
            postgresql_where=text("signature_valid"),
        ),
        Index(
            "ix_webhook_events_org_created",
            "organization_id",
            "created_at",
        ),
        Index(
            "ix_webhook_events_gateway_order_id",
            "gateway_order_id",
        ),
    )

    organization_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("organizations.id"), nullable=True
    )
    gateway: Mapped[str] = mapped_column(Text, nullable=False)
    gateway_transaction_id: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    gateway_order_id: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    raw_payload: Mapped[dict] = mapped_column(
        JSONB, nullable=False, default=dict, server_default="{}"
    )
    signature_valid: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="false"
    )
    outcome: Mapped[str] = mapped_column(
        Text, nullable=False, server_default="received"
    )
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    last_success: Mapped[bool | None] = mapped_column(
        Boolean, nullable=True
    )
    last_pending: Mapped[bool | None] = mapped_column(
        Boolean, nullable=True
    )
    last_is_refunded: Mapped[bool | None] = mapped_column(
        Boolean, nullable=True
    )
    last_is_voided: Mapped[bool | None] = mapped_column(
        Boolean, nullable=True
    )


# --- Phase 23A (roadmap step 4, plan §22 app-wide smart features) ---

class PushSubscription(Base, BaseMixin):
    """One browser Web Push subscription (Phase 23A). Tenant row.
    Sending needs VAPID keys in env (owner input, step 7 hosting);
    without them subscriptions are stored but nothing is sent."""

    __tablename__ = "push_subscriptions"
    __table_args__ = (
        UniqueConstraint("id", "organization_id", name="uq_push_subscriptions_id_org"),
        UniqueConstraint("endpoint", name="uq_push_subscriptions_endpoint"),
        Index("ix_push_subscriptions_org_user", "organization_id", "user_id"),
    )
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id"), nullable=False, index=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    endpoint: Mapped[str] = mapped_column(Text, nullable=False)
    p256dh: Mapped[str] = mapped_column(Text, nullable=False)
    auth: Mapped[str] = mapped_column(Text, nullable=False)


class SubstituteDelegation(Base, BaseMixin):
    """Time-limited substitute-teacher delegation for ONE group
    (Phase 23A). Active while revoked_at IS NULL and now in
    [starts_at, ends_at); auto-expires, audit-logged on grant/revoke."""

    __tablename__ = "substitute_delegations"
    __table_args__ = (
        UniqueConstraint("id", "organization_id", name="uq_substitute_delegations_id_org"),
        CheckConstraint("ends_at > starts_at", name="ck_substitute_delegations_window"),
        ForeignKeyConstraint(["group_id", "organization_id"], ["groups.id", "groups.organization_id"]),
        Index("ix_substitute_delegations_org_sub", "organization_id", "substitute_user_id"),
        Index("ix_substitute_delegations_org_created", "organization_id", "created_at"),
    )
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id"), nullable=False, index=True)
    group_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    substitute_user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    granted_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ends_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class VoiceFeedback(Base, BaseMixin):
    """Teacher voice-note feedback on a homework or speaking
    submission (Phase 23A). Audio bytes live IN THE DB (strict cap
    enforced in app/smart.py) because disk storage is ephemeral
    until step 7 — DB rows survive redeploys."""

    __tablename__ = "voice_feedback"
    __table_args__ = (
        UniqueConstraint("id", "organization_id", name="uq_voice_feedback_id_org"),
        CheckConstraint(
            "(homework_submission_id IS NULL) <> (speaking_submission_id IS NULL)",
            name="ck_voice_feedback_one_target",
        ),
        ForeignKeyConstraint(["homework_submission_id", "organization_id"], ["homework_submissions.id", "homework_submissions.organization_id"]),
        ForeignKeyConstraint(["speaking_submission_id", "organization_id"], ["speaking_submissions.id", "speaking_submissions.organization_id"]),
        ForeignKeyConstraint(["student_id", "organization_id"], ["students.id", "students.organization_id"]),
        Index("ix_voice_feedback_org_homework_created", "organization_id", "homework_submission_id", "created_at"),
        Index("ix_voice_feedback_org_speaking_created", "organization_id", "speaking_submission_id", "created_at"),
    )
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id"), nullable=False, index=True)
    homework_submission_id: Mapped[uuid.UUID | None] = mapped_column(nullable=True, index=True)
    speaking_submission_id: Mapped[uuid.UUID | None] = mapped_column(nullable=True, index=True)
    student_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    created_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    mime_type: Mapped[str] = mapped_column(Text, nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    audio: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)


class ExamAttempt(Base, BaseMixin):
    """One student's attempt at one MCQ exam (Phase 23 merged).

    Carries BOTH feature sets on the single exam_attempts table:
    23A exam mode — ``deadline_at`` is the server-computed deadline
    for a timed exam (NULL for untimed exams); 23B cheating signals
    — ``started_at``/``submitted_at``/``duration_seconds`` are
    server-stamped and the device fingerprint is stored ONLY as a
    SHA-256 hash (``device_hash``), used solely to FLAG possible
    cheating to the teacher, never to punish or change marks.
    """

    __tablename__ = "exam_attempts"
    __table_args__ = (
        UniqueConstraint("id", "organization_id", name="uq_exam_attempts_id_org"),
        UniqueConstraint("exam_id", "student_id", name="uq_exam_attempts_exam_student"),
        CheckConstraint(
            "duration_seconds IS NULL OR duration_seconds >= 0",
            name="ck_exam_attempts_duration_non_negative",
        ),
        ForeignKeyConstraint(["exam_id", "organization_id"], ["exams.id", "exams.organization_id"]),
        ForeignKeyConstraint(["student_id", "organization_id"], ["students.id", "students.organization_id"]),
    )
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id"), nullable=False, index=True)
    exam_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    student_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    deadline_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    duration_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)
    device_hash: Mapped[str | None] = mapped_column(Text, nullable=True)

# --- Phase 23B (§23 problem-solving, Worker B) ------------------------------
# Tenant tables, all RLS tenant-isolation + FORCE (migration
# a23b00000001), listed in tests/test_rls.py TENANT_TABLES.
# ExamAttempt (merged 23A+23B) is defined with the 23A classes above.


class ScheduledMessage(Base, BaseMixin):
    """A message written now, surfaced at ``send_at`` (Phase 23B §23.6).

    HONEST CONSTRAINT: free-form text has no approved Meta
    template, so scheduled messages are not auto-sent on WhatsApp
    (template notifications route via the org's own connected
    number). At due time the arq worker
    flips status scheduled -> due, creates in-app notifications
    (creator + student/group recipients), and the teacher gets a
    ready wa.me link to tap and send manually. ``sent_at`` records
    that manual tap (mark-sent), never an automatic send.
    status: scheduled / due / sent / cancelled.
    """

    __tablename__ = "scheduled_messages"
    __table_args__ = (
        UniqueConstraint(
            "id", "organization_id", name="uq_scheduled_messages_id_org"
        ),
        CheckConstraint(
            "status IN ('scheduled', 'due', 'sent', 'cancelled')",
            name="ck_scheduled_messages_status",
        ),
        Index(
            "ix_scheduled_messages_org_status_send",
            "organization_id",
            "status",
            "send_at",
        ),
        Index(
            "ix_scheduled_messages_org_send",
            "organization_id", "send_at",
        ),
        ForeignKeyConstraint(
            ["group_id", "organization_id"],
            ["groups.id", "groups.organization_id"],
        ),
        ForeignKeyConstraint(
            ["student_id", "organization_id"],
            ["students.id", "students.organization_id"],
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    created_by: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )
    group_id: Mapped[uuid.UUID | None] = mapped_column(nullable=True)
    student_id: Mapped[uuid.UUID | None] = mapped_column(nullable=True)
    # Optional explicit WhatsApp destination (e.g. a parent number
    # typed by the teacher). Stored as typed; the wa.me link is only
    # built when it normalizes to a real Egyptian mobile.
    recipient_phone: Mapped[str | None] = mapped_column(Text, nullable=True)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    send_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )
    status: Mapped[str] = mapped_column(
        Text, nullable=False, server_default="scheduled"
    )
    surfaced_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    sent_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class PreSessionAlert(Base, BaseMixin):
    """Idempotency log for the 30-min pre-session alert (23B §23.10).

    One row per (org, group, session_date, start_time, recipient):
    the unique constraint is what makes the 5-minute cron safe to
    re-run — a second run inserts nothing and notifies nobody.
    """

    __tablename__ = "pre_session_alerts"
    __table_args__ = (
        UniqueConstraint(
            "id", "organization_id", name="uq_pre_session_alerts_id_org"
        ),
        UniqueConstraint(
            "organization_id",
            "group_id",
            "session_date",
            "start_time",
            "recipient_user_id",
            name="uq_pre_session_alerts_session_recipient",
        ),
        ForeignKeyConstraint(
            ["group_id", "organization_id"],
            ["groups.id", "groups.organization_id"],
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    group_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    session_date: Mapped[date] = mapped_column(Date, nullable=False)
    start_time: Mapped[time] = mapped_column(Time, nullable=False)
    recipient_user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )
    notification_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), nullable=True
    )


# --- Gap-audit fix wave: durable files + TOTP 2FA ---------------------------

class StoredFile(Base, BaseMixin):
    """One uploaded file's bytes, IN Postgres (gap-audit fix).

    Logo / signature / student photo / homework files used to live on
    the container's ephemeral disk and vanished on every redeploy.
    They now live here (bytea), keyed by the SAME relative key the
    existing *_path / file_storage_key columns already store, so no
    API or frontend change was needed. Voice feedback already used
    this pattern (voice_feedback.audio).

    HONEST LIMIT: bytes in the DB grow the database (and every
    backup). Per-kind caps are enforced in app/storage.py (images
    2 MB, homework 10 MB) and the CHECK below bounds any single row
    at 10 MB. Lesson VIDEOS deliberately do NOT live here (up to
    500 MB each would crush the DB) — they stay on disk / link
    sources until real object storage (step 7)."""

    __tablename__ = "stored_files"
    __table_args__ = (
        UniqueConstraint("id", "organization_id", name="uq_stored_files_id_org"),
        UniqueConstraint(
            "organization_id", "storage_key",
            name="uq_stored_files_org_key",
        ),
        CheckConstraint(
            "kind IN ('logo', 'signature', 'student_photo', 'homework', "
            "'payment_screenshot', 'user_avatar')",
            name="ck_stored_files_kind",
        ),
        CheckConstraint(
            "size_bytes > 0 AND size_bytes <= 10485760",
            name="ck_stored_files_size_cap",
        ),
    )
    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    kind: Mapped[str] = mapped_column(Text, nullable=False)
    storage_key: Mapped[str] = mapped_column(Text, nullable=False)
    mime_type: Mapped[str] = mapped_column(Text, nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    data: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)


class UserTotp(Base, BaseMixin):
    """TOTP two-factor enrollment for one user (gap-audit fix).

    Owner/admin/super-admin accounts only (enforced in app/totp.py).
    ``secret_encrypted`` is the base32 TOTP secret Fernet-encrypted
    with a key derived from the server secret — a DB leak alone does
    not reveal live TOTP secrets. ``enabled`` flips true only after
    the user proves possession with a valid code (confirm step).
    ``last_used_counter`` makes every code single-use (replay of a
    code inside its 30s window is refused). Recovery codes are
    stored only as SHA-256 hashes, each single-use."""

    __tablename__ = "user_totp"
    __table_args__ = (
        UniqueConstraint("user_id", name="uq_user_totp_user"),
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id"), nullable=False, index=True
    )
    secret_encrypted: Mapped[str] = mapped_column(Text, nullable=False)
    enabled: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    confirmed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    last_used_counter: Mapped[int | None] = mapped_column(
        BigInteger, nullable=True
    )
    recovery_code_hashes: Mapped[list] = mapped_column(
        JSONB, nullable=False, default=list, server_default="[]"
    )


class HomeworkMonthClosure(Base, BaseMixin):
    """Retention (owner spec Dec 12): one row per (group, month) whose
    homework is CLOSED. ``month_key`` is 'YYYY-MM' in Africa/Cairo; a
    homework belongs to the month of its due_date, or of its creation
    when it has no due_date. No row = the month is OPEN (submissions
    and edits allowed). A row with ``archived_at`` NULL = CLOSED
    (manual close, month may still be running). ``archived_at`` set =
    ARCHIVED (the month has ended; the scheduled job sets both).
    The closure row — not a flag on each homework — is the source of
    truth, so homework created later into a closed month is closed
    too. Tenant table: RLS policy + FORCE (migration gapret000001).
    """

    __tablename__ = "homework_month_closures"
    __table_args__ = (
        UniqueConstraint(
            "id", "organization_id",
            name="uq_homework_month_closures_id_org",
        ),
        UniqueConstraint(
            "group_id", "month_key",
            name="uq_homework_month_closures_group_month",
        ),
        CheckConstraint(
            "month_key ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'",
            name="ck_homework_month_closures_month_key",
        ),
        ForeignKeyConstraint(
            ["group_id", "organization_id"],
            ["groups.id", "groups.organization_id"],
        ),
    )
    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    group_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    month_key: Mapped[str] = mapped_column(Text, nullable=False)
    closed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    # NULL = closed by hand while the month may still run;
    # set = archived after the month ended.
    archived_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # NULL = closed by the scheduled month-end job, not a person.
    closed_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )


class GuardianConsent(Base, BaseMixin):
    """Parent/guardian consent for a minor student (launch blocker).

    One row per GRANT. Withdrawal stamps ``withdrawn_at`` on the
    grant (history is never deleted); re-granting creates a new row.
    ``consent_version`` pins the exact consent text the guardian saw
    (app/consent.py owns the current version + text), so a later text
    change never silently re-purposes an old agreement — the status
    reads 'outdated' until the guardian agrees to the new version.

    ``parent_user_id`` is set when the guardian granted from their
    own parent account; NULL for the public invite flow and for
    staff-recorded paper/in-person consent (``source`` says which,
    ``recorded_by`` is the staff member who attested it). Tenant
    table: composite FK to students + RLS (migration launch000001).
    """

    __tablename__ = "guardian_consents"
    __table_args__ = (
        UniqueConstraint(
            "id", "organization_id",
            name="uq_guardian_consents_id_org",
        ),
        CheckConstraint(
            "source IN ('invite', 'parent_account', 'staff_recorded')",
            name="ck_guardian_consents_source",
        ),
        ForeignKeyConstraint(
            ["student_id", "organization_id"],
            ["students.id", "students.organization_id"],
            name="fk_guardian_consents_student",
        ),
        Index(
            "ix_guardian_consents_org_student",
            "organization_id", "student_id",
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    student_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    parent_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id"), nullable=True, index=True
    )
    guardian_name: Mapped[str] = mapped_column(Text, nullable=False)
    guardian_phone: Mapped[str] = mapped_column(Text, nullable=False)
    # Free text as the guardian states it ('الأب', 'الأم', 'الجد'…);
    # NULL when not stated. Never inferred.
    relationship: Mapped[str | None] = mapped_column(Text, nullable=True)
    consent_version: Mapped[str] = mapped_column(Text, nullable=False)
    # Optional extra, separate from the core consent: WhatsApp
    # messages about the student to guardian_phone.
    whatsapp_opt_in: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    source: Mapped[str] = mapped_column(Text, nullable=False)
    recorded_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )
    granted_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    withdrawn_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    withdrawn_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )


# --- WhatsApp OTP (forgot password + account activation) -------------------
# Platform-level tables like password_resets (no RLS): a code
# belongs to a user account + phone; organization_id on the code
# row only records WHICH org's WhatsApp number sends it.
# The 6-digit code itself is NEVER stored — only an HMAC-SHA256 of
# it keyed with a server secret (app/otp.py), so a database leak
# does not reveal live codes and cannot brute-force them offline.


class WhatsappOtpCode(Base, CreatedOnlyMixin):
    """One issued one-time code. Single-use (``consumed_at``),
    short-lived (``expires_at``, 10 minutes), attempt-capped
    (``attempts`` — burned at the cap), and superseded by any newer
    code for the same user+purpose. ``delivery_status`` is honest:
    pending -> sent only when the provider accepted it; log_only /
    failed / provider_off never read as delivered."""

    __tablename__ = "whatsapp_otp_codes"
    __table_args__ = (
        CheckConstraint(
            "purpose IN ('password_reset', 'account_activation')",
            name="ck_whatsapp_otp_codes_purpose",
        ),
        CheckConstraint(
            "delivery_status IN ('pending', 'sent', 'failed', "
            "'log_only', 'provider_off')",
            name="ck_whatsapp_otp_codes_delivery_status",
        ),
        CheckConstraint(
            "attempts >= 0", name="ck_whatsapp_otp_codes_attempts"
        ),
        Index(
            "ix_whatsapp_otp_codes_user_purpose_created",
            "user_id",
            "purpose",
            "created_at",
        ),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id"), nullable=False, index=True
    )
    # Per-org WhatsApp (owner decision): the organization whose OWN
    # WhatsApp number sends this code, resolved from the user's
    # memberships at mint time (app/otp.py). NULL only for codes
    # minted before per-org routing / dev log-only with no org.
    organization_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("organizations.id"), nullable=True, index=True
    )
    # E.164 destination the code was issued for (normalized).
    phone_e164: Mapped[str] = mapped_column(Text, nullable=False)
    purpose: Mapped[str] = mapped_column(Text, nullable=False)
    code_hmac: Mapped[str] = mapped_column(Text, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )
    consumed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    attempts: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    delivery_status: Mapped[str] = mapped_column(
        Text, nullable=False, default="pending", server_default="pending"
    )
    provider_message_id: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )


class WhatsappOtpRequest(Base, CreatedOnlyMixin):
    """Rate-limit ledger for OTP requests AND failed verifications.

    Rows are written for EVERY request — including unknown numbers
    and rate-limited ones — so limits are counted in the database
    (shared across instances, survives restarts), never in process
    memory, and probing cannot dodge them by rotating accounts.
    Phone and IP are stored only as HMAC hashes: the ledger must
    not become a list of probed numbers."""

    __tablename__ = "whatsapp_otp_requests"
    __table_args__ = (
        CheckConstraint(
            "purpose IN ('password_reset', 'account_activation')",
            name="ck_whatsapp_otp_requests_purpose",
        ),
        CheckConstraint(
            "kind IN ('request', 'verify_failed')",
            name="ck_whatsapp_otp_requests_kind",
        ),
        Index(
            "ix_whatsapp_otp_requests_phone_created",
            "phone_hash",
            "purpose",
            "kind",
            "created_at",
        ),
        Index(
            "ix_whatsapp_otp_requests_ip_created",
            "ip_hash",
            "kind",
            "created_at",
        ),
    )

    phone_hash: Mapped[str] = mapped_column(Text, nullable=False)
    ip_hash: Mapped[str] = mapped_column(Text, nullable=False)
    purpose: Mapped[str] = mapped_column(Text, nullable=False)
    kind: Mapped[str] = mapped_column(Text, nullable=False)


# --- Per-organization WhatsApp config (owner decision) ---------------------
# WhatsApp sends from EACH TEACHER/org's OWN number, never from a
# platform number. One row per organization (tenant table + RLS,
# migration waorg0000001). The Meta access token is stored ONLY
# Fernet-encrypted (app/whatsapp_config.py, same pattern as TOTP
# secrets) and is never returned by any endpoint.


class OrganizationWhatsAppConfig(Base, BaseMixin):
    """One organization's WhatsApp Business connection.

    - ``phone_number_id`` / ``waba_id``: Meta's ids for the org's own
      WhatsApp phone number and WhatsApp Business Account (WABA).
    - ``display_number``: the human number parents see as the sender
      (E.164), shown to the owner/admin only.
    - ``access_token_encrypted``: the org's Meta access token,
      Fernet-encrypted at rest; NULL when disconnected. Never
      serialized — endpoints expose only ``has_access_token``.
    - ``status``: disconnected (no usable connection) / pending
      (credentials stored, not yet verified with Meta) / connected
      (test-status verified the number with Meta) / error (last
      verification or exchange failed; ``last_error`` says why,
      sanitized — never the token). Sending requires ``connected``.
    - ``connection_method``: 'manual' (owner pasted ids + token) or
      'embedded_signup' (Meta Embedded Signup code exchange).
    - ``templates_status``: per-WABA template approval as last read
      from Meta: {template_name: {"status": approved|pending|
      rejected|not_found|..., "category": ..., "language": ...}}.
      Empty = never checked; approval is NEVER assumed.
    """

    __tablename__ = "organization_whatsapp_configs"
    __table_args__ = (
        UniqueConstraint(
            "id", "organization_id",
            name="uq_org_whatsapp_configs_id_org",
        ),
        UniqueConstraint(
            "organization_id", name="uq_org_whatsapp_configs_org"
        ),
        CheckConstraint(
            "status IN ('disconnected', 'pending', 'connected', "
            "'error')",
            name="ck_org_whatsapp_configs_status",
        ),
        CheckConstraint(
            "connection_method IS NULL OR connection_method IN "
            "('manual', 'embedded_signup')",
            name="ck_org_whatsapp_configs_method",
        ),
        # A connected row must actually hold credentials — the DB
        # refuses a fake "connected" with nothing behind it.
        CheckConstraint(
            "status <> 'connected' OR (phone_number_id IS NOT NULL "
            "AND access_token_encrypted IS NOT NULL)",
            name="ck_org_whatsapp_configs_connected_has_creds",
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    phone_number_id: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    waba_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    display_number: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    access_token_encrypted: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    status: Mapped[str] = mapped_column(
        Text, nullable=False, default="disconnected",
        server_default="disconnected",
    )
    connection_method: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    # Meta token expiry when the exchange reported one (Embedded
    # Signup tokens can expire); NULL = unknown / long-lived.
    token_expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    templates_status: Mapped[dict] = mapped_column(
        JSONB, nullable=False, default=dict, server_default="{}"
    )
    templates_checked_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    connected_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    last_verified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    connected_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )


class OrganizationAddonEntitlement(Base, BaseMixin):
    """One paid add-on entitlement for one organization (Dec 14).

    Today the only add-on is ``whatsapp_automation``: manual wa.me
    sending is included free for every org, but AUTOMATIC WhatsApp
    sends (Cloud API via the org's own connected number —
    notifications + OTP) require an ACTIVE entitlement here.

    Activation rule (owner decision): an entitlement period is
    granted ONLY when a platform admin (SUPER_ADMIN) confirms a
    Vodafone Cash / InstaPay payment claim on a ``whatsapp_addon``
    invoice (app/billing.py settle branch). Submitting a claim,
    connecting a number, or paying the main subscription grants
    nothing. Periods STACK like subscription renewals: paying while
    still active extends from the current end, paying after expiry
    restarts from confirmation time. Active is DERIVED
    (``current_period_end > now``) — no status column to drift.
    ``last_invoice_id`` is the receipt that bought the latest
    extension. Tenant table: RLS policy + FORCE, in
    tests/test_rls.py.
    """

    __tablename__ = "organization_addon_entitlements"
    __table_args__ = (
        UniqueConstraint(
            "id", "organization_id",
            name="uq_org_addon_entitlements_id_org",
        ),
        UniqueConstraint(
            "organization_id", "addon_key",
            name="uq_org_addon_entitlements_org_key",
        ),
        CheckConstraint(
            "addon_key IN ('whatsapp_automation')",
            name="ck_org_addon_entitlements_key",
        ),
        CheckConstraint(
            "current_period_start IS NULL "
            "OR current_period_end IS NULL "
            "OR current_period_end > current_period_start",
            name="ck_org_addon_entitlements_period",
        ),
        ForeignKeyConstraint(
            ["last_invoice_id", "organization_id"],
            ["subscription_invoices.id",
             "subscription_invoices.organization_id"],
            name="fk_org_addon_entitlements_invoice",
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    addon_key: Mapped[str] = mapped_column(Text, nullable=False)
    current_period_start: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    current_period_end: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    last_invoice_id: Mapped[uuid.UUID | None] = mapped_column(
        nullable=True
    )


class TrialApplication(Base, BaseMixin):
    """One teacher's application for the free trial month (owner
    decision Dec 13, 22:47 EET): the trial is by APPLICATION only —
    the platform owner approves or rejects based on the applicant's
    identity, so a student cannot self-create a teacher account.

    Platform-level row (no tenant): submitted publicly, read only by
    SUPER_ADMIN (queue) or by the applicant holding the one-time
    status token (only its hash is stored). ``password_hash`` is the
    Argon2id hash of the password the applicant chose; on approval
    it becomes the new owner user's hash, so the teacher logs in
    with the email + password they already picked. It is never
    returned by any endpoint. ``organization_id`` / ``owner_user_id``
    are set only when approved."""

    __tablename__ = "trial_applications"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending', 'approved', 'rejected')",
            name="ck_trial_applications_status",
        ),
        CheckConstraint(
            "student_count >= 0 AND student_count <= 100000",
            name="ck_trial_applications_student_count",
        ),
        Index(
            "ix_trial_applications_status_created",
            "status",
            "created_at",
        ),
        Index("ix_trial_applications_phone", "phone"),
        Index("ix_trial_applications_email", "email"),
    )

    full_name: Mapped[str] = mapped_column(Text, nullable=False)
    # E.164 normalized WhatsApp/mobile number (app.contacts).
    phone: Mapped[str] = mapped_column(Text, nullable=False)
    email: Mapped[str | None] = mapped_column(CITEXT, nullable=True)
    password_hash: Mapped[str] = mapped_column(Text, nullable=False)
    subject: Mapped[str] = mapped_column(Text, nullable=False)
    # Free-text grade labels the teacher teaches, e.g. ["prep1"] or
    # ["الصف الأول الإعدادي"] — display data, never an entitlement.
    grades: Mapped[list] = mapped_column(
        JSONB, nullable=False, default=list, server_default="[]"
    )
    area: Mapped[str] = mapped_column(Text, nullable=False)
    student_count: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    # Proof/identity note: where they teach, center name, page link…
    # whatever lets the owner judge who is applying.
    identity_note: Mapped[str] = mapped_column(Text, nullable=False)
    # Proposed organization (platform) name; owner may override at
    # approval. NULL = derive from the applicant's name.
    org_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(
        Text, nullable=False, default="pending", server_default="pending"
    )
    rejection_reason: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    reviewed_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    organization_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("organizations.id"), nullable=True
    )
    owner_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )
    # SHA-256 hash of the applicant's status-check token (shown once
    # at submission); the raw token is never stored.
    status_token_hash: Mapped[str] = mapped_column(Text, nullable=False)
    # SHA-256 hash of the submitter IP, for anti-spam counting only.
    submitter_ip_hash: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
