"""Homework endpoints (Phase 17 Step 7, D-06) — API_SPECIFICATION.md
§2 (Homework).

- Create: OWNER/ADMIN/TEACHER (own group)/ASSISTANT; PARENT/STUDENT
  403; anonymous 401; teacher of another group 403 (branch scoping
  via the group: the other group sits in a different branch);
  validation: empty title / total_marks <= 0 / more than 2 decimals /
  past due_date all 422; missing group 404.
- List/get: owner all; teacher own groups only; assistant org-wide;
  parent only groups with a linked child; STUDENT only own groups;
  unlinked student gets an empty list.
- Update/delete: OWNER/ADMIN or the group's own teacher; assistant
  403; delete removes the homework and its submissions.
- Submit: STUDENT only, own linked record, enrolled in the group;
  re-submit replaces the answer while ungraded; a graded submission
  cannot be resubmitted (422).
- Grade: OWNER/ADMIN/TEACHER (own group); assistant/student 403;
  grade > total_marks / negative 422; missing submission 404.
- List submissions: teacher all; parent only linked children;
  student only their own row.
- Isolation proofs: org B attempts against org A homework all 403
  and org A's data is unchanged.
- Audit: create/grade/delete write audit rows.
"""

import uuid
from datetime import date, timedelta

import pytest
from sqlalchemy import select

from app.models import AuditLog
from tests.helpers import (
    _reset_rate_limiter,  # noqa: F401
    auth_headers,
    client,  # noqa: F401
    login,  # noqa: F401
    make_branch,
    make_group_via_api,
    make_member,
    make_student_via_api,
    make_user,
    org_with_roles,
    unique_email,
)


def _url(org_id: uuid.UUID) -> str:
    return f"/api/v1/homework?organization_id={org_id}"


def _item_url(org_id: uuid.UUID, homework_id) -> str:
    return f"/api/v1/homework/{homework_id}?organization_id={org_id}"


def _subs_url(org_id: uuid.UUID, homework_id) -> str:
    return f"/api/v1/homework/{homework_id}/submissions?organization_id={org_id}"


def _grade_url(org_id: uuid.UUID, homework_id, student_id) -> str:
    return (
        f"/api/v1/homework/{homework_id}/submissions/{student_id}"
        f"?organization_id={org_id}"
    )


def _future(days: int = 7) -> str:
    return (date.today() + timedelta(days=days)).isoformat()


def _past(days: int = 1) -> str:
    return (date.today() - timedelta(days=days)).isoformat()


