"""Step 5 backend fixes (Dec 11 A-to-Z live review).

- Student code auto-generation on creation (+ uniqueness per org,
  teacher-typed code wins) and QR backfill for legacy codeless rows.
- Plan price/trial edit: SUPER_ADMIN only, audit-logged old → new.
- Onboarding funnel: cumulative reached counts, monotonic.
- Sysadmin money clarity: platform SaaS MRR split from student fees
  collected inside orgs; conversion null carries a reason status.
"""

import uuid
from datetime import date

import pytest
from sqlalchemy import select, update

from app.models import AttendanceRecord, AuditLog, Fee, Group, Payment, Student
from tests.helpers import (
    _reset_rate_limiter,  # noqa: F401
    auth_headers,
    client,  # noqa: F401
    login,
    make_branch,
    make_member,
    make_org,
    make_student_via_api,
    make_user,
    org_with_roles,
    unique_email,
)

PLATFORM = "/api/v1/platform"


async def _super_admin(client, session):
    user = await make_user(
        session, email=unique_email("sa"), is_super_admin=True
    )
    return user, await login(client, user.email)


# --- 1. student codes -------------------------------------------------------


@pytest.mark.asyncio
async def test_student_code_auto_generated_unique_per_org(client, session):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    created = [
        await make_student_via_api(
            client, tokens, org.id, full_name=f"Auto {i}"
        )
        for i in range(3)
    ]
    codes = [s["code"] for s in created]
    assert codes == ["1001", "1002", "1003"]
    assert len(set(codes)) == 3
    # A teacher-typed code always wins and does not break the
    # sequence; the next auto code continues after the largest
    # numeric code in the org.
    typed = await make_student_via_api(
        client, tokens, org.id, full_name="Typed", code="42"
    )
    assert typed["code"] == "42"
    nxt = await make_student_via_api(
        client, tokens, org.id, full_name="Next Auto"
    )
    assert nxt["code"] == "1004"
    # Duplicate typed code in the same org is still a 409.
    response = await client.post(
        f"/api/v1/students?organization_id={org.id}",
        json={"full_name": "Copy", "grade_level": "prep1", "code": "42"},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 409, response.text
    # The same auto code in ANOTHER org is fine (per-org uniqueness).
    other = await client.post(
        f"/api/v1/students?organization_id={ctx['org_b'].id}",
        json={"full_name": "Other Org", "grade_level": "prep1"},
        headers=auth_headers(ctx["tokens_b"]),
    )
    assert other.status_code == 201, other.text
    assert other.json()["code"] == "1001"


@pytest.mark.asyncio
async def test_qr_backfills_legacy_codeless_student(client, session):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    student = await make_student_via_api(
        client, tokens, org.id, full_name="Legacy Codeless"
    )
    # Simulate a pre-step-5 row: no code at all.
    await session.execute(
        update(Student)
        .where(Student.id == uuid.UUID(student["id"]))
        .values(code=None)
    )
    await session.commit()
    headers = auth_headers(tokens["ORGANIZATION_OWNER"])
    response = await client.get(
        f"/api/v1/students/{student['id']}/qr?organization_id={org.id}",
        headers=headers,
    )
    assert response.status_code == 200, response.text
    code = response.json()["code"]
    assert code
    # Persisted on the student record, and stable on re-request.
    fetched = await client.get(
        f"/api/v1/students/{student['id']}?organization_id={org.id}",
        headers=headers,
    )
    assert fetched.status_code == 200, fetched.text
    assert fetched.json()["code"] == code
    again = await client.get(
        f"/api/v1/students/{student['id']}/qr?organization_id={org.id}",
        headers=headers,
    )
    assert again.json()["code"] == code


# --- 2. plan price / trial edit ---------------------------------------------


@pytest.mark.asyncio
async def test_plan_price_and_trial_edit_super_admin_only(client, session):
    _, sa_tokens = await _super_admin(client, session)
    slug = f"step5-{uuid.uuid4().hex[:8]}"
    created = await client.post(
        f"{PLATFORM}/plans",
        json={
            "name": slug,
            "slug": slug,
            "price_monthly_piasters": 10000,
            "trial_days": 30,
        },
        headers=auth_headers(sa_tokens),
    )
    assert created.status_code == 201, created.text
    plan = created.json()

    # Non-super-admin (org owner) cannot edit the price.
    ctx = await org_with_roles(session, client)
    denied = await client.patch(
        f"{PLATFORM}/plans/{plan['id']}",
        json={"price_monthly_piasters": 1, "trial_days": 1},
        headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert denied.status_code == 403, denied.text

    # Super admin edits price (piasters) + trial days.
    edited = await client.patch(
        f"{PLATFORM}/plans/{plan['id']}",
        json={"price_monthly_piasters": 12345, "trial_days": 14},
        headers=auth_headers(sa_tokens),
    )
    assert edited.status_code == 200, edited.text
    assert edited.json()["price_monthly_piasters"] == 12345
    assert edited.json()["trial_days"] == 14

    # The edit is audit-logged with old → new values.
    rows = (
        await session.execute(
            select(AuditLog)
            .where(
                AuditLog.action == "plan.updated",
                AuditLog.target_id == uuid.UUID(plan["id"]),
            )
            .order_by(AuditLog.created_at.desc())
        )
    ).scalars().all()
    assert rows, "plan.updated audit row missing"
    details = rows[0].details
    assert details["old_price_monthly_piasters"] == 10000
    assert details["new_price_monthly_piasters"] == 12345
    assert details["old_trial_days"] == 30
    assert details["new_trial_days"] == 14


# --- 3. funnel monotonicity ---------------------------------------------------


async def _seed_org_stage(session, *, groups=0, students=0, attendance=0):
    org = await make_org(session)
    branch = await make_branch(session, org=org)
    group = student = None
    for i in range(groups):
        group = Group(
            organization_id=org.id,
            branch_id=branch.id,
            name=f"G{i}",
            grade_level="prep1",
        )
        session.add(group)
        await session.flush()
    for i in range(students):
        student = Student(
            organization_id=org.id,
            branch_id=branch.id,
            full_name=f"S{i}",
            grade_level="prep1",
        )
        session.add(student)
        await session.flush()
    if attendance:
        owner = await make_user(session, email=unique_email("teacher"))
        await make_member(
            session, org=org, user=owner, role="ORGANIZATION_OWNER"
        )
        session.add(
            AttendanceRecord(
                organization_id=org.id,
                group_id=group.id,
                student_id=student.id,
                session_date=date.today(),
                status="present",
                recorded_by=owner.id,
            )
        )
    await session.commit()
    return org


@pytest.mark.asyncio
async def test_onboarding_funnel_is_cumulative_and_monotonic(
    client, session
):
    _, sa_tokens = await _super_admin(client, session)
    headers = auth_headers(sa_tokens)
    before = (
        await client.get(f"{PLATFORM}/onboarding", headers=headers)
    ).json()
    await make_org(session, name="Step5 Created")
    await _seed_org_stage(session, groups=1)
    await _seed_org_stage(session, groups=1, students=1)
    # The demo shape: one org all the way to first attendance must
    # count in EVERY earlier stage (was 0/0/0/1 before the fix).
    await _seed_org_stage(session, groups=1, students=1, attendance=1)

    body = (
        await client.get(f"{PLATFORM}/onboarding", headers=headers)
    ).json()
    stages = body["stages"]
    ordered = [
        stages[s]
        for s in (
            "created",
            "group_added",
            "students_added",
            "first_attendance",
        )
    ]
    assert ordered == sorted(ordered, reverse=True)
    assert stages["created"] == body["total"]
    deltas = {
        s: stages[s] - before["stages"][s] for s in stages
    }
    assert deltas == {
        "created": 4,
        "group_added": 3,
        "students_added": 2,
        "first_attendance": 1,
    }


# --- 4. money clarity ---------------------------------------------------------


@pytest.mark.asyncio
async def test_money_splits_saas_mrr_from_student_fees(client, session):
    _, sa_tokens = await _super_admin(client, session)
    headers = auth_headers(sa_tokens)
    before = (await client.get(f"{PLATFORM}/money", headers=headers)).json()

    # One student fee collected inside an org: 100.00 EGP.
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    student = await make_student_via_api(
        client, tokens, org.id, full_name="Fee Payer"
    )
    fee = Fee(
        organization_id=org.id,
        student_id=uuid.UUID(student["id"]),
        amount=10000,
    )
    session.add(fee)
    await session.flush()
    session.add(
        Payment(
            organization_id=org.id,
            fee_id=fee.id,
            student_id=uuid.UUID(student["id"]),
            amount=10000,
            method="cash",
            received_by=ctx["users"]["ORGANIZATION_OWNER"].id,
        )
    )
    await session.commit()

    body = (await client.get(f"{PLATFORM}/money", headers=headers)).json()
    # Student fees moved; platform SaaS MRR did not (trial org).
    assert (
        body["student_fees_collected_piasters"]
        - before["student_fees_collected_piasters"]
        == 10000
    )
    assert body["platform_saas_mrr_piasters"] == body["mrr_piasters"]
    assert (
        body["platform_saas_mrr_piasters"]
        - before["platform_saas_mrr_piasters"]
        == 0
    )
    # Conversion: null rate always carries the reason status.
    if body["trial_to_paid_conversion_rate"] is None:
        assert body["trial_to_paid_conversion_status"] == (
            "no_trial_ended_yet"
        )
        assert body["trial_ended_organizations"] == 0
    else:
        assert body["trial_to_paid_conversion_status"] == "ok"

    # Platform stats: same student-fee total under the explicit name.
    stats = (await client.get(f"{PLATFORM}/stats", headers=headers)).json()
    assert (
        stats["student_fees_collected_piasters"]
        == body["student_fees_collected_piasters"]
    )
    assert (
        stats["total_payments_received_piasters"]
        == stats["student_fees_collected_piasters"]
    )
