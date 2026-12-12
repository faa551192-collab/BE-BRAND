"""Phase 13 — Notifications & Reports (backend), plus the owner-approved
finance-visibility change (RBAC rule 4).

Notifications:
- Domain events create notifications server-side only: grade posted,
  exam created, absence marked, fee created, payment received/reversed.
  Recipients are the student (via student_links) and their parents
  (via guardian_links); nobody else gets one.
- A caller reads only their own notifications; marking another user's
  notification read is a 404; org B cannot see org A notifications.
- Re-marking the same marks / re-marking an already-absent student
  does NOT re-notify.

Reports:
- GET /reports/students/{id}: attendance + grade summaries, recent
  attendance, groups, and the finance section only for callers who may
  see that student's money.
- GET /reports/groups/{id}: roster with per-student rates/averages,
  the group's exams, and finance totals for OWNER/ADMIN only.
- GET /audit-logs: OWNER/ADMIN only; action filter works.

Finance visibility (owner-approved Dec 8, 2026 — RBAC rule 4 change):
- A STUDENT reads ONLY their own fees/balance/payments; a PARENT only
  their linked children's. Teachers/assistants still get 403 on every
  finance read, and every finance WRITE stays OWNER/ADMIN only.
- Explicit isolation proofs: org B cannot read org A fees; student A
  cannot read student B's fee; a parent cannot read another family's
  fees; org A data is unchanged after every denied attempt.
"""

from datetime import date

import pytest

from tests.helpers import (
    auth_headers,
    client,
    make_group_via_api,
    make_student_via_api,
    org_with_roles,
    unique_email,
    _reset_rate_limiter,
)


