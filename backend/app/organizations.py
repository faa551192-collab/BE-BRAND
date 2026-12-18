"""Organization service (Phase 5).

Implements the Phase 2 design:
- docs/DATABASE_SCHEMA.md — organizations + organization_memberships.
- docs/RBAC_MATRIX.md — who may manage orgs/members; hard rules 5 and 6.
- docs/API_SPECIFICATION.md §2 (Organizations & users) and §3.

Hardening decisions (documented, consistent with RBAC rule 6's spirit —
no one may grant a privilege above their own level):
- Only ORGANIZATION_OWNER can grant the ORGANIZATION_OWNER role; an ADMIN
  granting it is a 403.
- Nobody may change their own role (403), and nobody may remove
  themselves (403) — there is no "leave organization" endpoint.
- The last ORGANIZATION_OWNER cannot be demoted or removed (409) — an
  organization must never be left ownerless.
- `slug` and `subscription_status` are not updatable here: slug is the
  stable URL identifier, subscription_status is billing (Phase 14).
- SUPER_ADMIN reads any organization's metadata (platform scope) but
  manages members only with an active, time-limited support grant
  (RBAC rule 5).
"""

import re
import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit import log_audit
from app.auth import (
    ORG_ROLES,
    register_user,
    super_admin_has_support,
)
from app.errors import ApiError
from app.models import Organization, OrganizationMembership, User
from app.subscriptions import (
    check_limit,
    create_trial_subscription,
    org_pricing_out,
    require_growth_allowed,
    require_writes_allowed,
)
from app.tenancy import ASSISTANT_JOBS, find_org_member, require_org_member

_SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
_MANAGE_ROLES = {"ORGANIZATION_OWNER", "ADMIN"}


def validate_slug(slug: str) -> str:
    slug = slug.strip().lower()
    if not slug or len(slug) > 100 or not _SLUG_RE.match(slug):
        raise ApiError(
            422,
            "validation_error",
            "Slug must be lowercase letters, digits and hyphens, "
            "not starting or ending with a hyphen.",
        )
    return slug


async def _org_or_404(session: AsyncSession, organization_id: uuid.UUID) -> Organization:
    org = await session.get(Organization, organization_id)
    if org is None:
        raise ApiError(404, "not_found", "Organization not found.")
    return org


async def _count_owners(session: AsyncSession, organization_id: uuid.UUID) -> int:
    result = await session.execute(
        select(func.count())
        .select_from(OrganizationMembership)
        .where(
            OrganizationMembership.organization_id == organization_id,
            OrganizationMembership.role == "ORGANIZATION_OWNER",
        )
    )
    return result.scalar_one()


async def _membership_or_404(
    session: AsyncSession, organization_id: uuid.UUID, user_id: uuid.UUID
) -> OrganizationMembership:
    result = await session.execute(
        select(OrganizationMembership).where(
            OrganizationMembership.organization_id == organization_id,
            OrganizationMembership.user_id == user_id,
        )
    )
    membership = result.scalar_one_or_none()
    if membership is None:
        raise ApiError(404, "not_found", "Member not found.")
    return membership


async def _require_manage_access(
    session: AsyncSession, user: User, organization_id: uuid.UUID
) -> OrganizationMembership:
    """ORG_OWNER/ADMIN membership, or an active SUPER_ADMIN support grant.
    Anything else is a generic 403."""
    if user.is_super_admin:
        membership = await find_org_member(session, user.id, organization_id)
        if membership is not None:
            if membership.role not in _MANAGE_ROLES:
                raise ApiError(
                    403,
                    "forbidden",
                    "You do not have permission for this organization.",
                )
            return membership
        if await super_admin_has_support(
            session, user=user, organization_id=organization_id
        ):
            # Support grants act with ADMIN-level access for the
            # grant's duration (P0 least privilege: never owner, so
            # pricing/finance/export owner gates stay closed); the
            # membership returned is synthetic (no row).
            # Phase 15 (RLS): scope the session to this org so the
            # org/member queries that follow can see its rows.
            from app.rls import set_org_context

            await set_org_context(session, organization_id)
            return OrganizationMembership(
                organization_id=organization_id,
                user_id=user.id,
                role="ADMIN",
            )
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission for this organization.",
        )
    membership = await require_org_member(session, user.id, organization_id)
    if membership.role not in _MANAGE_ROLES:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission for this organization.",
        )
    return membership


