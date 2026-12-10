"""Phase 17 Step 1 — Pricing (backend).

Pins the owner-approved pricing (owner decision Dec 9, 18:45;
docs/PHASE17_STEP1_PRICING.md, DECISION_LOG D-011):
- Grade plans: Prep 1 / Prep 2 at 130 EGP/month per student
  (13000 piasters), Prep 3 at 150 EGP/month per student
  (15000 piasters), each with a 30-day trial.
- Trial is 30 days (1 month free) for every user: the Starter
  default plan and every new org's trial last 30 days, not 14.
- Growth 299 / Pro 599 are retired as defaults (deactivated rows,
  kept for history); orgs on them are not moved automatically.
- The enforcement model is unchanged: a grade plan still gates
  writes by status (suspended blocks everything, past_due freezes
  growth) — only the prices and the trial length changed.
"""

import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import update

from app.errors import ApiError
from app.models import Subscription
from app.subscriptions import (
    get_plan_for_grade,
    grade_price_piasters,
)
from tests.helpers import (
    STRONG_PASSWORD,
    auth_headers,
    client,  # noqa: F401
    login,
    make_student_via_api,
    make_user,
    unique_email,
    _reset_rate_limiter,  # noqa: F401
)


async def _super_admin(client, session):
    user = await make_user(
        session, email=unique_email("sa"), is_super_admin=True
    )
    return user, await login(client, user.email)


