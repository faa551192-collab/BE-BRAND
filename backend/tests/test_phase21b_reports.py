"""Phase 21B — Reports improvements + dashboard data (backend).

- GET /reports/at-risk: attendance < 75% and/or average < 50%
  flags a student, with the reason(s); clean students are not
  flagged; TEACHER sees only their own students; STUDENT/PARENT
  get 403; org B cannot read org A's flags.
- GET /reports/groups/compare: attendance / grades / money side by
  side per group; money is OWNER/ADMIN only (null for teachers).
- GET /reports/weekly-trend: 4 Egyptian weeks of attendance rate +
  income, plus the top 3 students of the current week; finance
  roles only.
- GET /reports/attention: groups with no video, students with no
  fee recorded, exams with ungraded students; finance roles only.
- GET /teacher/students/{id}/file?attendance_limit=: the parent
  home's full-history read (a parent reads only a linked child).
"""

from datetime import date, timedelta

import pytest

from tests.helpers import (
    _reset_rate_limiter,
    auth_headers,
    client,
    make_group_via_api,
    make_student_via_api,
    org_with_roles,
)


async def _setup(session, client):
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    tokens = ctx["tokens"]
    group = await make_group_via_api(
        client,
        tokens,
        org.id,
        teacher_user_id=str(ctx["users"]["TEACHER"].id),
    )
    ctx["group"] = group
    return ctx


async def _add_student(session, client, ctx, name, **overrides):
    student = await make_student_via_api(
        client, ctx["tokens"], ctx["org"].id,
        full_name=name, **overrides,
    )
    r = await client.post(
        f"/api/v1/groups/{ctx['group']['id']}/enrollments"
        f"?organization_id={ctx['org'].id}",
        json={"student_id": student["id"]},
        headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    return student


async def _record_attendance(client, ctx, student_id, session_date, status):
    r = await client.post(
        f"/api/v1/attendance?organization_id={ctx['org'].id}",
        json={
            "group_id": ctx["group"]["id"],
            "session_date": session_date.isoformat(),
            "records": [{"student_id": student_id, "status": status}],
        },
        headers=auth_headers(ctx["tokens"]["TEACHER"]),
    )
    assert r.status_code == 201, r.text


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


async def _record_result(client, ctx, exam_id, student_id, marks):
    r = await client.post(
        f"/api/v1/exams/{exam_id}/results?organization_id={ctx['org'].id}",
        json={"results": [{"student_id": student_id, "marks": marks}]},
        headers=auth_headers(ctx["tokens"]["TEACHER"]),
    )
    assert r.status_code == 201, r.text


async def _make_fee(client, ctx, student_id, amount=15000):
    r = await client.post(
        f"/api/v1/fees?organization_id={ctx['org'].id}",
        json={
            "student_id": student_id,
            "amount": amount,
            "currency": "EGP",
            "due_date": date.today().isoformat(),
            "description": "Term fee",
        },
        headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    return r.json()


async def _pay(client, ctx, fee_id, amount, key):
    r = await client.post(
        f"/api/v1/fees/{fee_id}/payments?organization_id={ctx['org'].id}",
        json={"amount": amount, "method": "cash"},
        headers={
            **auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]),
            "Idempotency-Key": key,
        },
    )
    assert r.status_code == 201, r.text


async def _get(client, ctx, path, role="ORGANIZATION_OWNER"):
    return await client.get(
        f"/api/v1{path}?organization_id={ctx['org'].id}",
        headers=auth_headers(ctx["tokens"][role]),
    )


# --- at-risk ---------------------------------------------------------------

