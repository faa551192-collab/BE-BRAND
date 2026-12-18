"""Phase 15 — Row Level Security (RLS) tests.

RLS is Layer 3 defense-in-depth (D-006): the app layer (Layer 1) and
composite FKs (Layer 2) still do the primary scoping. These tests prove
the database itself enforces tenant isolation even when the app layer
is bypassed or buggy:

- RLS is ENABLED and FORCED on every tenant table, with a policy.
- Direct SQL under an org context sees only that org's rows.
- Direct SQL with NO context sees nothing (fail closed).
- Direct SQL under the platform sentinel sees everything (platform
  operations only — the sentinel is never set from a client).
- A query that forgets the org filter (a simulated app bug) still
  returns only the caller's org rows.
- The user context exposes only the caller's own user-keyed rows.
- A session closed through get_session returns a clean connection
  to the pool (no context leaks into the next request).
- The migration is reversible (downgrade + upgrade).

The session fixture runs under the platform sentinel (so the seeding
helpers can insert orgs/memberships/tenant rows); each test below
sets its own context explicitly before asserting.
"""

import asyncio

import pytest
from sqlalchemy import text

from app.rls import (
    clear_rls_context,
    set_org_context,
    set_platform_context,
    set_user_context,
)
from tests.helpers import (
    auth_headers,
    client,  # noqa: F401  (fixture — importing registers it)
    login,
    make_branch,
    make_member,
    make_org,
    make_user,
    org_with_roles,
    unique_email,
)

TENANT_TABLES = [
    "organizations",
    "organization_memberships",
    "students",
    "groups",
    "group_enrollments",
    "attendance_records",
    "exams",
    "exam_results",
    # Phase 17 Step 7 (D-06): homework tables finally have RLS too —
    # the Phase 15 list never included them.
    "homework",
    "homework_submissions",
    "homework_submission_files",
    "fees",
    "payments",
    "learning_materials",
    "student_links",
    "guardian_links",
    "notifications",
    "audit_logs",
    "subscriptions",
    "background_jobs",
    "notification_preferences",
    "notification_deliveries",
    "payment_intents",
    # Phase 17 Step 2: branches is a tenant table too.
    "branches",
    # Phase 17 Step 4: auditable webhook events (org NULL for
    # webhooks that cannot be tied to an org yet).
    "webhook_events",
    # Phase 18: teacher-hub tables (notes, invites, schedules).
    "student_notes",
    "student_invites",
    "group_schedules",
    # Phase 19: built-in MCQ exam tables (questions, answers).
    "exam_questions",
    "exam_answers",
    # Phase 20C: real watch segments per student per lesson.
    "lesson_watch_segments",
    # Phase 21C: revision-quiz drafts + speaking tasks/submissions.
    "revision_quiz_drafts",
    "revision_quiz_draft_questions",
    "speaking_tasks",
    "speaking_submissions",
    # Phase 22A: support inbox (tenant rows). platform_announcements
    # is deliberately NOT here: it holds no tenant rows (no
    # organization_id) — platform-wide, SUPER_ADMIN-only via backend
    # RBAC, same precedent as subscription_plans.
    "support_tickets",
    # Phase 23A smart features tenant tables.
    "push_subscriptions",
    "substitute_delegations",
    "voice_feedback",
    # Phase 23B (§23.6/§23.10): scheduled messages, pre-session
    # alert log. exam_attempts (23A deadline + 23B timing/device,
    # merged) is listed once.
    "scheduled_messages",
    "exam_attempts",
    "pre_session_alerts",
    # Gap-audit: durable uploaded-file bytes (bytea) are tenant rows.
    "stored_files",
    # Retention (Dec 12): homework month closures are tenant rows.
    "homework_month_closures",
    # Dec 12: Vodafone Cash payment claims are tenant rows.
    "payment_claims",
    # Launch blocker: guardian consent rows are tenant rows.
    "guardian_consents",
    # Dec 13 money audit: subscription invoices/receipts.
    "subscription_invoices",
    # Per-org WhatsApp config (encrypted token is a tenant row).
    "organization_whatsapp_configs",
    # Dec 14: paid WhatsApp-automation add-on entitlements.
    "organization_addon_entitlements",
]


