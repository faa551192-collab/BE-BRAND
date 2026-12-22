"""Payment privacy + Vodafone Cash (owner decision Dec 12, 2026).

Supervision (ADMIN/TEACHER/ASSISTANT) sees WHO paid — status +
due date — but NEVER amounts/totals/income/exports (backend
payloads carry None, not just UI hiding). OWNER sees all;
STUDENT/PARENT only their own amounts.

Vodafone Cash: owner sets his number; student/parent submits a
transaction reference -> pending_confirmation (NOT paid); owner
confirms -> append-only Payment method='vodafone_cash' + paid;
reject frees the reference. Duplicate reference guard.
"""

from datetime import date, timedelta

from tests.helpers import (
    _reset_rate_limiter,  # noqa: F401
    auth_headers,
    client,  # noqa: F401
    make_group_via_api,
    make_student_via_api,
    org_with_roles,
)

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
OWNER_NUMBER = "01012345678"
# Always in the future: arrears status is "overdue" once the due
# date passes (CI #607, Dec 21 2026 — a hardcoded 2026-12-20 due
# date turned the expected "partial" into "overdue"). The privacy
# assertions here are about a not-yet-due partial fee.
DUE_DATE = (date.today() + timedelta(days=30)).isoformat()


async def _setup(client, session):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    student = await make_student_via_api(client, tokens, org.id)
    other = await make_student_via_api(
        client, tokens, org.id, full_name="Sara Mohamed",
        grade_level="prep2",
    )
    group = await make_group_via_api(
        client, tokens, org.id,
        teacher_user_id=str(ctx["users"]["TEACHER"].id),
    )
    r = await client.post(
        f"/api/v1/groups/{group['id']}/enrollments"
        f"?organization_id={org.id}",
        json={"student_id": student["id"]},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    r = await client.post(
        f"/api/v1/students/{student['id']}/guardians"
        f"?organization_id={org.id}",
        json={"parent_user_id": str(ctx["users"]["PARENT"].id)},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    r = await client.post(
        f"/api/v1/students/{student['id']}/student-link"
        f"?organization_id={org.id}",
        json={"user_id": str(ctx["users"]["STUDENT"].id)},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    ctx.update(student=student, other=other, group=group)
    return ctx


async def _fee(client, ctx, student_id=None, amount=15000):
    org, tokens = ctx["org"], ctx["tokens"]
    r = await client.post(
        f"/api/v1/fees?organization_id={org.id}",
        json={
            "student_id": student_id or ctx["student"]["id"],
            "amount": amount,
            "due_date": DUE_DATE,
        },
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    return r.json()


def _h(ctx, role):
    return auth_headers(ctx["tokens"][role])


# --- privacy: fees ---------------------------------------------------------

async def test_fees_status_only_for_supervision(client, session):
    ctx = await _setup(client, session)
    org = ctx["org"]
    fee = await _fee(client, ctx)
    # Admin records cash in hand; response is amount-redacted.
    r = await client.post(
        f"/api/v1/fees/{fee['id']}/payments?organization_id={org.id}",
        json={"amount": 5000, "method": "cash"},
        headers=_h(ctx, "ADMIN"),
    )
    assert r.status_code == 201, r.text
    assert r.json()["amount"] is None

    for role in ("ADMIN", "ASSISTANT", "TEACHER"):
        r = await client.get(
            f"/api/v1/fees/{fee['id']}?organization_id={org.id}",
            headers=_h(ctx, role),
        )
        assert r.status_code == 200, (role, r.text)
        body = r.json()
        assert body["status"] == "partial", role
        assert body["due_date"] == DUE_DATE, role
        assert body["amount"] is None, role
        assert body["paid"] is None, role
        assert body["balance"] is None, role
        # No money value anywhere in the parsed payload. (A raw
        # substring scan of r.text is flaky: "5000" can occur inside
        # a UUID hex segment, e.g. ...e50004ae..., which is not a
        # leaked amount — closure Dec 16 2026.)
        def _numbers(value):
            if isinstance(value, bool):
                return
            if isinstance(value, (int, float)):
                yield value
            elif isinstance(value, dict):
                for item in value.values():
                    yield from _numbers(item)
            elif isinstance(value, list):
                for item in value:
                    yield from _numbers(item)

        assert 15000 not in _numbers(body), role
        assert 5000 not in _numbers(body), role

    for role in ("ORGANIZATION_OWNER", "STUDENT", "PARENT"):
        r = await client.get(
            f"/api/v1/fees/{fee['id']}?organization_id={org.id}",
            headers=_h(ctx, role),
        )
        assert r.status_code == 200, (role, r.text)
        assert r.json()["amount"] == 15000, role
        assert r.json()["balance"] == 10000, role

    # Teacher cannot see another (non-own) student's fee at all.
    other_fee = await _fee(client, ctx, ctx["other"]["id"])
    r = await client.get(
        f"/api/v1/fees/{other_fee['id']}?organization_id={org.id}",
        headers=_h(ctx, "TEACHER"),
    )
    assert r.status_code == 403, r.text
    # Student/parent cannot see the other student's fee either.
    for role in ("STUDENT", "PARENT"):
        r = await client.get(
            f"/api/v1/fees/{other_fee['id']}?organization_id={org.id}",
            headers=_h(ctx, role),
        )
        assert r.status_code == 403, (role, r.text)


async def test_arrears_and_collection_totals_hidden(client, session):
    ctx = await _setup(client, session)
    org = ctx["org"]
    fee = await _fee(client, ctx)
    await client.post(
        f"/api/v1/fees/{fee['id']}/payments?organization_id={org.id}",
        json={"amount": 5000, "method": "cash"},
        headers=_h(ctx, "ORGANIZATION_OWNER"),
    )
    for role in ("ADMIN", "ASSISTANT", "TEACHER"):
        r = await client.get(
            f"/api/v1/finance/arrears?organization_id={org.id}",
            headers=_h(ctx, role),
        )
        assert r.status_code == 200, (role, r.text)
        body = r.json()
        assert body["total_outstanding"] is None, role
        assert body["items"][0]["status"] == "partial", role
        assert body["items"][0]["balance"] is None, role

        r = await client.get(
            f"/api/v1/finance/collection-history"
            f"?organization_id={org.id}",
            headers=_h(ctx, role),
        )
        assert r.status_code == 200, (role, r.text)
        assert r.json()["total_collected"] is None, role
        assert r.json()["items"][0]["amount"] is None, role
        assert r.json()["items"][0]["method"] == "cash", role

    r = await client.get(
        f"/api/v1/finance/arrears?organization_id={org.id}",
        headers=_h(ctx, "ORGANIZATION_OWNER"),
    )
    assert r.json()["total_outstanding"] == 10000
    r = await client.get(
        f"/api/v1/finance/collection-history?organization_id={org.id}",
        headers=_h(ctx, "PARENT"),
    )
    assert r.json()["total_collected"] == 5000  # own child only


async def test_aggregates_exports_waive_receipt_owner_only(client, session):
    ctx = await _setup(client, session)
    org = ctx["org"]
    fee = await _fee(client, ctx)
    staff = ("ADMIN", "ASSISTANT", "TEACHER")
    for role in staff:
        for url in (
            f"/api/v1/finance/monthly-summary"
            f"?organization_id={org.id}&year=2026&month=12",
            f"/api/v1/org-export.xlsx?organization_id={org.id}",
            f"/api/v1/organizations/{org.id}/pricing",
            f"/api/v1/fees/{fee['id']}/receipt"
            f"?organization_id={org.id}",
        ):
            r = await client.get(url, headers=_h(ctx, role))
            assert r.status_code == 403, (role, url, r.text)
        r = await client.post(
            f"/api/v1/fees/{fee['id']}/waive?organization_id={org.id}",
            json={"reason": "free month"},
            headers=_h(ctx, role),
        )
        assert r.status_code == 403, (role, r.text)

    # Weekly trend: supervision keeps attendance, income is None.
    r = await client.get(
        f"/api/v1/reports/weekly-trend?organization_id={org.id}",
        headers=_h(ctx, "ADMIN"),
    )
    assert r.status_code == 200, r.text
    assert all(
        w["collected_piasters"] is None for w in r.json()["weeks"]
    )
    r = await client.get(
        f"/api/v1/reports/weekly-trend?organization_id={org.id}",
        headers=_h(ctx, "ORGANIZATION_OWNER"),
    )
    assert r.status_code == 200, r.text
    assert all(
        isinstance(w["collected_piasters"], int)
        for w in r.json()["weeks"]
    )
    # Owner can export + price + receipt.
    r = await client.get(
        f"/api/v1/org-export.xlsx?organization_id={org.id}",
        headers=_h(ctx, "ORGANIZATION_OWNER"),
    )
    assert r.status_code == 200, r.text
    r = await client.get(
        f"/api/v1/fees/{fee['id']}/receipt?organization_id={org.id}",
        headers=_h(ctx, "PARENT"),
    )
    assert r.status_code == 200, r.text


async def test_student_list_group_hub_report_status_only(client, session):
    ctx = await _setup(client, session)
    org = ctx["org"]
    await _fee(client, ctx)

    r = await client.get(
        f"/api/v1/students?organization_id={org.id}",
        headers=_h(ctx, "ADMIN"),
    )
    row = next(
        s for s in r.json()["items"] if s["id"] == ctx["student"]["id"]
    )
    assert row["fee_status"] == "unpaid"
    assert row["fee_total_piasters"] is None
    assert row["fee_remaining_piasters"] is None

    r = await client.get(
        f"/api/v1/groups/{ctx['group']['id']}/summary"
        f"?organization_id={org.id}",
        headers=_h(ctx, "TEACHER"),
    )
    assert r.status_code == 200, r.text
    money = r.json()["money"]
    assert money["expected_piasters"] is None
    assert money["unpaid_students"] == 1
    assert money["students"][0]["status"] == "unpaid"
    assert money["students"][0]["remaining"] is None

    for role in ("ADMIN", "TEACHER", "ASSISTANT"):
        r = await client.get(
            f"/api/v1/teacher/hub?organization_id={org.id}",
            headers=_h(ctx, role),
        )
        assert r.status_code == 200, (role, r.text)
        business = r.json()["business"]
        assert business["expected_piasters"] is None, role
        assert business["unpaid_students"] == 1, role
        assert r.json()["week_summary"]["collected_piasters"] is None

    r = await client.get(
        f"/api/v1/reports/students/{ctx['student']['id']}"
        f"?organization_id={org.id}",
        headers=_h(ctx, "ADMIN"),
    )
    assert r.status_code == 200, r.text
    finance = r.json()["finance"]
    assert finance["total_fees"] is None
    assert finance["fees"][0]["status"] == "unpaid"
    assert finance["fees"][0]["amount"] is None

    # Audit log: admin sees actions, not amounts; owner sees both.
    r = await client.get(
        f"/api/v1/audit-logs?organization_id={org.id}"
        "&action=fees.created",
        headers=_h(ctx, "ADMIN"),
    )
    assert r.status_code == 200, r.text
    assert r.json()["items"][0]["details"]["amount"] is None
    r = await client.get(
        f"/api/v1/audit-logs?organization_id={org.id}"
        "&action=fees.created",
        headers=_h(ctx, "ORGANIZATION_OWNER"),
    )
    assert r.json()["items"][0]["details"]["amount"] == 15000


# --- Vodafone Cash ---------------------------------------------------------

async def _configure(client, ctx):
    org = ctx["org"]
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/vodafone-cash",
        json={"vodafone_cash_number": "+20 101 234 5678"},
        headers=_h(ctx, "ORGANIZATION_OWNER"),
    )
    assert r.status_code == 200, r.text
    assert r.json()["vodafone_cash_number"] == OWNER_NUMBER
    return r


async def test_vodafone_number_owner_set_only(client, session):
    ctx = await _setup(client, session)
    org = ctx["org"]
    # Not configured yet: honest state, no number anywhere.
    r = await client.get(
        f"/api/v1/organizations/{org.id}/vodafone-cash",
        headers=_h(ctx, "ORGANIZATION_OWNER"),
    )
    assert r.json() == {"configured": False, "vodafone_cash_number": None}
    # Admin cannot set it (settings endpoint or identity PATCH).
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/vodafone-cash",
        json={"vodafone_cash_number": OWNER_NUMBER},
        headers=_h(ctx, "ADMIN"),
    )
    assert r.status_code == 403, r.text
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/identity",
        json={"vodafone_cash_number": OWNER_NUMBER},
        headers=_h(ctx, "ADMIN"),
    )
    assert r.status_code == 403, r.text
    # Invalid number rejected.
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/vodafone-cash",
        json={"vodafone_cash_number": "12345"},
        headers=_h(ctx, "ORGANIZATION_OWNER"),
    )
    assert r.status_code == 422, r.text
    await _configure(client, ctx)
    # Supervision: configured only, never the number.
    for role in ("ADMIN", "TEACHER", "ASSISTANT"):
        r = await client.get(
            f"/api/v1/organizations/{org.id}/vodafone-cash",
            headers=_h(ctx, role),
        )
        assert r.json()["configured"] is True, role
        assert r.json()["vodafone_cash_number"] is None, role
        assert OWNER_NUMBER not in r.text, role
    # Generic org payload never carries the number.
    r = await client.get(
        f"/api/v1/organizations/{org.id}",
        headers=_h(ctx, "ADMIN"),
    )
    assert OWNER_NUMBER not in r.text
    assert "vodafone" not in r.text


