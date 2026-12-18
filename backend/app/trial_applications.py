"""Teacher trial applications — owner decision Dec 13, 22:47 EET.

The free trial month is by APPLICATION only: the applicant fills a
public form (identity first), the platform owner approves or
rejects from the Super Admin queue based on who is applying, and
approval creates the organization + owner account + the unlimited
trial month in one transaction. Nobody self-creates a teacher
account, so a student cannot register as a teacher.

Credentials: the applicant chooses their password in the form; only
its Argon2id hash is stored. On approval that hash becomes the new
owner user's hash — the teacher logs in with the email + password
they already picked. No temporary password is ever generated,
shown, or sent.

Status check: submission returns a one-time status token (only its
SHA-256 hash is stored). The applicant checks pending / approved /
rejected (with the rejection reason, or the org slug + login email
once approved) by presenting that token. A wrong token is a generic
404 — application existence is never leaked.

Anti-spam (DB-counted, survives restarts): one pending application
per phone and per email; at most 3 applications per submitter IP
per day and 5 per phone per day; a honeypot field must stay empty.
Every submit / approve / reject writes an audit row (no password,
no token in details).
"""

import hashlib
import re
import secrets
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit import log_audit
from app.contacts import normalize_phone
from app.errors import ApiError
from app.models import (
    Organization,
    OrganizationMembership,
    TrialApplication,
    User,
)
from app.security import hash_password, hash_token, validate_password
from app.subscriptions import create_trial_subscription

MAX_PER_IP_PER_DAY = 3
MAX_PER_PHONE_PER_DAY = 5
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _clean(value: str, *, field: str, max_len: int) -> str:
    value = (value or "").strip()
    if not value:
        raise ApiError(422, "validation_error", f"{field} is required.")
    if len(value) > max_len:
        raise ApiError(
            422, "validation_error", f"{field} is too long."
        )
    return value


def _ip_hash(ip: str | None) -> str | None:
    if not ip:
        return None
    return hashlib.sha256(ip.encode("utf-8")).hexdigest()


async def _count_since(
    session: AsyncSession, where, since: datetime
) -> int:
    result = await session.execute(
        select(func.count())
        .select_from(TrialApplication)
        .where(where, TrialApplication.created_at >= since)
    )
    return result.scalar_one()


async def submit_application(
    session: AsyncSession,
    *,
    full_name: str,
    phone: str,
    email: str | None = None,
    password: str = '',
    subject: str,
    grades: list[str],
    area: str,
    student_count: int,
    identity_note: str,
    org_name: str | None,
    honeypot: str | None,
    submitter_ip: str | None,
) -> tuple[TrialApplication, str]:
    """Store a pending application; returns (row, raw status token).
    The raw token is shown to the applicant once and never stored."""
    if honeypot and honeypot.strip():
        raise ApiError(422, "validation_error", "Invalid submission.")
    full_name = _clean(full_name, field="full_name", max_len=120)
    subject = _clean(subject, field="subject", max_len=80)
    area = _clean(area, field="area", max_len=120)
    identity_note = _clean(
        identity_note, field="identity_note", max_len=1000
    )
    org_name = (org_name or "").strip()[:120] or None
    # Phone is the login identifier; email optional legacy.
    email = (email or "").strip().lower() or None
    if email is not None and (not _EMAIL_RE.match(email) or len(email) > 254):
        raise ApiError(
            422, "validation_error", "A valid email is required."
        )
    normalized_phone = normalize_phone(phone)
    if normalized_phone is None:
        raise ApiError(
            422,
            "validation_error",
            "A valid mobile/WhatsApp number is required.",
        )
    error = validate_password(password)
    if error is not None:
        raise ApiError(422, "validation_error", error)
    clean_grades = [
        g.strip()[:60] for g in (grades or []) if g and g.strip()
    ][:12]
    if not clean_grades:
        raise ApiError(
            422, "validation_error", "At least one grade is required."
        )
    if not (0 <= student_count <= 100000):
        raise ApiError(
            422, "validation_error", "student_count is out of range."
        )

    # An email that already has an account cannot apply (the owner
    # would have nothing to approve into) — say so plainly.
    existing_user = (
        await session.execute(
            select(User.id).where(
                (User.phone == normalized_phone)
                | ((func.lower(User.email) == email) if email else False)
            )
        )
    ).scalar_one_or_none()
    if existing_user is not None:
        raise ApiError(
            409,
            "conflict",
            "An account with this phone number already exists. "
            "Log in instead.",
        )

    # One pending application per phone / email.
    pending = (
        await session.execute(
            select(TrialApplication.id).where(
                TrialApplication.status == "pending",
                (TrialApplication.phone == normalized_phone)
                | ((func.lower(TrialApplication.email) == email) if email else False),
            )
        )
    ).scalar_one_or_none()
    if pending is not None:
        raise ApiError(
            409,
            "application_pending",
            "An application with this phone or email is already "
            "waiting for review.",
        )

    since = datetime.now(UTC) - timedelta(days=1)
    ip_hash = _ip_hash(submitter_ip)
    if ip_hash is not None:
        per_ip = await _count_since(
            session,
            TrialApplication.submitter_ip_hash == ip_hash,
            since,
        )
        if per_ip >= MAX_PER_IP_PER_DAY:
            raise ApiError(
                429,
                "rate_limited",
                "Too many applications from this connection today. "
                "Try again tomorrow.",
            )
    per_phone = await _count_since(
        session, TrialApplication.phone == normalized_phone, since
    )
    if per_phone >= MAX_PER_PHONE_PER_DAY:
        raise ApiError(
            429,
            "rate_limited",
            "Too many applications for this number today. "
            "Try again tomorrow.",
        )

    raw_token = secrets.token_urlsafe(32)
    row = TrialApplication(
        full_name=full_name,
        phone=normalized_phone,
        email=email,
        password_hash=hash_password(password),
        subject=subject,
        grades=clean_grades,
        area=area,
        student_count=student_count,
        identity_note=identity_note,
        org_name=org_name,
        status="pending",
        status_token_hash=hash_token(raw_token),
        submitter_ip_hash=ip_hash,
    )
    session.add(row)
    await session.flush()
    await log_audit(
        session,
        action="trial_application.submitted",
        target_type="trial_application",
        target_id=row.id,
        details={
            "subject": subject,
            "area": area,
            "student_count": student_count,
        },
    )
    await session.commit()
    await session.refresh(row)
    return row, raw_token