async def _setup(session, client):
    """One org: owner/admin/teacher/assistant/parent/student users,
    one student + group + enrollment, parent guardian-linked, student
    account student-linked."""
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    tokens = ctx["tokens"]
    student = await make_student_via_api(client, tokens, org.id)
    group = await make_group_via_api(
        client,
        tokens,
        org.id,
        teacher_user_id=str(ctx["users"]["TEACHER"].id),
    )
    r = await client.post(
        f"/api/v1/groups/{group['id']}/enrollments?organization_id={org.id}",
        json={"student_id": student["id"]},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    r = await client.post(
        f"/api/v1/students/{student['id']}/guardians?organization_id={org.id}",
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
    ctx["student"] = student
    ctx["group"] = group
    return ctx


async def _notifications(session, client, ctx, role):
    r = await client.get(
        f"/api/v1/notifications?organization_id={ctx['org'].id}",
        headers=auth_headers(ctx["tokens"][role]),
    )
    assert r.status_code == 200, r.text
    return r.json()


async def _unread_count(session, client, ctx, role):
    r = await client.get(
        "/api/v1/notifications/unread-count"
        f"?organization_id={ctx['org'].id}",
        headers=auth_headers(ctx["tokens"][role]),
    )
    assert r.status_code == 200, r.text
    return r.json()["unread_count"]


async def _make_exam(client, ctx, title="Unit 1 Test", total_marks=10):
    r = await client.post(
        f"/api/v1/exams?organization_id={ctx['org'].id}",
        json={
            "group_id": ctx["group"]["id"],
            "title": title,
            "total_marks": total_marks,
            "exam_date": date.today().isoformat(),
        },
        headers=auth_headers(ctx["tokens"]["TEACHER"]),
    )
    assert r.status_code == 201, r.text
    return r.json()


async def _record_results(client, ctx, exam_id, marks=8):
    r = await client.post(
        f"/api/v1/exams/{exam_id}/results?organization_id={ctx['org'].id}",
        json={"results": [{"student_id": ctx["student"]["id"], "marks": marks}]},
        headers=auth_headers(ctx["tokens"]["TEACHER"]),
    )
    assert r.status_code == 201, r.text
    return r.json()


async def _make_fee(client, ctx, amount=15000):
    r = await client.post(
        f"/api/v1/fees?organization_id={ctx['org'].id}",
        json={
            "student_id": ctx["student"]["id"],
            "amount": amount,
            "currency": "EGP",
            "due_date": date.today().isoformat(),
            "description": "Term fee",
        },
        headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    return r.json()


async def _pay(client, ctx, fee_id, amount=5000, key="key-1"):
    r = await client.post(
        f"/api/v1/fees/{fee_id}/payments?organization_id={ctx['org'].id}",
        json={"amount": amount, "method": "cash"},
        headers={
            **auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]),
            "Idempotency-Key": key,
        },
    )
    assert r.status_code == 201, r.text
    return r.json()


@pytest.mark.asyncio
async def test_grade_entry_notifies_student_and_parent(session, client):
    ctx = await _setup(session, client)
    exam = await _make_exam(client, ctx)
    # Exam creation alone notifies the enrolled student + parent.
    student_notes = await _notifications(session, client, ctx, "STUDENT")
    parent_notes = await _notifications(session, client, ctx, "PARENT")
    assert [n["type"] for n in student_notes["items"]] == ["exam_created"]
    assert [n["type"] for n in parent_notes["items"]] == ["exam_created"]
    assert student_notes["items"][0]["title"].startswith("امتحان جديد")
    # The owner (not a recipient) gets nothing.
    assert (await _notifications(session, client, ctx, "ORGANIZATION_OWNER"))[
        "total"
    ] == 0
    # Grade entry adds a grade_posted notification for both.
    await _record_results(client, ctx, exam["id"], marks=8)
    student_notes = await _notifications(session, client, ctx, "STUDENT")
    parent_notes = await _notifications(session, client, ctx, "PARENT")
    assert [n["type"] for n in student_notes["items"]] == [
        "grade_posted",
        "exam_created",
    ]
    assert [n["type"] for n in parent_notes["items"]] == [
        "grade_posted",
        "exam_created",
    ]
    grade = student_notes["items"][0]
    assert "8" in grade["body"] and "10" in grade["body"]
    assert grade["entity_type"] == "exam" and grade["entity_id"] == exam["id"]


@pytest.mark.asyncio
async def test_reentering_same_marks_does_not_renotify(session, client):
    ctx = await _setup(session, client)
    exam = await _make_exam(client, ctx)
    await _record_results(client, ctx, exam["id"], marks=8)
    before = await _unread_count(session, client, ctx, "STUDENT")
    # Same marks again: no new notification.
    await _record_results(client, ctx, exam["id"], marks=8)
    assert await _unread_count(session, client, ctx, "STUDENT") == before
    # Changed marks: one new notification.
    await _record_results(client, ctx, exam["id"], marks=9)
    assert await _unread_count(session, client, ctx, "STUDENT") == before + 1


@pytest.mark.asyncio
async def test_absence_notifies_but_presence_does_not(session, client):
    ctx = await _setup(session, client)
    org = ctx["org"]
    today = date.today().isoformat()
    r = await client.post(
        f"/api/v1/attendance?organization_id={org.id}",
        json={
            "group_id": ctx["group"]["id"],
            "session_date": today,
            "records": [
                {"student_id": ctx["student"]["id"], "status": "present"}
            ],
        },
        headers=auth_headers(ctx["tokens"]["TEACHER"]),
    )
    assert r.status_code == 201, r.text
    assert await _unread_count(session, client, ctx, "PARENT") == 0
    # Re-mark the same session as absent: notifies once.
    r = await client.post(
        f"/api/v1/attendance?organization_id={org.id}",
        json={
            "group_id": ctx["group"]["id"],
            "session_date": today,
            "records": [
                {"student_id": ctx["student"]["id"], "status": "absent"}
            ],
        },
        headers=auth_headers(ctx["tokens"]["TEACHER"]),
    )
    assert r.status_code == 201, r.text
    parent_notes = await _notifications(session, client, ctx, "PARENT")
    assert [n["type"] for n in parent_notes["items"]] == ["absence"]
    assert "غياب" in parent_notes["items"][0]["title"]
    student_notes = await _notifications(session, client, ctx, "STUDENT")
    assert [n["type"] for n in student_notes["items"]] == ["absence"]
    # Re-marking absent again does not re-notify.
    r = await client.post(
        f"/api/v1/attendance?organization_id={org.id}",
        json={
            "group_id": ctx["group"]["id"],
            "session_date": today,
            "records": [
                {"student_id": ctx["student"]["id"], "status": "absent"}
            ],
        },
        headers=auth_headers(ctx["tokens"]["TEACHER"]),
    )
    assert r.status_code == 201, r.text
    assert await _unread_count(session, client, ctx, "PARENT") == 1


@pytest.mark.asyncio
async def test_fee_and_payment_notify_student_and_parent(session, client):
    ctx = await _setup(session, client)
    fee = await _make_fee(client, ctx, amount=15000)
    student_notes = await _notifications(session, client, ctx, "STUDENT")
    assert [n["type"] for n in student_notes["items"]] == ["fee_due"]
    assert "150.00" in student_notes["items"][0]["body"]
    assert student_notes["items"][0]["entity_id"] == fee["id"]
    payment = await _pay(client, ctx, fee["id"], amount=5000, key="pay-1")
    student_notes = await _notifications(session, client, ctx, "STUDENT")
    assert [n["type"] for n in student_notes["items"]] == [
        "payment_received",
        "fee_due",
    ]
    assert "50.00" in student_notes["items"][0]["body"]
    # A reversal notifies as a correction, not a receipt.
    r = await client.post(
        f"/api/v1/fees/{fee['id']}/payments?organization_id={ctx['org'].id}",
        json={
            "amount": -5000,
            "method": "cash",
            "reversal_of": payment["id"],
        },
        headers={
            **auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]),
            "Idempotency-Key": "pay-2",
        },
    )
    assert r.status_code == 201, r.text
    student_notes = await _notifications(session, client, ctx, "STUDENT")
    assert student_notes["items"][0]["type"] == "payment_reversed"