async def test_claim_flow_pending_then_owner_confirms(client, session):
    ctx = await _setup(client, session)
    org = ctx["org"]
    fee = await _fee(client, ctx)

    # Before configuration: submit is an honest 409.
    r = await client.post(
        f"/api/v1/fees/{fee['id']}/vodafone-cash-claims"
        f"?organization_id={org.id}",
        data={"transaction_reference": "REF123456"},
        headers=_h(ctx, "PARENT"),
    )
    assert r.status_code == 409, r.text

    await _configure(client, ctx)
    # Pay view: student/parent see number + amount + steps.
    r = await client.get(
        f"/api/v1/fees/{fee['id']}/vodafone-cash"
        f"?organization_id={org.id}",
        headers=_h(ctx, "PARENT"),
    )
    assert r.status_code == 200, r.text
    view = r.json()
    assert view["vodafone_cash_number"] == OWNER_NUMBER
    assert view["amount_due_piasters"] == 15000
    assert view["steps"] and view["pending_claim"] is None
    # Supervision pay view: no number, no amount.
    r = await client.get(
        f"/api/v1/fees/{fee['id']}/vodafone-cash"
        f"?organization_id={org.id}",
        headers=_h(ctx, "ADMIN"),
    )
    assert r.json()["vodafone_cash_number"] is None
    assert r.json()["amount_due_piasters"] is None

    # Parent submits with screenshot -> pending, fee still unpaid.
    r = await client.post(
        f"/api/v1/fees/{fee['id']}/vodafone-cash-claims"
        f"?organization_id={org.id}",
        data={"transaction_reference": "ref 123456"},
        files={"screenshot": ("shot.png", PNG, "image/png")},
        headers=_h(ctx, "PARENT"),
    )
    assert r.status_code == 201, r.text
    claim = r.json()
    assert claim["status"] == "pending_confirmation"
    assert claim["amount_piasters"] == 15000
    assert claim["has_screenshot"] is True

    r = await client.get(
        f"/api/v1/fees/{fee['id']}?organization_id={org.id}",
        headers=_h(ctx, "ORGANIZATION_OWNER"),
    )
    assert r.json()["status"] == "unpaid"  # pending != paid

    # Second pending claim on same fee + duplicate reference guard.
    r = await client.post(
        f"/api/v1/fees/{fee['id']}/vodafone-cash-claims"
        f"?organization_id={org.id}",
        data={"transaction_reference": "OTHER999"},
        headers=_h(ctx, "STUDENT"),
    )
    assert r.status_code == 409, r.text
    fee2 = await _fee(client, ctx, amount=13000)
    r = await client.post(
        f"/api/v1/fees/{fee2['id']}/vodafone-cash-claims"
        f"?organization_id={org.id}",
        data={"transaction_reference": "REF123456"},
        headers=_h(ctx, "STUDENT"),
    )
    assert r.status_code == 409, r.text
    assert "duplicate" in r.text

    # Supervision claim list: status only.
    r = await client.get(
        f"/api/v1/finance/payment-claims?organization_id={org.id}",
        headers=_h(ctx, "ADMIN"),
    )
    assert r.status_code == 200, r.text
    row = r.json()[0]
    assert row["status"] == "pending_confirmation"
    assert row["amount_piasters"] is None
    assert row["transaction_reference"] is None
    # Screenshot is owner/own only.
    r = await client.get(
        f"/api/v1/finance/payment-claims/{claim['id']}/screenshot"
        f"?organization_id={org.id}",
        headers=_h(ctx, "ADMIN"),
    )
    assert r.status_code == 403, r.text
    r = await client.get(
        f"/api/v1/finance/payment-claims/{claim['id']}/screenshot"
        f"?organization_id={org.id}",
        headers=_h(ctx, "ORGANIZATION_OWNER"),
    )
    assert r.status_code == 200, r.text

    # Admin cannot confirm; owner can -> paid + receipt data.
    r = await client.post(
        f"/api/v1/finance/payment-claims/{claim['id']}/confirm"
        f"?organization_id={org.id}",
        headers=_h(ctx, "ADMIN"),
    )
    assert r.status_code == 403, r.text
    r = await client.post(
        f"/api/v1/finance/payment-claims/{claim['id']}/confirm"
        f"?organization_id={org.id}",
        headers=_h(ctx, "ORGANIZATION_OWNER"),
    )
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "confirmed"
    assert r.json()["fee_status"] == "paid"
    assert r.json()["payment_id"]

    r = await client.get(
        f"/api/v1/fees/{fee['id']}?organization_id={org.id}",
        headers=_h(ctx, "ADMIN"),
    )
    assert r.json()["status"] == "paid"
    r = await client.get(
        f"/api/v1/finance/collection-history?organization_id={org.id}",
        headers=_h(ctx, "ORGANIZATION_OWNER"),
    )
    assert r.json()["items"][0]["method"] == "vodafone_cash"
    assert r.json()["total_collected"] == 15000
    r = await client.get(
        f"/api/v1/fees/{fee['id']}/receipt?organization_id={org.id}",
        headers=_h(ctx, "PARENT"),
    )
    assert r.status_code == 200, r.text
    # Confirming twice is a 409, never a second payment.
    r = await client.post(
        f"/api/v1/finance/payment-claims/{claim['id']}/confirm"
        f"?organization_id={org.id}",
        headers=_h(ctx, "ORGANIZATION_OWNER"),
    )
    assert r.status_code == 409, r.text


