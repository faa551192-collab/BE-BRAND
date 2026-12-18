"""Phase 12 — Student & Parent Experience (backend).

Pins the contract the student/parent UI relies on:
- A STUDENT-role user linked to a student record (student_links) can
  read ONLY their own record, groups, attendance, and grades — and
  nothing else (no fees, no export, no writes, no other students).
- A PARENT sees only their linked children (guardian_links) across
  students/groups/attendance/grades — and never fees.
- An unlinked student user gets empty lists (200, total 0) and a 404
  on /me/student — the empty-state contract the UI depends on.
- Link management is OWNER/ADMIN only; the linked user must be a
  STUDENT member of the org (422 otherwise); duplicate links 409.
- Cross-org isolation: a student in org A cannot read org B data.
"""

import uuid

import pytest

from tests.helpers import (
    _reset_rate_limiter,
    auth_headers,
    client,
    make_group_via_api,
    make_student_via_api,
    org_with_roles,
    unique_email,
)


async def _setup_org(session, client):
    """One org with a student, a group, an enrollment, a teacher, and
    a parent linked to the student. Returns the org_with_roles dict
    plus the student and group."""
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
    response = await client.post(
        f"/api/v1/groups/{group['id']}/enrollments?organization_id={org.id}",
        json={"student_id": student["id"]},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 201, response.text
    # Parent linked to the student.
    response = await client.post(
        f"/api/v1/students/{student['id']}/guardians?organization_id={org.id}",
        json={"parent_user_id": str(ctx["users"]["PARENT"].id)},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 201, response.text
    ctx["student"] = student
    ctx["group"] = group
    return ctx


async def _link_student(session, client, ctx):
    """Link the STUDENT-role user to the student record (OWNER)."""
    response = await client.post(
        f"/api/v1/students/{ctx['student']['id']}/student-link"
        f"?organization_id={ctx['org'].id}",
        json={"user_id": str(ctx["users"]["STUDENT"].id)},
        headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _seed_attendance_and_grades(session, client, ctx):
    """One attendance session (present) and one exam with an 8/10
    grade for the student, recorded by the group's teacher."""
    from datetime import date

    org = ctx["org"]
    tokens = ctx["tokens"]
    today = date.today().isoformat()
    response = await client.post(
        f"/api/v1/attendance?organization_id={org.id}",
        json={
            "group_id": ctx["group"]["id"],
            "session_date": today,
            "records": [
                {"student_id": ctx["student"]["id"], "status": "present"}
            ],
        },
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert response.status_code == 201, response.text
    response = await client.post(
        f"/api/v1/exams?organization_id={org.id}",
        json={
            "group_id": ctx["group"]["id"],
            "title": "Unit 1 Test",
            "total_marks": 10,
            "exam_date": today,
        },
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert response.status_code == 201, response.text
    exam = response.json()
    response = await client.post(
        f"/api/v1/exams/{exam['id']}/results?organization_id={org.id}",
        json={
            "results": [
                {"student_id": ctx["student"]["id"], "marks": 8}
            ]
        },
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert response.status_code == 201, response.text
    return exam


@pytest.mark.asyncio
async def test_student_self_service_journey(session, client):
    ctx = await _setup_org(session, client)
    await _link_student(session, client, ctx)
    await _seed_attendance_and_grades(session, client, ctx)
    org = ctx["org"]
    st = auth_headers(ctx["tokens"]["STUDENT"])

    # /me/student returns exactly their own record.
    r = await client.get(
        f"/api/v1/me/student?organization_id={org.id}", headers=st
    )
    assert r.status_code == 200, r.text
    assert r.json()["id"] == ctx["student"]["id"]
    assert r.json()["full_name"] == "Ahmed Ali"

    # /students list returns only themselves.
    r = await client.get(
        f"/api/v1/students?organization_id={org.id}", headers=st
    )
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 1
    assert r.json()["items"][0]["id"] == ctx["student"]["id"]

    # /groups returns only their enrolled group.
    r = await client.get(
        f"/api/v1/groups?organization_id={org.id}", headers=st
    )
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 1
    assert r.json()["items"][0]["id"] == ctx["group"]["id"]

    # Attendance list + summary show their own record only.
    r = await client.get(
        f"/api/v1/attendance?organization_id={org.id}", headers=st
    )
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 1
    assert r.json()["items"][0]["status"] == "present"
    r = await client.get(
        f"/api/v1/attendance/summary?organization_id={org.id}", headers=st
    )
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 1
    row = r.json()["items"][0]
    assert row["present"] == 1 and row["total"] == 1 and row["rate"] == 1.0

    # Exams list shows their group's exam; results show only their row.
    r = await client.get(
        f"/api/v1/exams?organization_id={org.id}", headers=st
    )
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 1
    exam_id = r.json()["items"][0]["id"]
    r = await client.get(
        f"/api/v1/exams/{exam_id}/results?organization_id={org.id}",
        headers=st,
    )
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 1
    assert r.json()["items"][0]["marks"] == 8
    assert r.json()["items"][0]["percentage"] == 80.0

    # Per-student results + grade summary for themselves.
    r = await client.get(
        f"/api/v1/students/{ctx['student']['id']}/results"
        f"?organization_id={org.id}",
        headers=st,
    )
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 1
    r = await client.get(
        f"/api/v1/exams/summary?organization_id={org.id}", headers=st
    )
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 1
    assert r.json()["items"][0]["average_percentage"] == 80.0

    # The roster of their group shows only themselves.
    r = await client.get(
        f"/api/v1/groups/{ctx['group']['id']}/enrollments"
        f"?organization_id={org.id}",
        headers=st,
    )
    assert r.status_code == 200, r.text
    assert len(r.json()) == 1
    assert r.json()[0]["student_id"] == ctx["student"]["id"]

    # A student may NOT read another student's record.
    other = await make_student_via_api(
        client, ctx["tokens"], org.id, full_name="Sara Omar"
    )
    r = await client.get(
        f"/api/v1/students/{other['id']}?organization_id={org.id}",
        headers=st,
    )
    assert r.status_code == 403, r.text
    r = await client.get(
        f"/api/v1/students/{other['id']}/results?organization_id={org.id}",
        headers=st,
    )
    assert r.status_code == 403, r.text

    # A student may NOT write or export — but (Phase 13 rule 4 change)
    # they CAN read their own finance: no fees exist for this student
    # yet, so the scoped lists come back empty (200 + total 0).
    r = await client.patch(
        f"/api/v1/students/{ctx['student']['id']}?organization_id={org.id}",
        json={"phone": "01099999999"},
        headers=st,
    )
    assert r.status_code == 403, r.text
    r = await client.get(
        f"/api/v1/students/export?organization_id={org.id}", headers=st
    )
    assert r.status_code == 403, r.text
    r = await client.get(
        f"/api/v1/fees?organization_id={org.id}", headers=st
    )
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 0, r.text
    r = await client.get(
        f"/api/v1/finance/arrears?organization_id={org.id}", headers=st
    )
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 0, r.text
    r = await client.get(
        f"/api/v1/learning-materials?organization_id={org.id}", headers=st
    )
    assert r.status_code == 200, r.text  # materials are readable


@pytest.mark.asyncio
async def test_parent_sees_only_linked_children(session, client):
    ctx = await _setup_org(session, client)
    await _seed_attendance_and_grades(session, client, ctx)
    org = ctx["org"]
    pt = auth_headers(ctx["tokens"]["PARENT"])

    # /me/children returns exactly the linked child.
    r = await client.get(
        f"/api/v1/me/children?organization_id={org.id}", headers=pt
    )
    assert r.status_code == 200, r.text
    assert len(r.json()) == 1
    assert r.json()[0]["id"] == ctx["student"]["id"]

    # Parent reads the child's attendance, grades, and groups.
    r = await client.get(
        f"/api/v1/attendance/summary?organization_id={org.id}", headers=pt
    )
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 1
    assert r.json()["items"][0]["rate"] == 1.0
    r = await client.get(
        f"/api/v1/exams/summary?organization_id={org.id}", headers=pt
    )
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 1
    assert r.json()["items"][0]["average_percentage"] == 80.0
    r = await client.get(
        f"/api/v1/groups?organization_id={org.id}", headers=pt
    )
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 1

    # The roster shows only their child.
    r = await client.get(
        f"/api/v1/groups/{ctx['group']['id']}/enrollments"
        f"?organization_id={org.id}",
        headers=pt,
    )
    assert r.status_code == 200, r.text
    assert len(r.json()) == 1

    # An unlinked child is invisible to the parent.
    other = await make_student_via_api(
        client, ctx["tokens"], org.id, full_name="Sara Omar"
    )
    r = await client.get(
        f"/api/v1/students/{other['id']}?organization_id={org.id}",
        headers=pt,
    )
    assert r.status_code == 403, r.text
    r = await client.get(
        f"/api/v1/students/{other['id']}/results?organization_id={org.id}",
        headers=pt,
    )
    assert r.status_code == 403, r.text

    # A parent CAN read their linked children's finance (Phase 13
    # rule 4 change) — no fees exist for the child yet, so the scoped
    # list comes back empty — but still cannot use /me/student.
    r = await client.get(
        f"/api/v1/fees?organization_id={org.id}", headers=pt
    )
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 0, r.text
    r = await client.get(
        f"/api/v1/me/student?organization_id={org.id}", headers=pt
    )
    assert r.status_code == 403, r.text


@pytest.mark.asyncio
async def test_unlinked_student_gets_empty_lists(session, client):
    """Empty-state contract: a student user with no link yet gets 200
    + total 0 everywhere (not 403), and /me/student is a 404."""
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    st = auth_headers(ctx["tokens"]["STUDENT"])

    r = await client.get(
        f"/api/v1/me/student?organization_id={org.id}", headers=st
    )
    assert r.status_code == 404, r.text
    for path in (
        "/students",
        "/groups",
        "/attendance",
        "/exams",
        "/learning-materials",
    ):
        r = await client.get(
            f"/api/v1{path}?organization_id={org.id}", headers=st
        )
        assert r.status_code == 200, f"{path}: {r.text}"
        assert r.json()["total"] == 0, f"{path}: {r.text}"
    r = await client.get(
        f"/api/v1/attendance/summary?organization_id={org.id}", headers=st
    )
    assert r.status_code == 200 and r.json()["total"] == 0, r.text
    r = await client.get(
        f"/api/v1/exams/summary?organization_id={org.id}", headers=st
    )
    assert r.status_code == 200 and r.json()["total"] == 0, r.text


@pytest.mark.asyncio
async def test_student_link_management_rules(session, client):
    ctx = await _setup_org(session, client)
    org = ctx["org"]
    tokens = ctx["tokens"]
    owner = auth_headers(tokens["ORGANIZATION_OWNER"])
    student = ctx["student"]

    # Only OWNER/ADMIN may manage links (a teacher gets 403).
    r = await client.post(
        f"/api/v1/students/{student['id']}/student-link"
        f"?organization_id={org.id}",
        json={"user_id": str(ctx["users"]["STUDENT"].id)},
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 403, r.text

    # The linked user must be a STUDENT member (a teacher user is 422).
    r = await client.post(
        f"/api/v1/students/{student['id']}/student-link"
        f"?organization_id={org.id}",
        json={"user_id": str(ctx["users"]["TEACHER"].id)},
        headers=owner,
    )
    assert r.status_code == 422, r.text

    # The linked user must be a member of the org (org B owner is 422).
    r = await client.post(
        f"/api/v1/students/{student['id']}/student-link"
        f"?organization_id={org.id}",
        json={"user_id": str(ctx["owner_b"].id)},
        headers=owner,
    )
    assert r.status_code == 422, r.text

    # A successful link, then a duplicate is 409.
    r = await client.post(
        f"/api/v1/students/{student['id']}/student-link"
        f"?organization_id={org.id}",
        json={"user_id": str(ctx["users"]["STUDENT"].id)},
        headers=owner,
    )
    assert r.status_code == 201, r.text
    r = await client.post(
        f"/api/v1/students/{student['id']}/student-link"
        f"?organization_id={org.id}",
        json={"user_id": str(ctx["users"]["STUDENT"].id)},
        headers=owner,
    )
    assert r.status_code == 409, r.text

    # GET shows the link; unlink removes it; GET is then 404.
    r = await client.get(
        f"/api/v1/students/{student['id']}/student-link"
        f"?organization_id={org.id}",
        headers=owner,
    )
    assert r.status_code == 200, r.text
    assert r.json()["user_id"] == str(ctx["users"]["STUDENT"].id)
    r = await client.delete(
        f"/api/v1/students/{student['id']}/student-link/"
        f"{ctx['users']['STUDENT'].id}?organization_id={org.id}",
        headers=owner,
    )
    assert r.status_code == 200, r.text
    r = await client.get(
        f"/api/v1/students/{student['id']}/student-link"
        f"?organization_id={org.id}",
        headers=owner,
    )
    assert r.status_code == 404, r.text


@pytest.mark.asyncio
async def test_cross_org_student_isolation(session, client):
    """A student in org A cannot read org B's student, and org B's
    data is unchanged by the attempt."""
    ctx = await _setup_org(session, client)
    await _link_student(session, client, ctx)
    org_b = ctx["org_b"]
    tokens_b = ctx["tokens_b"]
    student_b = await make_student_via_api(client, {"ORGANIZATION_OWNER": tokens_b}, org_b.id)
    snapshot = await client.get(
        f"/api/v1/students/{student_b['id']}?organization_id={org_b.id}",
        headers=auth_headers(tokens_b),
    )
    assert snapshot.status_code == 200, snapshot.text
    before = snapshot.json()

    st = auth_headers(ctx["tokens"]["STUDENT"])
    r = await client.get(
        f"/api/v1/students/{student_b['id']}?organization_id={org_b.id}",
        headers=st,
    )
    assert r.status_code == 403, r.text
    r = await client.get(
        f"/api/v1/me/student?organization_id={org_b.id}", headers=st
    )
    assert r.status_code == 403, r.text

    after = await client.get(
        f"/api/v1/students/{student_b['id']}?organization_id={org_b.id}",
        headers=auth_headers(tokens_b),
    )
    assert after.status_code == 200 and after.json() == before, after.text


@pytest.mark.asyncio
async def test_me_children_fee_status_own_child_only(session, client):
    """Wave 2b W2.7: /me/children carries fee_status + amounts for
    the caller's OWN linked child (partial after a part payment);
    an unlinked student's fees never appear."""
    ctx = await _setup_org(session, client)
    org = ctx["org"]
    owner = auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"])
    pt = auth_headers(ctx["tokens"]["PARENT"])

    # No fees yet: honest "none", zero amounts (not null/faked).
    r = await client.get(
        f"/api/v1/me/children?organization_id={org.id}", headers=pt
    )
    assert r.status_code == 200, r.text
    assert r.json()[0]["fee_status"] == "none"
    assert r.json()[0]["fee_remaining_piasters"] == 0

    # Fee 130 EGP, paid 50 -> partial, remaining 80 EGP in piasters.
    fee = await client.post(
        f"/api/v1/fees?organization_id={org.id}",
        json={"student_id": ctx["student"]["id"], "amount": 13000,
              "currency": None, "due_date": None, "description": None},
        headers=owner,
    )
    assert fee.status_code in (200, 201), fee.text
    pay = await client.post(
        f"/api/v1/fees/{fee.json()['id']}/payments?organization_id={org.id}",
        json={"amount": 5000, "method": "cash", "currency": None},
        headers=owner,
    )
    assert pay.status_code in (200, 201), pay.text

    # Another student's bigger fee must not leak into the parent view.
    other = await make_student_via_api(
        client, ctx["tokens"], org.id, full_name="Sara Omar"
    )
    await client.post(
        f"/api/v1/fees?organization_id={org.id}",
        json={"student_id": other["id"], "amount": 999900,
              "currency": None, "due_date": None, "description": None},
        headers=owner,
    )

    r = await client.get(
        f"/api/v1/me/children?organization_id={org.id}", headers=pt
    )
    assert r.status_code == 200, r.text
    rows = r.json()
    assert len(rows) == 1
    assert rows[0]["fee_status"] == "partial"
    assert rows[0]["fee_total_piasters"] == 13000
    assert rows[0]["fee_paid_piasters"] == 5000
    assert rows[0]["fee_remaining_piasters"] == 8000
    assert "999900" not in r.text
