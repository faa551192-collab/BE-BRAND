"""Exams & grades endpoints (Phase 8) — API_SPECIFICATION.md §2 (Exams &
grades) and RBAC_MATRIX.md.

- Create: OWNER/ADMIN/TEACHER (own group); ASSISTANT/PARENT/STUDENT
  403; anonymous 401; org-wide exams only by OWNER/ADMIN; teacher of
  another group 403. Validation: empty title / total_marks <= 0 /
  more than 2 decimals all 422; missing group 404.
- List/get: owner all; teacher own groups + org-wide exams; assistant
  org-wide; parent org-wide + groups with a linked child; STUDENT 403.
- Bulk results: OWNER/ADMIN/TEACHER (own group); ASSISTANT 403 (the
  matrix gives assistants no grade entry); one bad row rejects the
  whole submission (422, nothing written); marks > total / negative /
  >2 decimals / not-enrolled student / duplicate student all 422.
  Re-entry updates rows instead of duplicating them.
- PATCH one result: OWNER/ADMIN/TEACHER (own group); assistant 403;
  marks > total 422; missing result/exam 404.
- List results / student results: owner-scope read with the same
  scoping (teacher org-wide exams restricted to their own students;
  parent only linked children; STUDENT 403); percentages computed.
- Summary: per-student per-exam marks/percentage plus overall totals
  and average percentage; students with no results show exams_taken 0
  and average null; group summary restricted to that group's exams +
  org-wide exams.
- Isolation proofs: org B attempts against org A exams/results all 403
  and org A's data is unchanged.
"""

import uuid

from tests.helpers import (
    _reset_rate_limiter,  # noqa: F401
    auth_headers,
    client,  # noqa: F401
    login,  # noqa: F401
    make_group_via_api,
    make_student_via_api,
    org_with_roles,
)


def _url(org_id: uuid.UUID) -> str:
    return f"/api/v1/exams?organization_id={org_id}"


def _item_url(org_id: uuid.UUID, exam_id) -> str:
    return f"/api/v1/exams/{exam_id}?organization_id={org_id}"


def _results_url(org_id: uuid.UUID, exam_id) -> str:
    return f"/api/v1/exams/{exam_id}/results?organization_id={org_id}"


def _result_item_url(org_id: uuid.UUID, exam_id, student_id) -> str:
    return (
        f"/api/v1/exams/{exam_id}/results/{student_id}"
        f"?organization_id={org_id}"
    )


def _student_results_url(org_id: uuid.UUID, student_id) -> str:
    return f"/api/v1/students/{student_id}/results?organization_id={org_id}"


def _summary_url(org_id: uuid.UUID, extra: str = "") -> str:
    return f"/api/v1/exams/summary?organization_id={org_id}{extra}"


