"""Phase 14 — Subscriptions & Commercial Readiness (backend).

Pins the Phase 14 contract (docs/PHASE14_SUBSCRIPTIONS_COMMERCIAL.md,
DECISION_LOG D-010):
- Plans are configurable data (SUPER_ADMIN manages them). The three
  seeded plans are configurable defaults — Starter (free, trial 30d,
  50 students / 5 groups / 2 teachers / 10 lessons), Growth, Pro
  (unlimited) — not owner-approved final prices. Phase 17 Step 1
  (docs/PHASE17_STEP1_PRICING.md) repriced them: grade plans Prep 1
  / Prep 2 at 130 EGP and Prep 3 at 150 EGP per student per month,
  30-day trial; Growth / Pro are deactivated, Starter stays the
  default trial-entry plan with a 30-day trial.
- Every new org starts on a trial subscription (default plan); orgs
  created before Phase 14 get one lazily on first read.
- Plan limits are enforced on creation (students, groups, teachers,
  video lessons, import) with 422 plan_limit_reached — but ONLY on a
  paid/active plan. Dec 13 owner decision (3,000-student teacher):
  the free trial month is unlimited; limits never block in trial.
- Subscription status gates (all backend-enforced):
  - trial: full writes, no limits. active: full writes, within limits.
  - past_due: growth frozen (422) but operate + pay still allowed.
  - suspended / cancelled: every write 403; reads still work.
  - An expired trial is effectively past_due (computed live).
- Platform administration (plans, subscriptions, stats) is SUPER_ADMIN
  scope; a member of another org gets a generic 403.
"""

import io
import uuid
from datetime import UTC, datetime, timedelta, timezone

import pytest
from sqlalchemy import select, update

from app.models import AuditLog, Subscription
from tests.helpers import (
    STRONG_PASSWORD,
    _reset_rate_limiter,  # noqa: F401
    auth_headers,
    client,  # noqa: F401
    ffmpeg_available,
    login,
    make_group_via_api,
    make_member,
    make_org,
    make_student_via_api,
    make_test_video_bytes,
    make_user,
    org_with_roles,
    unique_email,
)


def _slug() -> str:
    return f"org-{uuid.uuid4().hex[:10]}"


async def _super_admin(client, session):
    user = await make_user(
        session, email=unique_email("sa"), is_super_admin=True
    )
    return user, await login(client, user.email)


async def _org_with_owner(client, session, slug=None):
    """Create an org + owner via the API (auto-trial path)."""
    sa, sa_tokens = await _super_admin(client, session)
    slug = slug or _slug()
    owner_email = unique_email("owner")
    response = await client.post(
        "/api/v1/organizations",
        json={
            "name": "Test Center",
            "slug": slug,
            "phone": "01000000000",
            "address": "Manty",
            "owner_email": owner_email,
            "owner_password": STRONG_PASSWORD,
            "owner_full_name": "Org Owner",
        },
        headers=auth_headers(sa_tokens),
    )
    assert response.status_code == 201, response.text
    org = response.json()
    owner_tokens = await login(client, owner_email)
    return org, owner_tokens, sa_tokens


