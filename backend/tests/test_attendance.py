"""Attendance endpoints (Phase 7) — API_SPECIFICATION.md §2 (Attendance)
and RBAC_MATRIX.md.

- Record (bulk, one session): OWNER/ADMIN/TEACHER (own group)/ASSISTANT;
  PARENT/STUDENT 403; anonymous 401; cross-org 403. Validation: bad
  status / not-enrolled student / duplicate student / empty records /
  future date all 422, and a rejected session writes nothing.
  Re-marking the same session updates rows instead of duplicating them.
- List/get: owner all; teacher own groups only; assistant org-wide;
  parent only linked children; STUDENT 403. Filters: group_id,
  student_id, session_date, date range; pagination.
- PATCH one record: OWNER/ADMIN/TEACHER (own group); assistant 403
  (spec); bad status 422; missing 404.
- Summary: per-student present/absent/late/total/rate for a group, a
  student, or the caller's scope; students with no records show total 0
  and rate null; date range filters.
- Isolation proofs: org A attempts against org B attendance all 403 and
  org B's rows are unchanged.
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

DATE_1 = "2026-12-01"
DATE_2 = "2026-12-02"
FUTURE_DATE = "2027-01-01"


def _url(org_id: uuid.UUID) -> str:
    return f"/api/v1/attendance?organization_id={org_id}"


def _item_url(org_id: uuid.UUID, record_id) -> str:
    return f"/api/v1/attendance/{record_id}?organization_id={org_id}"


def _summary_url(org_id: uuid.UUID, extra: str = "") -> str:
    return f"/api/v1/attendance/summary?organization_id={org_id}{extra}"


async def _enroll(client, tokens, org_id, group_id, student_id):
    response = await client.post(
        f"/api/v1/groups/{group_id}/enrollments?organization_id={org_id}",
        json={"student_id": str(student_id)},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 201, response.text


async def _setup(client, session):
    """Org with all roles; group owned by the TEACHER with two enrolled
    students; a second group owned by nobody (for cross-group tests)."""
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
    return {
        "setup": setup,
        "org": org,
        "group": group,
        "group_other": group_other,
        "s1": s1,
        "s2": s2,
    }


async def _record(client, tokens, org_id, group_id, session_date, records, role="ORGANIZATION_OWNER"):
    return await client.post(
        _url(org_id),
        json={
            "group_id": str(group_id),
            "session_date": session_date,
            "records": [
                {"student_id": str(sid), "status": status}
                for sid, status in records
            ],
        },
        headers=auth_headers(tokens[role]),
    )


async def _record_two(client, tokens, org_id, group_id, s1, s2, session_date=DATE_1):
    response = await _record(
        client,
        tokens,
        org_id,
        group_id,
        session_date,
        [(s1["id"], "present"), (s2["id"], "absent")],
    )
    assert response.status_code == 201, response.text
    return response.json()


# --- record ----------------------------------------------------------------

async def test_record_attendance_roles(client, session):
    ctx = await _setup(client, session)
    setup = ctx["setup"]
    org = ctx["org"]
    # Owner, admin, own teacher, assistant all succeed.
    for role in ["ORGANIZATION_OWNER", "ADMIN", "TEACHER", "ASSISTANT"]:
        response = await _record(
            client,
            setup["tokens"],
            org.id,
            ctx["group"]["id"],
            DATE_1,
            [(ctx["s1"]["id"], "present"), (ctx["s2"]["id"], "late")],
            role=role,
        )
        assert response.status_code == 201, (role, response.text)
        rows = response.json()
        assert len(rows) == 2
        assert {r["status"] for r in rows} == {"present", "late"}
        assert rows[0]["student_name"] in ("Ahmed Ali", "Sara Mohamed")
        assert rows[0]["group_name"] == "Prep 1 — Saturday 4pm"
    # Parent, student, anonymous are refused.
    for role in ["PARENT", "STUDENT"]:
        response = await _record(
            client,
            setup["tokens"],
            org.id,
            ctx["group"]["id"],
            DATE_2,
            [(ctx["s1"]["id"], "present")],
            role=role,
        )
        assert response.status_code == 403, (role, response.text)
    # Anonymous: same call without headers.
    response = await client.post(
        _url(org.id),
        json={
            "group_id": str(ctx["group"]["id"]),
            "session_date": DATE_2,
            "records": [{"student_id": str(ctx["s1"]["id"]), "status": "present"}],
        },
    )
    assert response.status_code == 401, response.text


async def test_record_attendance_teacher_other_group_forbidden(client, session):
    ctx = await _setup(client, session)
    setup = ctx["setup"]
    org = ctx["org"]
    response = await _record(
        client,
        setup["tokens"],
        org.id,
        ctx["group_other"]["id"],
        DATE_1,
        [(ctx["s1"]["id"], "present")],
        role="TEACHER",
    )
    assert response.status_code == 403, response.text


async def test_record_attendance_validation(client, session):
    ctx = await _setup(client, session)
    setup = ctx["setup"]
    org = ctx["org"]
    group_id = ctx["group"]["id"]
    # Bad status.
    response = await _record(
        client, setup["tokens"], org.id, group_id, DATE_1,
        [(ctx["s1"]["id"], "excused")],
    )
    assert response.status_code == 422, response.text
    # Student not enrolled in this group.
    outsider = await make_student_via_api(
        client, setup["tokens"], org.id, full_name="Outsider"
    )
    response = await _record(
        client, setup["tokens"], org.id, group_id, DATE_1,
        [(outsider["id"], "present")],
    )
    assert response.status_code == 422, response.text
    # Duplicate student in one payload.
    response = await _record(
        client, setup["tokens"], org.id, group_id, DATE_1,
        [(ctx["s1"]["id"], "present"), (ctx["s1"]["id"], "absent")],
    )
    assert response.status_code == 422, response.text
    # Empty records.
    response = await _record(
        client, setup["tokens"], org.id, group_id, DATE_1, [],
    )
    assert response.status_code == 422, response.text
    # Future date.
    response = await _record(
        client, setup["tokens"], org.id, group_id, FUTURE_DATE,
        [(ctx["s1"]["id"], "present")],
    )
    assert response.status_code == 422, response.text
    # Missing group.
    response = await _record(
        client, setup["tokens"], org.id, uuid.uuid4(), DATE_1,
        [(ctx["s1"]["id"], "present")],
    )
    assert response.status_code == 404, response.text
    # A rejected session writes nothing: the list is still empty.
    response = await client.get(
        _url(org.id),
        headers=auth_headers(setup["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 200, response.text
    assert response.json()["total"] == 0


async def test_record_attendance_remark_updates_instead_of_duplicating(client, session):
    ctx = await _setup(client, session)
    setup = ctx["setup"]
    org = ctx["org"]
    first = await _record_two(
        client, setup["tokens"], org.id, ctx["group"]["id"], ctx["s1"], ctx["s2"]
    )
    first_ids = {row["id"] for row in first}
    # Re-mark the same session with different statuses.
    response = await _record(
        client,
        setup["tokens"],
        org.id,
        ctx["group"]["id"],
        DATE_1,
        [(ctx["s1"]["id"], "late"), (ctx["s2"]["id"], "present")],
    )
    assert response.status_code == 201, response.text
    rows = response.json()
    assert {row["id"] for row in rows} == first_ids
    assert {row["status"] for row in rows} == {"late", "present"}
    # Still exactly two rows in the list.
    response = await client.get(
        _url(org.id),
        headers=auth_headers(setup["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert response.json()["total"] == 2


# --- list / get ------------------------------------------------------------

async def test_list_attendance_scoping_and_filters(client, session):
    ctx = await _setup(client, session)
    setup = ctx["setup"]
    org = ctx["org"]
    tokens = setup["tokens"]
    await _record_two(
        client, tokens, org.id, ctx["group"]["id"], ctx["s1"], ctx["s2"], DATE_1
    )
    await _record_two(
        client, tokens, org.id, ctx["group"]["id"], ctx["s1"], ctx["s2"], DATE_2
    )
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    # Owner sees all four rows.
    response = await client.get(_url(org.id), headers=owner_h)
    assert response.json()["total"] == 4
    # Filter by exact date.
    response = await client.get(
        _url(org.id) + f"&session_date={DATE_1}", headers=owner_h
    )
    assert response.json()["total"] == 2
    # Filter by date range.
    response = await client.get(
        _url(org.id) + f"&date_from={DATE_2}&date_to={DATE_2}", headers=owner_h
    )
    assert response.json()["total"] == 2
    # Filter by student.
    response = await client.get(
        _url(org.id) + f"&student_id={ctx['s1']['id']}", headers=owner_h
    )
    assert response.json()["total"] == 2
    assert all(r["student_id"] == ctx["s1"]["id"] for r in response.json()["items"])
    # Pagination.
    response = await client.get(
        _url(org.id) + "&page=1&per_page=3", headers=owner_h
    )
    body = response.json()
    assert body["total"] == 4 and len(body["items"]) == 3
    response = await client.get(
        _url(org.id) + "&page=2&per_page=3", headers=owner_h
    )
    assert len(response.json()["items"]) == 1
    # Own teacher sees the rows; a teacher of no group sees none.
    response = await client.get(
        _url(org.id), headers=auth_headers(tokens["TEACHER"])
    )
    assert response.json()["total"] == 4
    # Assistant reads org-wide.
    response = await client.get(
        _url(org.id), headers=auth_headers(tokens["ASSISTANT"])
    )
    assert response.json()["total"] == 4
    # Parent with no linked child sees none.
    response = await client.get(
        _url(org.id), headers=auth_headers(tokens["PARENT"])
    )
    assert response.json()["total"] == 0
    # Link the parent to s1: now the parent sees only s1's rows.
    response = await client.post(
        f"/api/v1/students/{ctx['s1']['id']}/guardians?organization_id={org.id}",
        json={"parent_user_id": str(setup["users"]["PARENT"].id)},
        headers=owner_h,
    )
    assert response.status_code == 201, response.text
    response = await client.get(
        _url(org.id), headers=auth_headers(tokens["PARENT"])
    )
    body = response.json()
    assert body["total"] == 2
    assert all(r["student_id"] == ctx["s1"]["id"] for r in body["items"])
    # Phase 12: an unlinked STUDENT gets an empty list (200, total 0),
    # not a 403 — the empty-state contract the student home depends on.
    response = await client.get(
        _url(org.id), headers=auth_headers(tokens["STUDENT"])
    )
    assert response.status_code == 200, response.text
    assert response.json()["total"] == 0
    # Bad date range.
    response = await client.get(
        _url(org.id) + "&date_from=2026-12-02&date_to=2026-12-01", headers=owner_h
    )
    assert response.status_code == 422, response.text


async def test_get_attendance_scoping(client, session):
    ctx = await _setup(client, session)
    setup = ctx["setup"]
    org = ctx["org"]
    tokens = setup["tokens"]
    rows = await _record_two(
        client, tokens, org.id, ctx["group"]["id"], ctx["s1"], ctx["s2"]
    )
    record_id = rows[0]["id"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    response = await client.get(_item_url(org.id, record_id), headers=owner_h)
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "present"
    # Own teacher reads it.
    response = await client.get(
        _item_url(org.id, record_id), headers=auth_headers(tokens["TEACHER"])
    )
    assert response.status_code == 200, response.text
    # Assistant reads it.
    response = await client.get(
        _item_url(org.id, record_id), headers=auth_headers(tokens["ASSISTANT"])
    )
    assert response.status_code == 200, response.text
    # Parent without a link cannot read it.
    response = await client.get(
        _item_url(org.id, record_id), headers=auth_headers(tokens["PARENT"])
    )
    assert response.status_code == 403, response.text
    # Link the parent to s1 (the record's student) and it reads.
    await client.post(
        f"/api/v1/students/{ctx['s1']['id']}/guardians?organization_id={org.id}",
        json={"parent_user_id": str(setup["users"]["PARENT"].id)},
        headers=owner_h,
    )
    response = await client.get(
        _item_url(org.id, record_id), headers=auth_headers(tokens["PARENT"])
    )
    assert response.status_code == 200, response.text
    # Missing record.
    response = await client.get(_item_url(org.id, uuid.uuid4()), headers=owner_h)
    assert response.status_code == 404, response.text


# --- patch -----------------------------------------------------------------

async def test_update_attendance(client, session):
    ctx = await _setup(client, session)
    setup = ctx["setup"]
    org = ctx["org"]
    tokens = setup["tokens"]
    rows = await _record_two(
        client, tokens, org.id, ctx["group"]["id"], ctx["s1"], ctx["s2"]
    )
    record_id = rows[0]["id"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    # Owner corrects absent -> present.
    response = await client.patch(
        _item_url(org.id, record_id),
        json={"status": "present"},
        headers=owner_h,
    )
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "present"
    # Own teacher may correct.
    response = await client.patch(
        _item_url(org.id, record_id),
        json={"status": "late"},
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert response.status_code == 200, response.text
    # Assistant may NOT correct single rows (spec).
    response = await client.patch(
        _item_url(org.id, record_id),
        json={"status": "absent"},
        headers=auth_headers(tokens["ASSISTANT"]),
    )
    assert response.status_code == 403, response.text
    # Parent may not correct.
    response = await client.patch(
        _item_url(org.id, record_id),
        json={"status": "absent"},
        headers=auth_headers(tokens["PARENT"]),
    )
    assert response.status_code == 403, response.text
    # Bad status.
    response = await client.patch(
        _item_url(org.id, record_id),
        json={"status": "excused"},
        headers=owner_h,
    )
    assert response.status_code == 422, response.text
    # Missing record.
    response = await client.patch(
        _item_url(org.id, uuid.uuid4()),
        json={"status": "present"},
        headers=owner_h,
    )
    assert response.status_code == 404, response.text


# --- summary ---------------------------------------------------------------

async def test_attendance_summary(client, session):
    ctx = await _setup(client, session)
    setup = ctx["setup"]
    org = ctx["org"]
    tokens = setup["tokens"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    # s1: present, present, late. s2: absent, present. A third student
    # enrolled but never marked: total 0, rate null.
    s3 = await make_student_via_api(
        client, setup["tokens"], org.id, full_name="No Show"
    )
    await _enroll(client, setup["tokens"], org.id, ctx["group"]["id"], s3["id"])
    await _record_two(
        client, tokens, org.id, ctx["group"]["id"], ctx["s1"], ctx["s2"], DATE_1
    )
    await _record(
        client, tokens, org.id, ctx["group"]["id"], DATE_2,
        [(ctx["s1"]["id"], "present"), (ctx["s2"]["id"], "present")],
    )
    await client.post(
        _url(org.id),
        json={
            "group_id": str(ctx["group"]["id"]),
            "session_date": "2026-12-03",
            "records": [{"student_id": str(ctx["s1"]["id"]), "status": "late"}],
        },
        headers=owner_h,
    )
    # Group summary.
    response = await client.get(
        _summary_url(org.id, f"&group_id={ctx['group']['id']}"), headers=owner_h
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total"] == 3
    by_id = {row["student_id"]: row for row in body["items"]}
    assert by_id[ctx["s1"]["id"]]["present"] == 2
    assert by_id[ctx["s1"]["id"]]["late"] == 1
    assert by_id[ctx["s1"]["id"]]["total"] == 3
    assert by_id[ctx["s1"]["id"]]["rate"] == 1.0
    assert by_id[ctx["s2"]["id"]]["absent"] == 1
    assert by_id[ctx["s2"]["id"]]["present"] == 1
    assert by_id[ctx["s2"]["id"]]["total"] == 2
    assert by_id[ctx["s2"]["id"]]["rate"] == 0.5
    assert by_id[s3["id"]]["total"] == 0
    assert by_id[s3["id"]]["rate"] is None
    # Single-student summary.
    response = await client.get(
        _summary_url(org.id, f"&student_id={ctx['s2']['id']}"), headers=owner_h
    )
    assert response.json()["total"] == 1
    # Date-range filter: only DATE_1 counts.
    response = await client.get(
        _summary_url(
            org.id,
            f"&group_id={ctx['group']['id']}&date_from={DATE_1}&date_to={DATE_1}",
        ),
        headers=owner_h,
    )
    by_id = {row["student_id"]: row for row in response.json()["items"]}
    assert by_id[ctx["s1"]["id"]]["total"] == 1
    assert by_id[ctx["s2"]["id"]]["total"] == 1
    # Teacher sees their own group's summary; parent sees only children.
    response = await client.get(
        _summary_url(org.id, f"&group_id={ctx['group']['id']}"),
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert response.status_code == 200, response.text
    assert response.json()["total"] == 3
    await client.post(
        f"/api/v1/students/{ctx['s2']['id']}/guardians?organization_id={org.id}",
        json={"parent_user_id": str(setup["users"]["PARENT"].id)},
        headers=owner_h,
    )
    response = await client.get(
        _summary_url(org.id), headers=auth_headers(tokens["PARENT"])
    )
    body = response.json()
    assert body["total"] == 1
    assert body["items"][0]["student_id"] == ctx["s2"]["id"]


# --- isolation -------------------------------------------------------------

async def test_cross_org_attendance_attempts_leave_org_b_unchanged(client, session):
    ctx = await _setup(client, session)
    setup = ctx["setup"]
    org = ctx["org"]
    org_b = setup["org_b"]
    tokens = setup["tokens"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    # Org A data: one session recorded.
    rows = await _record_two(
        client, tokens, org.id, ctx["group"]["id"], ctx["s1"], ctx["s2"]
    )
    record_id = rows[0]["id"]
    before = await client.get(_url(org.id), headers=owner_h)
    assert before.status_code == 200
    before_body = before.json()
    # Org B owner tries to read, list, and patch org A's attendance.
    owner_b_h = auth_headers(setup["tokens_b"])
    response = await client.get(
        _item_url(org.id, record_id), headers=owner_b_h
    )
    assert response.status_code == 403, response.text
    response = await client.get(_url(org.id), headers=owner_b_h)
    assert response.status_code == 403, response.text
    response = await client.patch(
        _item_url(org.id, record_id),
        json={"status": "absent"},
        headers=owner_b_h,
    )
    assert response.status_code == 403, response.text
    response = await client.get(
        _summary_url(org.id), headers=owner_b_h
    )
    assert response.status_code == 403, response.text
    # Org B owner cannot record into org A's group either.
    response = await _record(
        client,
        {"ORGANIZATION_OWNER": setup["tokens_b"]},
        org.id,
        ctx["group"]["id"],
        DATE_2,
        [(ctx["s1"]["id"], "present")],
    )
    assert response.status_code == 403, response.text
    # Org A's data is byte-for-byte unchanged.
    after = await client.get(_url(org.id), headers=owner_h)
    assert after.json() == before_body
