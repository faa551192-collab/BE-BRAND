"""Batch F Wave 2c — trust screens backend (W2.11/W2.12).

- Audit log covers the critical operations (fee edit, payment
  recorded, student data edit, member role edit) with actor name,
  before/after details and entity/date filters; teacher/assistant/
  student/parent 403; admin sees actions with amounts redacted;
  cross-org owner 403 (IDOR).
- Collection history group/status filters; arrears distinguishes
  unpaid / partial / overdue and sorts by amount on request;
  non-owner staff never receive amounts; receipt 403 for
  supervision.
"""

from datetime import date, timedelta

from tests.helpers import (  # noqa: F401
    _reset_rate_limiter,
    auth_headers,
    client,
    login,
    make_group_via_api,
    make_student_via_api,
    org_with_roles,
)


async def _setup(client, session):
    setup = await org_with_roles(session, client)
    org = setup["org"]
    student = await make_student_via_api(
        client, setup["tokens"], org.id, full_name="Ahmed Mohamed"
    )
    return setup, org, student


async def _fee(client, setup, org, student_id, amount=13000, due=None):
    r = await client.post(
        f"/api/v1/fees?organization_id={org.id}",
        json={
            "student_id": str(student_id),
            "amount": amount,
            "currency": None,
            "due_date": due.isoformat() if due else None,
            "description": None,
        },
        headers=auth_headers(setup["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    return r.json()


async def _pay(client, setup, org, fee_id, amount, method="cash"):
    r = await client.post(
        f"/api/v1/fees/{fee_id}/payments?organization_id={org.id}",
        json={"amount": amount, "method": method, "currency": None},
        headers=auth_headers(setup["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    return r.json()


async def test_audit_critical_operations_and_filters(client, session):
    setup, org, student = await _setup(client, session)
    owner = auth_headers(setup["tokens"]["ORGANIZATION_OWNER"])
    fee = await _fee(client, setup, org, student["id"])
    # 1) fee edit
    r = await client.patch(
        f"/api/v1/fees/{fee['id']}?organization_id={org.id}",
        json={"amount": 15000},
        headers=owner,
    )
    assert r.status_code == 200, r.text
    # 2) payment recorded
    await _pay(client, setup, org, fee["id"], 5000)
    # 3) student data edit
    r = await client.patch(
        f"/api/v1/students/{student['id']}?organization_id={org.id}",
        json={"full_name": "Ahmed Mohamed Ali"},
        headers=owner,
    )
    assert r.status_code == 200, r.text
    # 4) member role edit (assistant -> teacher)
    assistant = setup["users"]["ASSISTANT"]
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/members/{assistant.id}",
        json={"role": "TEACHER"},
        headers=owner,
    )
    assert r.status_code == 200, r.text

    url = f"/api/v1/audit-logs?organization_id={org.id}&per_page=50"
    r = await client.get(url, headers=owner)
    assert r.status_code == 200, r.text
    items = r.json()["items"]
    by_action = {}
    for row in items:
        by_action.setdefault(row["action"], row)
    for action in (
        "fees.updated",
        "payments.recorded",
        "student.updated",
        "org.member_role_changed",
    ):
        assert action in by_action, (action, sorted(by_action))
        assert by_action[action]["actor_name"], action
    fee_row = by_action["fees.updated"]
    assert fee_row["details"]["old_amount"] == 13000
    assert fee_row["details"]["new_amount"] == 15000
    assert by_action["payments.recorded"]["details"]["amount"] == 5000

    # Entity + date filters.
    r = await client.get(f"{url}&target_type=fee", headers=owner)
    assert r.json()["items"]
    assert all(x["target_type"] == "fee" for x in r.json()["items"])
    today = date.today().isoformat()
    r = await client.get(
        f"{url}&date_from={today}&date_to={today}", headers=owner
    )
    assert r.json()["total"] >= 4
    past = (date.today() - timedelta(days=30)).isoformat()
    r = await client.get(
        f"{url}&date_from={past}&date_to={past}", headers=owner
    )
    assert r.json()["total"] == 0

    # Non-owner staff/student/parent: 403. Cross-org owner: 403.
    for role in ("TEACHER", "STUDENT", "PARENT"):
        r = await client.get(
            url, headers=auth_headers(setup["tokens"][role])
        )
        assert r.status_code == 403, (role, r.text)
    r = await client.get(url, headers=auth_headers(setup["tokens_b"]))
    assert r.status_code == 403, r.text
    # Admin: actions visible, amounts redacted.
    r = await client.get(
        f"{url}&action=fees.updated",
        headers=auth_headers(setup["tokens"]["ADMIN"]),
    )
    assert r.status_code == 200, r.text
    assert r.json()["items"][0]["details"]["old_amount"] is None
    assert r.json()["items"][0]["details"]["new_amount"] is None


async def test_collection_filters_arrears_states_and_privacy(
    client, session
):
    setup, org, student = await _setup(client, session)
    owner = auth_headers(setup["tokens"]["ORGANIZATION_OWNER"])
    group = await make_group_via_api(client, setup["tokens"], org.id)
    r = await client.post(
        f"/api/v1/groups/{group['id']}/enrollments"
        f"?organization_id={org.id}",
        json={"student_id": str(student["id"])},
        headers=owner,
    )
    assert r.status_code in (200, 201), r.text
    other = await make_student_via_api(
        client, setup["tokens"], org.id, full_name="Sara Ali",
        grade_level="prep2",
    )
    yesterday = date.today() - timedelta(days=1)
    future = date.today() + timedelta(days=10)
    fee_overdue = await _fee(
        client, setup, org, student["id"], amount=13000, due=yesterday
    )
    fee_partial = await _fee(
        client, setup, org, other["id"], amount=20000, due=future
    )
    fee_unpaid = await _fee(
        client, setup, org, other["id"], amount=9000, due=future
    )
    await _pay(client, setup, org, fee_overdue["id"], 3000)
    await _pay(client, setup, org, fee_partial["id"], 5000,
               method="vodafone_cash")

    # Collection: group filter keeps only the enrolled student.
    url = f"/api/v1/finance/collection-history?organization_id={org.id}"
    r = await client.get(f"{url}&group_id={group['id']}", headers=owner)
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 1
    assert r.json()["items"][0]["amount"] == 3000
    assert r.json()["total_collected"] == 3000
    # Status filter.
    r = await client.get(f"{url}&status=recorded", headers=owner)
    assert r.json()["total"] == 2
    r = await client.get(f"{url}&status=waiver", headers=owner)
    assert r.json()["total"] == 0
    r = await client.get(f"{url}&status=bogus", headers=owner)
    assert r.status_code == 422, r.text

    # Arrears: three states distinguished, amount sort desc.
    aurl = (
        f"/api/v1/finance/arrears?organization_id={org.id}"
        "&sort=amount&per_page=50"
    )
    r = await client.get(aurl, headers=owner)
    assert r.status_code == 200, r.text
    rows = {x["fee_id"]: x for x in r.json()["items"]}
    assert rows[fee_overdue["id"]]["status"] == "overdue"
    assert rows[fee_partial["id"]]["status"] == "partial"
    assert rows[fee_unpaid["id"]]["status"] == "unpaid"
    balances = [x["balance"] for x in r.json()["items"]]
    assert balances == sorted(balances, reverse=True)

    # Privacy: admin/assistant get no amounts; receipt 403.
    for role in ("ADMIN", "ASSISTANT"):
        h = auth_headers(setup["tokens"][role])
        r = await client.get(url, headers=h)
        assert r.status_code == 200, (role, r.text)
        assert all(x["amount"] is None for x in r.json()["items"])
        assert r.json()["total_collected"] is None
        r = await client.get(aurl, headers=h)
        assert all(x["balance"] is None for x in r.json()["items"])
        assert r.json()["total_outstanding"] is None
        r = await client.get(
            f"/api/v1/fees/{fee_partial['id']}/receipt"
            f"?organization_id={org.id}",
            headers=h,
        )
        assert r.status_code == 403, (role, r.text)
    # Owner receipt works and carries the payment.
    r = await client.get(
        f"/api/v1/fees/{fee_partial['id']}/receipt"
        f"?organization_id={org.id}",
        headers=owner,
    )
    assert r.status_code == 200, r.text
    assert r.json()["payments"][0]["amount"] == 5000
    # Cross-org collection: no rows leak.
    r = await client.get(
        url, headers=auth_headers(setup["tokens_b"])
    )
    assert r.status_code in (200, 403)
    if r.status_code == 200:
        assert r.json()["total"] == 0
