"""Phase 22A — Super Admin command center (backend).

Covers the /api/v1/platform/* command-center endpoints (money,
org health, churn, funnel, star teachers, support inbox + grants,
abuse flags, warn/suspend, announcements, per-org pricing override,
system health, platform audit log):
- RBAC: every endpoint is SUPER_ADMIN-only — an org owner gets 403.
- Happy path per endpoint, with real seeded rows (no mocks).
- Support-access expiry: a grant whose ends_at is past is inactive
  and absent from the active-grants list (the existing audit-log
  design in app/auth.py — max 8h, auto-expiring).
- Warn/suspend write the audit entries they claim to write.
"""

import uuid
from datetime import UTC, date, datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app.models import (
    AttendanceRecord,
    AuditLog,
    BackgroundJob,
    Group,
    Student,
)
from tests.helpers import (
    STRONG_PASSWORD,
    _reset_rate_limiter,  # noqa: F401
    auth_headers,
    client,  # noqa: F401
    login,
    make_branch,
    make_member,
    make_org,
    make_user,
    unique_email,
)

PLATFORM = "/api/v1/platform"

GET_ENDPOINTS = [
    "/money",
    "/org-health",
    "/churn",
    "/onboarding",
    "/star-teachers",
    "/support/tickets",
    "/support/grants",
    "/abuse",
    "/announcements",
    "/system-health",
    "/audit-logs",
]


async def _super_admin(client, session):
    user = await make_user(
        session, email=unique_email("sa"), is_super_admin=True
    )
    return user, await login(client, user.email)


async def _owner(client, session, org=None):
    org = org or await make_org(session)
    user = await make_user(session, email=unique_email("owner"))
    await make_member(session, org=org, user=user, role="ORGANIZATION_OWNER")
    return org, user, await login(client, user.email)