async def _enroll(client, tokens, org_id, group_id, student_id):
    response = await client.post(
        f"/api/v1/groups/{group_id}/enrollments?organization_id={org_id}",
        json={"student_id": str(student_id)},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 201, response.text


async def _create_exam(
    client, tokens, org_id, role="ORGANIZATION_OWNER", **overrides
):
    payload = {
        "group_id": None,
        "title": "Midterm — Unit 1",
        "total_marks": 10,
        "exam_date": "2026-12-05",
    }
    payload.update(overrides)
    return await client.post(
        _url(org_id),
        json=payload,
        headers=auth_headers(tokens[role]),
    )


async def _setup(client, session):
    """Org with all roles; group owned by the TEACHER with two enrolled
    students; a second group owned by nobody; one group exam and one
    organization-wide exam."""
    setup = await org_with_roles(session, client)
    org = setup["org"]
    teacher = setup["users"]["TEACHER"]
    group = await make_group_via_api(
        client,
        setup["tokens"],
        org.id,
        teacher_user_id=str(teacher.id),
    )
    group_other = await make_group_via_api(
        client, setup["tokens"], org.id, name="Prep 2 — Other"
    )
    s1 = await make_student_via_api(client, setup["tokens"], org.id)
    s2 = await make_student_via_api(
        client,
        setup["tokens"],
        org.id,
        full_name="Sara Mohamed",
        grade_level="prep2",
    )
    await _enroll(client, setup["tokens"], org.id, group["id"], s1["id"])
    await _enroll(client, setup["tokens"], org.id, group["id"], s2["id"])
    response = await _create_exam(
        client, setup["tokens"], org.id, group_id=str(group["id"])
    )
    assert response.status_code == 201, response.text
    exam = response.json()
    response = await _create_exam(
        client,
        setup["tokens"],
        org.id,
        group_id=None,
        title="Org-wide Final",
        total_marks=20,
        exam_date="2026-12-10",
    )
    assert response.status_code == 201, response.text
    exam_wide = response.json()
    return {
        "setup": setup,
        "org": org,
        "group": group,
        "group_other": group_other,
        "s1": s1,
        "s2": s2,
        "exam": exam,
        "exam_wide": exam_wide,
    }


async def _record(
    client, tokens, org_id, exam_id, results, role="ORGANIZATION_OWNER"
):
    return await client.post(
        _results_url(org_id, exam_id),
        json={
            "results": [
                {"student_id": str(sid), "marks": marks}
                for sid, marks in results
            ]
        },
        headers=auth_headers(tokens[role]),
    )


async def _record_two(client, tokens, org_id, exam_id, s1, s2):
    response = await _record(
        client, tokens, org_id, exam_id, [(s1["id"], 8), (s2["id"], 6)]
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _link_parent(client, tokens, org_id, student_id, parent_id):
    response = await client.post(
        f"/api/v1/students/{student_id}/guardians?organization_id={org_id}",
        json={"parent_user_id": str(parent_id)},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 201, response.text


# --- create ----------------------------------------------------------------

async def test_create_exam_roles(client, session):
    ctx = await _setup(client, session)
    setup = ctx["setup"]
    org = ctx["org"]
    # Owner, admin, own teacher succeed for a group exam.
    for role in ["ORGANIZATION_OWNER", "ADMIN", "TEACHER"]:
        response = await _create_exam(
            client,
            setup["tokens"],
            org.id,
            role=role,
            group_id=str(ctx["group"]["id"]),
            title=f"Quiz {role}",
        )
        assert response.status_code == 201, (role, response.text)
        body = response.json()
        assert body["title"] == f"Quiz {role}"
        assert body["group_name"] == "Prep 1 — Saturday 4pm"
        assert body["total_marks"] == 10
    # Assistant, parent, student are refused.
    for role in ["ASSISTANT", "PARENT", "STUDENT"]:
        response = await _create_exam(
            client,
            setup["tokens"],
            org.id,
            role=role,
            group_id=str(ctx["group"]["id"]),
            title="Nope",
        )
        assert response.status_code == 403, (role, response.text)
    # Teacher of another group is refused.
    response = await _create_exam(
        client,
        setup["tokens"],
        org.id,
        role="TEACHER",
        group_id=str(ctx["group_other"]["id"]),
        title="Nope",
    )
    assert response.status_code == 403, response.text
    # Org-wide exam: owner succeeds, teacher is refused.
    response = await _create_exam(
        client, setup["tokens"], org.id, role="ORGANIZATION_OWNER",
        group_id=None, title="Wide",
    )
    assert response.status_code == 201, response.text
    assert response.json()["group_id"] is None
    response = await _create_exam(
        client, setup["tokens"], org.id, role="TEACHER",
        group_id=None, title="Wide teacher",
    )
    assert response.status_code == 403, response.text
    # Anonymous: same call without headers.
    response = await client.post(
        _url(org.id),
        json={
            "group_id": str(ctx["group"]["id"]),
            "title": "Anon",
            "total_marks": 10,
        },
    )
    assert response.status_code == 401, response.text


async def test_create_exam_validation(client, session):
    ctx = await _setup(client, session)
    setup = ctx["setup"]
    org = ctx["org"]
    group_id = str(ctx["group"]["id"])
    # Empty title.
    response = await _create_exam(
        client, setup["tokens"], org.id, group_id=group_id, title="   "
    )
    assert response.status_code == 422, response.text
    # total_marks zero / negative.
    for total in [0, -5]:
        response = await _create_exam(
            client, setup["tokens"], org.id,
            group_id=group_id, total_marks=total,
        )
        assert response.status_code == 422, (total, response.text)
    # More than 2 decimal places.
    response = await _create_exam(
        client, setup["tokens"], org.id,
        group_id=group_id, total_marks=10.555,
    )
    assert response.status_code == 422, response.text
    # Non-numeric total.
    response = await _create_exam(
        client, setup["tokens"], org.id,
        group_id=group_id, total_marks="abc",
    )
    assert response.status_code == 422, response.text
    # Missing group.
    response = await _create_exam(
        client, setup["tokens"], org.id, group_id=str(uuid.uuid4())
    )
    assert response.status_code == 404, response.text


# --- list / get ------------------------------------------------------------

async def test_list_exams_scoping_and_filters(client, session):
    ctx = await _setup(client, session)
    setup = ctx["setup"]
    org = ctx["org"]
    tokens = setup["tokens"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    # Owner sees both exams.
    response = await client.get(_url(org.id), headers=owner_h)
    assert response.json()["total"] == 2
    # Filter by group.
    response = await client.get(
        _url(org.id) + f"&group_id={ctx['group']['id']}", headers=owner_h
    )
    assert response.json()["total"] == 1
    # Own teacher sees the group exam + the org-wide exam.
    response = await client.get(
        _url(org.id), headers=auth_headers(tokens["TEACHER"])
    )
    assert response.json()["total"] == 2
    # Assistant reads org-wide.
    response = await client.get(
        _url(org.id), headers=auth_headers(tokens["ASSISTANT"])
    )
    assert response.json()["total"] == 2
    # Parent with no linked child sees only the org-wide exam.
    response = await client.get(
        _url(org.id), headers=auth_headers(tokens["PARENT"])
    )
    assert response.json()["total"] == 1
    assert response.json()["items"][0]["group_id"] is None
    # Link the parent to s1: now the parent sees both exams.
    await _link_parent(
        client, tokens, org.id, ctx["s1"]["id"], setup["users"]["PARENT"].id
    )
    response = await client.get(
        _url(org.id), headers=auth_headers(tokens["PARENT"])
    )
    assert response.json()["total"] == 2
    # Phase 12: an unlinked STUDENT gets an empty list (200, total 0),
    # not a 403 — the empty-state contract the student home depends on.
    response = await client.get(
        _url(org.id), headers=auth_headers(tokens["STUDENT"])
    )
    assert response.status_code == 200, response.text
    assert response.json()["total"] == 0
    # Pagination.
    response = await client.get(
        _url(org.id) + "&page=1&per_page=1", headers=owner_h
    )
    body = response.json()
    assert body["total"] == 2 and len(body["items"]) == 1
    response = await client.get(
        _url(org.id) + "&page=2&per_page=1", headers=owner_h
    )
    assert len(response.json()["items"]) == 1


async def test_get_exam_scoping(client, session):
    ctx = await _setup(client, session)
    setup = ctx["setup"]
    org = ctx["org"]
    tokens = setup["tokens"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    exam_id = ctx["exam"]["id"]
    wide_id = ctx["exam_wide"]["id"]
    # Owner, own teacher, assistant read the group exam.
    for role in ["ORGANIZATION_OWNER", "TEACHER", "ASSISTANT"]:
        response = await client.get(
            _item_url(org.id, exam_id), headers=auth_headers(tokens[role])
        )
        assert response.status_code == 200, (role, response.text)
    # Parent without a link cannot read the group exam, but can read
    # the org-wide exam.
    response = await client.get(
        _item_url(org.id, exam_id), headers=auth_headers(tokens["PARENT"])
    )
    assert response.status_code == 403, response.text
    response = await client.get(
        _item_url(org.id, wide_id), headers=auth_headers(tokens["PARENT"])
    )
    assert response.status_code == 200, response.text
    # Link the parent to s1 and the group exam reads.
    await _link_parent(
        client, tokens, org.id, ctx["s1"]["id"], setup["users"]["PARENT"].id
    )
    response = await client.get(
        _item_url(org.id, exam_id), headers=auth_headers(tokens["PARENT"])
    )
    assert response.status_code == 200, response.text
    # STUDENT role has no scope.
    response = await client.get(
        _item_url(org.id, exam_id), headers=auth_headers(tokens["STUDENT"])
    )
    assert response.status_code == 403, response.text
    # Missing exam.
    response = await client.get(_item_url(org.id, uuid.uuid4()), headers=owner_h)
    assert response.status_code == 404, response.text


# --- bulk results ----------------------------------------------------------

async def test_record_results_roles(client, session):
    ctx = await _setup(client, session)
    setup = ctx["setup"]
    org = ctx["org"]
    exam_id = ctx["exam"]["id"]
    # Owner, admin, own teacher succeed.
    for role in ["ORGANIZATION_OWNER", "ADMIN", "TEACHER"]:
        response = await _record(
            client, setup["tokens"], org.id, exam_id,
            [(ctx["s1"]["id"], 8), (ctx["s2"]["id"], 6)], role=role,
        )
        assert response.status_code == 201, (role, response.text)
        rows = response.json()
        assert len(rows) == 2
        assert {r["marks"] for r in rows} == {8, 6}
        assert rows[0]["percentage"] in (80.0, 60.0)
        assert rows[0]["student_name"] in ("Ahmed Ali", "Sara Mohamed")
    # Assistant may NOT enter grades (RBAC matrix); parent/student
    # may not either.
    for role in ["ASSISTANT", "PARENT", "STUDENT"]:
        response = await _record(
            client, setup["tokens"], org.id, exam_id,
            [(ctx["s1"]["id"], 8)], role=role,
        )
        assert response.status_code == 403, (role, response.text)
    # Teacher of another group is refused.
    response = await _create_exam(
        client, setup["tokens"], org.id,
        group_id=str(ctx["group_other"]["id"]), title="Other exam",
    )
    other_exam = response.json()
    response = await _record(
        client, setup["tokens"], org.id, other_exam["id"],
        [(ctx["s1"]["id"], 8)], role="TEACHER",
    )
    assert response.status_code == 403, response.text
    # Anonymous.
    response = await client.post(
        _results_url(org.id, exam_id),
        json={"results": [{"student_id": str(ctx["s1"]["id"]), "marks": 8}]},
    )
    assert response.status_code == 401, response.text


async def test_record_results_validation(client, session):
    ctx = await _setup(client, session)
    setup = ctx["setup"]
    org = ctx["org"]
    exam_id = ctx["exam"]["id"]
    # Marks above the total.
    response = await _record(
        client, setup["tokens"], org.id, exam_id, [(ctx["s1"]["id"], 11)]
    )
    assert response.status_code == 422, response.text
    # Negative marks.
    response = await _record(
        client, setup["tokens"], org.id, exam_id, [(ctx["s1"]["id"], -1)]
    )
    assert response.status_code == 422, response.text
    # More than 2 decimal places.
    response = await _record(
        client, setup["tokens"], org.id, exam_id, [(ctx["s1"]["id"], 8.555)]
    )
    assert response.status_code == 422, response.text
    # Student not enrolled in the exam's group.
    outsider = await make_student_via_api(
        client, setup["tokens"], org.id, full_name="Outsider"
    )
    response = await _record(
        client, setup["tokens"], org.id, exam_id, [(outsider["id"], 8)]
    )
    assert response.status_code == 422, response.text
    # Duplicate student in one payload.
    response = await _record(
        client, setup["tokens"], org.id, exam_id,
        [(ctx["s1"]["id"], 8), (ctx["s1"]["id"], 9)],
    )
    assert response.status_code == 422, response.text
    # Empty results.
    response = await _record(
        client, setup["tokens"], org.id, exam_id, []
    )
    assert response.status_code == 422, response.text
    # Missing exam.
    response = await _record(
        client, setup["tokens"], org.id, uuid.uuid4(),
        [(ctx["s1"]["id"], 8)],
    )
    assert response.status_code == 404, response.text
    # A rejected submission writes nothing: the results list is empty.
    response = await client.get(
        _results_url(org.id, exam_id),
        headers=auth_headers(setup["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 200, response.text
    assert response.json()["total"] == 0


async def test_record_results_reentry_updates_instead_of_duplicating(client, session):
    ctx = await _setup(client, session)
    setup = ctx["setup"]
    org = ctx["org"]
    first = await _record_two(
        client, setup["tokens"], org.id, ctx["exam"]["id"], ctx["s1"], ctx["s2"]
    )
    first_ids = {row["id"] for row in first}
    # Re-enter the same exam with different marks.
    response = await _record(
        client, setup["tokens"], org.id, ctx["exam"]["id"],
        [(ctx["s1"]["id"], 9.5), (ctx["s2"]["id"], 10)],
    )
    assert response.status_code == 201, response.text
    rows = response.json()
    assert {row["id"] for row in rows} == first_ids
    assert {row["marks"] for row in rows} == {9.5, 10}
    # Still exactly two results.
    response = await client.get(
        _results_url(org.id, ctx["exam"]["id"]),
        headers=auth_headers(setup["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert response.json()["total"] == 2


# --- list / get results ----------------------------------------------------

async def test_list_results_scoping(client, session):
    ctx = await _setup(client, session)
    setup = ctx["setup"]
    org = ctx["org"]
    tokens = setup["tokens"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    # s3 is a student of the org, enrolled in no group.
    s3 = await make_student_via_api(
        client, setup["tokens"], org.id, full_name="No Group"
    )
    await _record_two(
        client, tokens, org.id, ctx["exam"]["id"], ctx["s1"], ctx["s2"]
    )
    await _record(
        client, tokens, org.id, ctx["exam_wide"]["id"],
        [(ctx["s1"]["id"], 18), (ctx["s2"]["id"], 12), (s3["id"], 20)],
    )
    # Owner sees all three wide-exam results.
    response = await client.get(
        _results_url(org.id, ctx["exam_wide"]["id"]), headers=owner_h
    )
    assert response.json()["total"] == 3
    # Own teacher sees all group-exam results, but for the org-wide
    # exam only the students enrolled in their groups (not s3).
    response = await client.get(
        _results_url(org.id, ctx["exam"]["id"]),
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert response.json()["total"] == 2
    response = await client.get(
        _results_url(org.id, ctx["exam_wide"]["id"]),
        headers=auth_headers(tokens["TEACHER"]),
    )
    body = response.json()
    assert body["total"] == 2
    assert all(r["student_id"] != s3["id"] for r in body["items"])
    # Assistant reads org-wide.
    response = await client.get(
        _results_url(org.id, ctx["exam_wide"]["id"]),
        headers=auth_headers(tokens["ASSISTANT"]),
    )
    assert response.json()["total"] == 3
    # Parent with no linked child sees none.
    response = await client.get(
        _results_url(org.id, ctx["exam"]["id"]),
        headers=auth_headers(tokens["PARENT"]),
    )
    assert response.json()["total"] == 0
    # Link the parent to s1: now only s1's result.
    await _link_parent(
        client, tokens, org.id, ctx["s1"]["id"], setup["users"]["PARENT"].id
    )
    response = await client.get(
        _results_url(org.id, ctx["exam"]["id"]),
        headers=auth_headers(tokens["PARENT"]),
    )
    body = response.json()
    assert body["total"] == 1
    assert body["items"][0]["student_id"] == ctx["s1"]["id"]
    # Phase 12: an unlinked STUDENT gets an empty list (200, total 0).
    response = await client.get(
        _results_url(org.id, ctx["exam"]["id"]),
        headers=auth_headers(tokens["STUDENT"]),
    )
    assert response.status_code == 200, response.text
    assert response.json()["total"] == 0
    # Pagination.
    response = await client.get(
        _results_url(org.id, ctx["exam_wide"]["id"]) + "&page=1&per_page=2",
        headers=owner_h,
    )
    body = response.json()
    assert body["total"] == 3 and len(body["items"]) == 2


async def test_list_student_results(client, session):
    ctx = await _setup(client, session)
    setup = ctx["setup"]
    org = ctx["org"]
    tokens = setup["tokens"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    await _record_two(
        client, tokens, org.id, ctx["exam"]["id"], ctx["s1"], ctx["s2"]
    )
    await _record(
        client, tokens, org.id, ctx["exam_wide"]["id"],
        [(ctx["s1"]["id"], 15), (ctx["s2"]["id"], 10)],
    )
    # Owner sees both of s1's results, with titles and percentages.
    response = await client.get(
        _student_results_url(org.id, ctx["s1"]["id"]), headers=owner_h
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total"] == 2
    by_title = {row["exam_title"]: row for row in body["items"]}
    assert by_title["Midterm — Unit 1"]["marks"] == 8
    assert by_title["Midterm — Unit 1"]["percentage"] == 80.0
    assert by_title["Org-wide Final"]["marks"] == 15
    assert by_title["Org-wide Final"]["percentage"] == 75.0
    # Own teacher reads s1 (in their group).
    response = await client.get(
        _student_results_url(org.id, ctx["s1"]["id"]),
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert response.status_code == 200, response.text
    # Teacher cannot read a student who is in no group of theirs.
    s3 = await make_student_via_api(
        client, setup["tokens"], org.id, full_name="No Group"
    )
    response = await client.get(
        _student_results_url(org.id, s3["id"]),
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert response.status_code == 403, response.text
    # Parent without a link cannot read; with a link can.
    response = await client.get(
        _student_results_url(org.id, ctx["s1"]["id"]),
        headers=auth_headers(tokens["PARENT"]),
    )
    assert response.status_code == 403, response.text
    await _link_parent(
        client, tokens, org.id, ctx["s1"]["id"], setup["users"]["PARENT"].id
    )
    response = await client.get(
        _student_results_url(org.id, ctx["s1"]["id"]),
        headers=auth_headers(tokens["PARENT"]),
    )
    assert response.status_code == 200, response.text
    # STUDENT role has no scope.
    response = await client.get(
        _student_results_url(org.id, ctx["s1"]["id"]),
        headers=auth_headers(tokens["STUDENT"]),
    )
    assert response.status_code == 403, response.text
    # Missing student.
    response = await client.get(
        _student_results_url(org.id, uuid.uuid4()), headers=owner_h
    )
    assert response.status_code == 404, response.text


# --- patch one result ------------------------------------------------------

async def test_update_result(client, session):
    ctx = await _setup(client, session)
    setup = ctx["setup"]
    org = ctx["org"]
    tokens = setup["tokens"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    await _record_two(
        client, tokens, org.id, ctx["exam"]["id"], ctx["s1"], ctx["s2"]
    )
    url = _result_item_url(org.id, ctx["exam"]["id"], ctx["s1"]["id"])
    # Owner corrects 8 -> 9.
    response = await client.patch(url, json={"marks": 9}, headers=owner_h)
    assert response.status_code == 200, response.text
    assert response.json()["marks"] == 9
    assert response.json()["percentage"] == 90.0
    # Own teacher may correct.
    response = await client.patch(
        url, json={"marks": 7.5}, headers=auth_headers(tokens["TEACHER"])
    )
    assert response.status_code == 200, response.text
    assert response.json()["percentage"] == 75.0
    # Assistant may NOT correct grades (spec).
    response = await client.patch(
        url, json={"marks": 10}, headers=auth_headers(tokens["ASSISTANT"])
    )
    assert response.status_code == 403, response.text
    # Parent may not correct.
    response = await client.patch(
        url, json={"marks": 10}, headers=auth_headers(tokens["PARENT"])
    )
    assert response.status_code == 403, response.text
    # Marks above the total.
    response = await client.patch(url, json={"marks": 11}, headers=owner_h)
    assert response.status_code == 422, response.text
    # More than 2 decimals.
    response = await client.patch(url, json={"marks": 8.555}, headers=owner_h)
    assert response.status_code == 422, response.text
    # Missing result (student with no result for this exam).
    s3 = await make_student_via_api(
        client, setup["tokens"], org.id, full_name="No Result"
    )
    response = await client.patch(
        _result_item_url(org.id, ctx["exam"]["id"], s3["id"]),
        json={"marks": 5},
        headers=owner_h,
    )
    assert response.status_code == 404, response.text
    # Missing exam.
    response = await client.patch(
        _result_item_url(org.id, uuid.uuid4(), ctx["s1"]["id"]),
        json={"marks": 5},
        headers=owner_h,
    )
    assert response.status_code == 404, response.text


# --- summary ---------------------------------------------------------------

async def test_grades_summary(client, session):
    ctx = await _setup(client, session)
    setup = ctx["setup"]
    org = ctx["org"]
    tokens = setup["tokens"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    # s3 enrolled in the group but with no results: exams_taken 0.
    s3 = await make_student_via_api(
        client, setup["tokens"], org.id, full_name="No Show"
    )
    await _enroll(client, setup["tokens"], org.id, ctx["group"]["id"], s3["id"])
    # s1: 8/10 + 15/20 = 23/30 = 76.67%. s2: 6/10 + 10/20 = 16/30.
    await _record_two(
        client, tokens, org.id, ctx["exam"]["id"], ctx["s1"], ctx["s2"]
    )
    await _record(
        client, tokens, org.id, ctx["exam_wide"]["id"],
        [(ctx["s1"]["id"], 15), (ctx["s2"]["id"], 10)],
    )
    # Group summary.
    response = await client.get(
        _summary_url(org.id, f"&group_id={ctx['group']['id']}"),
        headers=owner_h,
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total"] == 3
    by_id = {row["student_id"]: row for row in body["items"]}
    s1_row = by_id[ctx["s1"]["id"]]
    assert s1_row["exams_taken"] == 2
    assert s1_row["total_marks"] == 30
    assert s1_row["total_obtained"] == 23
    assert s1_row["average_percentage"] == 76.67
    assert {e["percentage"] for e in s1_row["exams"]} == {80.0, 75.0}
    assert by_id[ctx["s2"]["id"]]["average_percentage"] == 53.33
    assert by_id[s3["id"]]["exams_taken"] == 0
    assert by_id[s3["id"]]["average_percentage"] is None
    assert by_id[s3["id"]]["exams"] == []
    # Single-student summary.
    response = await client.get(
        _summary_url(org.id, f"&student_id={ctx['s2']['id']}"),
        headers=owner_h,
    )
    assert response.json()["total"] == 1
    # A result in another group's exam must NOT leak into this group's
    # summary: record s1 in group_other's exam, then re-check.
    response = await _create_exam(
        client, setup["tokens"], org.id,
        group_id=str(ctx["group_other"]["id"]), title="Other exam",
        total_marks=10,
    )
    other_exam = response.json()
    await _enroll(
        client, setup["tokens"], org.id, ctx["group_other"]["id"],
        ctx["s1"]["id"],
    )
    await _record(
        client, setup["tokens"], org.id, other_exam["id"],
        [(ctx["s1"]["id"], 10)],
    )
    response = await client.get(
        _summary_url(org.id, f"&group_id={ctx['group']['id']}"),
        headers=owner_h,
    )
    by_id = {row["student_id"]: row for row in response.json()["items"]}
    assert by_id[ctx["s1"]["id"]]["exams_taken"] == 2
    # Teacher sees their own group's summary; parent sees only children.
    response = await client.get(
        _summary_url(org.id, f"&group_id={ctx['group']['id']}"),
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert response.status_code == 200, response.text
    assert response.json()["total"] == 3
    await _link_parent(
        client, tokens, org.id, ctx["s2"]["id"], setup["users"]["PARENT"].id
    )
    response = await client.get(
        _summary_url(org.id), headers=auth_headers(tokens["PARENT"])
    )
    body = response.json()
    assert body["total"] == 1
    assert body["items"][0]["student_id"] == ctx["s2"]["id"]
    # Phase 12: an unlinked STUDENT gets an empty summary (200, total 0).
    response = await client.get(
        _summary_url(org.id), headers=auth_headers(tokens["STUDENT"])
    )
    assert response.status_code == 200, response.text
    assert response.json()["total"] == 0


# --- isolation -------------------------------------------------------------

async def test_cross_org_exams_attempts_leave_org_b_unchanged(client, session):
    ctx = await _setup(client, session)
    setup = ctx["setup"]
    org = ctx["org"]
    tokens = setup["tokens"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    # Org A data: one group exam with two results.
    rows = await _record_two(
        client, tokens, org.id, ctx["exam"]["id"], ctx["s1"], ctx["s2"]
    )
    before_exams = await client.get(_url(org.id), headers=owner_h)
    assert before_exams.status_code == 200
    before_exams_body = before_exams.json()
    before_results = await client.get(
        _results_url(org.id, ctx["exam"]["id"]), headers=owner_h
    )
    before_results_body = before_results.json()
    # Org B owner tries to read, list, patch, record, and summarize.
    owner_b_h = auth_headers(setup["tokens_b"])
    response = await client.get(
        _item_url(org.id, ctx["exam"]["id"]), headers=owner_b_h
    )
    assert response.status_code == 403, response.text
    response = await client.get(_url(org.id), headers=owner_b_h)
    assert response.status_code == 403, response.text
    response = await client.get(
        _results_url(org.id, ctx["exam"]["id"]), headers=owner_b_h
    )
    assert response.status_code == 403, response.text
    response = await client.patch(
        _result_item_url(org.id, ctx["exam"]["id"], ctx["s1"]["id"]),
        json={"marks": 1},
        headers=owner_b_h,
    )
    assert response.status_code == 403, response.text
    response = await client.get(_summary_url(org.id), headers=owner_b_h)
    assert response.status_code == 403, response.text
    response = await client.get(
        _student_results_url(org.id, ctx["s1"]["id"]), headers=owner_b_h
    )
    assert response.status_code == 403, response.text
    response = await _record(
        client,
        {"ORGANIZATION_OWNER": setup["tokens_b"]},
        org.id,
        ctx["exam"]["id"],
        [(ctx["s1"]["id"], 1)],
    )
    assert response.status_code == 403, response.text
    response = await _create_exam(
        client,
        {"ORGANIZATION_OWNER": setup["tokens_b"]},
        org.id,
        group_id=str(ctx["group"]["id"]),
        title="Intruder",
    )
    assert response.status_code == 403, response.text
    # Org A's data is byte-for-byte unchanged.
    after_exams = await client.get(_url(org.id), headers=owner_h)
    assert after_exams.json() == before_exams_body
    after_results = await client.get(
        _results_url(org.id, ctx["exam"]["id"]), headers=owner_h
    )
    assert after_results.json() == before_results_body
