"""Phase 18 — Teacher Hub tests.

Covers: student codes (create/search/conflict/isolation), group
schedules + today's sessions, hub business math, alerts and
needs-follow-up, pending homework, week summary, teacher notes,
invite links (create/redeem/revoke/expire), duplicate group/exam,
print sheet, student file, and assistant-job gating (grades/fees/
attendance). All through the real API with real Argon2id logins.
"""

import uuid
from datetime import UTC, date, timedelta

import pytest
from sqlalchemy import select

from app.consent import CONSENT_VERSION
from tests.helpers import (
    STRONG_PASSWORD,
    _reset_rate_limiter,  # noqa: F401
    auth_headers,
    client,  # noqa: F401
    login,  # noqa: F401
    make_group_via_api,
    make_member,
    make_student_via_api,
    make_user,
    org_with_roles,
    unique_email,
)

TODAY = date.today()
YESTERDAY = TODAY - timedelta(days=1)
TWO_DAYS_AGO = TODAY - timedelta(days=2)
THREE_DAYS_AGO = TODAY - timedelta(days=3)
NEXT_WEEK = TODAY + timedelta(days=7)


def _hub_url(org_id):
    return f"/api/v1/teacher/hub?organization_id={org_id}"


def _students_url(org_id):
    return f"/api/v1/students?organization_id={org_id}"


def _enroll(client, tokens, org_id, group_id, student_id):
    return client.post(
        f"/api/v1/groups/{group_id}/enrollments?organization_id={org_id}",
        json={"student_id": str(student_id)},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )


async def _setup(client, session):
    """Org with all roles; teacher-owned group with two enrolled
    students (s1 with code 1101, s2 with code 1102); one owner-owned
    group with no schedule."""
    setup = await org_with_roles(session, client)
    org = setup["org"]
    teacher = setup["users"]["TEACHER"]
    group = await make_group_via_api(
        client,
        setup["tokens"],
        org.id,
        teacher_user_id=str(teacher.id),
        name="Prep 1 — Group A",
    )
    group_other = await make_group_via_api(
        client, setup["tokens"], org.id, name="Prep 2 — Group B"
    )
    s1 = await make_student_via_api(
        client, setup["tokens"], org.id, full_name="Ahmed Hassan", code="1101"
    )
    s2 = await make_student_via_api(
        client,
        setup["tokens"],
        org.id,
        full_name="Sara Mohamed",
        grade_level="prep2",
        code="1102",
    )
    for student in (s1, s2):
        r = await _enroll(client, setup["tokens"], org.id, group["id"], student["id"])
        assert r.status_code == 201, r.text
    return {
        "setup": setup,
        "org": org,
        "teacher": teacher,
        "group": group,
        "group_other": group_other,
        "s1": s1,
        "s2": s2,
    }


async def _make_fee(client, tokens, org_id, student_id, amount, due=None, role="ORGANIZATION_OWNER"):
    payload = {
        "student_id": str(student_id),
        "amount": amount,
        "currency": None,
        "due_date": due.isoformat() if due else None,
        "description": None,
    }
    r = await client.post(
        f"/api/v1/fees?organization_id={org_id}",
        json=payload,
        headers=auth_headers(tokens[role]),
    )
    assert r.status_code == 201, r.text
    return r.json()


async def _pay(client, tokens, org_id, fee_id, amount, role="ORGANIZATION_OWNER"):
    return await client.post(
        f"/api/v1/fees/{fee_id}/payments?organization_id={org_id}",
        json={"amount": amount, "method": "cash", "currency": None},
        headers=auth_headers(tokens[role]),
    )


async def _record(client, tokens, org_id, group_id, session_date, records, role="ORGANIZATION_OWNER"):
    return await client.post(
        f"/api/v1/attendance?organization_id={org_id}",
        json={
            "group_id": str(group_id),
            "session_date": session_date.isoformat(),
            "records": [
                {"student_id": str(sid), "status": status}
                for sid, status in records
            ],
        },
        headers=auth_headers(tokens[role]),
    )


def _js_weekday(d: date) -> int:
    return (d.weekday() + 1) % 7


# --- student codes -----------------------------------------------------------