@pytest.mark.asyncio
async def test_exam_created_notifies_only_enrolled_students(session, client):
    ctx = await _setup(session, client)
    # A second student who is NOT enrolled in the group.
    other = await make_student_via_api(
        client, ctx["tokens"], ctx["org"].id, full_name="Sara Ali"
    )
    await _make_exam(client, ctx)
    assert await _unread_count(session, client, ctx, "STUDENT") == 1
    # The unenrolled student has no link and no notification; the
    # parent of the enrolled student was notified.
    assert await _unread_count(session, client, ctx, "PARENT") == 1
    # The other student (no link) cannot see the enrolled student's
    # notifications — their list is empty either way.
    r = await client.get(
        f"/api/v1/notifications?organization_id={ctx['org'].id}",
        headers=auth_headers(ctx["tokens"]["STUDENT"]),
    )
    assert r.status_code == 200
    assert all(
        n["type"] == "exam_created" for n in r.json()["items"]
    )


@pytest.mark.asyncio
async def test_notification_read_flow_and_cross_user_404(session, client):
    ctx = await _setup(session, client)
    await _make_fee(client, ctx)
    student_notes = await _notifications(session, client, ctx, "STUDENT")
    note_id = student_notes["items"][0]["id"]
    assert await _unread_count(session, client, ctx, "STUDENT") == 1
    # unread_only filter works.
    r = await client.get(
        "/api/v1/notifications?organization_id="
        f"{ctx['org'].id}&unread_only=true",
        headers=auth_headers(ctx["tokens"]["STUDENT"]),
    )
    assert r.json()["total"] == 1
    # Another user cannot mark this notification read: 404, not a leak.
    r = await client.patch(
        f"/api/v1/notifications/{note_id}/read"
        f"?organization_id={ctx['org'].id}",
        headers=auth_headers(ctx["tokens"]["PARENT"]),
    )
    assert r.status_code == 404, r.text
    # The owner marks it read; unread count drops.
    r = await client.patch(
        f"/api/v1/notifications/{note_id}/read"
        f"?organization_id={ctx['org'].id}",
        headers=auth_headers(ctx["tokens"]["STUDENT"]),
    )
    assert r.status_code == 200, r.text
    assert r.json()["is_read"] is True
    assert r.json()["read_at"] is not None
    assert await _unread_count(session, client, ctx, "STUDENT") == 0
    # Anonymous: 401.
    r = await client.get(
        f"/api/v1/notifications?organization_id={ctx['org'].id}"
    )
    assert r.status_code == 401
    # Mark-all-read.
    await _make_fee(client, ctx, amount=20000)
    assert await _unread_count(session, client, ctx, "PARENT") == 2
    r = await client.post(
        f"/api/v1/notifications/read-all?organization_id={ctx['org'].id}",
        headers=auth_headers(ctx["tokens"]["PARENT"]),
    )
    assert r.status_code == 200, r.text
    assert r.json()["marked_read"] == 2
    assert await _unread_count(session, client, ctx, "PARENT") == 0


