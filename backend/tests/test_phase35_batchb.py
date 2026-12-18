"""Phase 3.5 Batch B — exam lifecycle, results IDOR, strict options.

B1 draft/published/scheduled + exam_date, backend-hidden from
student/parent until available; B2 results per role with explicit
IDOR proofs; B3 the exact old-bug payload (correct_option=2 with
option index 1 empty) refused 422 with an Arabic message.
"""

from datetime import date, timedelta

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


def _h(setup, role):
    return auth_headers(setup["tokens"][role])


async def _setup(client, session):
    setup = await org_with_roles(session, client)
    org = setup["org"]
    teacher = setup["users"]["TEACHER"]
    group = await make_group_via_api(
        client, setup["tokens"], org.id,
        teacher_user_id=str(teacher.id), name="Prep 1 — Batch B",
    )
    s1 = await make_student_via_api(
        client, setup["tokens"], org.id, full_name="Ahmed Hassan", code="2101")
    s2 = await make_student_via_api(
        client, setup["tokens"], org.id, full_name="Sara Mohamed", code="2102")
    for s in (s1, s2):
        r = await client.post(
            f"/api/v1/groups/{group['id']}/enrollments?organization_id={org.id}",
            json={"student_id": str(s["id"])},
            headers=_h(setup, "ORGANIZATION_OWNER"))
        assert r.status_code == 201, r.text
    r = await client.post(
        f"/api/v1/students/{s1['id']}/student-link?organization_id={org.id}",
        json={"user_id": str(setup["users"]["STUDENT"].id)},
        headers=_h(setup, "ORGANIZATION_OWNER"))
    assert r.status_code == 201, r.text
    r = await client.post(
        f"/api/v1/students/{s1['id']}/guardians?organization_id={org.id}",
        json={"parent_user_id": str(setup["users"]["PARENT"].id)},
        headers=_h(setup, "ORGANIZATION_OWNER"))
    assert r.status_code == 201, r.text
    return setup, org, group, s1, s2


async def _create(client, setup, org, group, **over):
    payload = {
        "group_id": str(group["id"]), "title": "Batch B Exam",
        "total_marks": 10, "mode": "mcq", "questions": QUESTIONS,
        "status": "draft",
    }
    payload.update(over)
    return await client.post(
        f"/api/v1/exams?organization_id={org.id}", json=payload,
        headers=_h(setup, "TEACHER"))


async def _notifications(client, setup, org, role):
    r = await client.get(
        f"/api/v1/notifications?organization_id={org.id}",
        headers=_h(setup, role))
    assert r.status_code == 200, r.text
    data = r.json()
    return data["items"] if isinstance(data, dict) else data


async def test_b1_draft_hidden_then_publish_journey(client, session):
    setup, org, group, s1, s2 = await _setup(client, session)
    r = await _create(client, setup, org, group)
    assert r.status_code == 201, r.text
    exam = r.json()
    assert exam["status"] == "draft" and exam["available"] is False
    # Draft: no notifications, hidden from student/parent everywhere.
    assert await _notifications(client, setup, org, "STUDENT") == []
    for role in ("STUDENT", "PARENT"):
        r = await client.get(
            f"/api/v1/exams?organization_id={org.id}", headers=_h(setup, role))
        assert exam["id"] not in [x["id"] for x in r.json()["items"]]
        for path in (f"/api/v1/exams/{exam['id']}",
                     f"/api/v1/exams/{exam['id']}/take",
                     f"/api/v1/exams/{exam['id']}/results"):
            r = await client.get(
                f"{path}?organization_id={org.id}", headers=_h(setup, role))
            assert r.status_code == 403, (role, path, r.text)
            assert "What is 2 + 2" not in r.text
    # Staff see the draft.
    r = await client.get(
        f"/api/v1/exams?organization_id={org.id}", headers=_h(setup, "TEACHER"))
    assert exam["id"] in [x["id"] for x in r.json()["items"]]
    # Results cannot be recorded on a draft.
    r = await client.post(
        f"/api/v1/exams/{exam['id']}/results?organization_id={org.id}",
        json={"results": [{"student_id": str(s1["id"]), "marks": 9}]},
        headers=_h(setup, "TEACHER"))
    assert r.status_code == 422, r.text
    # Publish: visible, notified, student takes and is graded.
    r = await client.patch(
        f"/api/v1/exams/{exam['id']}/status?organization_id={org.id}",
        json={"status": "published"}, headers=_h(setup, "TEACHER"))
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "published" and r.json()["available"] is True
    assert len(await _notifications(client, setup, org, "STUDENT")) >= 1
    r = await client.get(
        f"/api/v1/exams/{exam['id']}/take?organization_id={org.id}",
        headers=_h(setup, "STUDENT"))
    assert r.status_code == 200, r.text
    qid = r.json()["questions"][0]["id"]
    assert "correct_option" not in r.text
    r = await client.post(
        f"/api/v1/exams/{exam['id']}/submit?organization_id={org.id}",
        json={"answers": [{"question_id": qid, "selected_option": 1}]},
        headers=_h(setup, "STUDENT"))
    assert r.status_code == 200, r.text
    assert r.json()["marks"] == 10
    # With a result, it cannot go back to draft/scheduled.
    for target in ("draft", "scheduled"):
        r = await client.patch(
            f"/api/v1/exams/{exam['id']}/status?organization_id={org.id}",
            json={"status": target,
                  "exam_date": (date.today() + timedelta(days=3)).isoformat()},
            headers=_h(setup, "TEACHER"))
        assert r.status_code == 422, (target, r.text)


