"""Branch service (Phase 17 Step 2).

A branch is one physical location of an organization (see
docs/PHASE17_STEP2_BRANCHES.md for the design and D-013). Rules:

- Branches belong to an organization; students and groups each
  belong to exactly one branch (branch_id, composite FK with
  organization_id — a row can never point at another org's branch).
- Memberships stay org-level: there are no branch-scoped roles in
  this step, so every member of the org sees every branch. A branch
  is a label/filter, not a visibility boundary.
- Exactly one default branch per organization (partial unique index
  + the update path unsets the old default first). New students and
  groups created without a branch_id land on the default branch.
- The default branch cannot be deactivated; a deactivated branch
  cannot take new students/groups (422) but keeps its existing rows.
- Branch writes are OWNER/ADMIN (or an active SUPER_ADMIN support
  grant) and are blocked when the subscription is suspended or
  cancelled (require_writes_allowed). There is no plan limit on
  branches — past_due does NOT freeze branch management.
"""

import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit import log_audit
from app.errors import ApiError
from app.models import Branch
from app.organizations import _require_manage_access
from app.subscriptions import require_writes_allowed
from app.tenancy import load_org_row, require_org_member, scoped_select

DEFAULT_BRANCH_NAME = "Main branch"


def _branch_out(branch: Branch) -> dict:
    return {
        "id": branch.id,
        "organization_id": branch.organization_id,
        "name": branch.name,
        "address": branch.address,
        "phone": branch.phone,
        "is_active": branch.is_active,
        "is_default": branch.is_default,
        "created_at": branch.created_at,
        "updated_at": branch.updated_at,
    }


async def get_default_branch(
    session: AsyncSession, organization_id: uuid.UUID
) -> Branch | None:
    """The org's default branch (the active one when several rows
    claim default — impossible through the API, but the partial
    unique index only constrains `is_default`, not `is_active`)."""
    row = (
        await session.execute(
            select(Branch)
            .where(
                Branch.organization_id == organization_id,
                Branch.is_default.is_(True),
            )
            .order_by(Branch.is_active.desc(), Branch.created_at)
            .limit(1)
        )
    ).scalar_one_or_none()
    return row


async def create_default_branch(
    session: AsyncSession, organization_id: uuid.UUID
) -> Branch:
    """Insert the org's default branch (used by org creation and by
    the resolver below when an org has no default — only possible
    for orgs created by direct DB inserts, e.g. in tests, since the
    Step 2 migration backfilled every existing org and org creation
    creates one)."""
    branch = Branch(
        organization_id=organization_id,
        name=DEFAULT_BRANCH_NAME,
        is_active=True,
        is_default=True,
    )
    session.add(branch)
    await session.flush()
    return branch


async def resolve_branch_id(
    session: AsyncSession,
    organization_id: uuid.UUID,
    branch_id: uuid.UUID | None,
) -> uuid.UUID:
    """Validate an explicit branch_id, or resolve the default.

    - Explicit id: must belong to this organization (load_org_row:
      404 when it exists nowhere, generic 403 when it belongs to
      another org) and must be active (422 when deactivated).
    - No id: the org's default branch; one is created on the spot
      when the org has none (see create_default_branch).
    """
    if branch_id is not None:
        branch = await load_org_row(
            session, Branch, branch_id, organization_id
        )
        if not branch.is_active:
            raise ApiError(
                422,
                "validation_error",
                "This branch is deactivated.",
            )
        return branch.id
    default = await get_default_branch(session, organization_id)
    if default is None:
        default = await create_default_branch(session, organization_id)
    return default.id


async def create_branch(
    session: AsyncSession,
    *,
    user,
    organization_id: uuid.UUID,
    name: str,
    address: str | None = None,
    phone: str | None = None,
) -> dict:
    """OWNER/ADMIN only. The first branch of an org becomes its
    default automatically (an org with no branches has no default
    yet); later branches are created non-default."""
    await _require_manage_access(session, user, organization_id)
    await require_writes_allowed(session, organization_id)
    name = name.strip()
    if not name:
        raise ApiError(422, "validation_error", "Name must not be empty.")
    existing_default = await get_default_branch(session, organization_id)
    branch = Branch(
        organization_id=organization_id,
        name=name,
        address=address.strip() if address else None,
        phone=phone.strip() if phone else None,
        is_active=True,
        is_default=existing_default is None,
    )
    session.add(branch)
    await session.flush()
    await log_audit(
        session,
        action="branch.created",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="branch",
        target_id=branch.id,
        details={"name": branch.name, "is_default": branch.is_default},
    )
    await session.commit()
    await session.refresh(branch)
    return _branch_out(branch)


