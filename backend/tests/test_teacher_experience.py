"""Phase 11 — Teacher Experience: backend contract tests.

The teacher UI (TeacherHome + Groups/Students/Attendance/Exams pages) relies
on these server-side guarantees, so they are pinned here as one coherent
teacher-day journey plus the empty-state contract for a teacher who has no
groups yet. Per-endpoint teacher isolation is already covered in the Phase
6-8 suites (test_core_groups, test_core_students, test_attendance,
test_exams); this file proves the flows compose into a real teacher day and
that a brand-new teacher gets empty lists (200), not 403s.
"""

from datetime import date

from tests.helpers import (
    auth_headers,
    client,  # noqa: F401  (pytest fixture)
    login,  # noqa: F401
    make_group_via_api,
    make_member,
    make_student_via_api,
    make_user,
    org_with_roles,
    unique_email,
    _reset_rate_limiter,  # noqa: F401  (pytest fixture)
)

TODAY = date.today().isoformat()


async def _two_teachers(client, session):
    """Org with the standard roles plus a SECOND teacher in the same org."""
    setup = await org_with_roles(session, client)
    org = setup["org"]
    teacher2 = await make_user(session, email=unique_email("teacher2"))
    await make_member(session, org=org, user=teacher2, role="TEACHER")
    tokens2 = await login(client, teacher2.email)
    return setup, org, teacher2, tokens2


