"""Phase C cross-organization API isolation tests.

The DB-level isolation (test_tenant_isolation.py) and the RLS tests
prove the database layer. These tests prove the HTTP layer: a user of
org A who calls the API for org B's student / group / exam / fee must
be refused (403 or 404 — the API never confirms that the other org's
data exists) and org B's data must be byte-for-byte unchanged.
"""

import pytest

from tests.helpers import (
    auth_headers,
    client,  # noqa: F401  (fixture)
    login,
    make_group_via_api,
    make_student_via_api,
    org_with_roles,
    _reset_rate_limiter,  # noqa: F401  (autouse fixture)
)

# 403 (forbidden) or 404 (not found) are both acceptable refusals:
# the API must never confirm that the other org's row exists.
BLOCKED = (403, 404)


async def _setup_two_orgs(session, client):
    """Org A and org B, each with its own owner + data, via the real API."""
    ctx = await org_with_roles(session, client)
    org_a, org_b = ctx["org"], ctx["org_b"]
    headers_a = auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"])
    tokens_b = {"ORGANIZATION_OWNER": ctx["tokens_b"]}
    headers_b = auth_headers(ctx["tokens_b"])
    student_b = await make_student_via_api(client, tokens_b, org_b.id)
    group_b = await make_group_via_api(client, tokens_b, org_b.id)
    exam = await client.post(
        f"/api/v1/exams?organization_id={org_b.id}",
        json={"title": "Quiz B", "total_marks": 10, "group_id": None},
        headers=headers_b,
    )
    assert exam.status_code == 201, exam.text
    fee = await client.post(
        f"/api/v1/fees?organization_id={org_b.id}",
        json={"student_id": student_b["id"], "amount": 15000},
        headers=headers_b,
    )
    assert fee.status_code == 201, fee.text
    return {
        "org_a": org_a,
        "org_b": org_b,
        "headers_a": headers_a,
        "headers_b": headers_b,
        "student_b": student_b,
        "group_b": group_b,
        "exam_b": exam.json(),
        "fee_b": fee.json(),
    }


async def test_cross_org_student_read_update_delete_blocked(session, client):
    data = await _setup_two_orgs(session, client)
    org_a, student_b = data["org_a"], data["student_b"]
    url = f"/api/v1/students/{student_b['id']}?organization_id={org_a.id}"

    r = await client.get(url, headers=data["headers_a"])
    assert r.status_code in BLOCKED, r.text

    r = await client.patch(
        url, json={"full_name": "Hacked Name"}, headers=data["headers_a"]
    )
    assert r.status_code in BLOCKED, r.text

    r = await client.delete(url, headers=data["headers_a"])
    assert r.status_code in BLOCKED, r.text

    # Org B's student is unchanged and still readable by its own owner.
    after = await client.get(
        f"/api/v1/students/{student_b['id']}?organization_id={data['org_b'].id}",
        headers=data["headers_b"],
    )
    assert after.status_code == 200, after.text
    assert after.json()["full_name"] == student_b["full_name"]


async def test_cross_org_group_read_update_delete_blocked(session, client):
    data = await _setup_two_orgs(session, client)
    org_a, group_b = data["org_a"], data["group_b"]
    url = f"/api/v1/groups/{group_b['id']}?organization_id={org_a.id}"

    r = await client.get(url, headers=data["headers_a"])
    assert r.status_code in BLOCKED, r.text

    r = await client.patch(
        url, json={"name": "Hacked Group"}, headers=data["headers_a"]
    )
    assert r.status_code in BLOCKED, r.text

    r = await client.delete(url, headers=data["headers_a"])
    assert r.status_code in BLOCKED, r.text

    after = await client.get(
        f"/api/v1/groups/{group_b['id']}?organization_id={data['org_b'].id}",
        headers=data["headers_b"],
    )
    assert after.status_code == 200, after.text
    assert after.json()["name"] == group_b["name"]


async def test_cross_org_exam_and_fee_read_blocked(session, client):
    data = await _setup_two_orgs(session, client)
    org_a = data["org_a"]
    exam_url = (
        f"/api/v1/exams/{data['exam_b']['id']}?organization_id={org_a.id}"
    )
    fee_url = f"/api/v1/fees/{data['fee_b']['id']}?organization_id={org_a.id}"

    r = await client.get(exam_url, headers=data["headers_a"])
    assert r.status_code in BLOCKED, r.text
    r = await client.get(fee_url, headers=data["headers_a"])
    assert r.status_code in BLOCKED, r.text

    # Still readable by org B's own owner.
    r = await client.get(
        f"/api/v1/exams/{data['exam_b']['id']}?organization_id={data['org_b'].id}",
        headers=data["headers_b"],
    )
    assert r.status_code == 200, r.text
    r = await client.get(
        f"/api/v1/fees/{data['fee_b']['id']}?organization_id={data['org_b'].id}",
        headers=data["headers_b"],
    )
    assert r.status_code == 200, r.text


async def test_cross_org_list_never_leaks_other_org_rows(session, client):
    data = await _setup_two_orgs(session, client)
    org_a = data["org_a"]
    r = await client.get(
        f"/api/v1/students?organization_id={org_a.id}",
        headers=data["headers_a"],
    )
    assert r.status_code == 200, r.text
    ids = {row["id"] for row in r.json()["items"]}
    assert data["student_b"]["id"] not in ids
    r = await client.get(
        f"/api/v1/groups?organization_id={org_a.id}",
        headers=data["headers_a"],
    )
    assert r.status_code == 200, r.text
    ids = {row["id"] for row in r.json()["items"]}
    assert data["group_b"]["id"] not in ids
