"""Phase 23A smart features: calendar, digest, push-off, substitute
window/RBAC, voice feedback, support, exam-mode deadline, isolation."""

import uuid
from datetime import UTC, date, datetime, timedelta, timezone

import pytest

from tests.helpers import (
    _reset_rate_limiter,  # noqa: F401
    auth_headers,
    client,
    login,
    make_group_via_api,
    make_member,
    make_student_via_api,
    make_user,
    org_with_roles,
    unique_email,
)

pytestmark = pytest.mark.asyncio


async def _setup(client, session):
    s = await org_with_roles(session, client)
    org = s["org"]
    group = await make_group_via_api(client, s["tokens"], org.id,
                                     teacher_user_id=str(s["users"]["TEACHER"].id))
    student = await make_student_via_api(client, s["tokens"], org.id)
    r = await client.post(
        f"/api/v1/groups/{group['id']}/enrollments?organization_id={org.id}",
        json={"student_id": student["id"]},
        headers=auth_headers(s["tokens"]["ORGANIZATION_OWNER"]))
    assert r.status_code == 201, r.text
    r = await client.post(
        f"/api/v1/students/{student['id']}/student-link?organization_id={org.id}",
        json={"user_id": str(s["users"]["STUDENT"].id)},
        headers=auth_headers(s["tokens"]["ORGANIZATION_OWNER"]))
    assert r.status_code in (200, 201), r.text
    return s, group, student


def _h(s, role="ORGANIZATION_OWNER"):
    return auth_headers(s["tokens"][role])


async def test_calendar_and_tenant_isolation(client, session):
    s, group, student = await _setup(client, session)
    org = s["org"]
    today = date.today()
    # exam + homework + fee this month via API/DB-free endpoints where possible
    r = await client.post(f"/api/v1/exams?organization_id={org.id}", json={
        "group_id": group["id"], "title": "Unit exam", "total_marks": "10",
        "exam_date": today.isoformat(), "mode": "manual"}, headers=_h(s))
    assert r.status_code == 201, r.text
    r = await client.get(
        f"/api/v1/smart/calendar?organization_id={org.id}&year={today.year}&month={today.month}",
        headers=_h(s))
    assert r.status_code == 200, r.text
    assert any(e["type"] == "exam" and e["title"] == "Unit exam" for e in r.json()["events"])
    # org B owner cannot read org A calendar
    r = await client.get(
        f"/api/v1/smart/calendar?organization_id={org.id}&year={today.year}&month={today.month}",
        headers=auth_headers(s["tokens_b"]))
    assert r.status_code == 403
    # digest staff-only
    r = await client.get(f"/api/v1/smart/today?organization_id={org.id}", headers=_h(s, "TEACHER"))
    assert r.status_code == 200 and r.json()["counts"]["exams"] == 1
    r = await client.get(f"/api/v1/smart/today?organization_id={org.id}", headers=_h(s, "STUDENT"))
    assert r.status_code == 403


async def test_push_off_degradation_and_subscribe(client, session):
    s, group, student = await _setup(client, session)
    org = s["org"]
    r = await client.get(f"/api/v1/smart/push/status?organization_id={org.id}", headers=_h(s))
    assert r.status_code == 200
    assert r.json() == {"enabled": False, "public_key": None}  # no VAPID in test env
    r = await client.post(f"/api/v1/smart/push/subscribe?organization_id={org.id}", json={
        "endpoint": f"https://push.example/{uuid.uuid4()}", "p256dh": "k", "auth": "a"},
        headers=_h(s))
    assert r.status_code == 201 and r.json()["enabled"] is False
    from app.smart import send_push_to_users
    assert await send_push_to_users(session, organization_id=org.id,
                                    user_ids={s["users"]["TEACHER"].id},
                                    title="t", body="b") == 0