async def _enroll(client, tokens, org_id, group_id, student_id):
    response = await client.post(
        f"/api/v1/groups/{group_id}/enrollments?organization_id={org_id}",
        json={"student_id": student_id},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 201, response.text


async def test_teacher_day_journey(client, session):
    """One teacher day, end to end, on the teacher's OWN groups only."""
    setup, org, teacher2, _tokens2 = await _two_teachers(client, session)
    tokens = setup["tokens"]
    teacher = setup["users"]["TEACHER"]
    teacher_h = auth_headers(tokens["TEACHER"])

    # Owner assigns one group to each teacher and enrolls one student each.
    group_mine = await make_group_via_api(
        client, tokens, org.id,
        name="My Prep 1", grade_level="prep1",
        teacher_user_id=str(teacher.id),
    )
    group_other = await make_group_via_api(
        client, tokens, org.id,
        name="Other Prep 2", grade_level="prep2",
        teacher_user_id=str(teacher2.id),
    )
    s_mine = await make_student_via_api(client, tokens, org.id, full_name="My Student")
    s_other = await make_student_via_api(
        client, tokens, org.id, full_name="Other Student", grade_level="prep2"
    )
    await _enroll(client, tokens, org.id, group_mine["id"], s_mine["id"])
    await _enroll(client, tokens, org.id, group_other["id"], s_other["id"])

    # 1. My groups: only mine (the list the teacher home renders).
    response = await client.get(
        f"/api/v1/groups?organization_id={org.id}&per_page=100", headers=teacher_h
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total"] == 1
    assert body["items"][0]["id"] == group_mine["id"]

    # 2. My students: only students in my groups (not the other teacher's).
    response = await client.get(
        f"/api/v1/students?organization_id={org.id}&per_page=100", headers=teacher_h
    )
    assert response.status_code == 200, response.text
    names = {s["full_name"] for s in response.json()["items"]}
    assert names == {"My Student"}

    # 3. The other teacher's group is unreadable to me.
    response = await client.get(
        f"/api/v1/groups/{group_other['id']}?organization_id={org.id}",
        headers=teacher_h,
    )
    assert response.status_code == 403, response.text

    # 4. Record today's attendance for MY group (the teacher home's
    # "record attendance" action) — 201 with one row.
    response = await client.post(
        f"/api/v1/attendance?organization_id={org.id}",
        json={
            "group_id": group_mine["id"],
            "session_date": TODAY,
            "records": [{"student_id": s_mine["id"], "status": "present"}],
        },
        headers=teacher_h,
    )
    assert response.status_code == 201, response.text
    assert len(response.json()) == 1

    # 5. The exact "recorded today?" query the teacher home uses:
    # session_date=today for my group returns the session I just recorded.
    response = await client.get(
        f"/api/v1/attendance?organization_id={org.id}"
        f"&group_id={group_mine['id']}&session_date={TODAY}&per_page=1",
        headers=teacher_h,
    )
    assert response.status_code == 200, response.text
    assert response.json()["total"] == 1
    # ...and probing the other teacher's group is refused outright (403),
    # not an empty list — the list endpoint enforces group ownership when
    # a group_id filter is given (Phase 7 strict-scope rule).
    response = await client.get(
        f"/api/v1/attendance?organization_id={org.id}"
        f"&group_id={group_other['id']}&session_date={TODAY}&per_page=1",
        headers=teacher_h,
    )
    assert response.status_code == 403, response.text

    # 6. Recording attendance for the OTHER teacher's group is refused.
    response = await client.post(
        f"/api/v1/attendance?organization_id={org.id}",
        json={
            "group_id": group_other["id"],
            "session_date": TODAY,
            "records": [{"student_id": s_other["id"], "status": "present"}],
        },
        headers=teacher_h,
    )
    assert response.status_code == 403, response.text

    # 7. Create an exam for MY group and enter grades (the teacher home's
    # "enter grades" action).
    response = await client.post(
        f"/api/v1/exams?organization_id={org.id}",
        json={
            "title": "Unit 1 Quiz",
            "total_marks": 10,
            "exam_date": TODAY,
            "group_id": group_mine["id"],
        },
        headers=teacher_h,
    )
    assert response.status_code == 201, response.text
    exam = response.json()
    response = await client.post(
        f"/api/v1/exams/{exam['id']}/results?organization_id={org.id}",
        json={"results": [{"student_id": s_mine["id"], "marks": 8}]},
        headers=teacher_h,
    )
    assert response.status_code == 201, response.text
    assert response.json()[0]["percentage"] == 80.0

    # 8. My grade summary shows my student with the average I just entered.
    response = await client.get(
        f"/api/v1/exams/summary?organization_id={org.id}&group_id={group_mine['id']}",
        headers=teacher_h,
    )
    assert response.status_code == 200, response.text
    rows = response.json()["items"]
    assert len(rows) == 1
    assert rows[0]["full_name"] == "My Student"
    assert rows[0]["average_percentage"] == 80.0

    # 9. Creating an exam for the OTHER teacher's group is refused.
    response = await client.post(
        f"/api/v1/exams?organization_id={org.id}",
        json={
            "title": "Not mine",
            "total_marks": 10,
            "exam_date": TODAY,
            "group_id": group_other["id"],
        },
        headers=teacher_h,
    )
    assert response.status_code == 403, response.text

    # 10. Entering grades on the other teacher's exam is refused (the
    # owner creates that exam first so the endpoint exists).
    other_exam = await client.post(
        f"/api/v1/exams?organization_id={org.id}",
        json={
            "title": "Other exam",
            "total_marks": 10,
            "exam_date": TODAY,
            "group_id": group_other["id"],
        },
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert other_exam.status_code == 201, other_exam.text
    response = await client.post(
        f"/api/v1/exams/{other_exam.json()['id']}/results?organization_id={org.id}",
        json={"results": [{"student_id": s_other["id"], "marks": 9}]},
        headers=teacher_h,
    )
    assert response.status_code == 403, response.text


async def test_teacher_with_no_groups_gets_empty_lists(client, session):
    """A brand-new teacher (no groups assigned yet) gets 200 + empty lists,
    not 403s — this is what the teacher home's empty state depends on."""
    setup, org, _teacher2, _tokens2 = await _two_teachers(client, session)
    # A third teacher with no groups at all.
    teacher3 = await make_user(session, email=unique_email("teacher3"))
    await make_member(session, org=org, user=teacher3, role="TEACHER")
    tokens3 = await login(client, teacher3.email)
    h = auth_headers(tokens3)

    for path in (
        f"/api/v1/groups?organization_id={org.id}",
        f"/api/v1/students?organization_id={org.id}",
        f"/api/v1/attendance?organization_id={org.id}",
        f"/api/v1/exams?organization_id={org.id}",
    ):
        response = await client.get(path, headers=h)
        assert response.status_code == 200, (path, response.text)
        assert response.json()["total"] == 0, (path, response.text)