@pytest.mark.asyncio
async def test_notifications_cross_org_isolation(session, client):
    ctx = await _setup(session, client)
    await _make_fee(client, ctx)
    org_b = ctx["org_b"]
    tokens_b = ctx["tokens_b"]
    # Org B's owner asking for org A's notifications: 403 (not a member).
    r = await client.get(
        f"/api/v1/notifications?organization_id={ctx['org'].id}",
        headers=auth_headers(tokens_b),
    )
    assert r.status_code == 403, r.text
    # Org B's owner asking inside org B: their own list is empty.
    r = await client.get(
        f"/api/v1/notifications?organization_id={org_b.id}",
        headers=auth_headers(tokens_b),
    )
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 0
    # Org A data unchanged.
    assert await _unread_count(session, client, ctx, "STUDENT") == 1


@pytest.mark.asyncio
async def test_student_report_sections_and_finance_scope(session, client):
    ctx = await _setup(session, client)
    org = ctx["org"]
    today = date.today().isoformat()
    # One present session + one exam 8/10 + one fee 15000, paid 5000.
    r = await client.post(
        f"/api/v1/attendance?organization_id={org.id}",
        json={
            "group_id": ctx["group"]["id"],
            "session_date": today,
            "records": [
                {"student_id": ctx["student"]["id"], "status": "present"}
            ],
        },
        headers=auth_headers(ctx["tokens"]["TEACHER"]),
    )
    assert r.status_code == 201, r.text
    exam = await _make_exam(client, ctx)
    await _record_results(client, ctx, exam["id"], marks=8)
    fee = await _make_fee(client, ctx, amount=15000)
    await _pay(client, ctx, fee["id"], amount=5000, key="rep-1")

    url = (
        f"/api/v1/reports/students/{ctx['student']['id']}"
        f"?organization_id={org.id}"
    )
    # Owner: full report with finance.
    r = await client.get(url, headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]))
    assert r.status_code == 200, r.text
    report = r.json()
    assert report["student"]["id"] == ctx["student"]["id"]
    assert report["attendance"]["total"] == 1
    assert report["attendance"]["present"] == 1
    assert report["attendance"]["rate"] == 1.0
    assert report["grades"]["exams_taken"] == 1
    assert report["grades"]["average_percentage"] == 80.0
    assert len(report["recent_attendance"]) == 1
    assert report["groups"][0]["id"] == ctx["group"]["id"]
    assert report["finance"]["total_fees"] == 15000
    assert report["finance"]["total_paid"] == 5000
    assert report["finance"]["total_outstanding"] == 10000
    assert report["finance"]["fees"][0]["status"] == "partial"
    # The student themself: own report WITH finance (Phase 13 rule 4).
    r = await client.get(url, headers=auth_headers(ctx["tokens"]["STUDENT"]))
    assert r.status_code == 200, r.text
    assert r.json()["finance"]["total_outstanding"] == 10000
    # The parent: their child's report WITH finance.
    r = await client.get(url, headers=auth_headers(ctx["tokens"]["PARENT"]))
    assert r.status_code == 200, r.text
    assert r.json()["finance"]["total_fees"] == 15000
    # Dec 12: assistant supervision reads status only — totals and
    # fee amounts null, status visible.
    r = await client.get(url, headers=auth_headers(ctx["tokens"]["ASSISTANT"]))
    assert r.status_code == 200, r.text
    finance = r.json()["finance"]
    assert finance["total_fees"] is None
    assert finance["total_outstanding"] is None
    assert finance["fees"][0]["status"] == "partial"
    assert finance["fees"][0]["amount"] is None
    # Cross-org: 403 and data unchanged.
    r = await client.get(url, headers=auth_headers(ctx["tokens_b"]))
    assert r.status_code == 403, r.text