async def _require_owner_access(
    session: AsyncSession, user: User, organization_id: uuid.UUID
) -> OrganizationMembership:
    """ORGANIZATION_OWNER only (Dec 12 payment privacy: pricing is
    amounts config). A SUPER_ADMIN support grant resolves to ADMIN,
    so it is refused here — pricing is finance, not support."""
    membership = await _require_manage_access(session, user, organization_id)
    if membership.role != "ORGANIZATION_OWNER":
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission for this organization.",
        )
    return membership


# --- create / read / update ------------------------------------------------

async def create_organization(
    session: AsyncSession,
    *,
    super_admin: User,
    name: str,
    slug: str,
    phone: str | None,
    address: str | None,
    owner_email: str | None = None,
    owner_phone: str | None = None,
    owner_password: str,
    owner_full_name: str,
) -> Organization:
    """SUPER_ADMIN creates an organization plus its owner, in one
    transaction. Any failure rolls the whole thing back (no orphan org)."""
    if not super_admin.is_super_admin:
        raise ApiError(
            403,
            "forbidden",
            "Only a platform admin can create organizations.",
        )
    slug = validate_slug(slug)
    # Phase 15 (RLS): org creation is a platform operation — the
    # slug check and the org INSERT run under the platform sentinel.
    # Once the org row exists, the context switches to the new org
    # for the trial subscription + owner membership below.
    from app.rls import set_org_context, set_platform_context

    await set_platform_context(session)
    existing = (
        await session.execute(
            select(Organization.id).where(Organization.slug == slug)
        )
    ).scalar_one_or_none()
    if existing is not None:
        raise ApiError(409, "conflict", "An organization with this slug exists.")
    try:
        org = Organization(
            name=name.strip(), slug=slug, phone=phone, address=address
        )
        session.add(org)
        await session.flush()
        await set_org_context(session, org.id)
        # Phase 17 Step 2: every organization starts with one default
        # branch ("Main branch") — students and groups created without
        # a branch_id land on it. (Function-level import: branches.py
        # imports this module's _require_manage_access.)
        from app.branches import create_default_branch

        await create_default_branch(session, org.id)
        # Phase 14: every new org starts on a trial subscription (default
        # plan). The org row's subscription_status is 'trial' either way.
        await create_trial_subscription(session, org)
        await register_user(
            session,
            email=owner_email,
            phone=owner_phone,
            password=owner_password,
            full_name=owner_full_name,
            caller=super_admin,
            organization_id=org.id,
            role="ORGANIZATION_OWNER",
        )
        await log_audit(
            session,
            action="org.created",
            actor_user_id=super_admin.id,
            organization_id=org.id,
            target_type="organization",
            target_id=org.id,
            details={"slug": slug, "name": org.name},
        )
        await session.commit()
    except ApiError:
        await session.rollback()
        raise
    await session.refresh(org)
    return org


async def get_organization(
    session: AsyncSession, *, user: User, organization_id: uuid.UUID
) -> Organization:
    """Any member (any role) may read their org; SUPER_ADMIN reads any org
    (platform scope). A non-member gets a generic 403 whether the org
    exists or not; a SUPER_ADMIN asking for a missing org gets 404."""
    if user.is_super_admin:
        # Phase 15 (RLS): a platform read runs under the sentinel.
        from app.rls import set_platform_context

        await set_platform_context(session)
        return await _org_or_404(session, organization_id)
    await require_org_member(session, user.id, organization_id)
    return await _org_or_404(session, organization_id)


