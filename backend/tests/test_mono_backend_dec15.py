"""Mono-identity backend gaps (Dec 15): mono/blue theme presets, attendance
roster, global search, activity feed, students fee_status filter
(incl. late), calendar event details, user avatar.

Money rule throughout: amounts AND payment events are
ORGANIZATION_OWNER-only (Batch F Wave 1 closure C1); supervision
(admin/teacher/assistant) receives no payment-type activity at all.
Tenant rule: org B never reads org A through any new surface.
"""

import time
from datetime import date, timedelta

import pytest

from tests.helpers import (
    _reset_rate_limiter,  # noqa: F401
    auth_headers,
    client,  # noqa: F401
    make_group_via_api,
    make_student_via_api,
    org_with_roles,
)

pytestmark = pytest.mark.asyncio

PNG_BYTES = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64


def _h(s, role="ORGANIZATION_OWNER"):
    return auth_headers(s["tokens"][role])


async def _setup(client, session):
    """Org + group (today's schedule) + 2 enrolled students."""
    s = await org_with_roles(session, client)
    org = s["org"]
    today = date.today()
    weekday = (today.weekday() + 1) % 7
    group = await make_group_via_api(
        client, s["tokens"], org.id,
        name="مجموعة السبت",
        teacher_user_id=str(s["users"]["TEACHER"].id),
        schedules=[{"weekday": weekday, "start_time": "16:00",
                    "end_time": "17:30"}],
    )
    ahmed = await make_student_via_api(
        client, s["tokens"], org.id, full_name="أحمد علي")
    sara = await make_student_via_api(
        client, s["tokens"], org.id, full_name="Sara Mohamed",
        grade_level="prep2")
    for student in (ahmed, sara):
        r = await client.post(
            f"/api/v1/groups/{group['id']}/enrollments"
            f"?organization_id={org.id}",
            json={"student_id": student["id"]}, headers=_h(s))
        assert r.status_code == 201, r.text
    return s, group, ahmed, sara


async def _fee(client, s, student_id, amount=10000, due_date=None):
    r = await client.post(
        f"/api/v1/fees?organization_id={s['org'].id}",
        json={"student_id": student_id, "amount": amount,
              "currency": None,
              "due_date": due_date.isoformat() if due_date else None,
              "description": None},
        headers=_h(s))
    assert r.status_code == 201, r.text
    return r.json()


async def _pay(client, s, fee_id, amount):
    r = await client.post(
        f"/api/v1/fees/{fee_id}/payments?organization_id={s['org'].id}",
        json={"amount": amount, "method": "cash", "currency": None},
        headers=_h(s))
    assert r.status_code in (200, 201), r.text
    return r.json()


async def test_mono_theme_preset_accepted_and_stored(client, session):
    s, _group, _a, _b = await _setup(client, session)
    org = s["org"]
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/identity",
        json={"theme_preset": "mono"}, headers=_h(s))
    assert r.status_code == 200, r.text
    assert r.json()["theme_preset"] == "mono"
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/identity",
        json={"theme_preset": "neon"}, headers=_h(s))
    assert r.status_code == 422, r.text


async def test_blue_theme_preset_accepted_and_stored(client, session):
    """'blue' (blue00000001, down_revision mono00000001) is a known
    preset end to end: white_label validation AND the migrated DB
    CHECK (conftest migrates to head, so a CHECK without 'blue'
    would fail this write). 'mono' stays accepted too."""
    from app.white_label import THEME_PRESETS

    assert "blue" in THEME_PRESETS
    assert "mono" in THEME_PRESETS
    s, _group, _a, _b = await _setup(client, session)
    org = s["org"]
    for preset in ("blue", "mono", "blue"):
        r = await client.patch(
            f"/api/v1/organizations/{org.id}/identity",
            json={"theme_preset": preset}, headers=_h(s))
        assert r.status_code == 200, r.text
        assert r.json()["theme_preset"] == preset
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/identity",
        json={"theme_preset": "neon"}, headers=_h(s))
    assert r.status_code == 422, r.text


