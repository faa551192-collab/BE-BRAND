"""Phase 3.5 Batch C — Edit capability.

New PATCH endpoints (exam, fee, lesson, revision draft, scheduled
message) + the pre-existing student/group/homework/organization
PATCHes, each with cross-org IDOR (403/404), RBAC, money-integrity
(fee below settled = 422; group price never recalculates old fees),
and the Batch B question lock after submission (422).
"""

from datetime import UTC, datetime, timedelta

from tests.helpers import (
    _reset_rate_limiter,  # noqa: F401
    auth_headers,
    client,  # noqa: F401
    login,  # noqa: F401
    make_group_via_api,
    make_student_via_api,
    org_with_roles,
)

QUESTIONS = [{
    "question_text": "What is 2 + 2?",
    "options": ["Three", "Four", "Five", "Six"],
    "correct_option": 1,
}]


def _h(setup, role="ORGANIZATION_OWNER"):
    return auth_headers(setup["tokens"][role])


async def _setup(client, session):
    setup = await org_with_roles(session, client)
    org = setup["org"]
    teacher = setup["users"]["TEACHER"]
    group = await make_group_via_api(
        client, setup["tokens"], org.id,
        teacher_user_id=str(teacher.id), name="Prep 1 — Batch C",
        price_piasters=13000,
    )
    student = await make_student_via_api(
        client, setup["tokens"], org.id,
        full_name="Ahmed Hassan", code="3101")
    r = await client.post(
        f"/api/v1/groups/{group['id']}/enrollments"
        f"?organization_id={org.id}",
        json={"student_id": str(student["id"])}, headers=_h(setup))
    assert r.status_code == 201, r.text
    r = await client.post(
        f"/api/v1/students/{student['id']}/student-link"
        f"?organization_id={org.id}",
        json={"user_id": str(setup["users"]["STUDENT"].id)},
        headers=_h(setup))
    assert r.status_code == 201, r.text
    return setup, org, group, student


async def test_student_group_homework_org_edit_and_idor(client, session):
    setup, org, group, student = await _setup(client, session)
    hb = auth_headers(setup["tokens_b"])
    # Student rename keeps code + links.
    r = await client.patch(
        f"/api/v1/students/{student['id']}?organization_id={org.id}",
        json={"full_name": "Ahmed Hassan Ali", "phone": "01099998888"},
        headers=_h(setup))
    assert r.status_code == 200, r.text
    assert r.json()["full_name"] == "Ahmed Hassan Ali"
    assert r.json()["code"] == "3101"
    # Cross-org IDOR: org B owner cannot edit org A resources.
    for path, body in [
        (f"/students/{student['id']}", {"full_name": "Hacked"}),
        (f"/groups/{group['id']}", {"name": "Hacked"}),
        (f"/organizations/{org.id}", {"name": "Hacked"}),
    ]:
        r = await client.patch(
            f"/api/v1{path}?organization_id={org.id}",
            json=body, headers=hb)
        assert r.status_code in (403, 404), (path, r.text)
    # Student role cannot edit a student record.
    r = await client.patch(
        f"/api/v1/students/{student['id']}?organization_id={org.id}",
        json={"full_name": "Self Rename"}, headers=_h(setup, "STUDENT"))
    assert r.status_code == 403, r.text
    # Group price edit.
    r = await client.patch(
        f"/api/v1/groups/{group['id']}?organization_id={org.id}",
        json={"price_piasters": 15000, "capacity": 40},
        headers=_h(setup))
    assert r.status_code == 200, r.text
    assert r.json()["price_piasters"] == 15000
    # Homework create + edit + IDOR.
    r = await client.post(
        f"/api/v1/homework?organization_id={org.id}",
        json={"group_id": str(group["id"]), "title": "HW 1"},
        headers=_h(setup, "TEACHER"))
    assert r.status_code == 201, r.text
    hw = r.json()
    r = await client.patch(
        f"/api/v1/homework/{hw['id']}?organization_id={org.id}",
        json={"title": "HW 1 — corrected"}, headers=_h(setup, "TEACHER"))
    assert r.status_code == 200, r.text
    assert r.json()["title"] == "HW 1 — corrected"
    r = await client.patch(
        f"/api/v1/homework/{hw['id']}?organization_id={org.id}",
        json={"title": "Hacked"}, headers=hb)
    assert r.status_code in (403, 404), r.text
    # Organization edit (name/phone/address).
    r = await client.patch(
        f"/api/v1/organizations/{org.id}?organization_id={org.id}",
        json={"name": "Center A — Renamed", "phone": "01155795190"},
        headers=_h(setup))
    assert r.status_code == 200, r.text
    assert r.json()["name"] == "Center A — Renamed"