async def _make_tiny_plan(client, sa_tokens, *, slug, **limits):
    """Create a plan with tiny limits (default: everything unlimited
    unless a limit is passed)."""
    payload = {
        "name": f"Plan {slug}",
        "slug": slug,
        "description": "Test plan",
        "price_monthly_piasters": 100,
        "currency": "EGP",
        "trial_days": 14,
        "max_students": None,
        "max_groups": None,
        "max_teachers": None,
        "max_video_lessons": None,
    }
    payload.update(limits)
    response = await client.post(
        "/api/v1/platform/plans", json=payload, headers=auth_headers(sa_tokens)
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _assign_plan(client, sa_tokens, org_id, plan_id, status=None):
    payload = {"plan_id": str(plan_id)}
    if status is not None:
        payload["status"] = status
    response = await client.patch(
        f"/api/v1/platform/organizations/{org_id}/subscription",
        json=payload,
        headers=auth_headers(sa_tokens),
    )
    assert response.status_code == 200, response.text
    return response.json()


async def _set_status(client, sa_tokens, org_id, status):
    response = await client.patch(
        f"/api/v1/platform/organizations/{org_id}/subscription",
        json={"status": status},
        headers=auth_headers(sa_tokens),
    )
    assert response.status_code == 200, response.text
    return response.json()


async def _subscription(client, tokens, org_id, role="ORGANIZATION_OWNER"):
    response = await client.get(
        f"/api/v1/organizations/{org_id}/subscription",
        headers=auth_headers(tokens[role]),
    )
    assert response.status_code == 200, response.text
    return response.json()


async def _upload(client, tokens, org_id, *, title="Lesson 1", filename="lesson1.mp4"):
    # Phase 17 Step 6: uploads are transcoded with ffmpeg, so the
    # file must be a REAL video — fake bytes are rejected (422).
    return await client.post(
        f"/api/v1/learning-materials/upload?organization_id={org_id}",
        files={"file": (filename, io.BytesIO(make_test_video_bytes()), "video/mp4")},
        data={"title": title},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )


# --- plans -----------------------------------------------------------------

@pytest.mark.asyncio
async def test_seeded_plans_listed_for_super_admin(client, session):
    _, sa_tokens = await _super_admin(client, session)
    response = await client.get(
        "/api/v1/platform/plans", headers=auth_headers(sa_tokens)
    )
    assert response.status_code == 200, response.text
    plans = response.json()
    slugs = {p["slug"] for p in plans}
    assert {"starter", "growth", "pro"} <= slugs
    starter = next(p for p in plans if p["slug"] == "starter")
    assert starter["is_default"] is True
    assert starter["price_monthly_piasters"] == 0
    assert starter["trial_days"] == 30
    # Seed caps stay as data; they do not block during trial (Dec 13).
    assert starter["max_students"] == 50
    assert starter["max_groups"] == 5
    assert starter["max_teachers"] == 2
    assert starter["max_video_lessons"] == 10
    pro = next(p for p in plans if p["slug"] == "pro")
    assert pro["max_students"] is None  # unlimited
    # Phase 17 Step 1: grade plans, Growth / Pro retired as defaults.
    prep1 = next(p for p in plans if p["slug"] == "prep1")
    assert prep1["grade_level"] == "prep1"
    assert prep1["price_monthly_piasters"] == 13000
    assert prep1["trial_days"] == 30
    prep3 = next(p for p in plans if p["slug"] == "prep3")
    assert prep3["grade_level"] == "prep3"
    assert prep3["price_monthly_piasters"] == 15000
    assert prep3["trial_days"] == 30
    growth = next(p for p in plans if p["slug"] == "growth")
    assert growth["is_active"] is False
    assert pro["is_active"] is False


@pytest.mark.asyncio
async def test_platform_endpoints_forbidden_for_org_owner(client, session):
    ctx = await org_with_roles(session, client)
    owner = auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"])
    for url in [
        "/api/v1/platform/plans",
        "/api/v1/platform/stats",
        "/api/v1/platform/organizations",
    ]:
        response = await client.get(url, headers=owner)
        assert response.status_code == 403, (url, response.text)
    response = await client.post(
        "/api/v1/platform/plans",
        json={"name": "Nope", "slug": "nope"},
        headers=owner,
    )
    assert response.status_code == 403, response.text


@pytest.mark.asyncio
async def test_create_plan_and_duplicate_slug_and_negative_price(
    client, session
):
    _, sa_tokens = await _super_admin(client, session)
    plan = await _make_tiny_plan(
        client, sa_tokens, slug="mini", max_students=10
    )
    assert plan["slug"] == "mini"
    assert plan["max_students"] == 10
    assert plan["is_default"] is False
    # Duplicate slug -> 409.
    response = await client.post(
        "/api/v1/platform/plans",
        json={"name": "Mini again", "slug": "mini"},
        headers=auth_headers(sa_tokens),
    )
    assert response.status_code == 409, response.text
    # Negative price -> 422.
    response = await client.post(
        "/api/v1/platform/plans",
        json={"name": "Bad", "slug": "bad", "price_monthly_piasters": -1},
        headers=auth_headers(sa_tokens),
    )
    assert response.status_code == 422, response.text


@pytest.mark.asyncio
async def test_default_plan_swap_and_unset_blocked(client, session):
    _, sa_tokens = await _super_admin(client, session)
    mini = await _make_tiny_plan(client, sa_tokens, slug="mini2")
    # Make mini2 the default: starter loses is_default.
    response = await client.patch(
        f"/api/v1/platform/plans/{mini['id']}",
        json={"is_default": True},
        headers=auth_headers(sa_tokens),
    )
    assert response.status_code == 200, response.text
    assert response.json()["is_default"] is True
    plans = (
        await client.get("/api/v1/platform/plans", headers=auth_headers(sa_tokens))
    ).json()
    starter = next(p for p in plans if p["slug"] == "starter")
    assert starter["is_default"] is False
    # Unsetting the only default is a 409.
    response = await client.patch(
        f"/api/v1/platform/plans/{mini['id']}",
        json={"is_default": False},
        headers=auth_headers(sa_tokens),
    )
    assert response.status_code == 409, response.text
    # Restore starter as the default so later tests (and the seeded
    # state) see the default plan again.
    plans = (
        await client.get("/api/v1/platform/plans", headers=auth_headers(sa_tokens))
    ).json()
    starter = next(p for p in plans if p["slug"] == "starter")
    response = await client.patch(
        f"/api/v1/platform/plans/{starter['id']}",
        json={"is_default": True},
        headers=auth_headers(sa_tokens),
    )
    assert response.status_code == 200, response.text
    assert response.json()["is_default"] is True


@pytest.mark.asyncio
async def test_cannot_deactivate_plan_in_use(client, session):
    org, _, sa_tokens = await _org_with_owner(client, session)
    plans = (
        await client.get("/api/v1/platform/plans", headers=auth_headers(sa_tokens))
    ).json()
    starter = next(p for p in plans if p["slug"] == "starter")
    response = await client.patch(
        f"/api/v1/platform/plans/{starter['id']}",
        json={"is_active": False},
        headers=auth_headers(sa_tokens),
    )
    assert response.status_code == 409, response.text


# --- trial subscription -----------------------------------------------------

@pytest.mark.asyncio
async def test_org_created_via_api_gets_trial_subscription(client, session):
    org, owner_tokens, _ = await _org_with_owner(client, session)
    assert org["subscription_status"] == "trial"
    sub = await _subscription(client, {"ORGANIZATION_OWNER": owner_tokens}, org["id"])
    assert sub["status"] == "trial"
    assert sub["effective_status"] == "trial"
    assert sub["plan_slug"] == "starter"
    assert sub["provider"] == "manual"
    assert sub["trial_days_left"] is not None and sub["trial_days_left"] > 0
    # Dec 13: trial is unlimited — usage reports no effective limit
    # even though the Starter plan row carries 50/5/2/10 caps.
    assert sub["usage"]["students"] == {"used": 0, "limit": None}
    assert sub["usage"]["groups"] == {"used": 0, "limit": None}
    assert sub["usage"]["teachers"] == {"used": 0, "limit": None}
    assert sub["usage"]["video_lessons"] == {"used": 0, "limit": None}


@pytest.mark.asyncio
async def test_lazy_subscription_for_legacy_org(client, session):
    """An org created DB-level (before Phase 14) has no subscription
    row; the first read creates the trial one."""
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    existing = (
        await session.execute(
            select(Subscription).where(
                Subscription.organization_id == org.id
            )
        )
    ).scalar_one_or_none()
    assert existing is None
    sub = await _subscription(client, ctx["tokens"], org.id)
    assert sub["status"] == "trial"
    assert sub["plan_slug"] == "starter"


@pytest.mark.asyncio
async def test_trial_org_full_journey_works(client, session):
    """A trial org can do the whole journey: student, group, enroll,
    attendance, exam, results, fee, payment."""
    org, owner_tokens, _ = await _org_with_owner(client, session)
    ot = {"ORGANIZATION_OWNER": owner_tokens}
    student = await make_student_via_api(
        client, ot, org["id"], full_name="Trial Student"
    )
    group = await make_group_via_api(client, ot, org["id"])
    response = await client.post(
        f"/api/v1/groups/{group['id']}/enrollments?organization_id={org['id']}",
        json={"student_id": student["id"]},
        headers=auth_headers(owner_tokens),
    )
    assert response.status_code == 201, response.text
    response = await client.post(
        f"/api/v1/attendance?organization_id={org['id']}",
        json={
            "group_id": group["id"],
            "session_date": "2026-12-01",
            "records": [{"student_id": student["id"], "status": "present"}],
        },
        headers=auth_headers(owner_tokens),
    )
    assert response.status_code == 201, response.text
    response = await client.post(
        f"/api/v1/exams?organization_id={org['id']}",
        json={
            "group_id": group["id"],
            "title": "Quiz 1",
            "total_marks": 10,
            "exam_date": "2026-12-01",
        },
        headers=auth_headers(owner_tokens),
    )
    assert response.status_code == 201, response.text
    exam = response.json()
    response = await client.post(
        f"/api/v1/exams/{exam['id']}/results?organization_id={org['id']}",
        json={"results": [{"student_id": student["id"], "marks": 9}]},
        headers=auth_headers(owner_tokens),
    )
    assert response.status_code == 201, response.text
    response = await client.post(
        f"/api/v1/fees?organization_id={org['id']}",
        json={"student_id": student["id"], "amount": 15000},
        headers=auth_headers(owner_tokens),
    )
    assert response.status_code == 201, response.text
    fee = response.json()
    response = await client.post(
        f"/api/v1/fees/{fee['id']}/payments?organization_id={org['id']}",
        json={"amount": 15000, "method": "cash"},
        headers=auth_headers(owner_tokens),
    )
    assert response.status_code == 201, response.text


# --- plan limits ------------------------------------------------------------

@pytest.mark.asyncio
async def test_student_limit_enforced(client, session):
    org, owner_tokens, sa_tokens = await _org_with_owner(client, session)
    tiny = await _make_tiny_plan(
        client, sa_tokens, slug="tiny-students", max_students=1
    )
    await _assign_plan(client, sa_tokens, org["id"], tiny["id"], status="active")
    ot = {"ORGANIZATION_OWNER": owner_tokens}
    await make_student_via_api(client, ot, org["id"], full_name="One")
    response = await client.post(
        f"/api/v1/students?organization_id={org['id']}",
        json={"full_name": "Two", "grade_level": "prep1"},
        headers=auth_headers(owner_tokens),
    )
    assert response.status_code == 422, response.text
    body = response.json()["error"]
    assert body["code"] == "plan_limit_reached"
    assert body["details"]["dimension"] == "students"
    assert body["details"]["limit"] == 1
    assert body["details"]["used"] == 1


@pytest.mark.asyncio
async def test_group_limit_enforced(client, session):
    org, owner_tokens, sa_tokens = await _org_with_owner(client, session)
    tiny = await _make_tiny_plan(
        client, sa_tokens, slug="tiny-groups", max_groups=1
    )
    await _assign_plan(client, sa_tokens, org["id"], tiny["id"], status="active")
    ot = {"ORGANIZATION_OWNER": owner_tokens}
    await make_group_via_api(client, ot, org["id"])
    response = await client.post(
        f"/api/v1/groups?organization_id={org['id']}",
        json={"name": "Second", "grade_level": "prep1"},
        headers=auth_headers(owner_tokens),
    )
    assert response.status_code == 422, response.text
    assert response.json()["error"]["code"] == "plan_limit_reached"


@pytest.mark.asyncio
async def test_teacher_limit_enforced_on_add_member(client, session):
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    _, sa_tokens = await _super_admin(client, session)
    # Org already has exactly one TEACHER member.
    tiny = await _make_tiny_plan(
        client, sa_tokens, slug="tiny-teachers", max_teachers=1
    )
    await _assign_plan(client, sa_tokens, org.id, tiny["id"], status="active")
    new_teacher = await make_user(session, email=unique_email("teacher2"))
    response = await client.post(
        f"/api/v1/organizations/{org.id}/members",
        json={
            "email": new_teacher.email,
            "role": "TEACHER",
            "full_name": "Second Teacher",
        },
        headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 422, response.text
    assert response.json()["error"]["code"] == "plan_limit_reached"
    # Adding a non-teacher member is not blocked by the teacher limit.
    new_assistant = await make_user(session, email=unique_email("asst2"))
    response = await client.post(
        f"/api/v1/organizations/{org.id}/members",
        json={
            "email": new_assistant.email,
            "role": "ASSISTANT",
            # ASSISTANT requires exactly one job; stale payload Wave 2A.
            "assistant_job": "all",
            "full_name": "Second Assistant",
        },
        headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 201, response.text


@pytest.mark.asyncio
@pytest.mark.skipif(not ffmpeg_available(), reason="ffmpeg not installed")
async def test_video_lesson_limit_enforced(client, session):
    org, owner_tokens, sa_tokens = await _org_with_owner(client, session)
    tiny = await _make_tiny_plan(
        client, sa_tokens, slug="tiny-lessons", max_video_lessons=1
    )
    await _assign_plan(client, sa_tokens, org["id"], tiny["id"], status="active")
    ot = {"ORGANIZATION_OWNER": owner_tokens}
    response = await _upload(client, ot, org["id"], title="Lesson 1")
    assert response.status_code == 201, response.text
    response = await _upload(client, ot, org["id"], title="Lesson 2")
    assert response.status_code == 422, response.text
    assert response.json()["error"]["code"] == "plan_limit_reached"


@pytest.mark.asyncio
async def test_import_respects_student_limit(client, session):
    org, owner_tokens, sa_tokens = await _org_with_owner(client, session)
    tiny = await _make_tiny_plan(
        client, sa_tokens, slug="tiny-import", max_students=1
    )
    await _assign_plan(client, sa_tokens, org["id"], tiny["id"], status="active")
    csv_bytes = (
        b"full_name,grade_level,phone,parent_phone,notes\n"
        b"Ahmed Ali,prep1,01011111111,01022222222,\n"
        b"Sara Mohamed,prep2,01033333333,01044444444,\n"
    )
    response = await client.post(
        f"/api/v1/students/import?organization_id={org['id']}",
        files={"file": ("students.csv", io.BytesIO(csv_bytes), "text/csv")},
        headers=auth_headers(owner_tokens),
    )
    assert response.status_code == 422, response.text
    assert response.json()["error"]["code"] == "plan_limit_reached"
    # Nothing was created.
    response = await client.get(
        f"/api/v1/students?organization_id={org['id']}",
        headers=auth_headers(owner_tokens),
    )
    assert response.json()["total"] == 0



@pytest.mark.asyncio
async def test_trial_is_unlimited_then_active_enforces(client, session):
    """Dec 13: a teacher in the free month can exceed every plan cap
    (3,000-student centre); the same caps bite once active/paid."""
    org, owner_tokens, sa_tokens = await _org_with_owner(client, session)
    tiny = await _make_tiny_plan(
        client, sa_tokens, slug="tiny-trial", max_students=1, max_groups=1
    )
    # Assign WITHOUT status: org stays in trial.
    await _assign_plan(client, sa_tokens, org["id"], tiny["id"])
    ot = {"ORGANIZATION_OWNER": owner_tokens}
    for i in range(3):  # 3 > max_students=1, still fine in trial
        await make_student_via_api(
            client, ot, org["id"], full_name=f"Trial {i}"
        )
    for i in range(2):  # 2 > max_groups=1
        await make_group_via_api(client, ot, org["id"], name=f"G{i}")
    # Usage reports no effective limit during trial.
    sub = await _subscription(client, ot, org["id"])
    assert sub["effective_status"] == "trial"
    assert sub["usage"]["students"] == {"used": 3, "limit": None}
    # Flip to active (paid): caps now enforce.
    await _set_status(client, sa_tokens, org["id"], "active")
    response = await client.post(
        f"/api/v1/students?organization_id={org['id']}",
        json={"full_name": "One Too Many", "grade_level": "prep1"},
        headers=auth_headers(owner_tokens),
    )
    assert response.status_code == 422, response.text
    assert response.json()["error"]["code"] == "plan_limit_reached"


# --- status gates -----------------------------------------------------------

@pytest.mark.asyncio
async def test_suspended_blocks_all_writes_but_not_reads(client, session):
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    ot = ctx["tokens"]
    student = await make_student_via_api(client, ot, org.id)
    _, sa_tokens = await _super_admin(client, session)
    await _set_status(client, sa_tokens, org.id, "suspended")
    owner = auth_headers(ot["ORGANIZATION_OWNER"])
    # Every write is 403 subscription_suspended.
    response = await client.post(
        f"/api/v1/students?organization_id={org.id}",
        json={"full_name": "Blocked", "grade_level": "prep1"},
        headers=owner,
    )
    assert response.status_code == 403, response.text
    assert response.json()["error"]["code"] == "subscription_suspended"
    response = await client.patch(
        f"/api/v1/students/{student['id']}?organization_id={org.id}",
        json={"full_name": "Blocked Edit"},
        headers=owner,
    )
    assert response.status_code == 403, response.text
    response = await client.post(
        f"/api/v1/groups?organization_id={org.id}",
        json={"name": "Blocked", "grade_level": "prep1"},
        headers=owner,
    )
    assert response.status_code == 403, response.text
    # Reads still work.
    response = await client.get(
        f"/api/v1/students?organization_id={org.id}", headers=owner
    )
    assert response.status_code == 200, response.text
    assert response.json()["total"] == 1


@pytest.mark.asyncio
async def test_cancelled_blocks_writes(client, session):
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    _, sa_tokens = await _super_admin(client, session)
    await _set_status(client, sa_tokens, org.id, "cancelled")
    response = await client.post(
        f"/api/v1/students?organization_id={org.id}",
        json={"full_name": "Blocked", "grade_level": "prep1"},
        headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 403, response.text
    assert response.json()["error"]["code"] == "subscription_suspended"
    # The org column maps cancelled -> suspended (no 'cancelled' value).
    org_row = await client.get(
        f"/api/v1/organizations/{org.id}",
        headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert org_row.json()["subscription_status"] == "suspended"


@pytest.mark.asyncio
async def test_past_due_freezes_growth_but_operate_and_pay_allowed(
    client, session
):
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    ot = ctx["tokens"]
    owner = auth_headers(ot["ORGANIZATION_OWNER"])
    student = await make_student_via_api(client, ot, org.id)
    group = await make_group_via_api(client, ot, org.id)
    response = await client.post(
        f"/api/v1/groups/{group['id']}/enrollments?organization_id={org.id}",
        json={"student_id": student["id"]},
        headers=owner,
    )
    assert response.status_code == 201, response.text
    _, sa_tokens = await _super_admin(client, session)
    await _set_status(client, sa_tokens, org.id, "past_due")
    # Growth is frozen: new student -> 422.
    response = await client.post(
        f"/api/v1/students?organization_id={org.id}",
        json={"full_name": "Frozen", "grade_level": "prep1"},
        headers=owner,
    )
    assert response.status_code == 422, response.text
    assert response.json()["error"]["code"] == "subscription_past_due"
    # But the org can still operate: record attendance.
    response = await client.post(
        f"/api/v1/attendance?organization_id={org.id}",
        json={
            "group_id": group["id"],
            "session_date": "2026-12-01",
            "records": [{"student_id": student["id"], "status": "present"}],
        },
        headers=owner,
    )
    assert response.status_code == 201, response.text
    # And still charge + collect: create a fee and record a payment.
    response = await client.post(
        f"/api/v1/fees?organization_id={org.id}",
        json={"student_id": student["id"], "amount": 15000},
        headers=owner,
    )
    assert response.status_code == 201, response.text
    fee = response.json()
    response = await client.post(
        f"/api/v1/fees/{fee['id']}/payments?organization_id={org.id}",
        json={"amount": 15000, "method": "cash"},
        headers=owner,
    )
    assert response.status_code == 201, response.text


@pytest.mark.asyncio
async def test_expired_trial_is_effectively_past_due(client, session):
    org, owner_tokens, _ = await _org_with_owner(client, session)
    # Move the trial end into the past, directly in the DB.
    await session.execute(
        update(Subscription)
        .where(Subscription.organization_id == uuid.UUID(org["id"]))
        .values(trial_ends_at=datetime.now(UTC) - timedelta(days=1))
    )
    await session.commit()
    sub = await _subscription(
        client, {"ORGANIZATION_OWNER": owner_tokens}, org["id"]
    )
    assert sub["status"] == "trial"  # stored status unchanged
    assert sub["effective_status"] == "past_due"
    response = await client.post(
        f"/api/v1/students?organization_id={org['id']}",
        json={"full_name": "Frozen", "grade_level": "prep1"},
        headers=auth_headers(owner_tokens),
    )
    assert response.status_code == 422, response.text
    assert response.json()["error"]["code"] == "subscription_past_due"


# --- platform administration ------------------------------------------------

@pytest.mark.asyncio
async def test_change_subscription_syncs_org_status_and_audits(
    client, session
):
    org, owner_tokens, sa_tokens = await _org_with_owner(client, session)
    plans = (
        await client.get("/api/v1/platform/plans", headers=auth_headers(sa_tokens))
    ).json()
    prep3 = next(p for p in plans if p["slug"] == "prep3")
    response = await client.patch(
        f"/api/v1/platform/organizations/{org['id']}/subscription",
        json={"plan_id": prep3["id"], "status": "active"},
        headers=auth_headers(sa_tokens),
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["plan_slug"] == "prep3"
    assert body["plan_grade_level"] == "prep3"
    assert body["status"] == "active"
    assert body["usage"]["students"]["limit"] is None  # grade plans: unlimited
    # The org row's cached status is synced.
    org_row = await client.get(
        f"/api/v1/organizations/{org['id']}",
        headers=auth_headers(owner_tokens),
    )
    assert org_row.json()["subscription_status"] == "active"
    # An audit event was written.
    events = (
        await session.execute(
            select(AuditLog).where(
                AuditLog.organization_id == uuid.UUID(org["id"]),
                AuditLog.action == "subscription.changed",
            )
        )
    ).scalars().all()
    assert len(events) == 1
    assert events[0].details["new_status"] == "active"


@pytest.mark.asyncio
async def test_platform_stats_and_orgs_list(client, session):
    ctx = await org_with_roles(session, client)
    _, sa_tokens = await _super_admin(client, session)
    response = await client.get(
        "/api/v1/platform/stats", headers=auth_headers(sa_tokens)
    )
    assert response.status_code == 200, response.text
    stats = response.json()
    assert stats["total_organizations"] >= 2
    assert stats["organizations_by_status"].get("trial", 0) >= 2
    assert stats["total_users"] >= 7
    assert stats["total_plans"] >= 3
    response = await client.get(
        "/api/v1/platform/organizations",
        headers=auth_headers(sa_tokens),
    )
    assert response.status_code == 200, response.text
    page = response.json()
    assert page["total"] >= 2
    names = {row["name"] for row in page["items"]}
    assert {"Center A", "Center B"} <= names
    row_a = next(r for r in page["items"] if r["name"] == "Center A")
    assert row_a["plan_slug"] == "starter"
    assert row_a["subscription_status"] == "trial"
    # Status filter.
    response = await client.get(
        "/api/v1/platform/organizations?status=active",
        headers=auth_headers(sa_tokens),
    )
    assert response.status_code == 200, response.text
    assert all(
        r["subscription_status"] == "active"
        for r in response.json()["items"]
    )


@pytest.mark.asyncio
async def test_cross_org_subscription_isolation(client, session):
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    org_b = ctx["org_b"]
    # Org B's owner cannot read org A's subscription.
    response = await client.get(
        f"/api/v1/organizations/{org.id}/subscription",
        headers=auth_headers(ctx["tokens_b"]),
    )
    assert response.status_code == 403, response.text
    # Org A's owner cannot change any subscription (SUPER_ADMIN only).
    response = await client.patch(
        f"/api/v1/platform/organizations/{org.id}/subscription",
        json={"status": "active"},
        headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 403, response.text
    # Org B's subscription is untouched (still trial).
    sub_b = await _subscription(client, {"ORGANIZATION_OWNER": ctx["tokens_b"]}, org_b.id)
    assert sub_b["effective_status"] == "trial"


@pytest.mark.asyncio
async def test_change_subscription_validation(client, session):
    org, _, sa_tokens = await _org_with_owner(client, session)
    # Unknown status -> 422.
    response = await client.patch(
        f"/api/v1/platform/organizations/{org['id']}/subscription",
        json={"status": "free"},
        headers=auth_headers(sa_tokens),
    )
    assert response.status_code == 422, response.text
    # Unknown plan -> 404.
    response = await client.patch(
        f"/api/v1/platform/organizations/{org['id']}/subscription",
        json={"plan_id": str(uuid.uuid4())},
        headers=auth_headers(sa_tokens),
    )
    assert response.status_code == 404, response.text
    # Unknown org -> 404.
    response = await client.patch(
        f"/api/v1/platform/organizations/{uuid.uuid4()}/subscription",
        json={"status": "active"},
        headers=auth_headers(sa_tokens),
    )
    assert response.status_code == 404, response.text
