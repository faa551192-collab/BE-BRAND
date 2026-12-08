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
from app.models import OrganizationMembership


async def require_org_member(
    session: AsyncSession,
    user_id: uuid.UUID,
    organization_id: uuid.UUID,
) -> OrganizationMembership:
    """Any-role membership of the caller in this organization, else a
    generic 403 (no existence leak)."""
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
    """
    row = await session.get(model, row_id)
    if row is None:
        raise ApiError(404, "not_found", "Resource not found.")
    if row.organization_id != organization_id:
        raise ApiError(
            403,
            "forbidden",
            "You do not have permission for this resource.",
        )
    return row