@pytest.mark.asyncio
async def test_at_risk_flags_low_attendance_and_low_grades(session, client):
    ctx = await _setup(session, client)
    low_att = await _add_student(session, client, ctx, "Low Attendance")
    low_grades = await _add_student(session, client, ctx, "Low Grades")
    clean = await _add_student(session, client, ctx, "Clean Student")
    # 4 sessions: low_att present once, absent 3 times -> rate 25%.
    base = date.today() - timedelta(days=20)
    for i, status in enumerate(["present", "absent", "absent", "absent"]):
        await _record_attendance(
            client, ctx, low_att["id"], base + timedelta(days=i), status
        )
    # Clean student: present at the same 4 sessions.
    for i in range(4):
        await _record_attendance(
            client, ctx, clean["id"], base + timedelta(days=i), "present"
        )
    # Grades: low_grades 4/10 (40%), clean 9/10 (90%).
    exam = await _make_exam(client, ctx)
    await _record_result(client, ctx, exam["id"], low_grades["id"], 4)
    await _record_result(client, ctx, exam["id"], clean["id"], 9)
    # Low-attendance student never sat the exam: no grade reason.
    r = await _get(client, ctx, "/reports/at-risk")
    assert r.status_code == 200, r.text
    rows = {row["student_id"]: row for row in r.json()}
    assert low_att["id"] in rows
    assert rows[low_att["id"]]["reasons"] == ["low_attendance"]
    assert rows[low_att["id"]]["attendance_rate"] == 0.25
    assert low_grades["id"] in rows
    assert rows[low_grades["id"]]["reasons"] == ["low_grades"]
    assert rows[low_grades["id"]]["average_percentage"] == 40.0
    assert clean["id"] not in rows


@pytest.mark.asyncio
async def test_at_risk_both_reasons_and_rbac(session, client):
    ctx = await _setup(session, client)
    both = await _add_student(session, client, ctx, "Both Reasons")
    base = date.today() - timedelta(days=20)
    for i, status in enumerate(["present", "absent", "absent", "absent"]):
        await _record_attendance(
            client, ctx, both["id"], base + timedelta(days=i), status
        )
    exam = await _make_exam(client, ctx)
    await _record_result(client, ctx, exam["id"], both["id"], 3)
    r = await _get(client, ctx, "/reports/at-risk")
    assert r.status_code == 200, r.text
    rows = {row["student_id"]: row for row in r.json()}
    assert rows[both["id"]]["reasons"] == ["low_attendance", "low_grades"]
    # A teacher (own group) sees it; a student and a parent do not.
    assert (await _get(client, ctx, "/reports/at-risk", "TEACHER")).status_code == 200
    assert (await _get(client, ctx, "/reports/at-risk", "STUDENT")).status_code == 403
    assert (await _get(client, ctx, "/reports/at-risk", "PARENT")).status_code == 403
    # Org B's owner cannot read org A's flags (not a member there).
    r = await client.get(
        f"/api/v1/reports/at-risk?organization_id={ctx['org'].id}",
        headers=auth_headers(ctx["tokens_b"]),
    )
    assert r.status_code == 403, r.text


# --- group comparison ------------------------------------------------------