async def test_attendance_roster_counts_status_and_scope(client, session):
    s, group, ahmed, sara = await _setup(client, session)
    org = s["org"]
    today = date.today()
    r = await client.post(
        f"/api/v1/attendance?organization_id={org.id}",
        json={"group_id": group["id"],
              "session_date": today.isoformat(),
              "records": [{"student_id": ahmed["id"],
                           "status": "present"}]},
        headers=_h(s, "TEACHER"))
    assert r.status_code == 201, r.text

    url = (f"/api/v1/attendance/roster?organization_id={org.id}"
           f"&group_id={group['id']}&session_date={today.isoformat()}")
    r = await client.get(url, headers=_h(s, "TEACHER"))
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["start_time"] == "16:00"
    assert body["end_time"] == "17:30"
    assert body["counts"] == {"total": 2, "present": 1, "absent": 0,
                              "late": 0, "marked": 1, "remaining": 1}
    by_id = {row["student_id"]: row for row in body["students"]}
    assert by_id[ahmed["id"]]["status"] == "present"
    assert by_id[sara["id"]]["status"] is None
    # A student never sees the whole roster; org B never sees org A.
    r = await client.get(url, headers=_h(s, "STUDENT"))
    assert r.status_code == 403
    r = await client.get(url, headers=auth_headers(s["tokens_b"]))
    assert r.status_code == 403


async def test_global_search_students_and_groups(client, session):
    s, group, ahmed, _sara = await _setup(client, session)
    org = s["org"]
    # Arabic variant: احمد (plain ا) must match أحمد (أ).
    r = await client.get(
        f"/api/v1/search?organization_id={org.id}&q=احمد", headers=_h(s))
    assert r.status_code == 200, r.text
    body = r.json()
    assert [row["id"] for row in body["students"]] == [ahmed["id"]]
    assert body["students"][0]["fee_status"] == "none"
    assert "fee_total_piasters" not in body["students"][0]
    r = await client.get(
        f"/api/v1/search?organization_id={org.id}&q=مجموعة",
        headers=_h(s))
    assert r.status_code == 200, r.text
    groups = r.json()["groups"]
    assert [row["id"] for row in groups] == [group["id"]]
    assert groups[0]["student_count"] == 2
    assert "price_piasters" not in groups[0]
    # Empty query = resting state; cross-org = 403.
    r = await client.get(
        f"/api/v1/search?organization_id={org.id}", headers=_h(s))
    assert r.json() == {"q": "", "students": [], "groups": []}
    r = await client.get(
        f"/api/v1/search?organization_id={org.id}&q=احمد",
        headers=auth_headers(s["tokens_b"]))
    assert r.status_code == 403


async def test_activity_feed_money_owner_only(client, session):
    s, group, ahmed, _sara = await _setup(client, session)
    org = s["org"]
    fee = await _fee(client, s, ahmed["id"], amount=13000)
    await _pay(client, s, fee["id"], 13000)
    r = await client.post(
        f"/api/v1/attendance?organization_id={org.id}",
        json={"group_id": group["id"],
              "session_date": date.today().isoformat(),
              "records": [{"student_id": ahmed["id"],
                           "status": "absent"}]},
        headers=_h(s))
    assert r.status_code == 201, r.text

    url = f"/api/v1/smart/activity?organization_id={org.id}&limit=20"
    r = await client.get(url, headers=_h(s))
    assert r.status_code == 200, r.text
    items = r.json()["items"]
    payment = next(i for i in items if i["kind"] == "payment")
    assert payment["amount_piasters"] == 13000
    assert payment["student_id"] == ahmed["id"]
    attendance = next(i for i in items if i["kind"] == "attendance")
    assert attendance["details"]["absent"] == 1
    # C1: supervision never receives the payment EVENT at all —
    # a payment event is financial data even without an amount.
    for role in ("ADMIN", "ASSISTANT", "TEACHER"):
        r = await client.get(url, headers=_h(s, role))
        assert r.status_code == 200, (role, r.text)
        kinds = [i["kind"] for i in r.json()["items"]]
        assert not [k for k in kinds if k.startswith("payment")
                    or k == "fee_waived"], (role, kinds)
        assert not [i for i in r.json()["items"]
                    if "دفعة" in i["title"]], role
    # Notifications surface: no financial types for non-owner staff.
    for role in ("ADMIN", "ASSISTANT", "TEACHER"):
        r = await client.get(
            f"/api/v1/notifications?organization_id={org.id}&per_page=50",
            headers=_h(s, role))
        assert r.status_code == 200, (role, r.text)
        types = [i["type"] for i in r.json()["items"]]
        assert not [t for t in types if t in
                    ("fee_due", "payment_received", "payment_reversed")], role
    # Today digest: overdue-fee count is owner-only financial data.
    for role in ("ADMIN", "ASSISTANT", "TEACHER"):
        r = await client.get(
            f"/api/v1/smart/today?organization_id={org.id}",
            headers=_h(s, role))
        assert r.status_code == 200, (role, r.text)
        assert r.json()["counts"]["fees_due"] == 0, role
        assert not [i for i in r.json()["items"]
                    if i["kind"] == "fees_due"], role
    # Students/parents have no staff feed; org B is shut out.
    r = await client.get(url, headers=_h(s, "STUDENT"))
    assert r.status_code == 403
    r = await client.get(url, headers=auth_headers(s["tokens_b"]))
    assert r.status_code == 403