async def update_organization(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    name: str | None = None,
    phone: str | None = None,
    address: str | None = None,
    settings: dict | None = None,
) -> Organization:
    """ORG_OWNER / ADMIN only. Only name/phone/address/settings change;
    slug and subscription_status are immutable here."""
    await _require_manage_access(session, user, organization_id)
    # Phase 14: a suspended/cancelled subscription blocks every write.
    await require_writes_allowed(session, organization_id)
    org = await _org_or_404(session, organization_id)
    if name is not None:
        if not name.strip():
            raise ApiError(422, "validation_error", "Name must not be empty.")
        org.name = name.strip()
    if phone is not None:
        org.phone = phone
    if address is not None:
        org.address = address
    if settings is not None:
        org.settings = settings
    await log_audit(
        session,
        action="org.updated",
        actor_user_id=user.id,
        organization_id=org.id,
        target_type="organization",
        target_id=org.id,
        details={},
    )
    await session.commit()
    await session.refresh(org)
    return org


# --- per-grade prices (Phase 17 Step 1b) -----------------------------------

# Grade -> Organization column holding that grade's override price.
_ORG_PRICE_COLUMNS = {
    "prep1": "price_prep1_piasters",
    "prep2": "price_prep2_piasters",
    "prep3": "price_prep3_piasters",
}


async def get_org_pricing(
    session: AsyncSession, *, user: User, organization_id: uuid.UUID
) -> dict:
    """Read the org's per-grade price configuration (GET
    /organizations/{id}/pricing). Dec 12: OWNER only — pricing is
    amounts, supervision never sees it."""
    await _require_owner_access(session, user, organization_id)
    return await org_pricing_out(session, organization_id)


async def update_org_pricing(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    prices: dict[str, int | None],
) -> dict:
    """Set the org's own per-grade student prices (PATCH
    /organizations/{id}/pricing). ORG_OWNER / ADMIN only (same
    gate as get_org_pricing). ``prices`` carries ONLY the grades
    the caller sent (the router passes ``model_fields_set``):
    a value is the new override in integer piasters, ``None``
    CLEARS the override back to the platform default for that
    grade. A set price must be a positive integer (a derived fee
    amount of 0 or less is never valid). Unknown grades are a
    422; a suspended/cancelled subscription blocks the write like
    every other write. Audit event ``org.pricing_updated`` records
    old -> new per grade. Dec 12: OWNER only."""
    await _require_owner_access(session, user, organization_id)
    # Phase 14: a suspended/cancelled subscription blocks every write.
    await require_writes_allowed(session, organization_id)
    org = await _org_or_404(session, organization_id)
    for grade in prices:
        if grade not in _ORG_PRICE_COLUMNS:
            raise ApiError(
                422,
                "validation_error",
                f"grade must be one of {sorted(_ORG_PRICE_COLUMNS)}.",
            )
    changes: dict[str, dict] = {}
    for grade, value in prices.items():
        column = _ORG_PRICE_COLUMNS[grade]
        if value is not None:
            if isinstance(value, bool) or not isinstance(value, int):
                raise ApiError(
                    422,
                    "validation_error",
                    f"price for {grade} must be an integer number "
                    "of piasters.",
                )
            if value <= 0 or value > 100_000_000:
                raise ApiError(
                    422,
                    "validation_error",
                    f"price for {grade} must be greater than 0.",
                )
        old = getattr(org, column)
        if old != value:
            changes[grade] = {"old": old, "new": value}
        setattr(org, column, value)
    await log_audit(
        session,
        action="org.pricing_updated",
        actor_user_id=user.id,
        organization_id=org.id,
        target_type="organization",
        target_id=org.id,
        details={"changes": changes},
    )
    await session.commit()
    await session.refresh(org)
    return await org_pricing_out(session, organization_id)


# --- members ---------------------------------------------------------------

