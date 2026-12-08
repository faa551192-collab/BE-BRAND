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
from datetime import date, datetime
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
    Numeric,
    Text,
    UniqueConstraint,
    func,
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


class SubscriptionPlan(Base, BaseMixin):
    """Platform-level plan catalogue (Phase 14). Money is INTEGER
    piasters (D-007). A NULL limit means unlimited. The seeded rows are
    configurable defaults — the owner has NOT approved final prices
    (see DECISION_LOG D-010). SUPER_ADMIN manages plans; organizations
    never write this table."""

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
    )

    name: Mapped[str] = mapped_column(Text, nullable=False)
    slug: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    # INTEGER piasters per month. 29900 = 299.00 EGP.
    price_monthly_piasters: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default="0"
    )
    currency: Mapped[str] = mapped_column(
        Text, nullable=False, server_default="EGP"
    )
    trial_days: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default="14"
    )
    max_students: Mapped[int | None] = mapped_column(Integer, nullable=True)
    max_groups: Mapped[int | None] = mapped_column(Integer, nullable=True)
    max_teachers: Mapped[int | None] = mapped_column(Integer, nullable=True)
    max_video_lessons: Mapped[int | None] = mapped_column(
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


class User(Base, BaseMixin):
    __tablename__ = "users"

    # CITEXT: login lookup is case-insensitive; unique index is created by
    # unique=True. Passwords are Argon2id hashes (Phase 4) — never plain text.
    email: Mapped[str] = mapped_column(CITEXT, nullable=False, unique=True)
    phone: Mapped[str | None] = mapped_column(Text, nullable=True, unique=True)
    full_name: Mapped[str] = mapped_column(Text, nullable=False)
    password_hash: Mapped[str] = mapped_column(Text, nullable=False)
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
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    full_name: Mapped[str] = mapped_column(Text, nullable=False)
    phone: Mapped[str | None] = mapped_column(Text, nullable=True)
    parent_phone: Mapped[str | None] = mapped_column(Text, nullable=True)
    # prep1 / prep2 / prep3 (+ later stages)
    grade_level: Mapped[str] = mapped_column(Text, nullable=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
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


class Group(Base, BaseMixin):
    __tablename__ = "groups"
    __table_args__ = (
        UniqueConstraint(
            "id", "organization_id", name="uq_groups_id_organization_id"
        ),
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    teacher_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )
    name: Mapped[str] = mapped_column(Text, nullable=False)
    grade_level: Mapped[str] = mapped_column(Text, nullable=False)
    schedule_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class GroupEnrollment(Base, BaseMixin):
    __tablename__ = "group_enrollments"
    __table_args__ = (
        UniqueConstraint(
            "id",
            "organization_id",
            name="uq_group_enrollments_id_organization_id",
        ),
        UniqueConstraint(
            "group_id", "student_id", name="uq_group_enrollments_group_student"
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
    )

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    homework_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    student_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    # pending / submitted / graded
    status: Mapped[str] = mapped_column(Text, nullable=False, server_default="pending")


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
    storage_key: Mapped[str] = mapped_column(Text, nullable=False)
    mime_type: Mapped[str] = mapped_column(Text, nullable=False)
    file_size_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False)
    duration_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_by: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )


class Fee(Base, BaseMixin):
    __tablename__ = "fees"
    __table_args__ = (
        UniqueConstraint(
            "id", "organization_id", name="uq_fees_id_organization_id"
        ),
        CheckConstraint("amount > 0", name="ck_fees_amount_positive"),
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
    is_read: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )
    read_at: Mapped[datetime | None] = mapped_column(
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