@pytest.fixture
async def rls_session(_rls_test_role_url):
    """An AsyncSession connected as the NON-superuser RLS test role
    (see conftest.py). RLS enforcement is only real for a
    non-superuser — a superuser bypasses RLS even when FORCED, which
    is exactly why CI run #197 failed while the same tests passed
    locally. Skips when the role is unavailable. Seeding still uses
    the owner `session` fixture (platform sentinel); this session
    only asserts visibility, so SELECT is enough."""
    if _rls_test_role_url is None:
        pytest.skip(
            "non-superuser RLS test role unavailable: CREATE ROLE needs "
            "a superuser — create it once as superuser, see conftest.py"
        )
    from sqlalchemy.ext.asyncio import create_async_engine

    from app.db import AsyncSessionLocal
    from app.rls import clear_rls_context

    eng = create_async_engine(_rls_test_role_url)
    try:
        async with eng.connect() as conn:
            s = AsyncSessionLocal(bind=conn)
            yield s
            try:
                await s.rollback()
            except Exception:
                pass
            await clear_rls_context(s)
            await s.commit()
            await s.close()
    finally:
        await eng.dispose()


@pytest.mark.asyncio
async def test_rls_enabled_and_forced_on_all_tenant_tables(session):
    """Every tenant table has RLS enabled, FORCED (the app connects as
    the table owner, so plain RLS would not apply), and exactly one
    tenant-isolation policy."""
    rows = (
        await session.execute(
            text(
                "SELECT tablename, rowsecurity, relforcerowsecurity "
                "FROM pg_tables "
                "JOIN pg_class ON pg_class.relname = pg_tables.tablename "
                "WHERE schemaname = 'public' "
                "AND tablename = ANY(:tables)"
            ),
            {"tables": TENANT_TABLES},
        )
    ).all()
    by_table = {r[0]: (r[1], r[2]) for r in rows}
    assert set(by_table) == set(TENANT_TABLES), (
        f"missing tables: {set(TENANT_TABLES) - set(by_table)}"
    )
    for table in TENANT_TABLES:
        enabled, forced = by_table[table]
        assert enabled, f"RLS not enabled on {table}"
        assert forced, f"RLS not FORCED on {table} (owner bypass!)"
    policies = (
        await session.execute(
            text(
                "SELECT tablename FROM pg_policies "
                "WHERE schemaname = 'public' "
                "AND policyname LIKE '%_tenant_isolation'"
            )
        )
    ).scalars().all()
    assert set(policies) == set(TENANT_TABLES), (
        f"missing policies: {set(TENANT_TABLES) - set(policies)}"
    )


async def _seed_two_orgs_with_students(session):
    """Two orgs, each with one student inserted directly. Returns
    (org_a, org_b, student_a_id, student_b_id)."""
    org_a = await make_org(session, name="RLS A")
    org_b = await make_org(session, name="RLS B")
    # Phase 17 Step 2: students carry a NOT NULL branch_id.
    branch_a = await make_branch(session, org=org_a)
    branch_b = await make_branch(session, org=org_b)
    from app.models import Student

    student_a = Student(
        organization_id=org_a.id,
        branch_id=branch_a.id,
        full_name="A Student",
        grade_level="1",
    )
    student_b = Student(
        organization_id=org_b.id,
        branch_id=branch_b.id,
        full_name="B Student",
        grade_level="1",
    )
    session.add(student_a)
    session.add(student_b)
    await session.flush()
    await session.commit()
    return org_a, org_b, student_a.id, student_b.id


async def _student_ids_visible(session):
    rows = (
        await session.execute(text("SELECT id FROM students"))
    ).scalars().all()
    return set(rows)


@pytest.mark.asyncio
async def test_direct_sql_respects_org_context(session, rls_session):
    """Raw SQL (no app layer at all) sees only the org in the
    session context. Asserted through the NON-superuser connection:
    a superuser would bypass RLS and see every org (CI run #197)."""
    org_a, org_b, student_a, student_b = await _seed_two_orgs_with_students(
        session
    )
    await set_org_context(rls_session, org_a.id)
    assert await _student_ids_visible(rls_session) == {student_a}
    await set_org_context(rls_session, org_b.id)
    assert await _student_ids_visible(rls_session) == {student_b}