async def test_fee_edit_money_integrity_and_group_price(client, session):
    setup, org, group, student = await _setup(client, session)
    hb = auth_headers(setup["tokens_b"])
    r = await client.post(
        f"/api/v1/fees?organization_id={org.id}",
        json={"student_id": str(student["id"]), "amount": 13000,
              "description": "September"},
        headers=_h(setup))
    assert r.status_code == 201, r.text
    fee = r.json()
    # Partial payment 5000 of 13000.
    r = await client.post(
        f"/api/v1/fees/{fee['id']}/payments?organization_id={org.id}",
        json={"amount": 5000, "method": "cash"}, headers=_h(setup))
    assert r.status_code in (200, 201), r.text
    # MANDATORY: amount below settled (5000) -> 422, fee unchanged.
    r = await client.patch(
        f"/api/v1/fees/{fee['id']}?organization_id={org.id}",
        json={"amount": 4000}, headers=_h(setup))
    assert r.status_code == 422, r.text
    # Amount at/above settled + due date + description edit works.
    r = await client.patch(
        f"/api/v1/fees/{fee['id']}?organization_id={org.id}",
        json={"amount": 12000, "description": "September — corrected"},
        headers=_h(setup))
    assert r.status_code == 200, r.text
    assert r.json()["amount"] == 12000
    assert r.json()["paid"] == 5000
    assert r.json()["balance"] == 7000
    # Teacher (no finance) cannot edit fees; cross-org cannot either.
    r = await client.patch(
        f"/api/v1/fees/{fee['id']}?organization_id={org.id}",
        json={"amount": 11000}, headers=_h(setup, "TEACHER"))
    assert r.status_code == 403, r.text
    r = await client.patch(
        f"/api/v1/fees/{fee['id']}?organization_id={org.id}",
        json={"amount": 11000}, headers=hb)
    assert r.status_code in (403, 404), r.text
    # Group price change never recalculates existing fees.
    r = await client.patch(
        f"/api/v1/groups/{group['id']}?organization_id={org.id}",
        json={"price_piasters": 20000}, headers=_h(setup))
    assert r.status_code == 200, r.text
    r = await client.get(
        f"/api/v1/fees/{fee['id']}?organization_id={org.id}",
        headers=_h(setup))
    assert r.status_code == 200, r.text
    assert r.json()["amount"] == 12000


async def test_exam_edit_locks_and_question_regression(client, session):
    setup, org, group, student = await _setup(client, session)
    hb = auth_headers(setup["tokens_b"])
    r = await client.post(
        f"/api/v1/exams?organization_id={org.id}",
        json={"group_id": str(group["id"]), "title": "Unit 1 Exam",
              "total_marks": 10, "mode": "mcq", "questions": QUESTIONS,
              "status": "published"},
        headers=_h(setup, "TEACHER"))
    assert r.status_code == 201, r.text
    exam = r.json()
    # Title/total/group/date editable before any attempt.
    r = await client.patch(
        f"/api/v1/exams/{exam['id']}?organization_id={org.id}",
        json={"title": "Unit 1 Exam — Final", "total_marks": 20},
        headers=_h(setup, "TEACHER"))
    assert r.status_code == 200, r.text
    assert r.json()["title"] == "Unit 1 Exam — Final"
    assert float(r.json()["total_marks"]) == 20
    # Cross-org + student IDOR/RBAC.
    r = await client.patch(
        f"/api/v1/exams/{exam['id']}?organization_id={org.id}",
        json={"title": "Hacked"}, headers=hb)
    assert r.status_code in (403, 404), r.text
    r = await client.patch(
        f"/api/v1/exams/{exam['id']}?organization_id={org.id}",
        json={"title": "Hacked"}, headers=_h(setup, "STUDENT"))
    assert r.status_code == 403, r.text
    # Student takes + submits.
    r = await client.get(
        f"/api/v1/exams/{exam['id']}/take?organization_id={org.id}",
        headers=_h(setup, "STUDENT"))
    assert r.status_code == 200, r.text
    qid = r.json()["questions"][0]["id"]
    r = await client.post(
        f"/api/v1/exams/{exam['id']}/submit?organization_id={org.id}",
        json={"answers": [{"question_id": qid, "selected_option": 1}]},
        headers=_h(setup, "STUDENT"))
    assert r.status_code == 200, r.text
    # MANDATORY regression: editing questions after submission = 422.
    r = await client.put(
        f"/api/v1/exams/{exam['id']}/questions?organization_id={org.id}",
        json={"questions": QUESTIONS}, headers=_h(setup, "TEACHER"))
    assert r.status_code == 422, r.text
    # Total marks locked after attempts; title still fixable.
    r = await client.patch(
        f"/api/v1/exams/{exam['id']}?organization_id={org.id}",
        json={"total_marks": 30}, headers=_h(setup, "TEACHER"))
    assert r.status_code == 422, r.text
    r = await client.patch(
        f"/api/v1/exams/{exam['id']}?organization_id={org.id}",
        json={"title": "Unit 1 Exam — Final (typo fixed)"},
        headers=_h(setup, "TEACHER"))
    assert r.status_code == 200, r.text