async def list_branches(
    session: AsyncSession,
    *,
    user,
    organization_id: uuid.UUID,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[dict], int]:
    """Any member of the org (any role) may list its branches —
    branches are org structure, not restricted data. Inactive
    branches are included (is_active is on the row) so the UI can
    show them as deactivated."""
    await require_org_member(session, user.id, organization_id)
    total = (
        await session.execute(
            select(func.count())
            .select_from(Branch)
            .where(Branch.organization_id == organization_id)
        )
    ).scalar_one()
    rows = (
        await session.execute(
            scoped_select(Branch, organization_id)
            .order_by(Branch.is_default.desc(), Branch.created_at)
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).scalars().all()
    return [_branch_out(b) for b in rows], total


async def get_branch(
    session: AsyncSession,
    *,
    user,
    organization_id: uuid.UUID,
    branch_id: uuid.UUID,
) -> dict:
    """Any member of the org. Cross-org ids are a generic 403,
    missing ids a 404 (load_org_row)."""
    await require_org_member(session, user.id, organization_id)
    branch = await load_org_row(
        session, Branch, branch_id, organization_id
    )
    return _branch_out(branch)


async def update_branch(
    session: AsyncSession,
    *,
    user,
    organization_id: uuid.UUID,
    branch_id: uuid.UUID,
    name: str | None = None,
    address: str | None = None,
    phone: str | None = None,
    is_default: bool | None = None,
    is_active: bool | None = None,
) -> dict:
    """OWNER/ADMIN only. Setting is_default=true moves the default
    here (the old default is unset in the same transaction — the
    partial unique index allows only one). Deactivating the default
    branch is a 409; make another branch the default first. Passing
    is_active=true reactivates a deactivated branch."""
    await _require_manage_access(session, user, organization_id)
    await require_writes_allowed(session, organization_id)
    branch = await load_org_row(
        session, Branch, branch_id, organization_id
    )
    if is_active is False and branch.is_default:
        raise ApiError(
            409,
            "conflict",
            "Cannot deactivate the default branch. Make another "
            "branch the default first.",
        )
    if name is not None:
        name = name.strip()
        if not name:
            raise ApiError(
                422, "validation_error", "Name must not be empty."
            )
        branch.name = name
    if address is not None:
        branch.address = address.strip() or None
    if phone is not None:
        branch.phone = phone.strip() or None
    if is_default is True and not branch.is_default:
        # Unset the current default first — the partial unique index
        # forbids two defaults per org, and it is checked per
        # statement: flush the unset BEFORE setting the new default,
        # or one batched flush can send the TRUE update first and
        # trip the index (proven by
        # test_default_branch_switch_and_guards).
        current = await get_default_branch(session, organization_id)
        if current is not None and current.id != branch.id:
            current.is_default = False
            await session.flush()
        branch.is_default = True
    elif is_default is False and branch.is_default:
        raise ApiError(
            409,
            "conflict",
            "An organization must have a default branch. Make "
            "another branch the default first.",
        )
    if is_active is not None:
        branch.is_active = is_active
    await log_audit(
        session,
        action="branch.updated",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="branch",
        target_id=branch.id,
        details={},
    )
    await session.commit()
    await session.refresh(branch)
    return _branch_out(branch)


async def deactivate_branch(
    session: AsyncSession,
    *,
    user,
    organization_id: uuid.UUID,
    branch_id: uuid.UUID,
) -> dict:
    """OWNER/ADMIN only. Soft deactivate (is_active=false): the
    branch keeps its students and groups, but no new student/group
    can be created in it. The default branch cannot be deactivated
    (409); an already-deactivated branch is a 409 as well."""
    await _require_manage_access(session, user, organization_id)
    await require_writes_allowed(session, organization_id)
    branch = await load_org_row(
        session, Branch, branch_id, organization_id
    )
    if branch.is_default:
        raise ApiError(
            409,
            "conflict",
            "Cannot deactivate the default branch. Make another "
            "branch the default first.",
        )
    if not branch.is_active:
        raise ApiError(
            409, "conflict", "This branch is already deactivated."
        )
    branch.is_active = False
    await log_audit(
        session,
        action="branch.deactivated",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="branch",
        target_id=branch.id,
        details={"name": branch.name},
    )
    await session.commit()
    await session.refresh(branch)
    return _branch_out(branch)
