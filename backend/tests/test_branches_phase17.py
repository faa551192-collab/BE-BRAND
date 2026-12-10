"""Phase 17 Step 2 — Multi-branch support (backend).

Covers docs/PHASE17_STEP2_BRANCHES.md and DECISION_LOG D-013:
- A new org gets one default branch ("Main branch"); branch CRUD
  (OWNER/ADMIN) + list/get (any member) + RBAC (teacher 403,
  cross-org 403, missing branch 404).
- Exactly one default branch per org: switching the default unsets
  the old one; the default cannot be deactivated (409) and cannot
  be unset (409); a deactivated branch cannot take new rows (422).
- Students/groups default to the org's default branch when no
  branch_id is given; an explicit branch_id is validated against
  the org (cross-org 403, missing 404, deactivated 422); the branch
  filter on both lists; branch moves are OWNER/ADMIN only.
- Backfill invariant: an org with no default branch (only possible
  for orgs created by direct DB inserts, e.g. in tests — the
  migration backfilled every real org) gets one auto-created on the
  first student/group create, and the row lands on it.
- Audit events branch.created / branch.updated / branch.deactivated.
"""

import uuid

import pytest
from sqlalchemy import select

from app.models import Branch
from tests.helpers import (
    auth_headers,
    client,  # noqa: F401  (fixture — importing registers it)
    login,
    make_group_via_api,
    make_member,
    make_org,
    make_student_via_api,
    make_user,
    org_with_roles,
    unique_email,
    _reset_rate_limiter,  # noqa: F401
)


def _branches_url(org_id):
    return f"/api/v1/organizations/{org_id}/branches"