async def test_student_code_create_search_conflict(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    # Search by code finds the student instantly.
    r = await client.get(
        _students_url(org.id) + "&q=1101", headers=owner_h
    )
    assert r.status_code == 200, r.text
    assert [s["full_name"] for s in r.json()["items"]] == ["Ahmed Hassan"]
    # Partial code search works too.
    r = await client.get(
        _students_url(org.id) + "&q=110", headers=owner_h
    )
    assert r.status_code == 200
    assert r.json()["total"] == 2
    # A second student with the same code is a 409.
    r = await client.post(
        _students_url(org.id),
        json={
            "full_name": "Omar Ali",
            "grade_level": "prep1",
            "code": "1101",
        },
        headers=owner_h,
    )
    assert r.status_code == 409, r.text
    # Updating a student onto a taken code is a 409 too.
    r = await client.patch(
        f"/api/v1/students/{ctx['s2']['id']}?organization_id={org.id}",
        json={"code": "1101"},
        headers=owner_h,
    )
    assert r.status_code == 409, r.text
    # Clearing a code with "" frees it.
    r = await client.patch(
        f"/api/v1/students/{ctx['s1']['id']}?organization_id={org.id}",
        json={"code": ""},
        headers=owner_h,
    )
    assert r.status_code == 200, r.text
    assert r.json()["code"] is None
    r = await client.post(
        _students_url(org.id),
        json={
            "full_name": "Omar Ali",
            "grade_level": "prep1",
            "code": "1101",
        },
        headers=owner_h,
    )
    assert r.status_code == 201, r.text
    # Bad codes are rejected.
    for bad in ("has space", "x" * 21):
        r = await client.post(
            _students_url(org.id),
            json={
                "full_name": "Bad Code",
                "grade_level": "prep1",
                "code": bad,
            },
            headers=owner_h,
        )
        assert r.status_code == 422, r.text


async def test_student_code_same_code_other_org_ok(client, session):
    ctx = await _setup(client, session)
    org_b = ctx["setup"]["org_b"]
    tokens_b = ctx["setup"]["tokens_b"]
    r = await client.post(
        _students_url(org_b.id),
        json={
            "full_name": "Ahmed Hassan",
            "grade_level": "prep1",
            "code": "1101",
        },
        headers=auth_headers(tokens_b),
    )
    assert r.status_code == 201, r.text
    assert r.json()["code"] == "1101"


# --- schedules + today's sessions --------------------------------------------

async def test_group_schedules_and_hub_today_sessions(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    # Give group A a schedule for today; group B keeps none.
    r = await client.patch(
        f"/api/v1/groups/{ctx['group']['id']}?organization_id={org.id}",
        json={
            "schedules": [
                {"weekday": _js_weekday(TODAY), "start_time": "16:00", "end_time": "17:30"},
                {"weekday": (_js_weekday(TODAY) + 1) % 7, "start_time": "10:00"},
            ]
        },
        headers=owner_h,
    )
    assert r.status_code == 200, r.text
    assert len(r.json()["schedules"]) == 2
    # Schedules come back ordered by weekday (0=Sunday), so on a
    # Saturday tomorrow's Sunday slot sorts before today's; look the
    # slots up by weekday instead of by position.
    by_weekday = {s["weekday"]: s for s in r.json()["schedules"]}
    assert by_weekday[_js_weekday(TODAY)]["start_time"] == "16:00"
    assert by_weekday[(_js_weekday(TODAY) + 1) % 7]["start_time"] == "10:00"
    # Bad schedules are rejected.
    r = await client.patch(
        f"/api/v1/groups/{ctx['group']['id']}?organization_id={org.id}",
        json={"schedules": [{"weekday": 9, "start_time": "16:00"}]},
        headers=owner_h,
    )
    assert r.status_code == 422, r.text
    r = await client.patch(
        f"/api/v1/groups/{ctx['group']['id']}?organization_id={org.id}",
        json={"schedules": [{"weekday": _js_weekday(TODAY), "start_time": "17:30", "end_time": "16:00"}]},
        headers=owner_h,
    )
    assert r.status_code == 422, r.text
    # The hub lists group A as today's session (in order) and group B
    # as unscheduled; nothing recorded yet.
    r = await client.get(_hub_url(org.id), headers=owner_h)
    assert r.status_code == 200, r.text
    hub = r.json()
    assert [s["group_id"] for s in hub["today_sessions"]] == [ctx["group"]["id"]]
    assert hub["today_sessions"][0]["start_time"] == "16:00"
    assert hub["today_sessions"][0]["recorded"] is False
    assert [g["group_id"] for g in hub["unscheduled_groups"]] == [
        ctx["group_other"]["id"]
    ]
    # Record attendance for group A today: the session flips to recorded.
    r = await _record(
        client, tokens, org.id, ctx["group"]["id"], TODAY,
        [(ctx["s1"]["id"], "present"), (ctx["s2"]["id"], "absent")],
    )
    assert r.status_code == 201, r.text
    r = await client.get(_hub_url(org.id), headers=owner_h)
    assert r.json()["today_sessions"][0]["recorded"] is True


# --- hub business math ---------------------------------------------------------

async def test_hub_business_overview_math(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    # s1: fee 15000, paid 10000 -> remaining 5000. s2: fee 13000 unpaid.
    f1 = await _make_fee(client, tokens, org.id, ctx["s1"]["id"], 15000)
    f2 = await _make_fee(client, tokens, org.id, ctx["s2"]["id"], 13000)
    r = await _pay(client, tokens, org.id, f1["id"], 10000)
    assert r.status_code == 201, r.text
    r = await client.get(_hub_url(org.id), headers=owner_h)
    assert r.status_code == 200, r.text
    biz = r.json()["business"]
    assert biz["expected_piasters"] == 28000
    assert biz["collected_piasters"] == 10000
    assert biz["remaining_piasters"] == 18000
    assert biz["paid_students"] == 0
    assert biz["unpaid_students"] == 2
    assert biz["top_unpaid"][0]["student_id"] == ctx["s2"]["id"]
    assert biz["top_unpaid"][0]["balance_piasters"] == 13000
    # Per-group rollup: group A holds both students.
    per_group = {g["group_id"]: g for g in biz["per_group"]}
    assert per_group[ctx["group"]["id"]]["expected_piasters"] == 28000
    assert per_group[ctx["group"]["id"]]["remaining_piasters"] == 18000
    assert per_group[ctx["group_other"]["id"]]["expected_piasters"] == 0
    # Dec 12 payment privacy: teacher supervision sees own groups'
    # paid/unpaid status + counts, amounts null.
    teacher_h = auth_headers(tokens["TEACHER"])
    r = await client.get(_hub_url(org.id), headers=teacher_h)
    assert r.status_code == 200, r.text
    teacher_biz = r.json()["business"]
    assert teacher_biz["expected_piasters"] is None
    assert teacher_biz["collected_piasters"] is None
    assert teacher_biz["unpaid_students"] == 2
    assert [g["group_id"] for g in teacher_biz["per_group"]] == [
        ctx["group"]["id"]
    ]
    assert all(
        u["balance_piasters"] is None for u in teacher_biz["top_unpaid"]
    )
    # Assistant supervision: status + counts, never amounts.
    assistant_h = auth_headers(tokens["ASSISTANT"])
    r = await client.get(_hub_url(org.id), headers=assistant_h)
    assert r.status_code == 200, r.text
    assistant_biz = r.json()["business"]
    assert assistant_biz["expected_piasters"] is None
    assert assistant_biz["unpaid_students"] == 2
    assert all(
        lp["balance_piasters"] is None
        for lp in r.json()["alerts"]["late_payers"]
    )
    # Students and parents get a 403 on the hub.
    for role in ("STUDENT", "PARENT"):
        r = await client.get(_hub_url(org.id), headers=auth_headers(tokens[role]))
        assert r.status_code == 403, r.text


# --- alerts & needs follow-up --------------------------------------------------

async def test_hub_alerts_and_follow_up(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    # s1: absent 3 days in a row (today, yesterday, day before).
    for day in (THREE_DAYS_AGO, TWO_DAYS_AGO, YESTERDAY):
        r = await _record(
            client, tokens, org.id, ctx["group"]["id"], day,
            [(ctx["s1"]["id"], "absent"), (ctx["s2"]["id"], "present")],
        )
        assert r.status_code == 201, r.text
    # s2: one fee due yesterday, unpaid -> late payer.
    await _make_fee(
        client, tokens, org.id, ctx["s2"]["id"], 13000, due=YESTERDAY
    )
    r = await client.get(_hub_url(org.id), headers=owner_h)
    assert r.status_code == 200, r.text
    hub = r.json()
    assert [a["student_id"] for a in hub["alerts"]["many_absences"]] == [
        ctx["s1"]["id"]
    ]
    assert hub["alerts"]["many_absences"][0]["absences_30d"] == 3
    assert [a["student_id"] for a in hub["alerts"]["late_payers"]] == [
        ctx["s2"]["id"]
    ]
    assert hub["alerts"]["late_payers"][0]["days_overdue"] == 1
    follow = {f["student_id"]: f for f in hub["needs_follow_up"]}
    assert follow[ctx["s1"]["id"]]["reason"] == "absences_3_consecutive"
    assert follow[ctx["s2"]["id"]]["reason"] == "late_payment"


async def test_hub_week_summary(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    # One session today (1 present, 1 absent) + one payment today.
    r = await _record(
        client, tokens, org.id, ctx["group"]["id"], TODAY,
        [(ctx["s1"]["id"], "present"), (ctx["s2"]["id"], "absent")],
    )
    assert r.status_code == 201, r.text
    fee = await _make_fee(client, tokens, org.id, ctx["s1"]["id"], 15000)
    r = await _pay(client, tokens, org.id, fee["id"], 5000)
    assert r.status_code == 201, r.text
    r = await client.get(_hub_url(org.id), headers=owner_h)
    week = r.json()["week_summary"]
    assert week["sessions"] == 1
    assert week["attendance_rate_pct"] == 50.0
    assert week["collected_piasters"] == 5000
    # The assistant sees sessions/rate but no money.
    r = await client.get(
        _hub_url(org.id), headers=auth_headers(tokens["ASSISTANT"])
    )
    assert r.json()["week_summary"]["collected_piasters"] is None
    assert r.json()["week_summary"]["sessions"] == 1


# --- pending homework -----------------------------------------------------------

async def test_hub_pending_homework(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    # Create homework for group A, link the student user, submit it.
    r = await client.post(
        f"/api/v1/homework?organization_id={org.id}",
        json={
            "group_id": ctx["group"]["id"],
            "title": "Write 10 sentences",
            "description": "Present simple.",
            "due_date": NEXT_WEEK.isoformat(),
            "total_marks": 10,
        },
        headers=owner_h,
    )
    assert r.status_code == 201, r.text
    hw = r.json()
    student_user = ctx["setup"]["users"]["STUDENT"]
    r = await client.post(
        f"/api/v1/students/{ctx['s1']['id']}/student-link?organization_id={org.id}",
        json={"user_id": str(student_user.id)},
        headers=owner_h,
    )
    assert r.status_code == 201, r.text
    student_tokens = await login(client, student_user.email)
    r = await client.post(
        f"/api/v1/homework/{hw['id']}/submissions?organization_id={org.id}",
        json={"content": "My ten sentences."},
        headers=auth_headers(student_tokens),
    )
    assert r.status_code == 201, r.text
    r = await client.get(_hub_url(org.id), headers=owner_h)
    pending = r.json()["pending_homework"]
    assert pending["count"] == 1
    assert pending["items"][0]["homework_id"] == hw["id"]
    assert pending["items"][0]["ungraded_count"] == 1
    # The teacher's hub sees it too; the assistant sees none.
    r = await client.get(
        _hub_url(org.id), headers=auth_headers(tokens["TEACHER"])
    )
    assert r.json()["pending_homework"]["count"] == 1
    r = await client.get(
        _hub_url(org.id), headers=auth_headers(tokens["ASSISTANT"])
    )
    assert r.json()["pending_homework"]["count"] == 0


# --- teacher notes -----------------------------------------------------------

async def test_teacher_notes_crud_and_scope(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    teacher_h = auth_headers(tokens["TEACHER"])
    # The teacher writes a note on their own student.
    r = await client.post(
        f"/api/v1/teacher/students/{ctx['s1']['id']}/notes?organization_id={org.id}",
        json={"note": "Strong in vocabulary, weak in tenses."},
        headers=teacher_h,
    )
    assert r.status_code == 201, r.text
    note = r.json()
    assert note["note"].startswith("Strong in vocabulary")
    assert note["teacher_name"] is not None
    # Listing shows it; the student file carries it too.
    r = await client.get(
        f"/api/v1/teacher/students/{ctx['s1']['id']}/notes?organization_id={org.id}",
        headers=teacher_h,
    )
    assert r.status_code == 200
    assert len(r.json()) == 1
    # The note's author edits it; the owner deletes it.
    r = await client.patch(
        f"/api/v1/teacher/notes/{note['id']}?organization_id={org.id}",
        json={"note": "Updated note."},
        headers=teacher_h,
    )
    assert r.status_code == 200, r.text
    assert r.json()["note"] == "Updated note."
    r = await client.delete(
        f"/api/v1/teacher/notes/{note['id']}?organization_id={org.id}",
        headers=owner_h,
    )
    assert r.status_code == 200, r.text
    # An assistant may read notes but never write them.
    r = await client.post(
        f"/api/v1/teacher/students/{ctx['s1']['id']}/notes?organization_id={org.id}",
        json={"note": "Assistant note."},
        headers=auth_headers(tokens["ASSISTANT"]),
    )
    assert r.status_code == 403, r.text
    # A teacher of ANOTHER org cannot write notes here.
    other = await org_with_roles(session, client)
    r = await client.post(
        f"/api/v1/teacher/students/{ctx['s1']['id']}/notes?organization_id={org.id}",
        json={"note": "Cross-org note."},
        headers=auth_headers(other["tokens"]["TEACHER"]),
    )
    assert r.status_code == 403, r.text


# --- invite links ------------------------------------------------------------

async def test_invite_create_redeem_revoke(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    # One unique invite for s1 in group A.
    r = await client.post(
        f"/api/v1/teacher/invites?organization_id={org.id}",
        json={"group_id": ctx["group"]["id"], "student_id": ctx["s1"]["id"]},
        headers=owner_h,
    )
    assert r.status_code == 201, r.text
    invite = r.json()
    assert invite["token"]
    assert invite["url"] == f"/invite/{invite['token']}"
    # The public preview shows org/group, nothing sensitive.
    r = await client.get(f"/api/v1/invites/{invite['token']}")
    assert r.status_code == 200, r.text
    assert r.json()["group_name"] == "Prep 1 — Group A"
    assert "students" not in r.text and "balance" not in r.text
    # Redemption enrolls the existing student (already enrolled here,
    # so it is idempotent) and marks the invite used.
    r = await client.post(
        f"/api/v1/invites/{invite['token']}/redeem",
        json={"full_name": "Ahmed Hassan", "guardian_name": "Fatma Hassan",
            "guardian_phone": "01044444444",
            "consent_version": CONSENT_VERSION,
            "consent_accepted": True,},
    )
    assert r.status_code == 201, r.text
    assert r.json()["group_id"] == ctx["group"]["id"]
    # A second redemption is a 410, not a second record.
    r = await client.post(
        f"/api/v1/invites/{invite['token']}/redeem",
        json={"full_name": "Ahmed Hassan"},
    )
    assert r.status_code == 410, r.text
    # A group-level invite creates the student record on redemption.
    r = await client.post(
        f"/api/v1/teacher/invites?organization_id={org.id}",
        json={"group_id": ctx["group"]["id"]},
        headers=owner_h,
    )
    assert r.status_code == 201, r.text
    token2 = r.json()["token"]
    assert token2 != invite["token"]
    r = await client.post(
        f"/api/v1/invites/{token2}/redeem",
        json={
            "full_name": "New Student",
            "phone": "01033333333",
            "parent_phone": "01044444444",
            "guardian_name": "Fatma Hassan",
            "guardian_phone": "01044444444",
            "consent_version": CONSENT_VERSION,
            "consent_accepted": True,
        },
    )
    assert r.status_code == 201, r.text
    new_student_id = r.json()["student_id"]
    r = await client.get(
        f"/api/v1/students/{new_student_id}?organization_id={org.id}",
        headers=owner_h,
    )
    assert r.status_code == 200
    assert r.json()["full_name"] == "New Student"
    assert r.json()["grade_level"] == "prep1"
    # Revoke makes the public preview a 410.
    r = await client.post(
        f"/api/v1/teacher/invites?organization_id={org.id}",
        json={"group_id": ctx["group"]["id"]},
        headers=owner_h,
    )
    token3 = r.json()["token"]
    invite3_id = r.json()["id"]
    r = await client.post(
        f"/api/v1/teacher/invites/{invite3_id}/revoke?organization_id={org.id}",
        headers=owner_h,
    )
    assert r.status_code == 200, r.text
    assert r.json()["revoked_at"] is not None
    r = await client.get(f"/api/v1/invites/{token3}")
    assert r.status_code == 410, r.text
    # An unknown token is a 404.
    r = await client.get("/api/v1/invites/does-not-exist")
    assert r.status_code == 404, r.text


async def test_invite_expired_is_410(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    r = await client.post(
        f"/api/v1/teacher/invites?organization_id={org.id}",
        json={"group_id": ctx["group"]["id"]},
        headers=owner_h,
    )
    token = r.json()["token"]
    # Expire it directly (the API only issues 30-day invites).
    from app.models import StudentInvite
    from app.security import hash_token

    row = (
        await session.execute(
            select(StudentInvite).where(
                StudentInvite.token_hash == hash_token(token)
            )
        )
    ).scalar_one()
    row.expires_at = datetime_now_minus_1h()
    await session.commit()
    r = await client.get(f"/api/v1/invites/{token}")
    assert r.status_code == 410, r.text


def datetime_now_minus_1h():
    from datetime import datetime, timedelta, timezone

    return datetime.now(UTC) - timedelta(hours=1)


# --- duplicate group / exam ------------------------------------------------------

async def test_duplicate_group_and_exam(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    # Give group A a schedule, then duplicate it.
    r = await client.patch(
        f"/api/v1/groups/{ctx['group']['id']}?organization_id={org.id}",
        json={
            "schedules": [
                {"weekday": _js_weekday(TODAY), "start_time": "16:00"}
            ]
        },
        headers=owner_h,
    )
    assert r.status_code == 200, r.text
    r = await client.post(
        f"/api/v1/teacher/groups/{ctx['group']['id']}/duplicate?organization_id={org.id}",
        json={"name": "Prep 1 — Group A (Term 2)"},
        headers=owner_h,
    )
    assert r.status_code == 201, r.text
    copy = r.json()
    assert copy["name"] == "Prep 1 — Group A (Term 2)"
    assert copy["grade_level"] == "prep1"
    assert copy["student_count"] == 0  # no enrollments carried over
    assert len(copy["schedules"]) == 1
    assert copy["schedules"][0]["start_time"] == "16:00"
    # Duplicate an exam: same marks, no results.
    r = await client.post(
        f"/api/v1/exams?organization_id={org.id}",
        json={
            "group_id": ctx["group"]["id"],
            "title": "Midterm — Unit 1",
            "total_marks": 10,
            "exam_date": "2026-12-05",
        },
        headers=owner_h,
    )
    assert r.status_code == 201, r.text
    exam = r.json()
    r = await client.post(
        f"/api/v1/teacher/exams/{exam['id']}/duplicate?organization_id={org.id}",
        json={"title": "Midterm — Unit 1 (Term 2)"},
        headers=owner_h,
    )
    assert r.status_code == 201, r.text
    exam_copy = r.json()
    assert exam_copy["title"] == "Midterm — Unit 1 (Term 2)"
    assert exam_copy["total_marks"] == 10
    assert exam_copy["group_id"] == ctx["group"]["id"]


# --- print sheet & student file ----------------------------------------------------

async def test_print_sheet_and_student_file(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    r = await _record(
        client, tokens, org.id, ctx["group"]["id"], TODAY,
        [(ctx["s1"]["id"], "present"), (ctx["s2"]["id"], "late")],
    )
    assert r.status_code == 201, r.text
    r = await client.post(
        f"/api/v1/exams?organization_id={org.id}",
        json={
            "group_id": ctx["group"]["id"],
            "title": "Quiz 1",
            "total_marks": 10,
            "exam_date": "2026-12-05",
        },
        headers=owner_h,
    )
    exam = r.json()
    r = await client.post(
        f"/api/v1/exams/{exam['id']}/results?organization_id={org.id}",
        json={"results": [{"student_id": ctx["s1"]["id"], "marks": 9}]},
        headers=owner_h,
    )
    assert r.status_code == 201, r.text
    # Print sheet: students with codes, session dates, marks.
    r = await client.get(
        f"/api/v1/teacher/groups/{ctx['group']['id']}/print-sheet?organization_id={org.id}",
        headers=owner_h,
    )
    assert r.status_code == 200, r.text
    sheet = r.json()
    assert [s["code"] for s in sheet["students"]] == ["1101", "1102"]
    assert sheet["session_dates"] == [TODAY.isoformat()]
    assert sheet["attendance"][ctx["s1"]["id"]][TODAY.isoformat()] == "present"
    assert sheet["exams"][0]["marks"][ctx["s1"]["id"]] == 9
    # Student file: everything in one place.
    r = await client.get(
        f"/api/v1/teacher/students/{ctx['s1']['id']}/file?organization_id={org.id}",
        headers=owner_h,
    )
    assert r.status_code == 200, r.text
    file = r.json()
    assert file["student"]["code"] == "1101"
    assert file["attendance"]["present"] == 1
    assert file["attendance"]["total"] == 1
    assert file["exams"][0]["marks"] == 9
    assert file["groups"][0]["name"] == "Prep 1 — Group A"
    # Org B's owner cannot read org A's student file.
    r = await client.get(
        f"/api/v1/teacher/students/{ctx['s1']['id']}/file?organization_id={org.id}",
        headers=auth_headers(ctx["setup"]["tokens_b"]),
    )
    assert r.status_code == 403, r.text


async def test_student_file_teacher_own_student_with_fees(client, session):
    """Phase 18 frontend find: the student file 403d for TEACHER
    because it called list_fees, whose finance scope blocks teachers.
    A teacher must see their OWN student's file — fees included —
    and still be blocked from another teacher's student."""
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    teacher_h = auth_headers(tokens["TEACHER"])
    fee = await _make_fee(client, tokens, org.id, ctx["s1"]["id"], 15000)
    r = await _pay(client, tokens, org.id, fee["id"], 5000)
    assert r.status_code == 201, r.text
    # Own student: 200, fee STATUS present, amount hidden (Dec 12).
    r = await client.get(
        f"/api/v1/teacher/students/{ctx['s1']['id']}/file?organization_id={org.id}",
        headers=teacher_h,
    )
    assert r.status_code == 200, r.text
    assert r.json()["fees"][0]["balance"] is None
    assert r.json()["fees"][0]["amount"] is None
    assert r.json()["fees"][0]["status"] == "partial"
    # Another teacher's student: a student in group B (owner-owned).
    s3 = await make_student_via_api(
        client, tokens, org.id, full_name="Omar Ali", grade_level="prep2"
    )
    r = await _enroll(client, tokens, org.id, ctx["group_other"]["id"], s3["id"])
    assert r.status_code == 201, r.text
    r = await client.get(
        f"/api/v1/teacher/students/{s3['id']}/file?organization_id={org.id}",
        headers=teacher_h,
    )
    assert r.status_code == 403, r.text
    # An attendance assistant opens the file: status only, no money.
    r = await client.get(
        f"/api/v1/teacher/students/{ctx['s1']['id']}/file?organization_id={org.id}",
        headers=auth_headers(tokens["ASSISTANT"]),
    )
    assert r.status_code == 200, r.text
    assert r.json()["fees"][0]["status"] == "partial"
    assert r.json()["fees"][0]["balance"] is None
    # The owner still sees the fees.
    r = await client.get(
        f"/api/v1/teacher/students/{ctx['s1']['id']}/file?organization_id={org.id}",
        headers=owner_h,
    )
    assert r.status_code == 200, r.text
    assert r.json()["fees"][0]["balance"] == 10000


async def test_student_file_homework_missing_submitted_and_history(
    client, session
):
    """Regression: an assignment for the student's active group must
    appear in the student file even before any submission exists
    (state 'missing', null submission fields) — it used to vanish
    («لا توجد واجبات بعد») because the query joined FROM submissions.
    Assignments of groups the student is not in stay hidden, and a
    homework with a submission stays as history after the enrollment
    ends, while an unsubmitted one from that group drops off."""
    from datetime import datetime, timezone

    from sqlalchemy import update

    from app.models import GroupEnrollment

    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    file_url = (
        f"/api/v1/teacher/students/{ctx['s1']['id']}/file"
        f"?organization_id={org.id}"
    )

    async def _homework(group_id, title, due):
        r = await client.post(
            f"/api/v1/homework?organization_id={org.id}",
            json={
                "group_id": group_id,
                "title": title,
                "due_date": due.isoformat(),
                "total_marks": 10,
            },
            headers=owner_h,
        )
        assert r.status_code == 201, r.text
        return r.json()

    async def _file_homework():
        r = await client.get(file_url, headers=owner_h)
        assert r.status_code == 200, r.text
        return {h["homework_id"]: h for h in r.json()["homework"]}

    # Link the STUDENT user so s1 can really submit.
    r = await client.post(
        f"/api/v1/students/{ctx['s1']['id']}/student-link"
        f"?organization_id={org.id}",
        json={"user_id": str(ctx["setup"]["users"]["STUDENT"].id)},
        headers=owner_h,
    )
    assert r.status_code == 201, r.text

    hw = await _homework(ctx["group"]["id"], "Unit 1 homework", NEXT_WEEK)
    other = await _homework(
        ctx["group_other"]["id"], "Other group homework", NEXT_WEEK
    )

    # No submission yet: listed as missing, submission fields null,
    # and the other group's assignment is not leaked in.
    homework = await _file_homework()
    assert set(homework) == {hw["id"]}
    assert other["id"] not in homework
    entry = homework[hw["id"]]
    assert entry["title"] == "Unit 1 homework"
    assert entry["due_date"] == NEXT_WEEK.isoformat()
    assert entry["total_marks"] == 10
    assert entry["state"] == "missing"
    assert entry["status"] is None
    assert entry["grade"] is None
    assert entry["feedback"] is None
    assert entry["mark"] is None
    assert entry["file_count"] == 0
    assert entry["file_available"] is False
    assert entry["file_mime_type"] is None
    assert entry["file_original_name"] is None

    # After a real submission: submitted_pending; after the teacher
    # mark: pass.
    r = await client.post(
        f"/api/v1/homework/{hw['id']}/submissions"
        f"?organization_id={org.id}",
        json={"content": "My answers"},
        headers=auth_headers(tokens["STUDENT"]),
    )
    assert r.status_code == 201, r.text
    entry = (await _file_homework())[hw["id"]]
    assert entry["state"] == "submitted_pending"
    assert entry["status"] == "submitted"
    r = await client.patch(
        f"/api/v1/homework/{hw['id']}/submissions/{ctx['s1']['id']}/mark"
        f"?organization_id={org.id}",
        json={"mark": "pass"},
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 200, r.text
    entry = (await _file_homework())[hw["id"]]
    assert entry["state"] == "pass"
    assert entry["mark"] == "pass"

    # History: a submitted homework survives the enrollment ending
    # (transfer out); a new unsubmitted one from that group does not
    # appear once the student is no longer actively enrolled.
    history = await _homework(
        ctx["group"]["id"], "History homework", TODAY + timedelta(days=14)
    )
    r = await client.post(
        f"/api/v1/homework/{history['id']}/submissions"
        f"?organization_id={org.id}",
        json={"content": "Old answers"},
        headers=auth_headers(tokens["STUDENT"]),
    )
    assert r.status_code == 201, r.text
    await session.execute(
        update(GroupEnrollment)
        .where(
            GroupEnrollment.organization_id == org.id,
            GroupEnrollment.student_id == uuid.UUID(ctx["s1"]["id"]),
            GroupEnrollment.ended_at.is_(None),
        )
        .values(ended_at=datetime.now(UTC))
    )
    await session.commit()
    after = await _homework(
        ctx["group"]["id"], "After leaving", TODAY + timedelta(days=21)
    )
    homework = await _file_homework()
    assert set(homework) == {hw["id"], history["id"]}
    assert after["id"] not in homework
    assert homework[history["id"]]["state"] == "submitted_pending"
    assert homework[hw["id"]]["state"] == "pass"


# --- assistant management & job gating -----------------------------------------------

async def _make_assistant(client, tokens, org_id, job, email=None):
    email = email or unique_email("assistant-job")
    r = await client.post(
        f"/api/v1/organizations/{org_id}/members",
        json={
            "email": email,
            "role": "ASSISTANT",
            "password": STRONG_PASSWORD,
            "full_name": "Assistant Job",
            "assistant_job": job,
        },
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    return r.json(), email


async def test_assistant_job_create_change_and_list(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    member, email = await _make_assistant(client, tokens, org.id, "grades")
    assert member["assistant_job"] == "grades"
    # The hub lists assistants with their jobs (owner only). The org
    # already has the default assistant from the fixture, so the new
    # one must be present by email.
    r = await client.get(_hub_url(org.id), headers=owner_h)
    assistants = r.json()["assistants"]
    mine = [a for a in assistants if a["email"] == email]
    assert len(mine) == 1
    assert mine[0]["assistant_job"] == "grades"
    # Change the job.
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/members/{member['user_id']}/job",
        json={"assistant_job": "fees"},
        headers=owner_h,
    )
    assert r.status_code == 200, r.text
    assert r.json()["assistant_job"] == "fees"
    # Invalid job / non-assistant job are 422.
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/members/{member['user_id']}/job",
        json={"assistant_job": "everything"},
        headers=owner_h,
    )
    assert r.status_code == 422, r.text
    r = await client.post(
        f"/api/v1/organizations/{org.id}/members",
        json={
            "email": unique_email("teacher-job"),
            "role": "TEACHER",
            "password": STRONG_PASSWORD,
            "full_name": "Teacher Job",
            "assistant_job": "grades",
        },
        headers=owner_h,
    )
    assert r.status_code == 422, r.text


async def test_assistant_job_gating(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    # Exam + fee to exercise the gates.
    r = await client.post(
        f"/api/v1/exams?organization_id={org.id}",
        json={
            "group_id": ctx["group"]["id"],
            "title": "Quiz 1",
            "total_marks": 10,
            "exam_date": "2026-12-05",
        },
        headers=owner_h,
    )
    exam = r.json()
    fee = await _make_fee(client, tokens, org.id, ctx["s1"]["id"], 15000)
    # Three assistants, one job each.
    grades_member, grades_email = await _make_assistant(
        client, tokens, org.id, "grades"
    )
    fees_member, fees_email = await _make_assistant(
        client, tokens, org.id, "fees"
    )
    att_member, att_email = await _make_assistant(
        client, tokens, org.id, "attendance"
    )
    grades_h = auth_headers(await login(client, grades_email))
    fees_h = auth_headers(await login(client, fees_email))
    att_h = auth_headers(await login(client, att_email))
    # Grades assistant CAN enter grades, CANNOT record attendance or pay.
    r = await client.post(
        f"/api/v1/exams/{exam['id']}/results?organization_id={org.id}",
        json={"results": [{"student_id": ctx["s1"]["id"], "marks": 8}]},
        headers=grades_h,
    )
    assert r.status_code == 201, r.text
    # A grades assistant CANNOT record attendance or take a payment.
    r = await client.post(
        f"/api/v1/attendance?organization_id={org.id}",
        json={
            "group_id": str(ctx["group"]["id"]),
            "session_date": TODAY.isoformat(),
            "records": [{"student_id": str(ctx["s1"]["id"]), "status": "present"}],
        },
        headers=grades_h,
    )
    assert r.status_code == 403, r.text
    r = await client.post(
        f"/api/v1/fees/{fee['id']}/payments?organization_id={org.id}",
        json={"amount": 1000, "method": "cash", "currency": None},
        headers=grades_h,
    )
    assert r.status_code == 403, r.text
    # Fees assistant CAN pay, CANNOT grade.
    r = await client.post(
        f"/api/v1/fees/{fee['id']}/payments?organization_id={org.id}",
        json={"amount": 1000, "method": "cash", "currency": None},
        headers=fees_h,
    )
    assert r.status_code == 201, r.text
    r = await client.post(
        f"/api/v1/exams/{exam['id']}/results?organization_id={org.id}",
        json={"results": [{"student_id": ctx["s2"]["id"], "marks": 7}]},
        headers=fees_h,
    )
    assert r.status_code == 403, r.text
    # Attendance assistant CAN record attendance, CANNOT grade or pay.
    r = await client.post(
        f"/api/v1/attendance?organization_id={org.id}",
        json={
            "group_id": str(ctx["group"]["id"]),
            "session_date": YESTERDAY.isoformat(),
            "records": [{"student_id": str(ctx["s1"]["id"]), "status": "present"}],
        },
        headers=att_h,
    )
    assert r.status_code == 201, r.text
    r = await client.post(
        f"/api/v1/exams/{exam['id']}/results?organization_id={org.id}",
        json={"results": [{"student_id": ctx["s2"]["id"], "marks": 7}]},
        headers=att_h,
    )
    assert r.status_code == 403, r.text
    # A pre-Phase-18 assistant (NULL job) keeps attendance access.
    legacy = await make_user(session, email=unique_email("legacy-asst"))
    await make_member(session, org=org, user=legacy, role="ASSISTANT")
    legacy_h = auth_headers(await login(client, legacy.email))
    r = await client.post(
        f"/api/v1/attendance?organization_id={org.id}",
        json={
            "group_id": str(ctx["group"]["id"]),
            "session_date": TWO_DAYS_AGO.isoformat(),
            "records": [{"student_id": str(ctx["s1"]["id"]), "status": "late"}],
        },
        headers=legacy_h,
    )
    assert r.status_code == 201, r.text
    r = await client.post(
        f"/api/v1/exams/{exam['id']}/results?organization_id={org.id}",
        json={"results": [{"student_id": ctx["s2"]["id"], "marks": 7}]},
        headers=legacy_h,
    )
    assert r.status_code == 403, r.text


async def test_hub_isolation_org_b(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    # Org A has money and sessions; org B's hub must show none of it.
    fee = await _make_fee(client, tokens, org.id, ctx["s1"]["id"], 15000)
    r = await _pay(client, tokens, org.id, fee["id"], 5000)
    assert r.status_code == 201, r.text
    r = await client.get(
        _hub_url(ctx["setup"]["org_b"].id),
        headers=auth_headers(ctx["setup"]["tokens_b"]),
    )
    assert r.status_code == 200, r.text
    hub_b = r.json()
    assert hub_b["business"]["expected_piasters"] == 0
    assert hub_b["business"]["collected_piasters"] == 0
    assert hub_b["today_sessions"] == []
    assert hub_b["needs_follow_up"] == []
