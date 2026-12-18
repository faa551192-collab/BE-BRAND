"""Fees & payments endpoints (Phase 9) — API_SPECIFICATION.md §2
(Finance), RBAC_MATRIX.md rule 4, DATABASE_SCHEMA.md (fees/payments).

- Fees: writes are OWNER/ADMIN only; reads are OWNER/ADMIN plus
  (Phase 13) STUDENT (own only) and PARENT (own children only);
  TEACHER/ASSISTANT still get 403 on every finance endpoint, and an
  unlinked student/parent gets the empty-state contract (lists
  200 + total 0; a single fee outside their scope is 403). Money is
  integer piasters; amount 0 / negative / fractional all 422;
  unknown student 404; other-org student 403.
- Fee status is derived from payment sums (unpaid / partial / paid)
  and filterable; a fully paid fee leaves arrears, a partial one
  stays with its balance.
- Payments are append-only: record (201), idempotent replay via the
  `Idempotency-Key` header (same payment id, 200, one row), negative
  amount only as a reversal of a payment of the same fee (422
  otherwise), reversal of an unknown payment 404, reversal of
  another fee's payment 422, bad method / zero amount 422.
- Arrears: only fees with balance > 0, with total_outstanding.
- Collection history: all org payments, newest first, net total
  collected (reversals count negative), filterable.
- Isolation proofs: org B attempts against org A fees/payments all
  403 and org A's data is unchanged.
- No PATCH/DELETE exists for fees or payments (spec §3 rule 6):
  wrong-method calls return 405.
"""

import uuid

from tests.helpers import (
    _reset_rate_limiter,  # noqa: F401
    auth_headers,
    client,  # noqa: F401
    login,  # noqa: F401
    make_student_via_api,
    org_with_roles,
)


def _fees_url(org_id: uuid.UUID) -> str:
    return f"/api/v1/fees?organization_id={org_id}"


def _fee_url(org_id: uuid.UUID, fee_id) -> str:
    return f"/api/v1/fees/{fee_id}?organization_id={org_id}"


def _payments_url(org_id: uuid.UUID, fee_id) -> str:
    return f"/api/v1/fees/{fee_id}/payments?organization_id={org_id}"


def _arrears_url(org_id: uuid.UUID) -> str:
    return f"/api/v1/finance/arrears?organization_id={org_id}"


def _history_url(org_id: uuid.UUID, extra: str = "") -> str:
    return f"/api/v1/finance/collection-history?organization_id={org_id}{extra}"


async def _make_fee(
    client, tokens, org_id, student_id, amount=10000, **overrides
):
    payload = {
        "student_id": str(student_id),
        "amount": amount,
        "currency": None,
        "due_date": None,
        "description": None,
    }
    payload.update(overrides)
    return await client.post(
        _fees_url(org_id),
        json=payload,
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )


async def _pay(
    client,
    tokens,
    org_id,
    fee_id,
    amount,
    method="cash",
    key=None,
    reversal_of=None,
    role="ORGANIZATION_OWNER",
):
    headers = auth_headers(tokens[role])
    if key is not None:
        headers["Idempotency-Key"] = key
    payload = {"amount": amount, "method": method, "currency": None}
    if reversal_of is not None:
        payload["reversal_of"] = str(reversal_of)
    return await client.post(
        _payments_url(org_id, fee_id), json=payload, headers=headers
    )


async def _setup(client, session):
    """Org with all roles and two students; returns setup + students."""
    setup = await org_with_roles(session, client)
    org = setup["org"]
    s1 = await make_student_via_api(client, setup["tokens"], org.id)
    s2 = await make_student_via_api(
        client,
        setup["tokens"],
        org.id,
        full_name="Sara Mohamed",
        grade_level="prep2",
    )
    return setup, s1, s2


async def _fee(client, tokens, org_id, student_id, amount=10000, **kw):
    response = await _make_fee(
        client, tokens, org_id, student_id, amount, **kw
    )
    assert response.status_code == 201, response.text
    return response.json()