@pytest.mark.asyncio
async def test_groups_compare_money_and_rbac(session, client):
    ctx = await _setup(session, client)
    s1 = await _add_student(session, client, ctx, "Payer One")
    s2 = await _add_student(session, client, ctx, "Payer Two")
    group_b = await make_group_via_api(
        client, ctx["tokens"], ctx["org"].id, name="Prep 1 — Group B",
        grade_level="prep1",
    )
    r = await client.post(
        f"/api/v1/groups/{group_b['id']}/enrollments"
        f"?organization_id={ctx['org'].id}",
        json={"student_id": s2["id"]},
        headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    # Group A: one present session each; fee 15000, paid 5000.
    today = date.today()
    await _record_attendance(client, ctx, s1["id"], today, "present")
    fee = await _make_fee(client, ctx, s1["id"], amount=15000)
    await _pay(client, ctx, fee["id"], 5000, key="cmp-pay-1")
    exam = await _make_exam(client, ctx)
    await _record_result(client, ctx, exam["id"], s1["id"], 8)
    r = await _get(client, ctx, "/reports/groups/compare")
    assert r.status_code == 200, r.text
    rows = {row["group_id"]: row for row in r.json()}
    assert len(rows) == 2
    a = rows[ctx["group"]["id"]]
    assert a["attendance_rate_pct"] == 100.0
    assert a["average_percentage"] == 80.0
    assert a["finance"] == {
        "total_fees": 15000,
        "total_paid": 5000,
        "total_outstanding": 10000,
    }
    b = rows[group_b["id"]]
    assert b["attendance_rate_pct"] is None  # no sessions yet
    assert b["average_percentage"] is None
    assert b["finance"]["total_fees"] == 0
    # Teacher: same rows, no money; student: 403.
    r = await _get(client, ctx, "/reports/groups/compare", "TEACHER")
    assert r.status_code == 200, r.text
    assert all(row["finance"] is None for row in r.json())
    assert (await _get(client, ctx, "/reports/groups/compare", "STUDENT")).status_code == 403


# --- weekly trend ----------------------------------------------------------

@pytest.mark.asyncio
async def test_weekly_trend_four_weeks_and_top_students(session, client):
    ctx = await _setup(session, client)
    star = await _add_student(session, client, ctx, "Star Student")
    other = await _add_student(session, client, ctx, "Other Student")
    today = date.today()
    await _record_attendance(client, ctx, star["id"], today, "present")
    await _record_attendance(client, ctx, other["id"], today, "absent")
    fee = await _make_fee(client, ctx, star["id"], amount=15000)
    await _pay(client, ctx, fee["id"], 5000, key="trend-pay-1")
    r = await _get(client, ctx, "/reports/weekly-trend")
    assert r.status_code == 200, r.text
    body = r.json()
    assert len(body["weeks"]) == 4
    current = body["weeks"][-1]
    assert current["sessions"] == 2
    assert current["attendance_rate_pct"] == 50.0
    assert current["collected_piasters"] == 5000
    assert [s["full_name"] for s in body["top_students"]] == ["Star Student"]
    assert body["top_students"][0]["attendance_rate_pct"] == 100.0
    # Students and parents get no org money: 403.
    assert (await _get(client, ctx, "/reports/weekly-trend", "STUDENT")).status_code == 403
    assert (await _get(client, ctx, "/reports/weekly-trend", "PARENT")).status_code == 403


# --- attention -------------------------------------------------------------

@pytest.mark.asyncio
async def test_attention_lists_then_clears(session, client):
    ctx = await _setup(session, client)
    s1 = await _add_student(session, client, ctx, "No Fee Student")
    exam = await _make_exam(client, ctx)
    r = await _get(client, ctx, "/reports/attention")
    assert r.status_code == 200, r.text
    body = r.json()
    assert [g["group_id"] for g in body["groups_without_video"]] == [ctx["group"]["id"]]
    assert [s["student_id"] for s in body["students_without_fees"]] == [s1["id"]]
    assert [e["exam_id"] for e in body["ungraded_exams"]] == [exam["id"]]
    assert body["ungraded_exams"][0]["missing_count"] == 1
    # Fix all three: link a video, record a fee, grade the exam.
    r = await client.post(
        f"/api/v1/learning-materials/link?organization_id={ctx['org'].id}",
        json={
            "group_id": ctx["group"]["id"],
            "title": "Lesson 1",
            "source_type": "youtube",
            "source_url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        },
        headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    await _make_fee(client, ctx, s1["id"])
    await _record_result(client, ctx, exam["id"], s1["id"], 7)
    r = await _get(client, ctx, "/reports/attention")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["groups_without_video"] == []
    assert body["students_without_fees"] == []
    assert body["ungraded_exams"] == []
    assert (await _get(client, ctx, "/reports/attention", "STUDENT")).status_code == 403


# --- student file: full history for parents --------------------------------

@pytest.mark.asyncio
async def test_student_file_attendance_limit_and_parent_access(session, client):
    ctx = await _setup(session, client)
    student = await _add_student(session, client, ctx, "History Kid")
    r = await client.post(
        f"/api/v1/students/{student['id']}/guardians"
        f"?organization_id={ctx['org'].id}",
        json={"parent_user_id": str(ctx["users"]["PARENT"].id)},
        headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    base = date.today() - timedelta(days=10)
    for i in range(3):
        await _record_attendance(
            client, ctx, student["id"], base + timedelta(days=i), "present"
        )
    # Default cap (30) returns all 3; limit=2 returns 2.
    r = await _get(
        client, ctx,
        f"/teacher/students/{student['id']}/file", "PARENT",
    )
    assert r.status_code == 200, r.text
    assert len(r.json()["attendance"]["recent"]) == 3
    r = await client.get(
        f"/api/v1/teacher/students/{student['id']}/file"
        f"?organization_id={ctx['org'].id}&attendance_limit=2",
        headers=auth_headers(ctx["tokens"]["PARENT"]),
    )
    assert r.status_code == 200, r.text
    assert len(r.json()["attendance"]["recent"]) == 2
    # Org B's owner cannot read org A's student file.
    r = await client.get(
        f"/api/v1/teacher/students/{student['id']}/file"
        f"?organization_id={ctx['org'].id}",
        headers=auth_headers(ctx["tokens_b"]),
    )
    assert r.status_code == 403, r.text
