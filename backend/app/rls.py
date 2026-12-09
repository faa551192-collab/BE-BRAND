"""Row-Level Security (RLS) context — Phase 15, defense in depth (D-006).

The app's primary isolation is Layer 1 (application scoping in
tenancy.py / core.py) + Layer 2 (composite FKs). RLS is Layer 3: even
if a service function ever forgot an `organization_id` filter, the
database itself only returns rows of the caller's organization.

How it works
------------
PostgreSQL RLS policies (see the Phase 15 migration) read two
session settings:

- ``app.current_org_id`` — the organization the current request acts
  in. Every tenant-table policy requires
  ``organization_id = app_org_id()`` (or the platform sentinel below).
- ``app.current_user_id`` — the authenticated user. User-keyed tables
  (organization_memberships, student_links, guardian_links,
  notifications, audit_logs) additionally allow the user to see their
  OWN rows regardless of the org context, so self-service flows
  (``/me/*``, notification reads, support-grant checks) can resolve
  the caller's links before an org is selected.

The platform sentinel is the all-zero UUID
(``00000000-0000-0000-0000-000000000000``). It is set ONLY by
server-side code for verified SUPER_ADMIN platform operations
(platform stats, plan management, org creation). It is never
accepted from a client.

Session-level, not transaction-local
------------------------------------
The settings are set with ``set_config(..., false)`` (session scope),
so they survive the ``session.commit()`` calls that service functions
make mid-request (a transaction-local setting would vanish on commit
and break the refresh-after-commit flows). Two consequences, both
handled in ``get_session`` (app/db.py) and the test ``session``
fixture — see their comments:

1. One connection per request. An unbound AsyncSession releases its
   pooled connection on every commit and may check out a DIFFERENT
   one for the next transaction, losing the context mid-request.
   Sessions are therefore bound to a single connection for the whole
   request.
2. A clear must be COMMITTED. ``set_config(..., false)`` inside a
   transaction is reverted when that transaction rolls back, and
   ``session.close()`` rolls back any open transaction — so an
   uncommitted clear never sticks and the pooled connection keeps
   the previous request's organization. The close path therefore
   rolls back unfinished work, clears the context, and COMMITS the
   clear before returning the connection to the pool.
   (Found by tests/test_rls.py::test_pool_hygiene_after_session_close
   during Phase 15: the first implementation cleared without
   committing and the next session inherited the sentinel.)

Fail closed: with no context set, ``app_org_id()`` is NULL and every
tenant policy evaluates to false — the query returns no rows instead
of leaking. The policies are created with FORCE ROW LEVEL SECURITY
because the app connects as the table owner, and plain RLS does not
apply to the table owner.
"""

import uuid

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

# The platform sentinel: set only by server-side SUPER_ADMIN platform
# operations. Never accepted from a client, never stored in a row.
PLATFORM_ORG_ID = uuid.UUID("00000000-0000-0000-0000-000000000000")


async def set_user_context(session: AsyncSession, user_id: uuid.UUID) -> None:
    """Set ``app.current_user_id`` for this session (called from
    ``get_current_user`` right after the user is loaded)."""
    await session.execute(
        text("SELECT set_config('app.current_user_id', :value, false)"),
        {"value": str(user_id)},
    )


async def set_org_context(
    session: AsyncSession, organization_id: uuid.UUID
) -> None:
    """Set ``app.current_org_id`` for this session. Called with the
    organization the caller is authorized for — after the membership
    check in ``require_org_access`` / ``require_org_member``, or with
    the claimed org inside ``load_org_row`` (the membership check that
    follows still 403s non-members; RLS only narrows what is visible).
    """
    await session.execute(
        text("SELECT set_config('app.current_org_id', :value, false)"),
        {"value": str(organization_id)},
    )


async def set_platform_context(session: AsyncSession) -> None:
    """Set the org context to the platform sentinel. Only for verified
    SUPER_ADMIN platform operations (platform stats, plans, org
    creation). Never call with a client-supplied value."""
    await set_org_context(session, PLATFORM_ORG_ID)


async def clear_rls_context(session: AsyncSession) -> None:
    """Reset both RLS settings on this session. Called when a session
    is closed (``get_session`` and the test fixture) so a pooled
    connection never carries one request's org/user into the next."""
    await session.execute(
        text("SELECT set_config('app.current_org_id', '', false)")
    )
    await session.execute(
        text("SELECT set_config('app.current_user_id', '', false)")
    )