async def test_create_fee_owner_ok(client, session):
    setup, s1, _s2 = await _setup(client, session)
    response = await _make_fee(
        client, setup["tokens"], setup["org"].id, s1["id"], 15000,
        due_date="2026-12-20", description="December fees",
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["student_id"] == s1["id"]
    assert body["amount"] == 15000
    assert body["currency"] == "EGP"
    assert body["status"] == "unpaid"
    assert body["paid"] == 0
    assert body["balance"] == 15000
    assert body["due_date"] == "2026-12-20"
    assert body["description"] == "December fees"


async def test_create_fee_admin_ok(client, session):
    setup, s1, _s2 = await _setup(client, session)
    response = await client.post(
        _fees_url(setup["org"].id),
        json={"student_id": s1["id"], "amount": 5000},
        headers=auth_headers(setup["tokens"]["ADMIN"]),
    )
    assert response.status_code == 201, response.text


async def test_create_fee_other_roles_forbidden(client, session):
    setup, s1, _s2 = await _setup(client, session)
    for role in ("TEACHER", "ASSISTANT", "PARENT", "STUDENT"):
        response = await client.post(
            _fees_url(setup["org"].id),
            json={"student_id": s1["id"], "amount": 5000},
            headers=auth_headers(setup["tokens"][role]),
        )
        assert response.status_code == 403, (role, response.text)


async def test_create_fee_anonymous_401(client, session):
    setup, s1, _s2 = await _setup(client, session)
    response = await client.post(
        _fees_url(setup["org"].id),
        json={"student_id": s1["id"], "amount": 5000},
    )
    assert response.status_code == 401, response.text


async def test_create_fee_validation(client, session):
    setup, s1, _s2 = await _setup(client, session)
    for bad in (0, -500, 100.5):
        response = await _make_fee(
            client, setup["tokens"], setup["org"].id, s1["id"], bad
        )
        assert response.status_code == 422, (bad, response.text)
    response = await _make_fee(
        client, setup["tokens"], setup["org"].id, s1["id"], 5000,
        currency="EG",
    )
    assert response.status_code == 422, response.text
    response = await _make_fee(
        client, setup["tokens"], setup["org"].id, s1["id"], 5000,
        currency="usd",
    )
    assert response.status_code == 201, response.text
    assert response.json()["currency"] == "USD"


async def test_create_fee_unknown_student_404(client, session):
    setup, _s1, _s2 = await _setup(client, session)
    response = await _make_fee(
        client, setup["tokens"], setup["org"].id, uuid.uuid4(), 5000
    )
    assert response.status_code == 404, response.text


async def test_create_fee_other_org_student_403(client, session):
    setup, _s1, _s2 = await _setup(client, session)
    org_b = setup["org_b"]
    other = await make_student_via_api(
        client,
        {"ORGANIZATION_OWNER": setup["tokens_b"]},
        org_b.id,
    )
    response = await _make_fee(
        client, setup["tokens"], setup["org"].id, other["id"], 5000
    )
    assert response.status_code == 403, response.text


async def test_fee_status_derived_and_filter(client, session):
    setup, s1, s2 = await _setup(client, session)
    org_id = setup["org"].id
    tokens = setup["tokens"]
    unpaid = await _fee(client, tokens, org_id, s1["id"], 10000)
    partial = await _fee(client, tokens, org_id, s1["id"], 10000)
    paid = await _fee(client, tokens, org_id, s2["id"], 5000)
    await _pay(client, tokens, org_id, partial["id"], 4000)
    await _pay(client, tokens, org_id, paid["id"], 5000)
    for status, expected_ids in (
        ("unpaid", {unpaid["id"]}),
        ("partial", {partial["id"]}),
        ("paid", {paid["id"]}),
    ):
        response = await client.get(
            _fees_url(org_id) + f"&status={status}",
            headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
        )
        assert response.status_code == 200, response.text
        got = {item["id"] for item in response.json()["items"]}
        assert got == expected_ids, (status, got)
    response = await client.get(
        _fees_url(org_id) + "&status=wrong",
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 422, response.text


async def test_get_fee_status_transitions(client, session):
    setup, s1, _s2 = await _setup(client, session)
    org_id = setup["org"].id
    tokens = setup["tokens"]
    fee = await _fee(client, tokens, org_id, s1["id"], 10000)
    response = await _pay(client, tokens, org_id, fee["id"], 4000)
    assert response.status_code == 201, response.text
    response = await client.get(
        _fee_url(org_id, fee["id"]),
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    body = response.json()
    assert body["status"] == "partial"
    assert body["paid"] == 4000
    assert body["balance"] == 6000
    await _pay(client, tokens, org_id, fee["id"], 6000)
    response = await client.get(
        _fee_url(org_id, fee["id"]),
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    body = response.json()
    assert body["status"] == "paid"
    assert body["paid"] == 10000
    assert body["balance"] == 0


async def test_payment_overpayment_is_paid(client, session):
    setup, s1, _s2 = await _setup(client, session)
    org_id = setup["org"].id
    fee = await _fee(client, setup["tokens"], org_id, s1["id"], 10000)
    response = await _pay(client, setup["tokens"], org_id, fee["id"], 12000)
    assert response.status_code == 201, response.text
    response = await client.get(
        _fee_url(org_id, fee["id"]),
        headers=auth_headers(setup["tokens"]["ORGANIZATION_OWNER"]),
    )
    body = response.json()
    assert body["status"] == "paid"
    assert body["paid"] == 12000
    assert body["balance"] == -2000


async def test_payment_idempotency(client, session):
    setup, s1, _s2 = await _setup(client, session)
    org_id = setup["org"].id
    tokens = setup["tokens"]
    fee = await _fee(client, tokens, org_id, s1["id"], 10000)
    first = await _pay(
        client, tokens, org_id, fee["id"], 4000, key="key-abc-123"
    )
    assert first.status_code == 201, first.text
    second = await _pay(
        client, tokens, org_id, fee["id"], 4000, key="key-abc-123"
    )
    assert second.status_code == 200, second.text
    assert second.json()["id"] == first.json()["id"]
    response = await client.get(
        _payments_url(org_id, fee["id"]),
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.json()["total"] == 1
    response = await client.get(
        _fee_url(org_id, fee["id"]),
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.json()["paid"] == 4000


async def test_payment_idempotency_concurrent_same_key(client, session):
    """Two simultaneous posts with one Idempotency-Key (double-tap /
    retry racing the original): exactly one payment row, paid counted
    once, and BOTH callers get that same payment (one created, one
    replay) — never a double charge and never a 409 for an identical
    replay."""
    import asyncio

    from app import core
    from app.db import AsyncSessionLocal

    setup, s1, _s2 = await _setup(client, session)
    org_id = setup["org"].id
    tokens = setup["tokens"]
    fee = await _fee(client, tokens, org_id, s1["id"], 10000)
    owner = setup["users"]["ORGANIZATION_OWNER"]
    key = f"concurrent-{uuid.uuid4()}"

    async def pay():
        async with AsyncSessionLocal() as s:
            return await core.record_payment(
                s, user=owner, organization_id=org_id,
                fee_id=uuid.UUID(fee["id"]), amount=4000, method="cash",
                idempotency_key=key,
            )

    results = await asyncio.gather(pay(), pay())
    assert sorted(created for _body, created in results) == [False, True]
    assert results[0][0]["id"] == results[1][0]["id"]
    response = await client.get(
        _payments_url(org_id, fee["id"]),
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.json()["total"] == 1
    response = await client.get(
        _fee_url(org_id, fee["id"]),
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.json()["paid"] == 4000


async def test_payment_reversal(client, session):
    setup, s1, _s2 = await _setup(client, session)
    org_id = setup["org"].id
    tokens = setup["tokens"]
    fee = await _fee(client, tokens, org_id, s1["id"], 10000)
    paid = await _pay(client, tokens, org_id, fee["id"], 10000)
    assert paid.status_code == 201, paid.text
    payment_id = paid.json()["id"]
    response = await _pay(
        client, tokens, org_id, fee["id"], -10000, reversal_of=payment_id
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["amount"] == -10000
    assert body["reversal_of"] == payment_id
    response = await client.get(
        _fee_url(org_id, fee["id"]),
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    body = response.json()
    assert body["status"] == "unpaid"
    assert body["paid"] == 0
    assert body["balance"] == 10000
    response = await client.get(
        _payments_url(org_id, fee["id"]),
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.json()["total"] == 2


async def test_payment_reversal_validation(client, session):
    setup, s1, _s2 = await _setup(client, session)
    org_id = setup["org"].id
    tokens = setup["tokens"]
    fee = await _fee(client, tokens, org_id, s1["id"], 10000)
    other_fee = await _fee(client, tokens, org_id, s1["id"], 5000)
    # Negative amount without reversal_of.
    response = await _pay(client, tokens, org_id, fee["id"], -1000)
    assert response.status_code == 422, response.text
    # Reversal with a positive amount.
    paid = await _pay(client, tokens, org_id, fee["id"], 5000)
    response = await _pay(
        client, tokens, org_id, fee["id"], 1000,
        reversal_of=paid.json()["id"],
    )
    assert response.status_code == 422, response.text
    # Reversal of an unknown payment.
    response = await _pay(
        client, tokens, org_id, fee["id"], -1000,
        reversal_of=uuid.uuid4(),
    )
    assert response.status_code == 404, response.text
    # Reversal of another fee's payment.
    other_paid = await _pay(
        client, tokens, org_id, other_fee["id"], 5000
    )
    response = await _pay(
        client, tokens, org_id, fee["id"], -1000,
        reversal_of=other_paid.json()["id"],
    )
    assert response.status_code == 422, response.text


async def test_payment_validation(client, session):
    setup, s1, _s2 = await _setup(client, session)
    org_id = setup["org"].id
    tokens = setup["tokens"]
    fee = await _fee(client, tokens, org_id, s1["id"], 10000)
    for amount, method in ((0, "cash"), (1000, "card"), (1000, "cheque")):
        response = await _pay(
            client, tokens, org_id, fee["id"], amount, method=method
        )
        assert response.status_code == 422, (amount, method, response.text)
    response = await _pay(
        client, tokens, org_id, fee["id"], 1000, method="transfer"
    )
    assert response.status_code == 201, response.text
    assert response.json()["method"] == "transfer"


async def test_payment_roles_forbidden(client, session):
    """Dec 12 payment privacy (supersedes Phase 13 rule 4 reads):
    finance WRITES stay OWNER/ADMIN (+ fees-scoped assistant);
    TEACHER/ASSISTANT supervision reads STATUS only — amounts and
    totals are null in the payload, teacher scoped to own students
    (this fixture's teacher has none, so the fee is a 403 and
    arrears is an empty status list). Unlinked STUDENT/PARENT get
    the empty-state contract on lists and 403 on a single fee.
    Full per-role amounts matrix:
    test_gap_payment_privacy_vodafone.py.
    """
    setup, s1, _s2 = await _setup(client, session)
    org_id = setup["org"].id
    tokens = setup["tokens"]
    fee = await _fee(client, tokens, org_id, s1["id"], 10000)
    for role in ("TEACHER", "ASSISTANT", "PARENT", "STUDENT"):
        response = await _pay(
            client, tokens, org_id, fee["id"], 1000, role=role
        )
        assert response.status_code == 403, (role, response.text)
    # Teacher (no own students here): fee out of scope, arrears empty.
    response = await client.get(
        _fee_url(org_id, fee["id"]), headers=auth_headers(tokens["TEACHER"])
    )
    assert response.status_code == 403, response.text
    response = await client.get(
        _arrears_url(org_id), headers=auth_headers(tokens["TEACHER"])
    )
    assert response.status_code == 200, response.text
    assert response.json()["items"] == []
    assert response.json()["total_outstanding"] is None
    # Assistant supervision: status visible, every amount null.
    response = await client.get(
        _fee_url(org_id, fee["id"]),
        headers=auth_headers(tokens["ASSISTANT"]),
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["status"] == "unpaid"
    assert body["amount"] is None and body["balance"] is None
    response = await client.get(
        _arrears_url(org_id), headers=auth_headers(tokens["ASSISTANT"])
    )
    assert response.status_code == 200, response.text
    assert response.json()["total_outstanding"] is None
    assert all(
        item["balance"] is None for item in response.json()["items"]
    )
    # Unlinked STUDENT/PARENT (this fixture links nobody): a fee they
    # cannot see is a 403 (same as any other student's fee — no
    # existence leak either way), while the arrears list is an empty
    # scoped list (200 + total 0).
    for role in ("PARENT", "STUDENT"):
        response = await client.get(
            _fee_url(org_id, fee["id"]),
            headers=auth_headers(tokens[role]),
        )
        assert response.status_code == 403, (role, response.text)
        response = await client.get(
            _arrears_url(org_id), headers=auth_headers(tokens[role])
        )
        assert response.status_code == 200, (role, response.text)
        assert response.json()["total"] == 0, (role, response.text)


async def test_arrears(client, session):
    setup, s1, s2 = await _setup(client, session)
    org_id = setup["org"].id
    tokens = setup["tokens"]
    owner = auth_headers(tokens["ORGANIZATION_OWNER"])
    unpaid = await _fee(
        client, tokens, org_id, s1["id"], 10000, due_date="2026-12-01"
    )
    partial = await _fee(client, tokens, org_id, s1["id"], 10000)
    done = await _fee(client, tokens, org_id, s2["id"], 5000)
    await _pay(client, tokens, org_id, partial["id"], 6000)
    await _pay(client, tokens, org_id, done["id"], 5000)
    response = await client.get(_arrears_url(org_id), headers=owner)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total"] == 2
    assert body["total_outstanding"] == 14000
    got = {item["fee_id"]: item for item in body["items"]}
    assert got[unpaid["id"]]["balance"] == 10000
    # Wave 2c: past-due balance reads "overdue", not "unpaid".
    assert got[unpaid["id"]]["status"] == "overdue"
    assert got[unpaid["id"]]["days_overdue"] is not None
    assert got[unpaid["id"]]["days_overdue"] >= 0
    assert got[partial["id"]]["balance"] == 4000
    assert got[partial["id"]]["status"] == "partial"
    assert done["id"] not in got


async def test_collection_history(client, session):
    setup, s1, s2 = await _setup(client, session)
    org_id = setup["org"].id
    tokens = setup["tokens"]
    owner = auth_headers(tokens["ORGANIZATION_OWNER"])
    fee1 = await _fee(client, tokens, org_id, s1["id"], 10000)
    fee2 = await _fee(client, tokens, org_id, s2["id"], 5000)
    p1 = await _pay(client, tokens, org_id, fee1["id"], 4000, method="cash")
    p2 = await _pay(
        client, tokens, org_id, fee2["id"], 5000, method="transfer"
    )
    await _pay(
        client, tokens, org_id, fee1["id"], -4000,
        reversal_of=p1.json()["id"],
    )
    response = await client.get(_history_url(org_id), headers=owner)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total"] == 3
    # Net collected: 4000 + 5000 - 4000 = 5000.
    assert body["total_collected"] == 5000
    amounts = [item["amount"] for item in body["items"]]
    assert set(amounts) == {5000, -4000, 4000}
    received = [item["received_at"] for item in body["items"]]
    assert received == sorted(received, reverse=True)
    response = await client.get(
        _history_url(org_id, "&method=transfer"), headers=owner
    )
    body = response.json()
    assert body["total"] == 1
    assert body["items"][0]["amount"] == 5000
    response = await client.get(
        _history_url(org_id, f"&student_id={s1['id']}"), headers=owner
    )
    assert response.json()["total"] == 2


async def test_cross_org_isolation(client, session):
    setup, s1, _s2 = await _setup(client, session)
    org_id = setup["org"].id
    org_b_id = setup["org_b"].id
    tokens = setup["tokens"]
    owner = auth_headers(tokens["ORGANIZATION_OWNER"])
    owner_b = auth_headers(setup["tokens_b"])
    fee = await _fee(client, tokens, org_id, s1["id"], 10000)
    await _pay(client, tokens, org_id, fee["id"], 4000)
    # Org B owner cannot read, pay, or list org A fees.
    response = await client.get(_fee_url(org_id, fee["id"]), headers=owner_b)
    assert response.status_code == 403, response.text
    response = await _pay(
        client, tokens, org_id, fee["id"], 1000, role="ORGANIZATION_OWNER"
    )
    # (sanity: org A owner can still pay)
    assert response.status_code == 201, response.text
    response = await client.post(
        _payments_url(org_id, fee["id"]),
        json={"amount": 1000, "method": "cash"},
        headers=owner_b,
    )
    assert response.status_code == 403, response.text
    response = await client.get(_fees_url(org_b_id), headers=owner_b)
    assert response.status_code == 200, response.text
    assert response.json()["total"] == 0
    response = await client.get(_arrears_url(org_b_id), headers=owner_b)
    assert response.json()["total"] == 0
    # Org A data unchanged by org B attempts (snapshot comparison).
    response = await client.get(_fee_url(org_id, fee["id"]), headers=owner)
    body = response.json()
    assert body["paid"] == 5000
    assert body["status"] == "partial"
    response = await client.get(
        _payments_url(org_id, fee["id"]), headers=owner
    )
    assert response.json()["total"] == 2


async def test_no_update_or_delete_routes(client, session):
    setup, s1, _s2 = await _setup(client, session)
    org_id = setup["org"].id
    tokens = setup["tokens"]
    owner = auth_headers(tokens["ORGANIZATION_OWNER"])
    fee = await _fee(client, tokens, org_id, s1["id"], 10000)
    payment = await _pay(client, tokens, org_id, fee["id"], 1000)
    # Payments are append-only: no PATCH/DELETE on a payment.
    response = await client.patch(
        _payments_url(org_id, fee["id"]) + f"/{payment.json()['id']}",
        json={"amount": 2000},
        headers=owner,
    )
    assert response.status_code in (404, 405), response.text
    response = await client.delete(
        _payments_url(org_id, fee["id"]) + f"/{payment.json()['id']}",
        headers=owner,
    )
    assert response.status_code in (404, 405), response.text
    # Batch C: fee PATCH exists (amount/due/description, money locks);
    # DELETE still does not.
    response = await client.patch(
        _fee_url(org_id, fee["id"]), json={"amount": 2000}, headers=owner
    )
    assert response.status_code == 200, response.text
    response = await client.delete(_fee_url(org_id, fee["id"]), headers=owner)
    assert response.status_code == 405, response.text
    response = await client.put(
        _payments_url(org_id, fee["id"]),
        json={"amount": 1000, "method": "cash"},
        headers=owner,
    )
    assert response.status_code == 405, response.text
