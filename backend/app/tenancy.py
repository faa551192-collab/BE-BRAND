"""Reusable tenant-isolation helpers (Phase 5).

Every tenant-owned row carries `organization_id`. These helpers are the
single place where the isolation rules live, so every later phase inherits
them instead of re-implementing scoping per endpoint:

- The organization always comes from the caller's membership, never from
  the request (API_SPECIFICATION.md §3 rule 2, SEC-AUTHZ-03).
- A failed authorization returns the same generic 403 whether the resource
  exists or not (API_SPECIFICATION.md §3 rule 3) — `load_org_row` is the
  one exception that distinguishes "does not exist anywhere" (404) from
  "exists in another organization" (403), because the spec says 404 only
  after the ownership check passes.
- No query against a tenant table ever runs without an organization_id
  filter (`scoped_select`).
"""

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import ApiError
from app.models import OrganizationMembership, User

# Phase 18: the ONE job an assistant account may do. 'all' means the
# teacher assigned every task to this one assistant. Defined here
# (not core.py) so organizations.py and auth.py can use it without
# importing the whole core service.
ASSISTANT_JOBS = {"attendance", "grades", "fees", "all"}


async def find_org_member(
    session: AsyncSession,
    user_id: uuid.UUID,
    organization_id: uuid.UUID,
) -> OrganizationMembership | None:
    """Real membership if present; None lets super-admin support fallback."""
    from app.rls import set_org_context

    await set_org_context(session, organization_id)
    result = await session.execute(
        select(OrganizationMembership).where(
            OrganizationMembership.user_id == user_id,
            OrganizationMembership.organization_id == organization_id,
        )
    )
    return result.scalar_one_or_none()


async def require_org_member(
    session: AsyncSession,
    user_id: uuid.UUID,
    organization_id: uuid.UUID,
) -> OrganizationMembership:
    """Any-role membership of the caller in this organization, else a
    generic 403 (no existence leak)."""
    # Phase 15 (RLS): scope the session to the claimed org BEFORE the
    # membership lookup (same reasoning as require_org_access).
    from app.rls import set_org_context

    await set_org_context(session, organization_id)
    result = await session.execute(
        select(OrganizationMembership).where(
            OrganizationMembership.user_id == user_id,
            OrganizationMembership.organization_id == organization_id,
        )
    )
    membership = result.scalar_one_or_none()
    if membership is None:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission for this organization.",
        )
    return membership


async def require_org_role(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    roles: tuple[str, ...],
) -> OrganizationMembership:
    """Membership with one of ``roles`` in this organization, else a
    generic 403. (Phase D: the async-import endpoint must refuse a
    non-manager BEFORE staging a file or creating a job row.)"""
    membership = await require_org_member(session, user.id, organization_id)
    if membership.role not in roles:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission for this organization.",
        )
    return membership


def scoped_select(model, organization_id: uuid.UUID, *, include_deleted: bool = False):
    """SELECT against a tenant table, always filtered to one organization.

    Every tenant model has `organization_id`; models with soft delete also
    get the `deleted_at IS NULL` filter unless `include_deleted` is set.
    """
    stmt = select(model).where(model.organization_id == organization_id)
    if not include_deleted and hasattr(model, "deleted_at"):
        stmt = stmt.where(model.deleted_at.is_(None))
    return stmt


async def load_org_row(
    session: AsyncSession,
    model,
    row_id: uuid.UUID,
    organization_id: uuid.UUID,
):
    """Load one tenant row by id, enforcing ownership.

    - Row does not exist anywhere -> 404.
    - Row exists but belongs to another organization -> generic 403
      (the caller must not learn it exists).
    - Row belongs to this organization -> the row.

    Phase 15 (RLS): the org context is set first, so the first lookup
    only ever sees this organization's rows. When it finds nothing,
    the 404-vs-403 distinction is preserved with a second lookup
    under the platform sentinel (server-side only, never from a
    client): a row found there exists in another organization (403),
    otherwise it exists nowhere (404). A cross-org row found by the
    sentinel lookup is expunged immediately so it never stays in the
    session's identity map, and the org context is restored before
    returning or raising.
    """
    from app.rls import set_org_context, set_platform_context

    await set_org_context(session, organization_id)
    row = await session.get(model, row_id)
    if row is not None:
        if row.organization_id != organization_id:
            # Unreachable while RLS is on (the row would be hidden),
            # kept as a backstop if RLS is ever disabled.
            raise ApiError(
                403,
                "forbidden",
                "You do not have permission for this resource.",
            )
        return row
    await set_platform_context(session)
    try:
        other = await session.get(model, row_id)
    finally:
        await set_org_context(session, organization_id)
    if other is not None:
        session.expunge(other)
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission for this resource.",
        )
    raise ApiError(404, "not_found", "Resource not found.")