async def test_students_fee_status_filter_including_late(client, session):
    s, _group, ahmed, sara = await _setup(client, session)
    org = s["org"]
    yesterday = date.today() - timedelta(days=1)
    # Ahmed: overdue unpaid fee -> late + unpaid. Sara: paid in full.
    await _fee(client, s, ahmed["id"], due_date=yesterday)
    sara_fee = await _fee(client, s, sara["id"], due_date=yesterday)
    await _pay(client, s, sara_fee["id"], 10000)
    # A third student with no fees at all -> none.
    no_fees = await make_student_via_api(
        client, s["tokens"], org.id, full_name="No Fees")

    async def ids_for(status, role="ORGANIZATION_OWNER"):
        r = await client.get(
            f"/api/v1/students?organization_id={org.id}"
            f"&fee_status={status}",
            headers=_h(s, role))
        assert r.status_code == 200, r.text
        return r.json()

    late = await ids_for("late")
    assert [row["id"] for row in late["items"]] == [ahmed["id"]]
    assert late["total"] == 1
    assert [row["id"] for row in (await ids_for("paid"))["items"]] == [
        sara["id"]]
    assert [row["id"] for row in (await ids_for("none"))["items"]] == [
        no_fees["id"]]
    assert (await ids_for("partial"))["total"] == 0
    # Teacher may filter by status; amounts still travel as None.
    teacher_late = await ids_for("late", role="TEACHER")
    assert [row["id"] for row in teacher_late["items"]] == [ahmed["id"]]
    assert teacher_late["items"][0]["fee_total_piasters"] is None
    r = await client.get(
        f"/api/v1/students?organization_id={org.id}&fee_status=bogus",
        headers=_h(s))
    assert r.status_code == 422


async def test_calendar_event_details_counts_and_end_time(client, session):
    s, group, ahmed, _sara = await _setup(client, session)
    org = s["org"]
    today = date.today()
    r = await client.post(
        f"/api/v1/exams?organization_id={org.id}",
        json={"group_id": group["id"], "title": "Unit exam",
              "total_marks": "10", "exam_date": today.isoformat(),
              "mode": "manual", "time_limit_minutes": 45},
        headers=_h(s))
    assert r.status_code == 201, r.text
    exam = r.json()
    r = await client.post(
        f"/api/v1/homework?organization_id={org.id}",
        json={"group_id": group["id"], "title": "HW1",
              "total_marks": "10", "due_date": today.isoformat()},
        headers=_h(s, "TEACHER"))
    assert r.status_code == 201, r.text

    r = await client.get(
        f"/api/v1/smart/calendar?organization_id={org.id}"
        f"&year={today.year}&month={today.month}",
        headers=_h(s))
    assert r.status_code == 200, r.text
    events = r.json()["events"]
    session_event = next(
        e for e in events
        if e["type"] == "session" and e["date"] == today.isoformat())
    assert session_event["start_time"] == "16:00"
    assert session_event["end_time"] == "17:30"
    assert session_event["student_count"] == 2
    exam_event = next(e for e in events if e["type"] == "exam")
    assert exam_event["id"] == exam["id"]
    assert exam_event["end_time"] is None  # date-only, never invented
    assert exam_event["duration_minutes"] == 45
    assert exam_event["student_count"] == 2
    assert exam_event["results_count"] == 0
    hw_event = next(e for e in events if e["type"] == "homework")
    assert hw_event["student_count"] == 2
    assert hw_event["submissions_count"] == 0
    assert hw_event["graded_count"] == 0