async def check_status(
    session: AsyncSession, *, application_id: uuid.UUID, token: str
) -> dict:
    """Applicant status check. Wrong token / unknown id: generic
    404 (existence is never leaked)."""
    row = await session.get(TrialApplication, application_id)
    if row is None or not secrets.compare_digest(
        row.status_token_hash, hash_token(token or "")
    ):
        raise ApiError(404, "not_found", "Application not found.")
    out: dict = {
        "id": row.id,
        "status": row.status,
        "submitted_at": row.created_at,
        "reviewed_at": row.reviewed_at,
        "rejection_reason": (
            row.rejection_reason if row.status == "rejected" else None
        ),
        "login_email": None,
        "login_phone": None,
        "organization_name": None,
        "organization_slug": None,
    }
    if row.status == "approved" and row.organization_id is not None:
        # organizations is an RLS tenant table and this is a public
        # request with no org context: after the token verified,
        # read the org name/slug under the platform sentinel
        # (server-side only, never client-supplied).
        from app.rls import set_platform_context

        await set_platform_context(session)
        org = await session.get(Organization, row.organization_id)
        out["login_email"] = row.email
        out["login_phone"] = row.phone
        if org is not None:
            out["organization_name"] = org.name
            out["organization_slug"] = org.slug
    return out


async def list_applications(
    session: AsyncSession,
    *,
    status: str | None,
    page: int,
    per_page: int,
) -> tuple[list[TrialApplication], int]:
    """SUPER_ADMIN queue (router enforces). Pending first by age —
    the oldest waiting applicant is reviewed first."""
    query = select(TrialApplication)
    count_query = select(func.count()).select_from(TrialApplication)
    if status:
        if status not in ("pending", "approved", "rejected"):
            raise ApiError(
                422, "validation_error", "Unknown status filter."
            )
        query = query.where(TrialApplication.status == status)
        count_query = count_query.where(
            TrialApplication.status == status
        )
    total = (await session.execute(count_query)).scalar_one()
    rows = (
        (
            await session.execute(
                query.order_by(TrialApplication.created_at.asc())
                .offset((page - 1) * per_page)
                .limit(per_page)
            )
        )
        .scalars()
        .all()
    )
    return list(rows), total


async def _pending_or_409(
    session: AsyncSession, application_id: uuid.UUID
) -> TrialApplication:
    row = await session.get(TrialApplication, application_id)
    if row is None:
        raise ApiError(404, "not_found", "Application not found.")
    if row.status != "pending":
        raise ApiError(
            409,
            "conflict",
            f"This application was already {row.status}.",
        )
    return row