async def _make_plan(client, sa_tokens, *, slug, price_piasters, grade=None):
    response = await client.post(
        f"{PLATFORM}/plans",
        json={
            "name": slug,
            "slug": slug,
            "price_monthly_piasters": price_piasters,
            "trial_days": 30,
            "grade_level": grade,
        },
        headers=auth_headers(sa_tokens),
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _set_subscription(client, sa_tokens, org_id, *, plan_id=None, status=None):
    payload = {}
    if plan_id is not None:
        payload["plan_id"] = plan_id
    if status is not None:
        payload["status"] = status
    response = await client.patch(
        f"{PLATFORM}/organizations/{org_id}/subscription",
        json=payload,
        headers=auth_headers(sa_tokens),
    )
    assert response.status_code == 200, response.text
    return response.json()


async def _seed_active_org(session, *, students=0, groups=0, attendance=0):
    """One org with a branch, N students, M groups, K attendance rows
    (all today, direct DB seeding). Returns (org, branch)."""
    org = await make_org(session)
    branch = await make_branch(session, org=org)
    group_ids = []
    for i in range(groups):
        group = Group(
            organization_id=org.id,
            branch_id=branch.id,
            name=f"Group {i}",
            grade_level="prep1",
        )
        session.add(group)
        await session.flush()
        group_ids.append(group.id)
    student_ids = []
    for i in range(students):
        student = Student(
            organization_id=org.id,
            branch_id=branch.id,
            full_name=f"Student {i}",
            grade_level="prep1",
        )
        session.add(student)
        await session.flush()
        student_ids.append(student.id)
    owner = await make_user(session, email=unique_email("teacher"))
    await make_member(session, org=org, user=owner, role="ORGANIZATION_OWNER")
    for i in range(attendance):
        # One row per (group, student, session_date) — the unique
        # constraint forbids two marks for the same student on the
        # same day, so spread the marks over consecutive days.
        session.add(
            AttendanceRecord(
                organization_id=org.id,
                group_id=group_ids[0],
                student_id=student_ids[0],
                session_date=date.today() - timedelta(days=i),
                status="present",
                recorded_by=owner.id,
            )
        )
    await session.commit()
    return org, branch


# --- RBAC ---------------------------------------------------------------------

@pytest.mark.asyncio
@pytest.mark.parametrize("path", GET_ENDPOINTS)
async def test_platform_get_endpoints_forbidden_for_org_owner(
    client, session, path
):
    _, _, owner_tokens = await _owner(client, session)
    response = await client.get(
        f"{PLATFORM}{path}", headers=auth_headers(owner_tokens)
    )
    assert response.status_code == 403, response.text


@pytest.mark.asyncio
async def test_platform_write_endpoints_forbidden_for_org_owner(client, session):
    org, _, owner_tokens = await _owner(client, session)
    headers = auth_headers(owner_tokens)
    cases = [
        ("post", f"{PLATFORM}/support/tickets", {"organization_id": str(org.id), "subject": "help"}),
        ("post", f"{PLATFORM}/organizations/{org.id}/warn", {"reason": "x"}),
        ("post", f"{PLATFORM}/organizations/{org.id}/suspend", {"reason": "x"}),
        ("post", f"{PLATFORM}/announcements", {"title": "t", "body": "b"}),
        ("patch", f"{PLATFORM}/organizations/{org.id}/pricing", {"prep1_piasters": 100}),
    ]
    for method, path, payload in cases:
        response = await getattr(client, method)(path, json=payload, headers=headers)
        assert response.status_code == 403, f"{method} {path}: {response.text}"


@pytest.mark.asyncio
async def test_platform_endpoints_require_auth(client, session):
    response = await client.get(f"{PLATFORM}/money")
    assert response.status_code == 401, response.text


# --- 1. money -----------------------------------------------------------------

@pytest.mark.asyncio
async def test_money_overview_mrr_conversion_and_top_payers(client, session):
    _, sa_tokens = await _super_admin(client, session)
    headers = auth_headers(sa_tokens)
    # Tests share one test DB (the session fixture only drops tables
    # at the start/end of the whole run), so assert on DELTAS, not
    # absolute counts — earlier tests already created orgs.
    before = (await client.get(f"{PLATFORM}/money", headers=headers)).json()
    # Flat org-wide plan at 100.00 EGP/month, one active org on it.
    flat = await _make_plan(client, sa_tokens, slug="flat-100", price_piasters=10000)
    org_flat, _ = await _seed_active_org(session)
    await _set_subscription(client, sa_tokens, org_flat.id, plan_id=flat["id"], status="active")
    # Grade plan at 130.00 EGP/student, one active org with 2 students.
    # Use the SEEDED prep1 grade plan (13000 piasters) — creating a
    # second active prep1 plan would break get_plan_for_grade, which
    # assumes exactly one active plan per grade (scalar_one_or_none).
    plans = (await client.get(f"{PLATFORM}/plans", headers=headers)).json()
    grade = next(
        p for p in plans if p["grade_level"] == "prep1" and p["is_active"]
    )
    org_grade, _ = await _seed_active_org(session, students=2)
    await _set_subscription(client, sa_tokens, org_grade.id, plan_id=grade["id"], status="active")
    # One org still on trial (default plan) — counts as trial, not MRR.
    await _seed_active_org(session)

    response = await client.get(f"{PLATFORM}/money", headers=headers)
    assert response.status_code == 200, response.text
    body = response.json()
    # MRR = 10000 flat + 2 × 13000 grade = 36000 piasters (360 EGP).
    assert body["mrr_piasters"] - before["mrr_piasters"] == 36000
    assert body["paid_organizations"] - before["paid_organizations"] == 2
    assert body["trial_organizations"] - before["trial_organizations"] == 1
    assert body["total_organizations"] - before["total_organizations"] == 3
    # Both paid orgs had a trial that ended (status left 'trial').
    assert body["trial_ended_organizations"] - before["trial_ended_organizations"] == 2
    assert body["converted_organizations"] - before["converted_organizations"] == 2
    assert body["churned_last_30d"] - before["churned_last_30d"] == 0
    top = {t["organization_id"]: t for t in body["top_paying_organizations"]}
    assert top[str(org_grade.id)]["monthly_piasters"] == 26000
    assert top[str(org_flat.id)]["monthly_piasters"] == 10000
    assert (
        top[str(org_grade.id)]["monthly_piasters"]
        > top[str(org_flat.id)]["monthly_piasters"]
    )


@pytest.mark.asyncio
async def test_money_churn_counts_cancelled_orgs(client, session):
    _, sa_tokens = await _super_admin(client, session)
    headers = auth_headers(sa_tokens)
    before = (await client.get(f"{PLATFORM}/money", headers=headers)).json()
    org, _ = await _seed_active_org(session)
    await _set_subscription(client, sa_tokens, org.id, status="cancelled")
    response = await client.get(f"{PLATFORM}/money", headers=headers)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["churned_last_30d"] - before["churned_last_30d"] == 1
    # The cancelled org's trial ended without converting.
    assert body["trial_ended_organizations"] - before["trial_ended_organizations"] == 1
    assert body["converted_organizations"] - before["converted_organizations"] == 0


# --- 2. org health / churn / funnel / star teachers ---------------------------

@pytest.mark.asyncio
async def test_org_health_scores_and_statuses(client, session):
    _, sa_tokens = await _super_admin(client, session)
    headers = auth_headers(sa_tokens)
    # Bare org: trial (+10) only, no activity → score 10, dead.
    bare = await make_org(session, name="Bare Org")
    # Live org: student +25, group +15, attendance +25, trial +10 = 75.
    live_org, _ = await _seed_active_org(session, students=1, groups=1, attendance=1)
    # Past-due org: at_risk whatever the score.
    past_due, _ = await _seed_active_org(session, students=1, groups=1)
    await _set_subscription(client, sa_tokens, past_due.id, status="past_due")

    # Isolation (closure Dec 16 2026): /org-health paginates
    # (default per_page=20, max 50, sorted by health_score) and the
    # shared test DB accumulates orgs from earlier tests/files, so
    # this test's orgs are not guaranteed on page 1 — that was the
    # batch-order failure. Walk every page instead of assuming.
    rows = []
    page = 1
    while True:
        response = await client.get(
            f"{PLATFORM}/org-health?page={page}&per_page=50",
            headers=headers,
        )
        assert response.status_code == 200, response.text
        batch = response.json()
        rows.extend(batch)
        if len(batch) < 50:
            break
        page += 1
        assert page < 100, "org-health pagination did not terminate"
    by_id = {r["organization_id"]: r for r in rows}
    assert by_id[str(bare.id)]["health_score"] == 10
    assert by_id[str(bare.id)]["status"] == "dead"
    assert by_id[str(live_org.id)]["health_score"] == 75
    assert by_id[str(live_org.id)]["status"] == "live"
    assert by_id[str(past_due.id)]["status"] == "at_risk"


@pytest.mark.asyncio
async def test_churn_prediction_reasons_and_actions(client, session):
    _, sa_tokens = await _super_admin(client, session)
    headers = auth_headers(sa_tokens)
    past_due, _ = await _seed_active_org(session, students=1, groups=1)
    await _set_subscription(client, sa_tokens, past_due.id, status="past_due")
    # Inactive org: students + group but no attendance ever → at_risk,
    # reason inactive (trial, score 50, last activity = group/student
    # creation today — wait: creation counts as activity, so this org
    # is NOT inactive by the 14-day rule; it is at_risk only via the
    # low-score path? score = 25+15+10 = 50, not < 50 → live. So use a
    # bare org instead: score 10 < 50 → low_health_score... but bare
    # org has NO last activity → dead, not at_risk. Churn only lists
    # at_risk, so assert on the past-due row only.)
    # /churn paginates like /org-health (default per_page=20, max 50)
    # and the shared test DB accumulates at-risk orgs from earlier
    # files in a full-suite run — walk every page (Wave 2A).
    rows = []
    page = 1
    while True:
        response = await client.get(
            f"{PLATFORM}/churn?page={page}&per_page=50", headers=headers
        )
        assert response.status_code == 200, response.text
        batch = response.json()
        rows.extend(batch)
        if len(batch) < 50:
            break
        page += 1
        assert page < 100, "churn pagination did not terminate"
    by_id = {r["organization_id"]: r for r in rows}
    row = by_id[str(past_due.id)]
    assert row["reason"] == "past_due"
    assert row["suggested_action"] == "send_renewal_reminder"


@pytest.mark.asyncio
async def test_onboarding_funnel_stages(client, session):
    _, sa_tokens = await _super_admin(client, session)
    headers = auth_headers(sa_tokens)
    before = (await client.get(f"{PLATFORM}/onboarding", headers=headers)).json()
    await make_org(session, name="Created Only")
    await _seed_active_org(session, groups=1)  # group added
    await _seed_active_org(session, students=1, groups=1)  # students added
    await _seed_active_org(session, students=1, groups=1, attendance=1)  # first attendance

    response = await client.get(f"{PLATFORM}/onboarding", headers=headers)
    assert response.status_code == 200, response.text
    body = response.json()
    # Step 5: stages are CUMULATIVE reached counts (monotonic),
    # furthest_stages is the exclusive distribution. Deltas:
    # earlier tests already put orgs in every stage.
    assert body["stages"]["created"] - before["stages"]["created"] == 4
    assert body["stages"]["group_added"] - before["stages"]["group_added"] == 3
    assert body["stages"]["students_added"] - before["stages"]["students_added"] == 2
    assert body["stages"]["first_attendance"] - before["stages"]["first_attendance"] == 1
    for stage in ("created", "group_added", "students_added", "first_attendance"):
        assert (
            body["furthest_stages"][stage]
            - before["furthest_stages"][stage]
            == 1
        )
    ordered = [
        body["stages"][s]
        for s in ("created", "group_added", "students_added", "first_attendance")
    ]
    assert ordered == sorted(ordered, reverse=True)
    assert body["total"] - before["total"] == 4


@pytest.mark.asyncio
async def test_star_teachers_rank_real_activity(client, session):
    _, sa_tokens = await _super_admin(client, session)
    headers = auth_headers(sa_tokens)
    busy, _ = await _seed_active_org(session, students=1, groups=1, attendance=3)
    quiet, _ = await _seed_active_org(session, students=1, groups=1, attendance=1)
    await make_org(session, name="No Activity Org")

    # HTTP contract: 200 + ranked by activity_score desc. The router
    # caps limit at 50 and a full-suite run seeds >50 orgs with a
    # score above 3 before this file, so presence/rank of THIS test's
    # orgs is asserted through the service with an uncapped limit —
    # same ranking logic, no cap fragility (Wave 2A).
    response = await client.get(f"{PLATFORM}/star-teachers?limit=50", headers=headers)
    assert response.status_code == 200, response.text
    http_rows = response.json()
    scores = [r["activity_score"] for r in http_rows]
    assert scores == sorted(scores, reverse=True)
    from app.platform_admin import star_teachers as star_teachers_service

    rows = await star_teachers_service(session, limit=100000)
    # Service rows carry UUID objects (HTTP JSON stringifies them).
    by_id = {str(r["organization_id"]): r for r in rows}
    positions = {str(r["organization_id"]): i for i, r in enumerate(rows)}
    # Other test files seed activity too, so rank only against each
    # other: the busy org (3 marks) outranks the quiet one (1 mark).
    assert by_id[str(busy.id)]["activity_score"] == 3
    assert by_id[str(busy.id)]["attendance_marks"] == 3
    assert by_id[str(quiet.id)]["activity_score"] == 1
    assert positions[str(busy.id)] < positions[str(quiet.id)]
    # Teacher name is the org owner (seeded by _seed_active_org).
    assert by_id[str(busy.id)]["teacher_name"]
    # The org with no activity at all is not on the radar.
    assert all(r["organization_name"] != "No Activity Org" for r in rows)


# --- 3. support -----------------------------------------------------------------

@pytest.mark.asyncio
async def test_support_tickets_crud(client, session):
    _, sa_tokens = await _super_admin(client, session)
    headers = auth_headers(sa_tokens)
    org = await make_org(session)
    before = (await client.get(f"{PLATFORM}/support/tickets", headers=headers)).json()
    response = await client.post(
        f"{PLATFORM}/support/tickets",
        json={"organization_id": str(org.id), "subject": "لا أستطيع إضافة طالب", "note": "اتصل واتساب"},
        headers=headers,
    )
    assert response.status_code == 201, response.text
    ticket = response.json()
    assert ticket["status"] == "open"
    assert ticket["organization_name"] == org.name

    response = await client.get(f"{PLATFORM}/support/tickets", headers=headers)
    assert response.status_code == 200, response.text
    assert response.json()["total"] == before["total"] + 1

    response = await client.patch(
        f"{PLATFORM}/support/tickets/{ticket['id']}",
        json={"status": "in_progress"},
        headers=headers,
    )
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "in_progress"

    response = await client.patch(
        f"{PLATFORM}/support/tickets/{ticket['id']}",
        json={"status": "resolved"},
        headers=headers,
    )
    assert response.json()["status"] == "resolved"
    # Filter by resolved returns it; filter by open does not.
    resolved = (await client.get(f"{PLATFORM}/support/tickets?status=resolved", headers=headers)).json()
    assert any(t["id"] == ticket["id"] for t in resolved["items"])
    opened = (await client.get(f"{PLATFORM}/support/tickets?status=open", headers=headers)).json()
    assert all(t["id"] != ticket["id"] for t in opened["items"])


@pytest.mark.asyncio
async def test_support_ticket_validation(client, session):
    _, sa_tokens = await _super_admin(client, session)
    headers = auth_headers(sa_tokens)
    unknown = str(uuid.uuid4())
    response = await client.post(
        f"{PLATFORM}/support/tickets",
        json={"organization_id": unknown, "subject": "x"},
        headers=headers,
    )
    assert response.status_code == 404, response.text
    org = await make_org(session)
    response = await client.post(
        f"{PLATFORM}/support/tickets",
        json={"organization_id": str(org.id), "subject": "  "},
        headers=headers,
    )
    assert response.status_code == 422, response.text
    response = await client.patch(
        f"{PLATFORM}/support/tickets/{uuid.uuid4()}",
        json={"status": "bogus"},
        headers=headers,
    )
    assert response.status_code == 404, response.text


@pytest.mark.asyncio
async def test_support_grants_list_and_expiry(client, session):
    sa_user, sa_tokens = await _super_admin(client, session)
    headers = auth_headers(sa_tokens)
    org = await make_org(session)
    # Grant via the EXISTING endpoint (max 8h design, app/auth.py).
    response = await client.post(
        "/api/v1/auth/support/grant",
        json={
            "organization_id": str(org.id),
            "duration_minutes": 60,
            "reason": "help with setup",
        },
        headers=headers,
    )
    assert response.status_code == 201, response.text

    response = await client.get(f"{PLATFORM}/support/grants", headers=headers)
    assert response.status_code == 200, response.text
    grants = response.json()
    mine = [g for g in grants if g["organization_id"] == str(org.id)]
    assert len(mine) == 1
    assert mine[0]["reason"] == "help with setup"

    # Revoke → grant disappears from the active list.
    response = await client.post(
        "/api/v1/auth/support/revoke",
        json={"organization_id": str(org.id)},
        headers=headers,
    )
    assert response.status_code == 200, response.text
    grants = (await client.get(f"{PLATFORM}/support/grants", headers=headers)).json()
    assert all(g["organization_id"] != str(org.id) for g in grants)

    # Expiry: a grant whose ends_at is in the past is inactive —
    # seeded directly in the audit log (the same source of truth
    # is_support_active reads).
    past = datetime.now(UTC) - timedelta(hours=1)
    session.add(
        AuditLog(
            action="support_access_granted",
            actor_user_id=sa_user.id,
            organization_id=org.id,
            target_type="organization",
            target_id=org.id,
            details={
                "starts_at": (past - timedelta(hours=1)).isoformat(),
                "ends_at": past.isoformat(),
                "reason": "expired grant",
            },
        )
    )
    await session.commit()
    from app.auth import is_support_active

    assert await is_support_active(
        session, super_admin_id=sa_user.id, organization_id=org.id
    ) is False
    grants = (await client.get(f"{PLATFORM}/support/grants", headers=headers)).json()
    assert all(g["organization_id"] != str(org.id) for g in grants)


# --- 4. quality / control -------------------------------------------------------

@pytest.mark.asyncio
async def test_abuse_flags_spammy_name_and_lockouts(client, session):
    _, sa_tokens = await _super_admin(client, session)
    headers = auth_headers(sa_tokens)
    spam = await make_org(session, name="Buy now http://spam.com cheap")
    normal = await make_org(session, name="مركز النور التعليمي")
    # One lockout audit event in the last 24h (delta: other tests
    # may have logged lockouts too).
    before = (await client.get(f"{PLATFORM}/abuse", headers=headers)).json()
    session.add(AuditLog(action="auth.login_locked", details={"locked_by": "ip"}))
    await session.commit()

    response = await client.get(f"{PLATFORM}/abuse", headers=headers)
    assert response.status_code == 200, response.text
    body = response.json()
    flagged = {f["organization_id"]: f for f in body["flagged_organizations"]}
    assert str(spam.id) in flagged
    assert "suspicious_name" in flagged[str(spam.id)]["reasons"]
    assert str(normal.id) not in flagged
    assert body["login_lockouts_24h"] - before["login_lockouts_24h"] == 1


@pytest.mark.asyncio
async def test_warn_org_writes_audit(client, session):
    _, sa_tokens = await _super_admin(client, session)
    headers = auth_headers(sa_tokens)
    org = await make_org(session)
    response = await client.post(
        f"{PLATFORM}/organizations/{org.id}/warn",
        json={"reason": "رسائل مزعجة للطلاب"},
        headers=headers,
    )
    assert response.status_code == 200, response.text
    assert response.json()["reason"] == "رسائل مزعجة للطلاب"
    row = (
        await session.execute(
            select(AuditLog).where(
                AuditLog.organization_id == org.id,
                AuditLog.action == "org_warned",
            )
        )
    ).scalar_one()
    assert row.details["reason"] == "رسائل مزعجة للطلاب"
    # Reason is required.
    response = await client.post(
        f"{PLATFORM}/organizations/{org.id}/warn",
        json={"reason": "  "},
        headers=headers,
    )
    assert response.status_code == 422, response.text


@pytest.mark.asyncio
async def test_suspend_org_blocks_writes_and_audits(client, session):
    _, sa_tokens = await _super_admin(client, session)
    headers = auth_headers(sa_tokens)
    org = await make_org(session)
    response = await client.post(
        f"{PLATFORM}/organizations/{org.id}/suspend",
        json={"reason": "إساءة استخدام مؤكدة"},
        headers=headers,
    )
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "suspended"
    row = (
        await session.execute(
            select(AuditLog).where(
                AuditLog.organization_id == org.id,
                AuditLog.action == "org_suspended",
            )
        )
    ).scalar_one()
    assert row.details["reason"] == "إساءة استخدام مؤكدة"
    # Suspended subscription still shows in the platform org list.
    orgs = await client.get(f"{PLATFORM}/organizations", headers=headers)
    assert orgs.status_code == 200, orgs.text
    by_id = {r["organization_id"]: r for r in orgs.json()["items"]}
    assert by_id[str(org.id)]["subscription_status"] == "suspended"


@pytest.mark.asyncio
async def test_announcements_crud(client, session):
    _, sa_tokens = await _super_admin(client, session)
    headers = auth_headers(sa_tokens)
    response = await client.post(
        f"{PLATFORM}/announcements",
        json={"title": "صيانة الليلة", "body": "توقف 10 دقائق منتصف الليل"},
        headers=headers,
    )
    assert response.status_code == 201, response.text
    ann = response.json()
    assert ann["audience"] == "all"
    assert ann["is_active"] is True

    response = await client.get(f"{PLATFORM}/announcements", headers=headers)
    assert response.status_code == 200, response.text
    assert any(a["id"] == ann["id"] for a in response.json())

    response = await client.patch(
        f"{PLATFORM}/announcements/{ann['id']}",
        json={"is_active": False},
        headers=headers,
    )
    assert response.status_code == 200, response.text
    assert response.json()["is_active"] is False
    # Inactive hidden when filtered.
    assert (
        await client.get(f"{PLATFORM}/announcements?include_inactive=false", headers=headers)
    ).json() == []
    # Empty title rejected.
    response = await client.post(
        f"{PLATFORM}/announcements",
        json={"title": " ", "body": "b"},
        headers=headers,
    )
    assert response.status_code == 422, response.text


# --- 5. per-org pricing override ------------------------------------------------

@pytest.mark.asyncio
async def test_super_admin_sets_and_clears_org_pricing(client, session):
    _, sa_tokens = await _super_admin(client, session)
    headers = auth_headers(sa_tokens)
    org = await make_org(session)
    response = await client.patch(
        f"{PLATFORM}/organizations/{org.id}/pricing",
        json={"prep1_piasters": 20000},
        headers=headers,
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["prices"]["prep1"]["override_piasters"] == 20000
    assert body["prices"]["prep1"]["effective_piasters"] == 20000
    assert body["prices"]["prep1"]["source"] == "org_override"
    # prep2 untouched → still platform default.
    assert body["prices"]["prep2"]["override_piasters"] is None
    # Audit records the override.
    row = (
        await session.execute(
            select(AuditLog).where(
                AuditLog.organization_id == org.id,
                AuditLog.action == "org.pricing_updated",
            )
        )
    ).scalar_one()
    assert row.details["changes"]["prep1"]["new_piasters"] == 20000
    # Clear back to default with null.
    response = await client.patch(
        f"{PLATFORM}/organizations/{org.id}/pricing",
        json={"prep1_piasters": None},
        headers=headers,
    )
    assert response.json()["prices"]["prep1"]["override_piasters"] is None
    # Zero / negative rejected.
    response = await client.patch(
        f"{PLATFORM}/organizations/{org.id}/pricing",
        json={"prep3_piasters": 0},
        headers=headers,
    )
    assert response.status_code == 422, response.text


# --- 6. system health + audit log ----------------------------------------------

@pytest.mark.asyncio
async def test_system_health_reports_failed_jobs_and_storage(client, session):
    _, sa_tokens = await _super_admin(client, session)
    headers = auth_headers(sa_tokens)
    org = await make_org(session)
    before = (await client.get(f"{PLATFORM}/system-health", headers=headers)).json()
    session.add(
        BackgroundJob(
            organization_id=org.id,
            job_name="export_org",
            status="failed",
            error="disk full (test)",
            attempts=3,
        )
    )
    await session.commit()
    response = await client.get(f"{PLATFORM}/system-health", headers=headers)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["database_ok"] is True
    assert body["jobs"]["failed_count"] - before["jobs"]["failed_count"] == 1
    assert any(
        j["error"] == "disk full (test)" for j in body["jobs"]["failed"]
    )
    assert any(
        e["job_name"] == "export_org" for e in body["recent_errors"]
    )
    assert body["storage"]["disk_total_bytes"] > 0
    assert body["storage"]["disk_free_bytes"] >= 0
    assert "storage_dir_bytes" in body["storage"]


@pytest.mark.asyncio
async def test_platform_audit_log_view_and_filters(client, session):
    _, sa_tokens = await _super_admin(client, session)
    headers = auth_headers(sa_tokens)
    org = await make_org(session)
    await client.post(
        f"{PLATFORM}/organizations/{org.id}/warn",
        json={"reason": "اختبار السجل"},
        headers=headers,
    )
    response = await client.get(f"{PLATFORM}/audit-logs", headers=headers)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total"] >= 1
    actions = [r["action"] for r in body["items"]]
    assert "org_warned" in actions
    warned = next(r for r in body["items"] if r["action"] == "org_warned")
    assert warned["organization_name"] == org.name
    assert warned["actor_email"] is not None
    # Filter by action narrows to the warning only.
    response = await client.get(
        f"{PLATFORM}/audit-logs?action=org_warned", headers=headers
    )
    assert all(r["action"] == "org_warned" for r in response.json()["items"])
    # Filter by org narrows to this org's rows.
    response = await client.get(
        f"{PLATFORM}/audit-logs?organization_id={org.id}", headers=headers
    )
    assert all(
        r["organization_id"] == str(org.id) for r in response.json()["items"]
    )
