"""Tenant-isolation proofs (Phase 5) — the launch-blocking guarantee:
org A cannot read, modify, or delete org B data.

- API level: every org/member endpoint called as an org A user against
  org B returns 403, and org B's data is unchanged after the attempts.
- Service level: the reusable tenancy helpers (load_org_row,
  scoped_select) enforce the same rule on a generic tenant table
  (students) — the pattern all later phases inherit.
- Per-org roles: the same person can be TEACHER in one org and PARENT in
  another; each token only opens its own organization.
"""

import uuid

import pytest

from app.auth import grant_support
from app.errors import ApiError
from app.models import Group, OrganizationMembership, Student
from app.tenancy import load_org_row, scoped_select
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


async def _seed_org(session, *, name, owner_email, teacher_email):
    """One org with an owner, an admin, a teacher, 2 students, 1 group."""
    org = await make_org(session, name=name)
    owner = await make_user(session, email=owner_email)
    admin = await make_user(session, email=unique_email(f"{name}-admin"))
    teacher = await make_user(session, email=teacher_email)
    await make_member(session, org=org, user=owner, role="ORGANIZATION_OWNER")
    await make_member(session, org=org, user=admin, role="ADMIN")
    await make_member(session, org=org, user=teacher, role="TEACHER")
    # Phase 17 Step 2: students/groups carry a NOT NULL branch_id.
    branch = await make_branch(session, org=org)
    students = []
    for i in range(2):
        s = Student(
            organization_id=org.id,
            branch_id=branch.id,
            full_name=f"{name} Student {i}",
            grade_level="prep1",
        )
        session.add(s)
        students.append(s)
    group = Group(
        organization_id=org.id,
        branch_id=branch.id,
        teacher_user_id=teacher.id,
        name=f"{name} Group",
        grade_level="prep1",
    )
    session.add(group)
    await session.flush()
    await session.commit()
    return {
        "org": org,
        "owner": owner,
        "admin": admin,
        "teacher": teacher,
        "students": students,
        "group": group,
    }


async def _two_orgs(session):
    a = await _seed_org(
        session,
        name="TenancyA",
        owner_email=unique_email("ten-a-owner"),
        teacher_email=unique_email("ten-a-teacher"),
    )
    b = await _seed_org(
        session,
        name="TenancyB",
        owner_email=unique_email("ten-b-owner"),
        teacher_email=unique_email("ten-b-teacher"),
    )
    return a, b


async def _snapshot_b(session, b):
    """Org B's observable state, to prove it is untouched later."""
    students = (
        await session.execute(
            scoped_select(Student, b["org"].id).order_by(Student.full_name)
        )
    ).scalars().all()
    members = (
        await session.execute(
            scoped_select(OrganizationMembership, b["org"].id)
        )
    ).scalars().all()
    return {
        "org_name": b["org"].name,
        "student_names": sorted(s.full_name for s in students),
        "member_roles": sorted(
            (str(m.user_id), m.role) for m in members
        ),
    }


# --- API level: org A cannot touch org B -----------------------------------

async def test_cross_org_read_org_denied(client, session):
    a, b = await _two_orgs(session)
    tokens = await login(client, a["owner"].email)
    response = await client.get(
        f"/api/v1/organizations/{b['org'].id}", headers=auth_headers(tokens)
    )
    assert response.status_code == 403


async def test_cross_org_patch_org_denied_and_unchanged(client, session):
    a, b = await _two_orgs(session)
    tokens = await login(client, a["owner"].email)
    response = await client.patch(
        f"/api/v1/organizations/{b['org'].id}",
        json={"name": "Hijacked"},
        headers=auth_headers(tokens),
    )
    assert response.status_code == 403
    # Org B's name is untouched.
    sa = await make_user(session, email=unique_email("sa-x"), is_super_admin=True)
    sa_tokens = await login(client, sa.email)
    check = await client.get(
        f"/api/v1/organizations/{b['org'].id}", headers=auth_headers(sa_tokens)
    )
    assert check.json()["name"] == "TenancyB"


async def test_cross_org_member_endpoints_denied(client, session):
    a, b = await _two_orgs(session)
    before = await _snapshot_b(session, b)
    tokens = await login(client, a["owner"].email)
    base = f"/api/v1/organizations/{b['org'].id}/members"
    assert (await client.get(base, headers=auth_headers(tokens))).status_code == 403
    assert (
        await client.post(
            base,
            json={
                "email": unique_email("intruder"),
                "role": "TEACHER",
                "password": STRONG_PASSWORD,
                "full_name": "Intruder",
            },
            headers=auth_headers(tokens),
        )
    ).status_code == 403
    assert (
        await client.patch(
            f"{base}/{b['teacher'].id}",
            json={"role": "ADMIN"},
            headers=auth_headers(tokens),
        )
    ).status_code == 403
    assert (
        await client.delete(
            f"{base}/{b['teacher'].id}", headers=auth_headers(tokens)
        )
    ).status_code == 403
    # Org B is unchanged: same members, same students, same org name.
    after = await _snapshot_b(session, b)
    assert after == before