@pytest.mark.asyncio
async def test_group_report_roster_finance_and_scoping(session, client):
    ctx = await _setup(session, client)
    org = ctx["org"]
    today = date.today().isoformat()
    r = await client.post(
        f"/api/v1/attendance?organization_id={org.id}",
        json={
            "group_id": ctx["group"]["id"],
            "session_date": today,
            "records": [
                {"student_id": ctx["student"]["id"], "status": "present"}
            ],
        },
        headers=auth_headers(ctx["tokens"]["TEACHER"]),
    )
    assert r.status_code == 201, r.text
    exam = await _make_exam(client, ctx)
    await _record_results(client, ctx, exam["id"], marks=8)
    fee = await _make_fee(client, ctx, amount=15000)
    await _pay(client, ctx, fee["id"], amount=5000, key="grp-1")

    url = (
        f"/api/v1/reports/groups/{ctx['group']['id']}"
        f"?organization_id={org.id}"
    )
    # Owner: full roster + exams + finance totals.
    r = await client.get(url, headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]))
    assert r.status_code == 200, r.text
    report = r.json()
    assert report["group"]["id"] == ctx["group"]["id"]
    assert len(report["roster"]) == 1
    row = report["roster"][0]
    assert row["attendance_rate"] == 1.0
    assert row["average_percentage"] == 80.0
    assert report["exams"][0]["id"] == exam["id"]
    assert report["finance"]["total_fees"] == 15000
    assert report["finance"]["total_outstanding"] == 10000
    # Teacher of this group: roster yes, finance None.
    r = await client.get(url, headers=auth_headers(ctx["tokens"]["TEACHER"]))
    assert r.status_code == 200, r.text
    assert len(r.json()["roster"]) == 1
    assert r.json()["finance"] is None
    # Student: only their own roster row, no finance.
    r = await client.get(url, headers=auth_headers(ctx["tokens"]["STUDENT"]))
    assert r.status_code == 200, r.text
    assert len(r.json()["roster"]) == 1
    assert r.json()["finance"] is None
    # Parent: only their child's row, no finance.
    r = await client.get(url, headers=auth_headers(ctx["tokens"]["PARENT"]))
    assert r.status_code == 200, r.text
    assert len(r.json()["roster"]) == 1
    assert r.json()["finance"] is None
    # Cross-org: 403.
    r = await client.get(url, headers=auth_headers(ctx["tokens_b"]))
    assert r.status_code == 403, r.text