async def test_substitute_window_and_rbac(client, session):
    s, group, student = await _setup(client, session)
    org = s["org"]
    sub = await make_user(session, email=unique_email("sub"))
    await make_member(session, org=org, user=sub, role="TEACHER")
    sub_tokens = await login(client, sub.email)
    now = datetime.now(UTC)
    # expired delegation: no access
    r = await client.post(f"/api/v1/smart/delegations?organization_id={org.id}", json={
        "group_id": group["id"], "substitute_user_id": str(sub.id),
        "starts_at": (now - timedelta(days=2)).isoformat(),
        "ends_at": (now - timedelta(days=1)).isoformat()}, headers=_h(s, "TEACHER"))
    assert r.status_code == 201, r.text
    payload = {"group_id": group["id"], "session_date": date.today().isoformat(),
               "records": [{"student_id": student["id"], "status": "present"}]}
    r = await client.post(f"/api/v1/attendance?organization_id={org.id}", json=payload,
                          headers=auth_headers(sub_tokens))
    assert r.status_code == 403, r.text
    # active delegation: can record attendance for delegated group only
    r = await client.post(f"/api/v1/smart/delegations?organization_id={org.id}", json={
        "group_id": group["id"], "substitute_user_id": str(sub.id),
        "starts_at": (now - timedelta(hours=1)).isoformat(),
        "ends_at": (now + timedelta(days=1)).isoformat()}, headers=_h(s, "TEACHER"))
    assert r.status_code == 201 and r.json()["active"] is True
    delegation_id = r.json()["id"]
    r = await client.post(f"/api/v1/attendance?organization_id={org.id}", json=payload,
                          headers=auth_headers(sub_tokens))
    assert r.status_code == 201, r.text
    # student cannot delegate
    r = await client.post(f"/api/v1/smart/delegations?organization_id={org.id}", json={
        "group_id": group["id"], "substitute_user_id": str(sub.id),
        "starts_at": now.isoformat(), "ends_at": (now + timedelta(days=1)).isoformat()},
        headers=_h(s, "STUDENT"))
    assert r.status_code == 403
    # revoke ends access immediately
    r = await client.delete(
        f"/api/v1/smart/delegations/{delegation_id}?organization_id={org.id}",
        headers=_h(s, "TEACHER"))
    assert r.status_code == 200 and r.json()["active"] is False
    r = await client.post(f"/api/v1/attendance?organization_id={org.id}", json=payload,
                          headers=auth_headers(sub_tokens))
    assert r.status_code == 403


async def test_voice_feedback_db_storage_and_caps(client, session):
    s, group, student = await _setup(client, session)
    org = s["org"]
    r = await client.post(f"/api/v1/homework?organization_id={org.id}", json={
        "group_id": group["id"], "title": "HW1", "total_marks": "10"}, headers=_h(s, "TEACHER"))
    assert r.status_code == 201, r.text
    hw = r.json()
    r = await client.post(
        f"/api/v1/homework/{hw['id']}/submissions?organization_id={org.id}",
        json={"content": "my answer"}, headers=_h(s, "STUDENT"))
    assert r.status_code in (200, 201), r.text
    r = await client.get(f"/api/v1/homework/{hw['id']}/submissions?organization_id={org.id}",
                         headers=_h(s, "TEACHER"))
    sub_id = r.json()["items"][0]["id"]
    url = (f"/api/v1/smart/voice-feedback?organization_id={org.id}"
           f"&homework_submission_id={sub_id}")
    r = await client.post(url, files={"file": ("note.webm", b"\x1aE\xdf\xa3audio", "audio/webm")},
                          headers=_h(s, "TEACHER"))
    assert r.status_code == 201, r.text
    voice_id = r.json()["id"]
    # student can play own feedback; org B cannot
    r = await client.get(f"/api/v1/smart/voice-feedback/{voice_id}/audio?organization_id={org.id}",
                         headers=_h(s, "STUDENT"))
    assert r.status_code == 200 and r.content.endswith(b"audio")
    r = await client.get(f"/api/v1/smart/voice-feedback/{voice_id}/audio?organization_id={org.id}",
                         headers=auth_headers(s["tokens_b"]))
    assert r.status_code == 403
    # wrong mime + oversize rejected
    r = await client.post(url, files={"file": ("x.txt", b"hi", "text/plain")},
                          headers=_h(s, "TEACHER"))
    assert r.status_code == 422
    r = await client.post(url, files={"file": ("big.webm", b"x" * (2 * 1024 * 1024 + 1), "audio/webm")},
                          headers=_h(s, "TEACHER"))
    assert r.status_code == 422


async def test_support_user_side_and_isolation(client, session):
    s, group, student = await _setup(client, session)
    org = s["org"]
    r = await client.post(f"/api/v1/smart/support?organization_id={org.id}", json={
        "subject": "Help", "message": "Cannot see groups"}, headers=_h(s, "TEACHER"))
    assert r.status_code == 201, r.text
    r = await client.get(f"/api/v1/smart/support?organization_id={org.id}", headers=_h(s, "TEACHER"))
    assert len(r.json()) == 1 and r.json()[0]["reply"] is None
    # another user in same org sees only own tickets
    r = await client.get(f"/api/v1/smart/support?organization_id={org.id}", headers=_h(s, "STUDENT"))
    assert r.json() == []
    r = await client.get(f"/api/v1/smart/support?organization_id={org.id}",
                         headers=auth_headers(s["tokens_b"]))
    assert r.status_code == 403