async def test_b1_scheduled_future_hidden_and_validation(client, session):
    setup, org, group, s1, s2 = await _setup(client, session)
    future = (date.today() + timedelta(days=5)).isoformat()
    r = await _create(client, setup, org, group,
                      status="scheduled", exam_date=future, title="Scheduled")
    assert r.status_code == 201, r.text
    exam = r.json()
    assert exam["status"] == "scheduled" and exam["available"] is False
    r = await client.get(
        f"/api/v1/exams/{exam['id']}/take?organization_id={org.id}",
        headers=_h(setup, "STUDENT"))
    assert r.status_code == 403, r.text
    r = await client.get(
        f"/api/v1/exams?organization_id={org.id}", headers=_h(setup, "STUDENT"))
    assert exam["id"] not in [x["id"] for x in r.json()["items"]]
    # Scheduled needs a future date; invalid status refused.
    for over in ({"status": "scheduled"},
                 {"status": "scheduled", "exam_date": date.today().isoformat()},
                 {"status": "bogus"}):
        r = await _create(client, setup, org, group, **over)
        assert r.status_code == 422, (over, r.text)
    # Default (no status) keeps old behavior: published.
    r = await _create(client, setup, org, group, status=None, title="Default")
    # status=None is dropped by JSON null -> schema default applies only
    # when omitted; send a clean payload instead.
    if r.status_code != 201:
        payload = {"group_id": str(group["id"]), "title": "Default",
                   "total_marks": 10, "mode": "mcq", "questions": QUESTIONS}
        r = await client.post(
            f"/api/v1/exams?organization_id={org.id}", json=payload,
            headers=_h(setup, "TEACHER"))
    assert r.status_code == 201, r.text
    assert r.json()["status"] == "published"


async def test_b2_results_roles_and_idor(client, session):
    setup, org, group, s1, s2 = await _setup(client, session)
    r = await _create(client, setup, org, group, status="published",
                      mode="manual", questions=None, title="Manual Results")
    assert r.status_code == 201, r.text
    exam = r.json()
    r = await client.post(
        f"/api/v1/exams/{exam['id']}/results?organization_id={org.id}",
        json={"results": [
            {"student_id": str(s1["id"]), "marks": 8},
            {"student_id": str(s2["id"]), "marks": 6},
        ]}, headers=_h(setup, "TEACHER"))
    assert r.status_code == 201, r.text
    # Owner/admin/teacher/assistant read the exam results list.
    for role in ("ORGANIZATION_OWNER", "ADMIN", "TEACHER", "ASSISTANT"):
        r = await client.get(
            f"/api/v1/exams/{exam['id']}/results?organization_id={org.id}",
            headers=_h(setup, role))
        assert r.status_code == 200, (role, r.text)
        assert r.json()["total"] == 2, role
    # Student sees only own row; parent only linked child's row.
    for role in ("STUDENT", "PARENT"):
        r = await client.get(
            f"/api/v1/exams/{exam['id']}/results?organization_id={org.id}",
            headers=_h(setup, role))
        assert r.status_code == 200, (role, r.text)
        rows = r.json()["items"]
        assert len(rows) == 1 and str(rows[0]["student_id"]) == str(s1["id"])
        assert rows[0]["marks"] == 8 and rows[0]["percentage"] == 80
    # IDOR BLOCKER: student/parent cannot read the other student's
    # results through the per-student endpoint.
    for role in ("STUDENT", "PARENT"):
        r = await client.get(
            f"/api/v1/students/{s2['id']}/results?organization_id={org.id}",
            headers=_h(setup, role))
        assert r.status_code == 403, (role, r.text)
        assert "Sara" not in r.text
        r = await client.get(
            f"/api/v1/students/{s1['id']}/results?organization_id={org.id}",
            headers=_h(setup, role))
        assert r.status_code == 200, (role, r.text)
        assert r.json()["items"][0]["marks"] == 8
    # Grade bounds enforced on correction.
    r = await client.patch(
        f"/api/v1/exams/{exam['id']}/results/{s1['id']}"
        f"?organization_id={org.id}",
        json={"marks": 11}, headers=_h(setup, "TEACHER"))
    assert r.status_code == 422, r.text


async def test_b3_old_bug_payload_refused_arabic(client, session):
    setup, org, group, s1, s2 = await _setup(client, session)
    # Exact old bug: correct answer index 2, option index 1 empty.
    # The old frontend filtered the blank and silently shifted the
    # correct answer; the backend must refuse with a clear message.
    bad = [{
        "question_text": "What is 2 + 2?",
        "options": ["Three", "", "Four", "Five"],
        "correct_option": 2,
    }]
    r = await _create(client, setup, org, group, questions=bad)
    assert r.status_code == 422, r.text
    assert "الخيار 2 فارغ" in r.text
    # Whitespace-only option refused too, on replace-questions as well.
    r = await _create(client, setup, org, group)
    assert r.status_code == 201, r.text
    exam = r.json()
    bad[0]["options"] = ["Three", "   ", "Four", "Five"]
    r = await client.put(
        f"/api/v1/exams/{exam['id']}/questions?organization_id={org.id}",
        json={"questions": bad}, headers=_h(setup, "TEACHER"))
    assert r.status_code == 422, r.text
    assert "الخيار 2 فارغ" in r.text