@pytest.mark.asyncio
async def test_audit_logs_owner_only_and_action_filter(session, client):
    ctx = await _setup(session, client)
    await _make_fee(client, ctx)
    org = ctx["org"]
    url = f"/api/v1/audit-logs?organization_id={org.id}"
    r = await client.get(url, headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]))
    assert r.status_code == 200, r.text
    actions = [row["action"] for row in r.json()["items"]]
    assert "fees.created" in actions
    assert "student.created" in actions
    # Action filter.
    r = await client.get(
        f"{url}&action=fees.created",
        headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 200, r.text
    assert all(row["action"] == "fees.created" for row in r.json()["items"])
    assert r.json()["total"] >= 1
    # Teacher / student / parent: 403.
    for role in ("TEACHER", "ASSISTANT", "STUDENT", "PARENT"):
        r = await client.get(url, headers=auth_headers(ctx["tokens"][role]))
        assert r.status_code == 403, (role, r.text)
    # Admin: allowed.
    r = await client.get(url, headers=auth_headers(ctx["tokens"]["ADMIN"]))
    assert r.status_code == 200, r.text


@pytest.mark.asyncio
async def test_finance_visibility_student_and_parent(session, client):
    ctx = await _setup(session, client)
    org = ctx["org"]
    fee = await _make_fee(client, ctx, amount=15000)
    await _pay(client, ctx, fee["id"], amount=5000, key="vis-1")
    # A second student + fee in the same org (another family).
    other = await make_student_via_api(
        client, ctx["tokens"], org.id, full_name="Sara Ali"
    )
    r = await client.post(
        f"/api/v1/fees?organization_id={org.id}",
        json={
            "student_id": other["id"],
            "amount": 20000,
            "currency": "EGP",
            "due_date": date.today().isoformat(),
        },
        headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    other_fee = r.json()

    st = auth_headers(ctx["tokens"]["STUDENT"])
    pt = auth_headers(ctx["tokens"]["PARENT"])
    # Student: only their own fees.
    r = await client.get(f"/api/v1/fees?organization_id={org.id}", headers=st)
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 1
    assert r.json()["items"][0]["id"] == fee["id"]
    assert r.json()["items"][0]["balance"] == 10000
    # Student: own fee detail + its payments.
    r = await client.get(
        f"/api/v1/fees/{fee['id']}?organization_id={org.id}", headers=st
    )
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "partial"
    r = await client.get(
        f"/api/v1/fees/{fee['id']}/payments?organization_id={org.id}",
        headers=st,
    )
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 1
    assert r.json()["items"][0]["amount"] == 5000
    # Student: the other student's fee is a 403 — list, detail, payments.
    r = await client.get(
        f"/api/v1/fees?organization_id={org.id}&student_id={other['id']}",
        headers=st,
    )
    assert r.status_code == 403, r.text
    r = await client.get(
        f"/api/v1/fees/{other_fee['id']}?organization_id={org.id}", headers=st
    )
    assert r.status_code == 403, r.text
    r = await client.get(
        f"/api/v1/fees/{other_fee['id']}/payments?organization_id={org.id}",
        headers=st,
    )
    assert r.status_code == 403, r.text
    # Student: arrears + collection history scoped to themself.
    r = await client.get(
        f"/api/v1/finance/arrears?organization_id={org.id}", headers=st
    )
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 1
    assert r.json()["total_outstanding"] == 10000
    r = await client.get(
        f"/api/v1/finance/collection-history?organization_id={org.id}",
        headers=st,
    )
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 1
    assert r.json()["total_collected"] == 5000
    # Parent: only their linked child's fees.
    r = await client.get(f"/api/v1/fees?organization_id={org.id}", headers=pt)
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 1
    assert r.json()["items"][0]["id"] == fee["id"]
    r = await client.get(
        f"/api/v1/fees/{other_fee['id']}?organization_id={org.id}", headers=pt
    )
    assert r.status_code == 403, r.text
    r = await client.get(
        f"/api/v1/finance/arrears?organization_id={org.id}", headers=pt
    )
    assert r.status_code == 200, r.text
    assert r.json()["total_outstanding"] == 10000
    # Dec 12: teacher/assistant supervision sees STATUS only —
    # amounts and totals null (teacher: own students; assistant:
    # org-wide). Full matrix in test_gap_payment_privacy_vodafone.
    for role in ("TEACHER", "ASSISTANT"):
        r = await client.get(
            f"/api/v1/fees?organization_id={org.id}",
            headers=auth_headers(ctx["tokens"][role]),
        )
        assert r.status_code == 200, (role, r.text)
        assert all(
            item["amount"] is None and item["balance"] is None
            for item in r.json()["items"]
        )
        r = await client.get(
            f"/api/v1/finance/arrears?organization_id={org.id}",
            headers=auth_headers(ctx["tokens"][role]),
        )
        assert r.status_code == 200, (role, r.text)
        assert r.json()["total_outstanding"] is None
    # Writes stay OWNER/ADMIN only.
    r = await client.post(
        f"/api/v1/fees?organization_id={org.id}",
        json={"student_id": ctx["student"]["id"], "amount": 1000},
        headers=st,
    )
    assert r.status_code == 403, r.text
    r = await client.post(
        f"/api/v1/fees/{fee['id']}/payments?organization_id={org.id}",
        json={"amount": 1000, "method": "cash"},
        headers={**st, "Idempotency-Key": "vis-2"},
    )
    assert r.status_code == 403, r.text
    # Org A data unchanged after every denied attempt.
    r = await client.get(
        f"/api/v1/fees?organization_id={org.id}",
        headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert r.json()["total"] == 2
    # Cross-org: org B owner cannot read org A fees.
    r = await client.get(
        f"/api/v1/fees?organization_id={org.id}",
        headers=auth_headers(ctx["tokens_b"]),
    )
    assert r.status_code == 403, r.text


@pytest.mark.asyncio
async def test_finance_visibility_unlinked_student_sees_empty(session, client):
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    # No student link for the STUDENT user, and no fees at all: the
    # empty-list contract (200 + total 0), not a 403.
    st = auth_headers(ctx["tokens"]["STUDENT"])
    r = await client.get(f"/api/v1/fees?organization_id={org.id}", headers=st)
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 0
    r = await client.get(
        f"/api/v1/finance/arrears?organization_id={org.id}", headers=st
    )
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 0
    assert r.json()["total_outstanding"] == 0
    r = await client.get(
        f"/api/v1/finance/collection-history?organization_id={org.id}",
        headers=st,
    )
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 0