async def test_claim_reject_frees_reference_and_balance_guard(
    client, session
):
    ctx = await _setup(client, session)
    org = ctx["org"]
    await _configure(client, ctx)
    fee = await _fee(client, ctx)

    r = await client.post(
        f"/api/v1/fees/{fee['id']}/vodafone-cash-claims"
        f"?organization_id={org.id}",
        data={"transaction_reference": "ABC12345"},
        headers=_h(ctx, "STUDENT"),
    )
    assert r.status_code == 201, r.text
    claim = r.json()
    # Reject needs a reason; admin cannot reject.
    r = await client.post(
        f"/api/v1/finance/payment-claims/{claim['id']}/reject"
        f"?organization_id={org.id}",
        json={"reason": "الرقم المرجعي غلط"},
        headers=_h(ctx, "ADMIN"),
    )
    assert r.status_code == 403, r.text
    r = await client.post(
        f"/api/v1/finance/payment-claims/{claim['id']}/reject"
        f"?organization_id={org.id}",
        json={"reason": "الرقم المرجعي غلط"},
        headers=_h(ctx, "ORGANIZATION_OWNER"),
    )
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "rejected"
    # Same reference can be resubmitted after rejection.
    r = await client.post(
        f"/api/v1/fees/{fee['id']}/vodafone-cash-claims"
        f"?organization_id={org.id}",
        data={"transaction_reference": "ABC12345"},
        headers=_h(ctx, "STUDENT"),
    )
    assert r.status_code == 201, r.text
    claim2 = r.json()
    # Cash arrives meanwhile -> confirming the full claim would
    # overpay, so confirm is a 409 (never double-count).
    r = await client.post(
        f"/api/v1/fees/{fee['id']}/payments?organization_id={org.id}",
        json={"amount": 15000, "method": "cash"},
        headers=_h(ctx, "ORGANIZATION_OWNER"),
    )
    assert r.status_code == 201, r.text
    r = await client.post(
        f"/api/v1/finance/payment-claims/{claim2['id']}/confirm"
        f"?organization_id={org.id}",
        headers=_h(ctx, "ORGANIZATION_OWNER"),
    )
    assert r.status_code == 409, r.text
    # Staff cannot submit claims on a student's behalf.
    fee3 = await _fee(client, ctx, amount=10000)
    r = await client.post(
        f"/api/v1/fees/{fee3['id']}/vodafone-cash-claims"
        f"?organization_id={org.id}",
        data={"transaction_reference": "STAFF123"},
        headers=_h(ctx, "ADMIN"),
    )
    assert r.status_code == 403, r.text