async def test_cross_org_create_organization_denied(client, session):
    a, _ = await _two_orgs(session)
    tokens = await login(client, a["owner"].email)
    response = await client.post(
        "/api/v1/organizations",
        json={
            "name": "Sneaky Org",
            "slug": f"sneaky-{uuid.uuid4().hex[:8]}",
            "owner_email": unique_email("sneaky-owner"),
            "owner_password": STRONG_PASSWORD,
            "owner_full_name": "Sneaky",
        },
        headers=auth_headers(tokens),
    )
    assert response.status_code == 403


async def test_super_admin_member_access_needs_support(client, session):
    _, b = await _two_orgs(session)
    sa = await make_user(session, email=unique_email("sa-y"), is_super_admin=True)
    sa_tokens = await login(client, sa.email)
    base = f"/api/v1/organizations/{b['org'].id}/members"
    # Platform scope lets a SUPER_ADMIN read the org itself, but NOT its
    # members (org data, RBAC rule 5) — until a support grant is active.
    assert (
        await client.get(
            f"/api/v1/organizations/{b['org'].id}",
            headers=auth_headers(sa_tokens),
        )
    ).status_code == 200
    assert (await client.get(base, headers=auth_headers(sa_tokens))).status_code == 403
    await grant_support(
        session,
        super_admin=sa,
        organization_id=b["org"].id,
        duration_minutes=60,
        reason="support case",
    )
    assert (await client.get(base, headers=auth_headers(sa_tokens))).status_code == 200


async def test_same_user_different_roles_per_org(client, session):
    a, b = await _two_orgs(session)
    # One person: TEACHER in A, PARENT in B.
    person = await make_user(session, email=unique_email("dual"))
    await make_member(session, org=a["org"], user=person, role="TEACHER")
    await make_member(session, org=b["org"], user=person, role="PARENT")
    tokens = await login(client, person.email)
    # Their token opens both orgs for reading (they are a member of both)...
    assert (
        await client.get(
            f"/api/v1/organizations/{a['org'].id}", headers=auth_headers(tokens)
        )
    ).status_code == 200
    assert (
        await client.get(
            f"/api/v1/organizations/{b['org'].id}", headers=auth_headers(tokens)
        )
    ).status_code == 200
    # ...but the TEACHER role in A grants nothing in B, and vice versa.
    assert (
        await client.get(
            f"/api/v1/organizations/{a['org'].id}/members",
            headers=auth_headers(tokens),
        )
    ).status_code == 403
    assert (
        await client.get(
            f"/api/v1/organizations/{b['org'].id}/members",
            headers=auth_headers(tokens),
        )
    ).status_code == 403


# --- service level: tenancy helpers on a generic tenant table -------------

async def test_load_org_row_allows_own_org(session):
    a, _ = await _two_orgs(session)
    row = await load_org_row(session, Student, a["students"][0].id, a["org"].id)
    assert row.id == a["students"][0].id


async def test_load_org_row_cross_org_is_403_not_404(session):
    a, b = await _two_orgs(session)
    with pytest.raises(ApiError) as exc_info:
        await load_org_row(session, Student, b["students"][0].id, a["org"].id)
    assert exc_info.value.status_code == 403
    # The caller must not learn the row exists: generic message.
    assert "not found" not in exc_info.value.message.lower()


async def test_load_org_row_missing_is_404(session):
    a, _ = await _two_orgs(session)
    with pytest.raises(ApiError) as exc_info:
        await load_org_row(session, Student, uuid.uuid4(), a["org"].id)
    assert exc_info.value.status_code == 404


async def test_scoped_select_never_leaks_other_org(session):
    a, b = await _two_orgs(session)
    rows_a = (
        await session.execute(scoped_select(Student, a["org"].id))
    ).scalars().all()
    rows_b = (
        await session.execute(scoped_select(Student, b["org"].id))
    ).scalars().all()
    assert {r.id for r in rows_a} == {s.id for s in a["students"]}
    assert {r.id for r in rows_b} == {s.id for s in b["students"]}
    assert not ({r.id for r in rows_a} & {r.id for r in rows_b})


async def test_scoped_query_update_cannot_touch_other_org(session):
    """A write scoped to org A must not change org B's rows — the pattern
    every later phase's service layer must follow."""
    from sqlalchemy import update as sa_update

    a, b = await _two_orgs(session)
    target_b = b["students"][0]
    result = await session.execute(
        sa_update(Student)
        .where(Student.organization_id == a["org"].id)
        .where(Student.id == target_b.id)
        .values(full_name="Hijacked Name")
    )
    assert result.rowcount == 0
    await session.commit()
    await session.refresh(target_b)
    assert target_b.full_name == "TenancyB Student 0"