async def _make_branch(client, tokens, org_id, **overrides):
    payload = {"name": "Manty branch", "address": "Manty", "phone": "01000000001"}
    payload.update(overrides)
    response = await client.post(
        _branches_url(org_id),
        json=payload,
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _default_branch(session, org_id):
    row = (
        await session.execute(
            select(Branch).where(
                Branch.organization_id == org_id,
                Branch.is_default.is_(True),
            )
        )
    ).scalar_one_or_none()
    return row


@pytest.mark.asyncio
async def test_new_org_created_via_api_gets_default_branch(session, client):
    """Org creation (the real API path) creates one default branch."""
    from tests.test_pricing_phase17 import _org_with_owner

    org, owner_tokens, _ = await _org_with_owner(client, session)
    response = await client.get(
        _branches_url(org["id"]), headers=auth_headers(owner_tokens)
    )
    assert response.status_code == 200, response.text
    page = response.json()
    assert page["total"] == 1
    branch = page["items"][0]
    assert branch["name"] == "Main branch"
    assert branch["is_default"] is True
    assert branch["is_active"] is True


@pytest.mark.asyncio
async def test_branch_crud_as_owner(session, client):
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    tokens = ctx["tokens"]
    # The org_with_roles org was made by direct DB insert, so it has
    # no branch until the first create resolves one.
    branch = await _make_branch(
        client, tokens, org.id, name="Shubra branch", address="Shubra"
    )
    assert branch["organization_id"] == str(org.id)
    # First branch of an org with no default becomes the default.
    assert branch["is_default"] is True
    second = await _make_branch(client, tokens, org.id, name="Second")
    assert second["is_default"] is False
    # Get.
    response = await client.get(
        f"{_branches_url(org.id)}/{branch['id']}",
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 200, response.text
    assert response.json()["name"] == "Shubra branch"
    # Update.
    response = await client.patch(
        f"{_branches_url(org.id)}/{second['id']}",
        json={"name": "Second renamed", "phone": "01099999999"},
        headers=auth_headers(tokens["ADMIN"]),
    )
    assert response.status_code == 200, response.text
    assert response.json()["name"] == "Second renamed"
    assert response.json()["phone"] == "01099999999"
    # List shows both, default first.
    response = await client.get(
        _branches_url(org.id), headers=auth_headers(tokens["TEACHER"])
    )
    assert response.status_code == 200, response.text
    assert response.json()["total"] == 2
    assert response.json()["items"][0]["is_default"] is True


@pytest.mark.asyncio
async def test_branch_create_forbidden_for_teacher_and_cross_org(session, client):
    ctx = await org_with_roles(session, client)
    org, org_b = ctx["org"], ctx["org_b"]
    tokens, tokens_b = ctx["tokens"], ctx["tokens_b"]
    # Teacher: 403.
    response = await client.post(
        _branches_url(org.id),
        json={"name": "Nope"},
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert response.status_code == 403, response.text
    # Assistant: 403.
    response = await client.post(
        _branches_url(org.id),
        json={"name": "Nope"},
        headers=auth_headers(tokens["ASSISTANT"]),
    )
    assert response.status_code == 403, response.text
    # A member of another org: 403 (generic, no leak).
    response = await client.post(
        _branches_url(org.id),
        json={"name": "Nope"},
        headers=auth_headers(tokens_b),
    )
    assert response.status_code == 403, response.text
    # Missing org: the membership check 403s before any 404.
    response = await client.post(
        _branches_url(uuid.uuid4()),
        json={"name": "Nope"},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 403, response.text
    # Missing branch id: 404 for a member.
    response = await client.get(
        f"{_branches_url(org.id)}/{uuid.uuid4()}",
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 404, response.text
    # Another org's branch id: 403, not 404 (no leak).
    other = await _make_branch(client, {"ORGANIZATION_OWNER": tokens_b}, org_b.id, name="Other org")
    response = await client.get(
        f"{_branches_url(org.id)}/{other['id']}",
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 403, response.text


@pytest.mark.asyncio
async def test_default_branch_switch_and_guards(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    owner = auth_headers(tokens["ORGANIZATION_OWNER"])
    first = await _make_branch(client, tokens, org.id, name="First")
    second = await _make_branch(client, tokens, org.id, name="Second")
    assert first["is_default"] is True
    # Switch the default: old default is unset in the same call.
    response = await client.patch(
        f"{_branches_url(org.id)}/{second['id']}",
        json={"is_default": True},
        headers=owner,
    )
    assert response.status_code == 200, response.text
    assert response.json()["is_default"] is True
    response = await client.get(
        f"{_branches_url(org.id)}/{first['id']}", headers=owner
    )
    assert response.json()["is_default"] is False
    # Unsetting the default directly is a 409 (an org must have one).
    response = await client.patch(
        f"{_branches_url(org.id)}/{second['id']}",
        json={"is_default": False},
        headers=owner,
    )
    assert response.status_code == 409, response.text
    # Deactivating the default is a 409.
    response = await client.delete(
        f"{_branches_url(org.id)}/{second['id']}", headers=owner
    )
    assert response.status_code == 409, response.text
    # Deactivating a non-default works; twice is a 409.
    response = await client.delete(
        f"{_branches_url(org.id)}/{first['id']}", headers=owner
    )
    assert response.status_code == 200, response.text
    response = await client.delete(
        f"{_branches_url(org.id)}/{first['id']}", headers=owner
    )
    assert response.status_code == 409, response.text
    # Reactivate via PATCH.
    response = await client.patch(
        f"{_branches_url(org.id)}/{first['id']}",
        json={"is_active": True},
        headers=owner,
    )
    assert response.status_code == 200, response.text
    assert response.json()["is_active"] is True
    # A teacher may not deactivate.
    response = await client.delete(
        f"{_branches_url(org.id)}/{first['id']}",
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert response.status_code == 403, response.text


@pytest.mark.asyncio
async def test_student_defaults_to_default_branch(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    student = await make_student_via_api(client, tokens, org.id)
    assert student["branch_id"] is not None
    default = await _default_branch(session, org.id)
    assert default is not None
    assert student["branch_id"] == str(default.id)
    # The default branch was auto-created for this direct-DB org.
    assert default.name == "Main branch"


@pytest.mark.asyncio
async def test_student_create_with_explicit_branch(session, client):
    ctx = await org_with_roles(session, client)
    org, org_b = ctx["org"], ctx["org_b"]
    tokens, tokens_b = ctx["tokens"], ctx["tokens_b"]
    second = await _make_branch(client, tokens, org.id, name="Second")
    student = await make_student_via_api(
        client, tokens, org.id, branch_id=second["id"]
    )
    assert student["branch_id"] == second["id"]
    # A branch from another org: 403.
    other = await _make_branch(client, {"ORGANIZATION_OWNER": tokens_b}, org_b.id, name="Other")
    response = await client.post(
        f"/api/v1/students?organization_id={org.id}",
        json={
            "full_name": "Cross Org",
            "grade_level": "prep1",
            "branch_id": other["id"],
        },
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 403, response.text
    # A branch that exists nowhere: 404.
    response = await client.post(
        f"/api/v1/students?organization_id={org.id}",
        json={
            "full_name": "Ghost",
            "grade_level": "prep1",
            "branch_id": str(uuid.uuid4()),
        },
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 404, response.text


@pytest.mark.asyncio
async def test_student_create_in_deactivated_branch_is_422(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    owner = auth_headers(tokens["ORGANIZATION_OWNER"])
    # Create a student first: it auto-creates the "Main branch"
    # default, so "Second" below is a real second branch.
    await make_student_via_api(client, tokens, org.id, full_name="Seed")
    second = await _make_branch(client, tokens, org.id, name="Second")
    assert second["is_default"] is False
    response = await client.delete(
        f"{_branches_url(org.id)}/{second['id']}", headers=owner
    )
    assert response.status_code == 200, response.text
    response = await client.post(
        f"/api/v1/students?organization_id={org.id}",
        json={
            "full_name": "Late",
            "grade_level": "prep1",
            "branch_id": second["id"],
        },
        headers=owner,
    )
    assert response.status_code == 422, response.text


@pytest.mark.asyncio
async def test_student_list_branch_filter(session, client):
    ctx = await org_with_roles(session, client)
    org, org_b = ctx["org"], ctx["org_b"]
    tokens, tokens_b = ctx["tokens"], ctx["tokens_b"]
    owner = auth_headers(tokens["ORGANIZATION_OWNER"])
    # Default branch first (auto-created by the first student), then
    # the second branch — otherwise "Second" would become the default.
    await make_student_via_api(
        client, tokens, org.id, full_name="Default Kid"
    )
    second = await _make_branch(client, tokens, org.id, name="Second")
    default = await _default_branch(session, org.id)
    await make_student_via_api(
        client, tokens, org.id, full_name="Second Kid",
        branch_id=second["id"],
    )
    # Filter to the second branch: only its student.
    response = await client.get(
        f"/api/v1/students?organization_id={org.id}"
        f"&branch_id={second['id']}",
        headers=owner,
    )
    assert response.status_code == 200, response.text
    page = response.json()
    assert page["total"] == 1
    assert page["items"][0]["full_name"] == "Second Kid"
    # Filter to the default branch: only its student.
    response = await client.get(
        f"/api/v1/students?organization_id={org.id}"
        f"&branch_id={default.id}",
        headers=owner,
    )
    assert response.json()["total"] == 1
    assert response.json()["items"][0]["full_name"] == "Default Kid"
    # A branch from another org as a filter: 403.
    other = await _make_branch(client, {"ORGANIZATION_OWNER": tokens_b}, org_b.id, name="Other")
    response = await client.get(
        f"/api/v1/students?organization_id={org.id}"
        f"&branch_id={other['id']}",
        headers=owner,
    )
    assert response.status_code == 403, response.text


@pytest.mark.asyncio
async def test_group_branch_create_update_and_filter(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    owner = auth_headers(tokens["ORGANIZATION_OWNER"])
    # Default branch first (auto-created by the first group), then
    # the second branch — otherwise "Second" would become the default.
    group = await make_group_via_api(client, tokens, org.id)
    second = await _make_branch(client, tokens, org.id, name="Second")
    default = await _default_branch(session, org.id)
    assert group["branch_id"] == str(default.id)
    # With branch_id: that branch.
    group_b = await make_group_via_api(
        client, tokens, org.id, name="Second group",
        branch_id=second["id"],
    )
    assert group_b["branch_id"] == second["id"]
    # Filter lists to the second branch.
    response = await client.get(
        f"/api/v1/groups?organization_id={org.id}"
        f"&branch_id={second['id']}",
        headers=owner,
    )
    assert response.status_code == 200, response.text
    assert response.json()["total"] == 1
    assert response.json()["items"][0]["name"] == "Second group"
    # Owner moves a group to the other branch.
    response = await client.patch(
        f"/api/v1/groups/{group['id']}?organization_id={org.id}",
        json={"branch_id": second["id"]},
        headers=owner,
    )
    assert response.status_code == 200, response.text
    assert response.json()["branch_id"] == second["id"]
    # A teacher may not move a group to another branch.
    teacher = auth_headers(tokens["TEACHER"])
    response = await client.patch(
        f"/api/v1/groups/{group_b['id']}?organization_id={org.id}",
        json={"branch_id": str(default.id)},
        headers=teacher,
    )
    assert response.status_code == 403, response.text


@pytest.mark.asyncio
async def test_student_move_branch_owner_only(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    owner = auth_headers(tokens["ORGANIZATION_OWNER"])
    # Default branch first (auto-created by the first student), then
    # the second branch — otherwise "Second" would become the default.
    student = await make_student_via_api(client, tokens, org.id)
    second = await _make_branch(client, tokens, org.id, name="Second")
    default = await _default_branch(session, org.id)
    assert student["branch_id"] == str(default.id)
    response = await client.patch(
        f"/api/v1/students/{student['id']}?organization_id={org.id}",
        json={"branch_id": second["id"]},
        headers=owner,
    )
    assert response.status_code == 200, response.text
    assert response.json()["branch_id"] == second["id"]
    # Teacher may not move a student to another branch.
    response = await client.patch(
        f"/api/v1/students/{student['id']}?organization_id={org.id}",
        json={"branch_id": str((await _default_branch(session, org.id)).id)},
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert response.status_code == 403, response.text


@pytest.mark.asyncio
async def test_branch_audit_events(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    owner = auth_headers(tokens["ORGANIZATION_OWNER"])
    branch = await _make_branch(client, tokens, org.id, name="Audited")
    second = await _make_branch(client, tokens, org.id, name="Second")
    await client.patch(
        f"{_branches_url(org.id)}/{second['id']}",
        json={"name": "Second renamed"},
        headers=owner,
    )
    await client.delete(
        f"{_branches_url(org.id)}/{second['id']}", headers=owner
    )
    response = await client.get(
        f"/api/v1/audit-logs?organization_id={org.id}",
        headers=owner,
    )
    assert response.status_code == 200, response.text
    actions = [row["action"] for row in response.json()["items"]]
    assert "branch.created" in actions
    assert "branch.updated" in actions
    assert "branch.deactivated" in actions
    created = [
        row for row in response.json()["items"]
        if row["action"] == "branch.created"
        and row["target_id"] == branch["id"]
    ]
    assert len(created) == 1
    assert created[0]["target_type"] == "branch"


@pytest.mark.asyncio
async def test_second_branch_not_default_for_org_with_default(session, client):
    """An org that already has a default branch (the API-created one)
    gets new branches as non-default — the first-branch-becomes-
    default rule only fires when the org has no default yet."""
    from tests.test_pricing_phase17 import _org_with_owner

    org, owner_tokens, _ = await _org_with_owner(client, session)
    owner = auth_headers(owner_tokens)
    branch = await client.post(
        _branches_url(org["id"]),
        json={"name": "Extra"},
        headers=owner,
    )
    assert branch.status_code == 201, branch.text
    assert branch.json()["is_default"] is False
    page = await client.get(_branches_url(org["id"]), headers=owner)
    assert page.json()["total"] == 2