async def _enroll(client, tokens, org_id, group_id, student_id):
    response = await client.post(
        f"/api/v1/groups/{group_id}/enrollments?organization_id={org_id}",
        json={"student_id": str(student_id)},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 201, response.text


async def _link_guardian(client, tokens, org_id, student_id, parent_id):
    response = await client.post(
        f"/api/v1/students/{student_id}/guardians?organization_id={org_id}",
        json={"parent_user_id": str(parent_id)},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 201, response.text


async def _link_student(client, tokens, org_id, student_id, student_user_id):
    response = await client.post(
        f"/api/v1/students/{student_id}/student-link?organization_id={org_id}",
        json={"user_id": str(student_user_id)},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 201, response.text


async def _create_homework(
    client, tokens, org_id, role="ORGANIZATION_OWNER", **overrides
):
    payload = {
        "group_id": None,
        "title": "Write 10 sentences",
        "description": "Use the present simple.",
        "due_date": _future(),
        "total_marks": 10,
    }
    payload.update(overrides)
    return await client.post(
        _url(org_id),
        json=payload,
        headers=auth_headers(tokens[role]),
    )


async def _setup(client, session):
    """Org with all roles; two branches; group A (teacher 1, branch
    A) with two enrolled students; group B (teacher 2, branch B) with
    one enrolled student; parent linked to student 1; student user
    linked to student 1."""
    setup = await org_with_roles(session, client)
    org = setup["org"]
    branch_a = await make_branch(session, org=org, name="Manty")
    branch_b = await make_branch(
        session, org=org, name="Shubra", is_default=False
    )
    teacher2 = await make_user(session, email=unique_email("teacher2"))
    await make_member(session, org=org, user=teacher2, role="TEACHER")
    tokens2 = await login(client, teacher2.email)
    group_a = await make_group_via_api(
        client,
        setup["tokens"],
        org.id,
        teacher_user_id=str(setup["users"]["TEACHER"].id),
        branch_id=str(branch_a.id),
    )
    group_b = await make_group_via_api(
        client,
        setup["tokens"],
        org.id,
        name="Prep 2 — Shubra",
        grade_level="prep2",
        teacher_user_id=str(teacher2.id),
        branch_id=str(branch_b.id),
    )
    s1 = await make_student_via_api(client, setup["tokens"], org.id)
    s2 = await make_student_via_api(
        client, setup["tokens"], org.id, full_name="Sara Mohamed"
    )
    s3 = await make_student_via_api(
        client,
        setup["tokens"],
        org.id,
        full_name="Omar Khaled",
        grade_level="prep2",
    )
    await _enroll(client, setup["tokens"], org.id, group_a["id"], s1["id"])
    await _enroll(client, setup["tokens"], org.id, group_a["id"], s2["id"])
    await _enroll(client, setup["tokens"], org.id, group_b["id"], s3["id"])
    await _link_guardian(
        client,
        setup["tokens"],
        org.id,
        s1["id"],
        setup["users"]["PARENT"].id,
    )
    await _link_student(
        client,
        setup["tokens"],
        org.id,
        s1["id"],
        setup["users"]["STUDENT"].id,
    )
    setup.update(
        {
            "branch_a": branch_a,
            "branch_b": branch_b,
            "teacher2": teacher2,
            "tokens2": tokens2,
            "group_a": group_a,
            "group_b": group_b,
            "s1": s1,
            "s2": s2,
            "s3": s3,
        }
    )
    return setup


@pytest.mark.asyncio
async def test_create_homework_roles_and_validation(session, client):
    setup = await _setup(client, session)
    org = setup["org"]
    tokens = setup["tokens"]

    # Owner creates (201, fields echo back, group name resolved).
    r = await _create_homework(
        client, tokens, org.id, group_id=setup["group_a"]["id"]
    )
    assert r.status_code == 201, r.text
    hw = r.json()
    assert hw["title"] == "Write 10 sentences"
    assert hw["group_name"] == setup["group_a"]["name"]
    assert hw["total_marks"] == 10
    assert hw["due_date"] == _future()

    # The group's own teacher and an assistant may create too.
    r = await _create_homework(
        client,
        tokens,
        org.id,
        role="TEACHER",
        group_id=setup["group_a"]["id"],
        title="Teacher homework",
    )
    assert r.status_code == 201, r.text
    r = await _create_homework(
        client,
        tokens,
        org.id,
        role="ASSISTANT",
        group_id=setup["group_a"]["id"],
        title="Assistant homework",
    )
    assert r.status_code == 201, r.text

    # Parent / student may not create.
    for role in ("PARENT", "STUDENT"):
        r = await _create_homework(
            client, tokens, org.id, role=role,
            group_id=setup["group_a"]["id"],
        )
        assert r.status_code == 403, (role, r.text)

    # Anonymous is 401.
    r = await client.post(
        _url(org.id),
        json={"group_id": setup["group_a"]["id"], "title": "x",
              "total_marks": 10},
    )
    assert r.status_code == 401

    # Validation: empty title / bad total_marks / past due date.
    for bad in (
        {"title": "   "},
        {"total_marks": 0},
        {"total_marks": -5},
        {"total_marks": 10.555},
        {"due_date": _past()},
    ):
        r = await _create_homework(
            client, tokens, org.id,
            group_id=setup["group_a"]["id"], **bad,
        )
        assert r.status_code == 422, (bad, r.text)

    # Missing group is 404.
    r = await _create_homework(
        client, tokens, org.id, group_id=str(uuid.uuid4())
    )
    assert r.status_code == 404, r.text


@pytest.mark.asyncio
async def test_create_homework_wrong_teacher_branch_403(session, client):
    """Branch scoping via the group: teacher 1 (branch A) cannot
    create homework for group B (branch B, teacher 2's group)."""
    setup = await _setup(client, session)
    org = setup["org"]
    assert setup["group_a"]["branch_id"] != setup["group_b"]["branch_id"]
    r = await _create_homework(
        client,
        setup["tokens"],
        org.id,
        role="TEACHER",
        group_id=setup["group_b"]["id"],
    )
    assert r.status_code == 403, r.text
    # Teacher 2 CAN create for their own (branch B) group.
    r = await client.post(
        _url(org.id),
        json={
            "group_id": setup["group_b"]["id"],
            "title": "Branch B homework",
            "total_marks": 10,
        },
        headers=auth_headers(setup["tokens2"]),
    )
    assert r.status_code == 201, r.text


@pytest.mark.asyncio
async def test_list_and_get_scoping(session, client):
    setup = await _setup(client, session)
    org = setup["org"]
    tokens = setup["tokens"]
    hw_a = (
        await _create_homework(
            client, tokens, org.id, group_id=setup["group_a"]["id"]
        )
    ).json()
    hw_b = (
        await _create_homework(
            client, tokens, org.id, group_id=setup["group_b"]["id"],
            title="Shubra homework",
        )
    ).json()

    # Owner sees both; teacher 1 sees only group A's; teacher 2 only B's.
    r = await client.get(_url(org.id), headers=auth_headers(tokens["ORGANIZATION_OWNER"]))
    assert r.status_code == 200
    assert {h["id"] for h in r.json()["items"]} == {hw_a["id"], hw_b["id"]}
    r = await client.get(_url(org.id), headers=auth_headers(tokens["TEACHER"]))
    assert {h["id"] for h in r.json()["items"]} == {hw_a["id"]}
    r = await client.get(_url(org.id), headers=auth_headers(setup["tokens2"]))
    assert {h["id"] for h in r.json()["items"]} == {hw_b["id"]}
    # Assistant reads org-wide.
    r = await client.get(_url(org.id), headers=auth_headers(tokens["ASSISTANT"]))
    assert r.json()["total"] == 2
    # Parent sees only groups with a linked child (group A).
    r = await client.get(_url(org.id), headers=auth_headers(tokens["PARENT"]))
    assert {h["id"] for h in r.json()["items"]} == {hw_a["id"]}
    # Student sees only their own groups (group A).
    r = await client.get(_url(org.id), headers=auth_headers(tokens["STUDENT"]))
    assert {h["id"] for h in r.json()["items"]} == {hw_a["id"]}

    # Get one: teacher 1 may not open group B's homework; the
    # enrolled student may open group A's but not group B's.
    r = await client.get(
        _item_url(org.id, hw_b["id"]), headers=auth_headers(tokens["TEACHER"])
    )
    assert r.status_code == 403, r.text
    r = await client.get(
        _item_url(org.id, hw_a["id"]), headers=auth_headers(tokens["STUDENT"])
    )
    assert r.status_code == 200, r.text
    r = await client.get(
        _item_url(org.id, hw_b["id"]), headers=auth_headers(tokens["STUDENT"])
    )
    assert r.status_code == 403, r.text
    # Pinned group filter outside the caller's scope: teacher 1
    # asking for group B's list is a 403, not an empty list.
    r = await client.get(
        _url(org.id) + f"&group_id={setup['group_b']['id']}",
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 403, r.text
    # Missing homework is 404 (after the scope check passes).
    r = await client.get(
        _item_url(org.id, uuid.uuid4()),
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 404, r.text


@pytest.mark.asyncio
async def test_update_and_delete(session, client):
    setup = await _setup(client, session)
    org = setup["org"]
    tokens = setup["tokens"]
    hw = (
        await _create_homework(
            client, tokens, org.id, group_id=setup["group_a"]["id"]
        )
    ).json()

    # Own teacher updates the title; explicit null clears description.
    r = await client.patch(
        _item_url(org.id, hw["id"]),
        json={"title": "Updated title", "description": None},
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 200, r.text
    assert r.json()["title"] == "Updated title"
    assert r.json()["description"] is None
    # Past due date is rejected on update too.
    r = await client.patch(
        _item_url(org.id, hw["id"]),
        json={"due_date": _past()},
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 422, r.text
    # Wrong teacher and assistant may not update.
    for headers in (
        auth_headers(setup["tokens2"]),
        auth_headers(tokens["ASSISTANT"]),
    ):
        r = await client.patch(
            _item_url(org.id, hw["id"]),
            json={"title": "Nope"},
            headers=headers,
        )
        assert r.status_code == 403, r.text

    # Delete removes the homework (and, with submissions, those too).
    r = await client.delete(
        _item_url(org.id, hw["id"]),
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 200, r.text
    r = await client.get(
        _item_url(org.id, hw["id"]),
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 404, r.text


@pytest.mark.asyncio
async def test_submit_grade_journey(session, client):
    setup = await _setup(client, session)
    org = setup["org"]
    tokens = setup["tokens"]
    hw = (
        await _create_homework(
            client, tokens, org.id, group_id=setup["group_a"]["id"]
        )
    ).json()
    st = auth_headers(tokens["STUDENT"])
    teacher = auth_headers(tokens["TEACHER"])

    # Student submits their answer.
    r = await client.post(
        _subs_url(org.id, hw["id"]),
        json={"content": "My ten sentences are here."},
        headers=st,
    )
    assert r.status_code == 201, r.text
    sub = r.json()
    assert sub["status"] == "submitted"
    assert sub["content"] == "My ten sentences are here."
    assert sub["grade"] is None
    assert sub["student_name"] == setup["s1"]["full_name"]

    # Re-submit while ungraded replaces the answer (same row).
    r = await client.post(
        _subs_url(org.id, hw["id"]),
        json={"content": "Corrected version."},
        headers=st,
    )
    assert r.status_code == 201, r.text
    assert r.json()["id"] == sub["id"]
    assert r.json()["content"] == "Corrected version."

    # Empty content is rejected.
    r = await client.post(
        _subs_url(org.id, hw["id"]),
        json={"content": "   "},
        headers=st,
    )
    assert r.status_code == 422, r.text

    # Teacher lists submissions: only student 1 submitted.
    r = await client.get(_subs_url(org.id, hw["id"]), headers=teacher)
    assert r.status_code == 200
    assert r.json()["total"] == 1
    # Parent sees only their child's row; student sees only their own.
    r = await client.get(
        _subs_url(org.id, hw["id"]), headers=auth_headers(tokens["PARENT"])
    )
    assert r.json()["total"] == 1
    r = await client.get(_subs_url(org.id, hw["id"]), headers=st)
    assert r.json()["total"] == 1
    # Teacher of the other group may not list these submissions.
    r = await client.get(
        _subs_url(org.id, hw["id"]), headers=auth_headers(setup["tokens2"])
    )
    assert r.status_code == 403, r.text

    # Grade: 8.5/10 with feedback.
    r = await client.patch(
        _grade_url(org.id, hw["id"], setup["s1"]["id"]),
        json={"grade": 8.5, "feedback": "Good work — watch the verb forms."},
        headers=teacher,
    )
    assert r.status_code == 200, r.text
    graded = r.json()
    assert graded["status"] == "graded"
    assert graded["grade"] == 8.5
    assert graded["feedback"].startswith("Good work")
    assert graded["graded_by"] == str(setup["users"]["TEACHER"].id)
    assert graded["graded_at"] is not None

    # A graded submission cannot be resubmitted.
    r = await client.post(
        _subs_url(org.id, hw["id"]),
        json={"content": "One more try."},
        headers=st,
    )
    assert r.status_code == 422, r.text

    # Grade bounds: above total / negative both 422.
    r = await client.patch(
        _grade_url(org.id, hw["id"], setup["s1"]["id"]),
        json={"grade": 11},
        headers=teacher,
    )
    assert r.status_code == 422, r.text
    r = await client.patch(
        _grade_url(org.id, hw["id"], setup["s1"]["id"]),
        json={"grade": -1},
        headers=teacher,
    )
    assert r.status_code == 422, r.text

    # Grading a student who never submitted is 404, not an upsert.
    r = await client.patch(
        _grade_url(org.id, hw["id"], setup["s2"]["id"]),
        json={"grade": 5},
        headers=teacher,
    )
    assert r.status_code == 404, r.text


@pytest.mark.asyncio
async def test_submit_and_grade_rbac(session, client):
    setup = await _setup(client, session)
    org = setup["org"]
    tokens = setup["tokens"]
    hw = (
        await _create_homework(
            client, tokens, org.id, group_id=setup["group_a"]["id"]
        )
    ).json()
    # Teacher / parent / assistant may not submit.
    for headers in (
        auth_headers(tokens["TEACHER"]),
        auth_headers(tokens["PARENT"]),
        auth_headers(tokens["ASSISTANT"]),
    ):
        r = await client.post(
            _subs_url(org.id, hw["id"]),
            json={"content": "not mine"},
            headers=headers,
        )
        assert r.status_code == 403, r.text
    # Student submits, then student / assistant / wrong teacher may
    # not grade; the owner may.
    r = await client.post(
        _subs_url(org.id, hw["id"]),
        json={"content": "answer"},
        headers=auth_headers(tokens["STUDENT"]),
    )
    assert r.status_code == 201, r.text
    for headers in (
        auth_headers(tokens["STUDENT"]),
        auth_headers(tokens["PARENT"]),
        auth_headers(tokens["ASSISTANT"]),
        auth_headers(setup["tokens2"]),
    ):
        r = await client.patch(
            _grade_url(org.id, hw["id"], setup["s1"]["id"]),
            json={"grade": 9},
            headers=headers,
        )
        assert r.status_code == 403, r.text
    r = await client.patch(
        _grade_url(org.id, hw["id"], setup["s1"]["id"]),
        json={"grade": 9},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 200, r.text


@pytest.mark.asyncio
async def test_cross_org_isolation(session, client):
    setup = await _setup(client, session)
    org = setup["org"]
    hw = (
        await _create_homework(
            client, setup["tokens"], org.id,
            group_id=setup["group_a"]["id"],
        )
    ).json()
    other = auth_headers(setup["tokens_b"])
    # Org B's owner gets 403 on every homework endpoint (never a
    # leak, never a 404 that reveals existence).
    r = await client.get(_item_url(org.id, hw["id"]), headers=other)
    assert r.status_code == 403, r.text
    r = await client.get(_url(org.id), headers=other)
    assert r.status_code == 403, r.text
    r = await client.post(
        _subs_url(org.id, hw["id"]),
        json={"content": "x"},
        headers=other,
    )
    assert r.status_code == 403, r.text
    r = await client.patch(
        _grade_url(org.id, hw["id"], setup["s1"]["id"]),
        json={"grade": 1},
        headers=other,
    )
    assert r.status_code == 403, r.text
    # Org A's data is unchanged.
    r = await client.get(
        _item_url(org.id, hw["id"]),
        headers=auth_headers(setup["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 200
    assert r.json()["title"] == "Write 10 sentences"


@pytest.mark.asyncio
async def test_homework_audit_events(session, client):
    setup = await _setup(client, session)
    org = setup["org"]
    tokens = setup["tokens"]
    hw = (
        await _create_homework(
            client, tokens, org.id, group_id=setup["group_a"]["id"]
        )
    ).json()
    await client.post(
        _subs_url(org.id, hw["id"]),
        json={"content": "answer"},
        headers=auth_headers(tokens["STUDENT"]),
    )
    r = await client.patch(
        _grade_url(org.id, hw["id"], setup["s1"]["id"]),
        json={"grade": 7},
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 200, r.text
    await client.delete(
        _item_url(org.id, hw["id"]),
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    actions = (
        await session.execute(
            select(AuditLog.action).where(
                AuditLog.organization_id == org.id,
                AuditLog.action.like("homework.%"),
            )
        )
    ).scalars().all()
    assert "homework.created" in actions
    assert "homework.submitted" in actions
    assert "homework.graded" in actions
    assert "homework.deleted" in actions