def _slug_base(email: str | None, application_id: uuid.UUID) -> str:
    local = re.sub(r"[^a-z0-9]+", "-", (email or "").split("@", 1)[0].lower())
    local = local.strip("-")[:40].strip("-")
    return local or f"teacher-{application_id.hex[:8]}"


async def approve_application(
    session: AsyncSession,
    *,
    super_admin: User,
    application_id: uuid.UUID,
    org_name: str | None = None,
    slug: str | None = None,
) -> TrialApplication:
    """Approve: create org + default branch + unlimited trial month
    + owner user (applicant's chosen password hash) in ONE
    transaction, then mark the application approved."""
    from app.branches import create_default_branch
    from app.organizations import validate_slug
    from app.rls import set_org_context, set_platform_context

    row = await _pending_or_409(session, application_id)
    await set_platform_context(session)

    existing_user = None
    if row.email:
        existing_user = (
            await session.execute(
                select(User.id).where(func.lower(User.email) == row.email)
            )
        ).scalar_one_or_none()
    if existing_user is not None:
        raise ApiError(
            409,
            "conflict",
            "An account with this email already exists; "
            "the application cannot be approved into a new org.",
        )
    # users.phone is unique: another account holding this number
    # would 500 the approval on the INSERT — refuse cleanly first.
    phone_owner = (
        await session.execute(
            select(User.id).where(User.phone == row.phone)
        )
    ).scalar_one_or_none()
    if phone_owner is not None:
        raise ApiError(
            409,
            "conflict",
            "Another account already uses this phone number; "
            "the application cannot be approved into a new org.",
        )

    final_name = (
        (org_name or "").strip()
        or row.org_name
        or f"{row.full_name} — {row.subject}"
    )[:160]
    if slug:
        final_slug = validate_slug(slug)
        taken = (
            await session.execute(
                select(Organization.id).where(
                    Organization.slug == final_slug
                )
            )
        ).scalar_one_or_none()
        if taken is not None:
            raise ApiError(
                409,
                "conflict",
                "An organization with this slug exists.",
            )
    else:
        base = _slug_base(row.email, row.id)
        final_slug = base
        suffix = 2
        while (
            await session.execute(
                select(Organization.id).where(
                    Organization.slug == final_slug
                )
            )
        ).scalar_one_or_none() is not None:
            final_slug = f"{base}-{suffix}"
            suffix += 1

    try:
        org = Organization(
            name=final_name, slug=final_slug, phone=row.phone
        )
        session.add(org)
        await session.flush()
        await set_org_context(session, org.id)
        await create_default_branch(session, org.id)
        # Unlimited trial month (Dec 13): limits apply to paid
        # plans only while effective status is 'trial'.
        await create_trial_subscription(session, org)
        owner = User(
            email=row.email,
            phone=row.phone,
            full_name=row.full_name,
            password_hash=row.password_hash,
            is_super_admin=False,
        )
        session.add(owner)
        await session.flush()
        session.add(
            OrganizationMembership(
                organization_id=org.id,
                user_id=owner.id,
                role="ORGANIZATION_OWNER",
            )
        )
        row.status = "approved"
        row.reviewed_by_user_id = super_admin.id
        row.reviewed_at = datetime.now(UTC)
        row.organization_id = org.id
        row.owner_user_id = owner.id
        await log_audit(
            session,
            action="trial_application.approved",
            actor_user_id=super_admin.id,
            organization_id=org.id,
            target_type="trial_application",
            target_id=row.id,
            details={"slug": final_slug, "org_name": final_name},
        )
        await session.commit()
    except ApiError:
        await session.rollback()
        raise
    await session.refresh(row)
    return row


async def reject_application(
    session: AsyncSession,
    *,
    super_admin: User,
    application_id: uuid.UUID,
    reason: str,
) -> TrialApplication:
    """Reject with a reason the applicant sees on the status check.
    The applicant may apply again later (a rejected row does not
    block a new application)."""
    row = await _pending_or_409(session, application_id)
    reason = _clean(reason, field="reason", max_len=500)
    row.status = "rejected"
    row.rejection_reason = reason
    row.reviewed_by_user_id = super_admin.id
    row.reviewed_at = datetime.now(UTC)
    await log_audit(
        session,
        action="trial_application.rejected",
        actor_user_id=super_admin.id,
        target_type="trial_application",
        target_id=row.id,
        details={"reason": reason},
    )
    await session.commit()
    await session.refresh(row)
    return row