async def test_user_avatar_upload_me_serve_delete(client, session):
    s, _group, _a, _b = await _setup(client, session)
    org = s["org"]
    r = await client.get("/api/v1/auth/me", headers=_h(s))
    assert r.status_code == 200, r.text
    assert r.json()["avatar_url"] is None
    r = await client.get("/api/v1/auth/me/avatar", headers=_h(s))
    assert r.status_code == 404

    r = await client.post(
        f"/api/v1/auth/me/avatar?organization_id={org.id}",
        files={"file": ("me.png", PNG_BYTES, "image/png")},
        headers=_h(s))
    assert r.status_code == 201, r.text
    assert r.json()["avatar_url"] == "/auth/me/avatar"
    r = await client.get("/api/v1/auth/me", headers=_h(s))
    assert r.json()["avatar_url"] == "/auth/me/avatar"
    r = await client.get("/api/v1/auth/me/avatar", headers=_h(s))
    assert r.status_code == 200, r.text
    assert r.content.startswith(b"\x89PNG")
    # Own avatar only: another user reads THEIR avatar (none -> 404),
    # and uploading into an org you do not belong to is 403.
    r = await client.get("/api/v1/auth/me/avatar", headers=_h(s, "ADMIN"))
    assert r.status_code == 404
    r = await client.post(
        f"/api/v1/auth/me/avatar?organization_id={s['org_b'].id}",
        files={"file": ("me.png", PNG_BYTES, "image/png")},
        headers=_h(s))
    assert r.status_code == 403
    # A renamed non-image is rejected by magic bytes.
    r = await client.post(
        f"/api/v1/auth/me/avatar?organization_id={org.id}",
        files={"file": ("me.png", b"not an image", "image/png")},
        headers=_h(s))
    assert r.status_code == 422

    r = await client.delete("/api/v1/auth/me/avatar", headers=_h(s))
    assert r.status_code == 200, r.text
    assert r.json()["avatar_url"] is None
    r = await client.get("/api/v1/auth/me/avatar", headers=_h(s))
    assert r.status_code == 404


async def test_new_endpoints_bounded_queries_and_timing(client, session):
    """Smoothness proof (owner priority): each new read is a bounded
    number of SQL statements (no N+1 as rows grow) and fast. Counts
    include auth + RLS context statements. Timings are printed for
    the report (run with -s); the budget is generous so CI noise
    cannot flake it, while a real regression (per-row queries,
    full-org Python filtering) still trips the query bound."""
    from sqlalchemy import event

    from app.db import engine

    s, group, ahmed, _sara = await _setup(client, session)
    org = s["org"]
    today = date.today()
    fee = await _fee(client, s, ahmed["id"],
                     due_date=today - timedelta(days=1))
    await _pay(client, s, fee["id"], 5000)
    r = await client.post(
        f"/api/v1/attendance?organization_id={org.id}",
        json={"group_id": group["id"],
              "session_date": today.isoformat(),
              "records": [{"student_id": ahmed["id"],
                           "status": "present"}]},
        headers=_h(s))
    assert r.status_code == 201, r.text

    endpoints = [
        ("roster",
         f"/api/v1/attendance/roster?organization_id={org.id}"
         f"&group_id={group['id']}", 14),
        ("search",
         f"/api/v1/search?organization_id={org.id}&q=احمد", 16),
        ("activity",
         f"/api/v1/smart/activity?organization_id={org.id}", 14),
        ("calendar",
         f"/api/v1/smart/calendar?organization_id={org.id}"
         f"&year={today.year}&month={today.month}", 18),
        ("students_late",
         f"/api/v1/students?organization_id={org.id}&fee_status=late",
         14),
    ]
    for name, url, query_budget in endpoints:
        await client.get(url, headers=_h(s))  # warm caches/connections
        statements = []

        def _count(conn, cursor, statement, parameters, context,
                   executemany, _statements=statements):
            _statements.append(statement)

        event.listen(engine.sync_engine, "before_cursor_execute", _count)
        try:
            started = time.perf_counter()
            r = await client.get(url, headers=_h(s))
            elapsed_ms = (time.perf_counter() - started) * 1000
        finally:
            event.remove(engine.sync_engine, "before_cursor_execute",
                         _count)
        assert r.status_code == 200, (name, r.text)
        print(f"PERF {name}: {elapsed_ms:.1f}ms "
              f"statements={len(statements)} budget={query_budget}")
        assert len(statements) <= query_budget, (
            name, len(statements), statements)
        assert elapsed_ms < 2000, (name, elapsed_ms)