async def test_lesson_revision_scheduled_edit_and_idor(client, session):
    setup, org, group, student = await _setup(client, session)
    hb = auth_headers(setup["tokens_b"])
    # Lesson link create + edit title/url + IDOR.
    r = await client.post(
        f"/api/v1/learning-materials/link?organization_id={org.id}",
        json={"title": "Lesson 1", "group_id": str(group["id"]),
              "external_url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"},
        headers=_h(setup, "TEACHER"))
    assert r.status_code == 201, r.text
    lesson = r.json()
    r = await client.patch(
        f"/api/v1/learning-materials/{lesson['id']}"
        f"?organization_id={org.id}",
        json={"title": "Lesson 1 — Grammar"},
        headers=_h(setup, "TEACHER"))
    assert r.status_code == 200, r.text
    assert r.json()["title"] == "Lesson 1 — Grammar"
    r = await client.patch(
        f"/api/v1/learning-materials/{lesson['id']}"
        f"?organization_id={org.id}",
        json={"title": "Hacked"}, headers=hb)
    assert r.status_code in (403, 404), r.text
    r = await client.patch(
        f"/api/v1/learning-materials/{lesson['id']}"
        f"?organization_id={org.id}",
        json={"external_url": "https://example.com/not-a-lesson"},
        headers=_h(setup, "TEACHER"))
    assert r.status_code == 422, r.text
    # Revision draft create + edit + IDOR.
    r = await client.post(
        f"/api/v1/revision-quizzes?organization_id={org.id}",
        json={"title": "Revision 1", "lesson_text": "Present simple.",
              "group_id": str(group["id"]), "total_marks": 10},
        headers=_h(setup, "TEACHER"))
    assert r.status_code == 201, r.text
    draft = r.json()
    r = await client.patch(
        f"/api/v1/revision-quizzes/{draft['id']}"
        f"?organization_id={org.id}",
        json={"title": "Revision 1 — Unit 2",
              "lesson_text": "Present simple and continuous."},
        headers=_h(setup, "TEACHER"))
    assert r.status_code == 200, r.text
    assert r.json()["title"] == "Revision 1 — Unit 2"
    r = await client.patch(
        f"/api/v1/revision-quizzes/{draft['id']}"
        f"?organization_id={org.id}",
        json={"title": "Hacked"}, headers=hb)
    assert r.status_code in (403, 404), r.text
    # Scheduled message create + edit + IDOR + past time 422.
    send_at = (datetime.now(UTC) + timedelta(days=2)).isoformat()
    r = await client.post(
        f"/api/v1/scheduled-messages?organization_id={org.id}",
        json={"title": "Reminder", "body": "Exam tomorrow.",
              "send_at": send_at, "group_id": str(group["id"])},
        headers=_h(setup, "TEACHER"))
    assert r.status_code == 201, r.text
    msg = r.json()
    r = await client.patch(
        f"/api/v1/scheduled-messages/{msg['id']}"
        f"?organization_id={org.id}",
        json={"body": "Exam on Sunday, bring your notebook."},
        headers=_h(setup, "TEACHER"))
    assert r.status_code == 200, r.text
    assert "Sunday" in r.json()["body"]
    r = await client.patch(
        f"/api/v1/scheduled-messages/{msg['id']}"
        f"?organization_id={org.id}",
        json={"body": "Hacked"}, headers=hb)
    assert r.status_code in (403, 404), r.text
    past = (datetime.now(UTC) - timedelta(days=1)).isoformat()
    r = await client.patch(
        f"/api/v1/scheduled-messages/{msg['id']}"
        f"?organization_id={org.id}",
        json={"send_at": past}, headers=_h(setup, "TEACHER"))
    assert r.status_code == 422, r.text
    # Cancelled message is history: no edit.
    r = await client.post(
        f"/api/v1/scheduled-messages/{msg['id']}/cancel"
        f"?organization_id={org.id}", headers=_h(setup, "TEACHER"))
    assert r.status_code == 200, r.text
    r = await client.patch(
        f"/api/v1/scheduled-messages/{msg['id']}"
        f"?organization_id={org.id}",
        json={"body": "Too late."}, headers=_h(setup, "TEACHER"))
    assert r.status_code == 422, r.text