@pytest.mark.asyncio
async def test_direct_sql_branches_respect_org_context(session, rls_session):
    """Phase 17 Step 2: the branches table is RLS-isolated like the
    other tenant tables — raw SQL under org A's context sees only A's
    branches, and with no context sees none. Asserted through the
    NON-superuser connection (CI run #197)."""
    org_a, org_b, _, _ = await _seed_two_orgs_with_students(session)
    # The seed already created one default branch per org; these are
    # extra non-default branches (a second default would violate the
    # one-default-per-org index).
    branch_a = await make_branch(
        session, org=org_a, name="Branch A", is_default=False
    )
    branch_b = await make_branch(
        session, org=org_b, name="Branch B", is_default=False
    )

    async def _visible_branch_ids(s):
        rows = (
            await s.execute(text("SELECT id FROM branches"))
        ).scalars().all()
        return set(rows)

    await set_org_context(rls_session, org_a.id)
    visible_a = await _visible_branch_ids(rls_session)
    # The seed created one default branch per org, plus "Branch A"
    # here — both of A's, none of B's.
    assert branch_a.id in visible_a and branch_b.id not in visible_a
    await set_org_context(rls_session, org_b.id)
    visible_b = await _visible_branch_ids(rls_session)
    assert branch_b.id in visible_b and branch_a.id not in visible_b
    await clear_rls_context(rls_session)
    assert await _visible_branch_ids(rls_session) == set()


@pytest.mark.asyncio
async def test_direct_sql_no_context_sees_nothing(session, rls_session):
    """Fail closed: a session with no org context sees no tenant rows
    at all — even though rows exist. Asserted through the
    NON-superuser connection (CI run #197)."""
    org_a, org_b, student_a, student_b = await _seed_two_orgs_with_students(
        session
    )
    await clear_rls_context(rls_session)
    assert await _student_ids_visible(rls_session) == set()


@pytest.mark.asyncio
async def test_direct_sql_platform_sentinel_sees_all(session, rls_session):
    """The platform sentinel (server-side only) sees every org's rows
    — this is what platform operations use. Asserted through the
    NON-superuser connection, so it proves the sentinel (not a
    superuser bypass) is what opens the visibility."""
    org_a, org_b, student_a, student_b = await _seed_two_orgs_with_students(
        session
    )
    await set_platform_context(rls_session)
    # Filter by this test's orgs: earlier tests in this file created
    # their own students in the shared test DB, and the sentinel
    # legitimately sees all of them.
    rows = (
        await rls_session.execute(
            text(
                "SELECT id FROM students WHERE organization_id IN "
                "(:a, :b)"
            ),
            {"a": str(org_a.id), "b": str(org_b.id)},
        )
    ).scalars().all()
    assert set(rows) == {student_a, student_b}


@pytest.mark.asyncio
async def test_simulated_app_bug_still_isolated(session, rls_session):
    """The app bug that RLS exists for: a query that FORGOT the
    organization filter. Under org A's context it must still return
    only A's rows — the database, not the app, enforces it. Asserted
    through the NON-superuser connection (CI run #197)."""
    org_a, org_b, student_a, student_b = await _seed_two_orgs_with_students(
        session
    )
    await set_org_context(rls_session, org_a.id)
    # No WHERE clause at all — the exact query a buggy service
    # function would run.
    rows = (
        await rls_session.execute(text("SELECT id FROM students"))
    ).scalars().all()
    assert set(rows) == {student_a}


@pytest.mark.asyncio
async def test_user_context_exposes_only_own_memberships(session, rls_session):
    """With only a user context (no org), the caller sees their own
    membership rows and nothing else — not other users' memberships,
    and not tenant rows that need an org. Asserted through the
    NON-superuser connection (CI run #197)."""
    org_a = await make_org(session, name="RLS UserCtx")
    user_a = await make_user(session, email=unique_email("rls-a"))
    user_b = await make_user(session, email=unique_email("rls-b"))
    await make_member(session, org=org_a, user=user_a, role="ADMIN")
    await make_member(session, org=org_a, user=user_b, role="TEACHER")
    await clear_rls_context(rls_session)
    await set_user_context(rls_session, user_a.id)
    mine = (
        await rls_session.execute(
            text("SELECT user_id FROM organization_memberships")
        )
    ).scalars().all()
    assert mine == [user_a.id]
    # Tenant rows still need an org context.
    assert await _student_ids_visible(rls_session) == set()