async def list_members(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[dict], int]:
    """ORG_OWNER / ADMIN (or active SUPER_ADMIN support). Returns member
    rows joined with the user record — never a password hash."""
    await _require_manage_access(session, user, organization_id)
    await _org_or_404(session, organization_id)
    total = (
        await session.execute(
            select(func.count())
            .select_from(OrganizationMembership)
            .where(
                OrganizationMembership.organization_id == organization_id
            )
        )
    ).scalar_one()
    rows = (
        await session.execute(
            select(OrganizationMembership, User)
            .join(User, User.id == OrganizationMembership.user_id)
            .where(OrganizationMembership.organization_id == organization_id)
            .order_by(OrganizationMembership.created_at)
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).all()
    items = [
        {
            "user_id": membership.user_id,
            "email": member.email,
            "phone": member.phone,
            "full_name": member.full_name,
            "role": membership.role,
            # Phase 18: the assistant's ONE job (None otherwise).
            "assistant_job": membership.assistant_job,
            "is_active": member.is_active,
                "joined_at": membership.created_at,
        }
        for membership, member in rows
    ]
    return items, total


async def add_member(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    email: str | None = None,
    phone: str | None = None,
    role: str = "STUDENT",
    password: str | None = None,
    full_name: str | None = None,
    # Phase 18: the ONE job for an ASSISTANT account (else None).
    assistant_job: str | None = None,
) -> dict:
    """ORG_OWNER / ADMIN adds a member. Either an existing user (by email)
    or a brand-new user (email + password + full_name). 409 if the user is
    already a member. Only ORGANIZATION_OWNER may grant ORGANIZATION_OWNER.
    Phase 18: `assistant_job` assigns the assistant's one job at
    creation (attendance / grades / fees / all); it is a 422 on any
    other role."""
    caller_membership = await _require_manage_access(session, user, organization_id)
    if role not in ORG_ROLES:
        raise ApiError(422, "validation_error", "Invalid role.")
    if role == "ASSISTANT" and assistant_job not in ASSISTANT_JOBS:
        raise ApiError(
            422,
            "validation_error",
            "An assistant must have exactly one job: attendance, grades, fees, or all.",
        )
    if assistant_job is not None and (
        role != "ASSISTANT" or assistant_job not in ASSISTANT_JOBS
    ):
        raise ApiError(
            422,
            "validation_error",
            "assistant_job is only valid for ASSISTANT members "
            "and must be one of: attendance, grades, fees, all.",
        )
    # Phase 14: adding a member is growth (past_due freezes it,
    # suspended/cancelled blocks it); a new TEACHER also counts
    # against the plan's teacher limit.
    await require_growth_allowed(session, organization_id)
    if role == "TEACHER":
        await check_limit(session, organization_id, "teachers")
    if role == "ASSISTANT":
        # Approved pricing: Silver 2 / Gold 5 / Platinum unlimited.
        await check_limit(session, organization_id, "assistants")
    if role == "ORGANIZATION_OWNER" and caller_membership.role != "ORGANIZATION_OWNER":
        raise ApiError(
            403,
            "forbidden",
            "Only the organization owner can grant the owner role.",
        )
    await _org_or_404(session, organization_id)
    # Phone-first: find existing account by phone, else legacy email.
    from app.auth import user_by_identifier
    from app.contacts import normalize_phone

    identifier = (phone or email or "").strip()
    if not identifier:
        raise ApiError(
            422, "validation_error", "A mobile number is required."
        )
    if phone and normalize_phone(phone) is None:
        raise ApiError(
            422, "validation_error", "A valid mobile number is required."
        )
    existing_user = await user_by_identifier(session, identifier)
    if existing_user is not None and (
        not existing_user.is_active or existing_user.is_super_admin
    ):
        raise ApiError(
            422,
            "validation_error",
            "This account is inactive and cannot be added as a member.",
        )
    if existing_user is not None:
        already = (
            await session.execute(
                select(OrganizationMembership).where(
                    OrganizationMembership.organization_id == organization_id,
                    OrganizationMembership.user_id == existing_user.id,
                )
            )
        ).scalar_one_or_none()
        if already is not None:
            raise ApiError(
                409, "conflict", "This user is already a member."
            )
        membership = OrganizationMembership(
            organization_id=organization_id,
            user_id=existing_user.id,
            role=role,
            assistant_job=assistant_job,
        )
        session.add(membership)
        await log_audit(
            session,
            action="org.member_added",
            actor_user_id=user.id,
            organization_id=organization_id,
            target_type="user",
            target_id=existing_user.id,
            details={"role": role, "assistant_job": assistant_job},
        )
        await session.commit()
        return {
            "user_id": existing_user.id,
            "email": existing_user.email,
            "phone": existing_user.phone,
            "full_name": existing_user.full_name,
            "role": role,
            "assistant_job": assistant_job,
        }
    if password is None or not (full_name or "").strip():
        raise ApiError(
            422,
            "validation_error",
            "No account exists for this phone number; provide password and "
            "full_name to create one.",
        )
    new_user = await register_user(
        session,
        email=email,
        phone=phone,
        password=password,
        full_name=(full_name or '').strip(),
        caller=user,
        organization_id=organization_id,
        role=role,
        assistant_job=assistant_job,
    )
    return {
        "user_id": new_user.id,
        "email": new_user.email,
        "phone": new_user.phone,
        "full_name": new_user.full_name,
        "role": role,
        "assistant_job": assistant_job,
    }


async def change_member_job(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    target_user_id: uuid.UUID,
    new_job: str,
) -> dict:
    """Phase 18: ORG_OWNER / ADMIN changes an assistant's ONE job.
    Nobody may change their own job; the target must be an ASSISTANT
    member (422 otherwise); the job must be a valid value. Changing a
    job is audit-logged under the caller's name."""
    await _require_manage_access(session, user, organization_id)
    if new_job not in ASSISTANT_JOBS:
        raise ApiError(
            422,
            "validation_error",
            "assistant_job must be one of: attendance, grades, fees, all.",
        )
    # Phase 14: a suspended/cancelled subscription blocks every write.
    await require_writes_allowed(session, organization_id)
    if target_user_id == user.id:
        raise ApiError(
            403, "forbidden", "You cannot change your own job."
        )
    membership = await _membership_or_404(
        session, organization_id, target_user_id
    )
    if membership.role != "ASSISTANT":
        raise ApiError(
            422,
            "validation_error",
            "Only an ASSISTANT member has a job to change.",
        )
    old_job = membership.assistant_job
    membership.assistant_job = new_job
    await log_audit(
        session,
        action="org.member_job_changed",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="user",
        target_id=target_user_id,
        details={"old_job": old_job, "new_job": new_job},
    )
    await session.commit()
    target = await session.get(User, target_user_id)
    return {
        "user_id": target_user_id,
        "email": target.email if target else None,
        "full_name": target.full_name if target else None,
        "role": "ASSISTANT",
        "assistant_job": new_job,
    }


async def change_member_role(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    target_user_id: uuid.UUID,
    new_role: str,
) -> dict:
    """ORG_OWNER / ADMIN changes a member's role. Nobody may change their
    own role (rule 6); only ORGANIZATION_OWNER may grant ORGANIZATION_OWNER;
    the last owner cannot be demoted (409)."""
    caller_membership = await _require_manage_access(session, user, organization_id)
    if new_role not in ORG_ROLES:
        raise ApiError(422, "validation_error", "Invalid role.")
    # Phase 14: a suspended/cancelled subscription blocks every write.
    await require_writes_allowed(session, organization_id)
    if target_user_id == user.id:
        raise ApiError(
            403, "forbidden", "You cannot change your own role."
        )
    if (
        new_role == "ORGANIZATION_OWNER"
        and caller_membership.role != "ORGANIZATION_OWNER"
    ):
        raise ApiError(
            403,
            "forbidden",
            "Only the organization owner can grant the owner role.",
        )
    membership = await _membership_or_404(session, organization_id, target_user_id)
    # Last-owner conflict (409) is checked BEFORE the owner-role
    # permission (403): demoting the only owner is impossible for
    # anyone, and the caller (owner/admin member-manager) already
    # sees the member list, so 409 leaks nothing and tells the truth
    # about why the action cannot happen.
    if (
        membership.role == "ORGANIZATION_OWNER"
        and new_role != "ORGANIZATION_OWNER"
        and await _count_owners(session, organization_id) <= 1
    ):
        raise ApiError(
            409,
            "conflict",
            "Cannot demote the last organization owner.",
        )
    if (
        membership.role == "ORGANIZATION_OWNER"
        and caller_membership.role != "ORGANIZATION_OWNER"
    ):
        raise ApiError(
            403,
            "forbidden",
            "Only the organization owner can change an owner's role.",
        )
    if new_role == "ASSISTANT" and membership.role != "ASSISTANT":
        await check_limit(session, organization_id, "assistants")
    if new_role == "TEACHER" and membership.role != "TEACHER":
        await check_limit(session, organization_id, "teachers")
    old_role = membership.role
    membership.role = new_role
    if new_role == "ASSISTANT" and not membership.assistant_job:
        membership.assistant_job = "attendance"
    if old_role in ("STUDENT", "PARENT") and new_role != old_role:
        from sqlalchemy import delete as _delete

        from app.models import GuardianLink, StudentLink

        await session.execute(
            _delete(StudentLink).where(
                StudentLink.organization_id == organization_id,
                StudentLink.user_id == target_user_id,
            )
        )
        await session.execute(
            _delete(GuardianLink).where(
                GuardianLink.organization_id == organization_id,
                GuardianLink.parent_user_id == target_user_id,
            )
        )
    if new_role != "ASSISTANT":
        # Phase 18: a job belongs to an ASSISTANT membership only —
        # leaving a stale job on a TEACHER would silently widen access.
        membership.assistant_job = None
    await log_audit(
        session,
        action="org.member_role_changed",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="user",
        target_id=target_user_id,
        details={"old_role": old_role, "new_role": new_role},
    )
    await session.commit()
    target = await session.get(User, target_user_id)
    return {
        "user_id": target_user_id,
        "email": target.email if target else None,
        "full_name": target.full_name if target else None,
        "role": new_role,
    }


async def remove_member(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    target_user_id: uuid.UUID,
) -> None:
    """ORG_OWNER / ADMIN removes a member. Nobody may remove themselves;
    the last owner cannot be removed (409). Only the membership row is
    deleted — the user account survives (it may belong to other orgs)."""
    caller_membership = await _require_manage_access(
        session, user, organization_id
    )
    # Phase 14: a suspended/cancelled subscription blocks every write.
    await require_writes_allowed(session, organization_id)
    if target_user_id == user.id:
        raise ApiError(
            403, "forbidden", "You cannot remove yourself."
        )
    membership = await _membership_or_404(session, organization_id, target_user_id)
    # Same ordering as change_member_role: last-owner 409 before
    # owner-role 403 — removing the only owner is impossible for
    # anyone, and member-managers already see the member list.
    if (
        membership.role == "ORGANIZATION_OWNER"
        and await _count_owners(session, organization_id) <= 1
    ):
        raise ApiError(
            409,
            "conflict",
            "Cannot remove the last organization owner.",
        )
    if (
        membership.role == "ORGANIZATION_OWNER"
        and caller_membership.role != "ORGANIZATION_OWNER"
    ):
        raise ApiError(
            403,
            "forbidden",
            "Only the organization owner can remove an owner.",
        )
    from sqlalchemy import delete as _delete

    from app.models import GuardianLink, StudentLink

    await session.execute(
        _delete(StudentLink).where(
            StudentLink.organization_id == organization_id,
            StudentLink.user_id == target_user_id,
        )
    )
    await session.execute(
        _delete(GuardianLink).where(
            GuardianLink.organization_id == organization_id,
            GuardianLink.parent_user_id == target_user_id,
        )
    )
    await session.delete(membership)
    await log_audit(
        session,
        action="org.member_removed",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="user",
        target_id=target_user_id,
        details={"role": membership.role},
    )
    await session.commit()


# --- staff-issued password reset (phone-first recovery) -------------------
# The self-service path is the WhatsApp OTP (app/otp.py), which needs
# the org's own WhatsApp connected. When it is not (or the student
# changed numbers), the usable fallback is: an authorized staff member
# issues a one-time reset LINK and hands it to the account holder
# (e.g. on WhatsApp manually). The staff member never learns or sets
# the new password — the holder sets it at /reset-password?token=...
# (existing confirm endpoint; single-use, <=1h, sessions revoked).
#
# Privilege rules (a reset link is account takeover if mis-scoped):
# - Issuer: a REAL membership as ORGANIZATION_OWNER / ADMIN / TEACHER
#   in this org. A SUPER_ADMIN support grant does NOT count — support
#   must never mint credentials for someone else's account.
# - Target: STUDENT / PARENT member of THIS org, active, never the
#   issuer themselves, never a super admin.
# - The password is global, so the target must hold NO staff role
#   (owner/admin/teacher/assistant) in ANY organization — otherwise a
#   teacher in org A could take over a teacher account that happens
#   to be a "parent" in org A. Checked under the platform RLS
#   sentinel, after the issuer is authorized under the org context.
# - Deliberately NOT gated by require_writes_allowed: a suspended
#   subscription must not lock students out of recovery.
# - Every issuance is audit-logged (actor, org, target, role — never
#   the token). Issuing burns earlier unused tokens for the target.

_RESET_ISSUER_ROLES = {"ORGANIZATION_OWNER", "ADMIN", "TEACHER"}
_RESET_TARGET_ROLES = {"STUDENT", "PARENT"}


async def issue_member_password_reset(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    target_user_id: uuid.UUID,
) -> dict:
    """Issue a one-time password-reset link for a student/parent
    member. Returns {reset_token, reset_path, expires_at, role};
    the raw token is shown to the issuer exactly once."""
    # Real membership only: require_org_member does not honor support
    # grants, so a support session gets the generic 403 here.
    caller_membership = await require_org_member(
        session, user.id, organization_id
    )
    if caller_membership.role not in _RESET_ISSUER_ROLES:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission for this organization.",
        )
    if target_user_id == user.id:
        raise ApiError(
            403,
            "forbidden",
            "Use change-password for your own account.",
        )
    membership = await _membership_or_404(
        session, organization_id, target_user_id
    )
    if membership.role not in _RESET_TARGET_ROLES:
        raise ApiError(
            403,
            "forbidden",
            "Password reset links can only be issued for students "
            "and parents.",
        )
    target = await session.get(User, target_user_id)
    if target is None or target.is_super_admin:
        raise ApiError(
            403,
            "forbidden",
            "Password reset links can only be issued for students "
            "and parents.",
        )
    if not target.is_active:
        raise ApiError(
            422,
            "validation_error",
            "This account is inactive, so a password reset link cannot be issued.",
        )
    # Cross-org privilege check (see header): under the platform
    # sentinel, list every role the target holds anywhere.
    from app.rls import set_org_context, set_platform_context

    await set_platform_context(session)
    try:
        roles = (
            await session.execute(
                select(OrganizationMembership.role).where(
                    OrganizationMembership.user_id == target_user_id
                )
            )
        ).scalars().all()
    finally:
        # Restore the org context before minting/auditing, so the
        # audit row lands under this org's RLS scope.
        await set_org_context(session, organization_id)
    if not roles or any(r not in _RESET_TARGET_ROLES for r in roles):
        raise ApiError(
            403,
            "forbidden",
            "Password reset links can only be issued for students "
            "and parents.",
        )
    from app.auth import mint_password_reset_token

    raw, expires_at = await mint_password_reset_token(
        session, user=target
    )
    await log_audit(
        session,
        action="auth.password_reset_issued_by_staff",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="user",
        target_id=target_user_id,
        details={
            "role": membership.role,
            "issuer_role": caller_membership.role,
        },
    )
    await session.commit()
    return {
        "reset_token": raw,
        "reset_path": f"/reset-password?token={raw}",
        "expires_at": expires_at,
        "role": membership.role,
    }