async def _org_with_owner(client, session):
    sa, sa_tokens = await _super_admin(client, session)
    owner_email = unique_email("owner")
    response = await client.post(
        "/api/v1/organizations",
        json={
            "name": "Test Center",
            "slug": f"org-{uuid.uuid4().hex[:10]}",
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


async def _subscription(client, owner_tokens, org_id):
    response = await client.get(
        f"/api/v1/organizations/{org_id}/subscription",
        headers=auth_headers(owner_tokens),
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


# --- grade prices -----------------------------------------------------------

@pytest.mark.asyncio
async def test_grade_prices_are_owner_prices(client, session):
    _, sa_tokens = await _super_admin(client, session)
    response = await client.get(
        "/api/v1/platform/plans", headers=auth_headers(sa_tokens)
    )
    assert response.status_code == 200, response.text
    plans = {p["slug"]: p for p in response.json()}
    assert plans["prep1"]["price_monthly_piasters"] == 13000
    assert plans["prep2"]["price_monthly_piasters"] == 13000
    assert plans["prep3"]["price_monthly_piasters"] == 15000
    for slug in ("prep1", "prep2", "prep3"):
        assert plans[slug]["grade_level"] == slug
        assert plans[slug]["trial_days"] == 30
        assert plans[slug]["is_active"] is True
        assert plans[slug]["is_default"] is False
        # Grade plans do not cap head-count (the per-student price is
        # charged through fees/payments, not through a plan limit).
        assert plans[slug]["max_students"] is None
    # The old defaults are retired, not deleted.
    assert plans["growth"]["is_active"] is False
    assert plans["pro"]["is_active"] is False
    assert plans["growth"]["price_monthly_piasters"] == 29900
    assert plans["pro"]["price_monthly_piasters"] == 59900
    # Service-level mapping agrees with the seeded rows.
    assert grade_price_piasters("prep1") == 13000
    assert grade_price_piasters("prep2") == 13000
    assert grade_price_piasters("prep3") == 15000
    with pytest.raises(ApiError) as exc:
        grade_price_piasters("sec1")
    assert exc.value.status_code == 422
    for grade in ("prep1", "prep2", "prep3"):
        plan = await get_plan_for_grade(session, grade)
        assert plan is not None
        assert plan.slug == grade
        assert plan.price_monthly_piasters == grade_price_piasters(grade)
    with pytest.raises(ApiError):
        await get_plan_for_grade(session, "sec1")


@pytest.mark.asyncio
async def test_create_plan_defaults_to_30_day_trial_and_grade(client, session):
    _, sa_tokens = await _super_admin(client, session)
    # No trial_days sent: the default is now 30, not 14.
    response = await client.post(
        "/api/v1/platform/plans",
        json={
            "name": "Prep 2 copy",
            "slug": "prep2-copy",
            "grade_level": "prep2",
            "price_monthly_piasters": 13000,
        },
        headers=auth_headers(sa_tokens),
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["trial_days"] == 30
    assert body["grade_level"] == "prep2"
    # An unknown grade is rejected.
    response = await client.post(
        "/api/v1/platform/plans",
        json={
            "name": "Bad grade",
            "slug": "bad-grade",
            "grade_level": "sec1",
            "price_monthly_piasters": 100,
        },
        headers=auth_headers(sa_tokens),
    )
    assert response.status_code == 422, response.text


# --- 30-day trial -----------------------------------------------------------

@pytest.mark.asyncio
async def test_new_org_trial_lasts_30_days(client, session):
    org, owner_tokens, _ = await _org_with_owner(client, session)
    sub = await _subscription(client, owner_tokens, org["id"])
    assert sub["status"] == "trial"
    assert sub["plan_slug"] == "starter"
    start = datetime.fromisoformat(sub["current_period_start"])
    end = datetime.fromisoformat(sub["trial_ends_at"])
    assert (end - start) == timedelta(days=30)
    assert sub["trial_days_left"] is not None
    assert sub["trial_days_left"] >= 29  # 30 days, minus elapsed time


@pytest.mark.asyncio
async def test_trial_end_math_at_the_30_day_boundary(client, session):
    """A trial ending in 29 days is still a trial; one that ended a
    second ago is effectively past_due (stored status stays trial)."""
    org, owner_tokens, _ = await _org_with_owner(client, session)
    org_id = uuid.UUID(org["id"])
    now = datetime.now(timezone.utc)
    await session.execute(
        update(Subscription)
        .where(Subscription.organization_id == org_id)
        .values(trial_ends_at=now + timedelta(days=29))
    )
    await session.commit()
    sub = await _subscription(client, owner_tokens, org["id"])
    assert sub["effective_status"] == "trial"
    await session.execute(
        update(Subscription)
        .where(Subscription.organization_id == org_id)
        .values(trial_ends_at=now - timedelta(seconds=1))
    )
    await session.commit()
    sub = await _subscription(client, owner_tokens, org["id"])
    assert sub["status"] == "trial"
    assert sub["effective_status"] == "past_due"


# --- enforcement unchanged on a grade plan ----------------------------------

@pytest.mark.asyncio
async def test_grade_plan_org_can_work_and_is_still_gated(client, session):
    org, owner_tokens, sa_tokens = await _org_with_owner(client, session)
    plans = (
        await client.get("/api/v1/platform/plans", headers=auth_headers(sa_tokens))
    ).json()
    prep1 = next(p for p in plans if p["slug"] == "prep1")
    response = await client.patch(
        f"/api/v1/platform/organizations/{org['id']}/subscription",
        json={"plan_id": prep1["id"], "status": "active"},
        headers=auth_headers(sa_tokens),
    )
    assert response.status_code == 200, response.text
    assert response.json()["plan_grade_level"] == "prep1"
    # Unlimited grade plan: students can be created.
    student = await make_student_via_api(
        client, {"ORGANIZATION_OWNER": owner_tokens}, org["id"],
        full_name="Prep 1 Student",
    )
    assert student["grade_level"] == "prep1"
    # Suspended still blocks every write on a grade plan.
    await _set_status(client, sa_tokens, org["id"], "suspended")
    response = await client.post(
        f"/api/v1/students?organization_id={org['id']}",
        json={"full_name": "Blocked", "grade_level": "prep1"},
        headers=auth_headers(owner_tokens),
    )
    assert response.status_code == 403, response.text
    assert response.json()["error"]["code"] == "subscription_suspended"
    # Reads still work.
    response = await client.get(
        f"/api/v1/students?organization_id={org['id']}",
        headers=auth_headers(owner_tokens),
    )
    assert response.status_code == 200, response.text
    assert response.json()["total"] == 1