@pytest.mark.asyncio
async def test_null_org_audit_insert_with_no_context(session):
    """Regression (found by the login flow): SQLAlchemy inserts with
    INSERT ... RETURNING, and PostgreSQL checks the USING clause for
    the returned row. A login audit event — no org, no user context
    yet — must be insertable, or every login fails."""
    from app.audit import log_audit

    user = await make_user(session, email=unique_email("audit"))
    await clear_rls_context(session)
    row = await log_audit(
        session,
        action="auth.login",
        actor_user_id=user.id,
        target_type="user",
        target_id=user.id,
        details={},
    )
    await session.flush()
    assert row.id is not None


@pytest.mark.asyncio
async def test_pool_hygiene_after_session_close(session):
    """A session closed through get_session returns a clean connection
    to the pool: the next request on a reused connection must NOT see
    the previous request's org."""
    from app.db import get_session

    org_a = await make_org(session, name="RLS Pool")
    gen = get_session()
    s = await gen.__anext__()
    await set_org_context(s, org_a.id)
    current = (
        await s.execute(
            text("SELECT current_setting('app.current_org_id', true)")
        )
    ).scalar_one()
    assert current == str(org_a.id)
    # Close: get_session's finally clears the context first.
    try:
        await gen.__anext__()
    except StopAsyncIteration:
        pass
    gen2 = get_session()
    s2 = await gen2.__anext__()
    try:
        current2 = (
            await s2.execute(
                text("SELECT current_setting('app.current_org_id', true)")
            )
        ).scalar_one()
        assert current2 == "", f"RLS context leaked into the next session: {current2!r}"
    finally:
        try:
            await gen2.__anext__()
        except StopAsyncIteration:
            pass


@pytest.mark.asyncio
async def test_http_cross_org_still_403_with_rls(session, client):
    """End-to-end: with RLS on, the app still returns 403 (not an
    empty list, not a 500) when org B's owner reads org A's student,
    and A's data is unchanged."""
    ctx = await org_with_roles(session, client)
    org_a = ctx["org"]
    tokens_a = ctx["tokens"]
    tokens_b = ctx["tokens_b"]
    from tests.helpers import make_student_via_api

    student = await make_student_via_api(client, tokens_a, org_a.id)
    r = await client.get(
        f"/api/v1/students/{student['id']}?organization_id={ctx['org_b'].id}",
        headers=auth_headers(tokens_b),
    )
    assert r.status_code == 403, r.text
    # A's data is unchanged.
    r = await client.get(
        f"/api/v1/students/{student['id']}?organization_id={org_a.id}",
        headers=auth_headers(tokens_a["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 200, r.text
    assert r.json()["full_name"] == student["full_name"]


@pytest.mark.asyncio
async def test_migration_downgrade_upgrade_round_trip(session):
    """The Phase 15 migration is reversible: downgrade to the Phase 14
    revision removes the policies/functions, upgrade restores them."""
    from alembic.config import Config

    from alembic import command
    from app.config import settings

    cfg = Config("alembic.ini")
    cfg.set_main_option("sqlalchemy.url", settings.database_url)

    async def _policy_count():
        return (
            await session.execute(
                text(
                    "SELECT count(*) FROM pg_policies "
                    "WHERE schemaname = 'public' "
                    "AND policyname LIKE '%_tenant_isolation'"
                )
            )
        ).scalar_one()

    assert await _policy_count() == len(TENANT_TABLES)
    # Downgrading past phonelogin0001 re-tightens email NOT NULL and
    # fails loudly by design when phone-only (NULL email) accounts
    # exist — in a full-suite run earlier files create such users.
    # Backfill synthetic unique emails in the TEST db only so the
    # round trip itself is what is being proven (Wave 2A).
    await session.execute(
        text(
            "UPDATE users SET email = 'wave2a-' || id || '@example.invalid' "
            "WHERE email IS NULL"
        )
    )
    await session.execute(
        text(
            "UPDATE trial_applications "
            "SET email = 'wave2a-' || id || '@example.invalid' "
            "WHERE email IS NULL"
        )
    )
    await session.commit()
    try:
        # Alembic's env.py runs migrations via asyncio.run, which
        # cannot be called from this test's running event loop — run
        # the commands in a worker thread instead.
        await asyncio.to_thread(command.downgrade, cfg, "8316f6970259")
        assert await _policy_count() == 0, "policies survived the downgrade"
        await asyncio.to_thread(command.upgrade, cfg, "head")
        assert await _policy_count() == len(TENANT_TABLES), (
            "policies not restored by the upgrade"
        )
    finally:
        # Never leave the test DB downgraded for the tests after us.
        await asyncio.to_thread(command.upgrade, cfg, "head")