async def test_exam_mode_deadline(client, session):
    s, group, student = await _setup(client, session)
    org = s["org"]
    r = await client.post(f"/api/v1/exams?organization_id={org.id}", json={
        "group_id": group["id"], "title": "Timed", "total_marks": "10", "mode": "mcq",
        "time_limit_minutes": 30,
        "questions": [{"question_text": "She ___ home.", "options": ["go", "goes"],
                       "correct_option": 1}]}, headers=_h(s, "TEACHER"))
    assert r.status_code == 201, r.text
    exam_id = r.json()["id"]
    assert r.json()["time_limit_minutes"] == 30
    r = await client.get(f"/api/v1/exams/{exam_id}/take?organization_id={org.id}",
                         headers=_h(s, "STUDENT"))
    assert r.status_code == 200, r.text
    assert r.json()["deadline_at"] is not None
    qid = r.json()["questions"][0]["id"]
    # expire the attempt server-side, then submit must 422
    from sqlalchemy import select, update

    from app.models import ExamAttempt
    from app.rls import set_platform_context
    await set_platform_context(session)
    await session.execute(update(ExamAttempt).values(
        deadline_at=datetime.now(UTC) - timedelta(minutes=5)))
    await session.commit()
    r = await client.post(f"/api/v1/exams/{exam_id}/submit?organization_id={org.id}", json={
        "answers": [{"question_id": qid, "selected_option": 1}]}, headers=_h(s, "STUDENT"))
    assert r.status_code == 422 and "exam_time_expired" in r.text
    # Re-opening after expiry reports a finished attempt explicitly,
    # so the client never renders an active 0:00 locked dialog.
    r = await client.get(f"/api/v1/exams/{exam_id}/take?organization_id={org.id}",
                         headers=_h(s, "STUDENT"))
    assert r.status_code == 200, r.text
    assert r.json()["attempt_status"] == "expired"
    assert r.json()["submitted"] is False


async def test_merged_exam_attempt_deadline_and_device(client, session):
    """Phase 23 merge: ONE exam_attempts row carries both the 23A
    server deadline and the 23B duration/device-hash stamping;
    untimed exams get started_at with deadline_at NULL."""
    import hashlib

    from sqlalchemy import select

    from app.models import ExamAttempt
    from app.rls import set_platform_context

    s, group, student = await _setup(client, session)
    org = s["org"]

    async def _exam(title, limit):
        body = {
            "group_id": group["id"], "title": title, "total_marks": "10",
            "mode": "mcq",
            "questions": [{"question_text": "She ___ home.",
                           "options": ["go", "goes"], "correct_option": 1}],
        }
        if limit:
            body["time_limit_minutes"] = limit
        r = await client.post(f"/api/v1/exams?organization_id={org.id}",
                              json=body, headers=_h(s, "TEACHER"))
        assert r.status_code == 201, r.text
        return r.json()["id"]

    timed_id = await _exam("Timed merged", 30)
    r = await client.get(
        f"/api/v1/exams/{timed_id}/take?organization_id={org.id}",
        headers=_h(s, "STUDENT"))
    assert r.status_code == 200, r.text
    assert r.json()["deadline_at"] is not None
    qid = r.json()["questions"][0]["id"]
    r = await client.post(
        f"/api/v1/exams/{timed_id}/submit?organization_id={org.id}",
        json={"answers": [{"question_id": qid, "selected_option": 1}],
              "device_fingerprint": "merged-device"},
        headers=_h(s, "STUDENT"))
    assert r.status_code == 200, r.text

    untimed_id = await _exam("Untimed merged", None)
    r = await client.get(
        f"/api/v1/exams/{untimed_id}/take?organization_id={org.id}",
        headers=_h(s, "STUDENT"))
    assert r.status_code == 200, r.text
    assert r.json()["deadline_at"] is None

    await set_platform_context(session)
    rows = (await session.execute(select(ExamAttempt).where(
        ExamAttempt.organization_id == org.id))).scalars().all()
    assert len(rows) == 2  # one row per exam, never a duplicate table/row
    timed = next(a for a in rows if str(a.exam_id) == timed_id)
    untimed = next(a for a in rows if str(a.exam_id) == untimed_id)
    assert timed.started_at is not None and timed.deadline_at is not None
    assert timed.submitted_at is not None
    assert timed.duration_seconds is not None and timed.duration_seconds >= 0
    assert timed.device_hash == hashlib.sha256(b"merged-device").hexdigest()
    assert untimed.started_at is not None and untimed.deadline_at is None
