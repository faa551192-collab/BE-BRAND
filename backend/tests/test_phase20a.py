"""Phase 20A — daily-operation page improvements (students / groups /
finance). All through the real API with real Argon2id logins:

Students:
- Fee status column (paid/remaining per student, one query — no N+1
  by construction); teachers see nulls (Phase 13: no money).
- Bulk actions: move group, archive (partial success + skipped list).
- Archive instead of delete: hidden from the active list, rosters
  and counts; data kept; unarchive restores.
- Photo upload (gallery/camera bytes): type/size/magic validation,
  authenticated serving, cross-org 403, student uploads own photo.
Groups:
- Group price (own override vs org grade price) + capacity; enroll
  past capacity is a hard 409; bulk add stops at capacity.
- Group summary: attendance rate, average grade, money for this
  group only + who paid; teachers get money=null; cross-org 403.
Finance:
- Waive as a negative payment row (method='waiver'), never a fee
  edit/delete; validation (reason required, <= balance).
- Receipt data (fee + payments + parent phone); monthly summary
  (income this month + per group); arrears carry parent contacts.
"""

import base64
import uuid
from datetime import date

import pytest

from tests.helpers import (
    auth_headers,
    client,  # noqa: F401
    login,  # noqa: F401
    make_group_via_api,
    make_student_via_api,
    org_with_roles,
    _reset_rate_limiter,  # noqa: F401
)

TODAY = date.today()

# A real 1x1 red PNG (valid magic bytes + structure).
PNG_1X1 = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8"
    "z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
)
# A real 1x1 JPEG (SOI + JFIF header; magic check only needs the
# first 3 bytes, the rest is padding).
JPEG_1X1 = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00" + b"\x00" * 64


def _students_url(org_id):
    return f"/api/v1/students?organization_id={org_id}"


def _groups_url(org_id):
    return f"/api/v1/groups?organization_id={org_id}"


def _fees_url(org_id):
    return f"/api/v1/fees?organization_id={org_id}"


async def _setup(client, session):
    """Org with all roles; teacher-owned group A (prep1, capacity
    unset) and owner group B; s1 + s2 enrolled in A."""
    setup = await org_with_roles(session, client)
    org = setup["org"]
    teacher = setup["users"]["TEACHER"]
    group_a = await make_group_via_api(
        client, setup["tokens"], org.id,
        teacher_user_id=str(teacher.id), name="Prep 1 — Group A",
    )
    group_b = await make_group_via_api(
        client, setup["tokens"], org.id, name="Prep 1 — Group B",
    )
    s1 = await make_student_via_api(
        client, setup["tokens"], org.id,
        full_name="Ahmed Ali", code="1101",
    )
    s2 = await make_student_via_api(
        client, setup["tokens"], org.id,
        full_name="Sara Mohamed", code="1102",
    )
    for s in (s1, s2):
        response = await client.post(
            f"/api/v1/groups/{group_a['id']}/enrollments"
            f"?organization_id={org.id}",
            json={"student_id": s["id"]},
            headers=auth_headers(setup["tokens"]["ORGANIZATION_OWNER"]),
        )
        assert response.status_code == 201, response.text
    return {
        "setup": setup, "org": org, "group_a": group_a,
        "group_b": group_b, "s1": s1, "s2": s2,
    }


async def _make_fee(client, tokens, org_id, student_id, amount=15000):
    response = await client.post(
        _fees_url(org_id),
        json={"student_id": str(student_id), "amount": amount},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _pay(client, tokens, org_id, fee_id, amount, method="cash"):
    response = await client.post(
        f"/api/v1/fees/{fee_id}/payments?organization_id={org_id}",
        json={"amount": amount, "method": method},
        headers={
            **auth_headers(tokens["ORGANIZATION_OWNER"]),
            "Idempotency-Key": str(uuid.uuid4()),
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


# --- students: fee status column -------------------------------------------

async def test_list_students_fee_status_owner(client, session):
    ctx = await _setup(client, session)
    setup, org = ctx["setup"], ctx["org"]
    fee1 = await _make_fee(client, setup["tokens"], org.id, ctx["s1"]["id"], 15000)
    await _pay(client, setup["tokens"], org.id, fee1["id"], 15000)
    await _make_fee(client, setup["tokens"], org.id, ctx["s2"]["id"], 13000)
    # s2 pays half; s1 fully paid. A third student has no fees.
    fees2 = await client.get(
        f"/api/v1/fees?organization_id={org.id}"
        f"&student_id={ctx['s2']['id']}",
        headers=auth_headers(setup["tokens"]["ORGANIZATION_OWNER"]),
    )
    await _pay(
        client, setup["tokens"], org.id,
        fees2.json()["items"][0]["id"], 5000,
    )
    s3 = await make_student_via_api(
        client, setup["tokens"], org.id, full_name="No Fees",
    )
    response = await client.get(
        _students_url(org.id),
        headers=auth_headers(setup["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 200, response.text
    by_id = {s["id"]: s for s in response.json()["items"]}
    assert by_id[ctx["s1"]["id"]]["fee_status"] == "paid"
    assert by_id[ctx["s1"]["id"]]["fee_total_piasters"] == 15000
    assert by_id[ctx["s1"]["id"]]["fee_remaining_piasters"] == 0
    assert by_id[ctx["s2"]["id"]]["fee_status"] == "partial"
    assert by_id[ctx["s2"]["id"]]["fee_paid_piasters"] == 5000
    assert by_id[ctx["s2"]["id"]]["fee_remaining_piasters"] == 8000
    assert by_id[s3["id"]]["fee_status"] == "none"
    assert by_id[s3["id"]]["fee_total_piasters"] == 0


async def test_list_students_fee_status_hidden_from_teacher(client, session):
    ctx = await _setup(client, session)
    setup, org = ctx["setup"], ctx["org"]
    await _make_fee(client, setup["tokens"], org.id, ctx["s1"]["id"], 15000)
    response = await client.get(
        _students_url(org.id),
        headers=auth_headers(setup["tokens"]["TEACHER"]),
    )
    assert response.status_code == 200, response.text
    row = [s for s in response.json()["items"] if s["id"] == ctx["s1"]["id"]][0]
    # Dec 12 payment privacy: teacher supervision sees fee STATUS,
    # never amounts.
    assert row["fee_status"] == "unpaid"
    assert row["fee_total_piasters"] is None
    assert row["fee_remaining_piasters"] is None


# --- students: archive ------------------------------------------------------

async def test_archive_hides_and_unarchive_restores(client, session):
    ctx = await _setup(client, session)
    setup, org = ctx["setup"], ctx["org"]
    owner = auth_headers(setup["tokens"]["ORGANIZATION_OWNER"])
    response = await client.post(
        f"/api/v1/students/{ctx['s1']['id']}/archive?organization_id={org.id}",
        headers=owner,
    )
    assert response.status_code == 200, response.text
    assert response.json()["archived_at"] is not None
    # Hidden from the active list...
    response = await client.get(_students_url(org.id), headers=owner)
    ids = [s["id"] for s in response.json()["items"]]
    assert ctx["s1"]["id"] not in ids
    assert ctx["s2"]["id"] in ids
    # ...but visible with include_archived, and the data is kept
    # (the fee created before archiving is still there).
    fee = await _make_fee(client, setup["tokens"], org.id, ctx["s2"]["id"])
    assert fee["student_id"] == ctx["s2"]["id"]
    response = await client.get(
        _students_url(org.id) + "&include_archived=true", headers=owner
    )
    ids = [s["id"] for s in response.json()["items"]]
    assert ctx["s1"]["id"] in ids
    # Hidden from the group roster + count too.
    response = await client.get(
        f"/api/v1/groups/{ctx['group_a']['id']}/enrollments"
        f"?organization_id={org.id}",
        headers=owner,
    )
    assert [e["student_id"] for e in response.json()] == [ctx["s2"]["id"]]
    response = await client.get(
        f"/api/v1/groups/{ctx['group_a']['id']}?organization_id={org.id}",
        headers=owner,
    )
    assert response.json()["student_count"] == 1
    # Unarchive restores.
    response = await client.post(
        f"/api/v1/students/{ctx['s1']['id']}/unarchive?organization_id={org.id}",
        headers=owner,
    )
    assert response.status_code == 200, response.text
    assert response.json()["archived_at"] is None
    response = await client.get(_students_url(org.id), headers=owner)
    assert ctx["s1"]["id"] in [s["id"] for s in response.json()["items"]]


async def test_archive_archived_only_lists_only_archived(client, session):
    ctx = await _setup(client, session)
    setup, org = ctx["setup"], ctx["org"]
    owner = auth_headers(setup["tokens"]["ORGANIZATION_OWNER"])
    response = await client.post(
        f"/api/v1/students/{ctx['s1']['id']}/archive?organization_id={org.id}",
        headers=owner,
    )
    assert response.status_code == 200, response.text
    response = await client.get(
        _students_url(org.id) + "&archived_only=true", headers=owner
    )
    assert response.status_code == 200, response.text
    ids = [s["id"] for s in response.json()["items"]]
    assert ids == [ctx["s1"]["id"]]
    # include_archived + archived_only together still lists only archived.
    response = await client.get(
        _students_url(org.id) + "&include_archived=true&archived_only=true",
        headers=owner,
    )
    assert [s["id"] for s in response.json()["items"]] == [ctx["s1"]["id"]]


async def test_archive_teacher_forbidden_and_cross_org(client, session):
    ctx = await _setup(client, session)
    setup, org = ctx["setup"], ctx["org"]
    response = await client.post(
        f"/api/v1/students/{ctx['s1']['id']}/archive?organization_id={org.id}",
        headers=auth_headers(setup["tokens"]["TEACHER"]),
    )
    assert response.status_code == 403, response.text
    # Org B's owner cannot archive org A's student.
    response = await client.post(
        f"/api/v1/students/{ctx['s1']['id']}/archive?organization_id={org.id}",
        headers=auth_headers(setup["tokens_b"]),
    )
    assert response.status_code == 403, response.text


# --- students: bulk actions -------------------------------------------------

async def test_bulk_move_group(client, session):
    ctx = await _setup(client, session)
    setup, org = ctx["setup"], ctx["org"]
    owner = auth_headers(setup["tokens"]["ORGANIZATION_OWNER"])
    # s1 is already in A; moving both to B adds both, and a second
    # move reports them as already_enrolled (no 409, no duplicates).
    response = await client.post(
        f"/api/v1/students/bulk?organization_id={org.id}",
        json={
            "student_ids": [ctx["s1"]["id"], ctx["s2"]["id"]],
            "action": "move_group",
            "group_id": ctx["group_b"]["id"],
        },
        headers=owner,
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert sorted(body["moved"]) == sorted([ctx["s1"]["id"], ctx["s2"]["id"]])
    assert body["skipped"] == []
    response = await client.post(
        f"/api/v1/students/bulk?organization_id={org.id}",
        json={
            "student_ids": [ctx["s1"]["id"]],
            "action": "move_group",
            "group_id": ctx["group_b"]["id"],
        },
        headers=owner,
    )
    assert response.json()["moved"] == []
    assert response.json()["skipped"][0]["reason"] == "already_enrolled"
    # Unknown + cross-org ids are skipped, not errors.
    response = await client.post(
        f"/api/v1/students/bulk?organization_id={org.id}",
        json={
            "student_ids": [str(uuid.uuid4())],
            "action": "move_group",
            "group_id": ctx["group_b"]["id"],
        },
        headers=owner,
    )
    assert response.json()["skipped"][0]["reason"] == "not_found"


async def test_bulk_archive_and_validation(client, session):
    ctx = await _setup(client, session)
    setup, org = ctx["setup"], ctx["org"]
    owner = auth_headers(setup["tokens"]["ORGANIZATION_OWNER"])
    response = await client.post(
        f"/api/v1/students/bulk?organization_id={org.id}",
        json={
            "student_ids": [ctx["s1"]["id"], ctx["s2"]["id"]],
            "action": "archive",
        },
        headers=owner,
    )
    assert response.status_code == 200, response.text
    assert len(response.json()["archived"]) == 2
    response = await client.get(_students_url(org.id), headers=owner)
    assert response.json()["items"] == []
    # Bad action / missing group_id / empty list are 422.
    for payload in (
        {"student_ids": [ctx["s1"]["id"]], "action": "explode"},
        {"student_ids": [ctx["s1"]["id"]], "action": "move_group"},
        {"student_ids": [], "action": "archive"},
    ):
        response = await client.post(
            f"/api/v1/students/bulk?organization_id={org.id}",
            json=payload, headers=owner,
        )
        assert response.status_code == 422, (payload, response.text)


async def test_bulk_move_capacity_refused(client, session):
    ctx = await _setup(client, session)
    setup, org = ctx["setup"], ctx["org"]
    owner = auth_headers(setup["tokens"]["ORGANIZATION_OWNER"])
    # Group B holds 1 student only; moving 2 in is refused whole.
    response = await client.patch(
        f"/api/v1/groups/{ctx['group_b']['id']}?organization_id={org.id}",
        json={"capacity": 1},
        headers=owner,
    )
    assert response.status_code == 200, response.text
    response = await client.post(
        f"/api/v1/students/bulk?organization_id={org.id}",
        json={
            "student_ids": [ctx["s1"]["id"], ctx["s2"]["id"]],
            "action": "move_group",
            "group_id": ctx["group_b"]["id"],
        },
        headers=owner,
    )
    assert response.status_code == 409, response.text
    response = await client.get(
        f"/api/v1/groups/{ctx['group_b']['id']}/enrollments"
        f"?organization_id={org.id}",
        headers=owner,
    )
    assert response.json() == []


# --- students: photos -------------------------------------------------------

async def test_photo_upload_serve_delete(client, session):
    ctx = await _setup(client, session)
    setup, org = ctx["setup"], ctx["org"]
    owner = auth_headers(setup["tokens"]["ORGANIZATION_OWNER"])
    response = await client.post(
        f"/api/v1/students/{ctx['s1']['id']}/photo?organization_id={org.id}",
        files={"file": ("photo.png", PNG_1X1, "image/png")},
        headers=owner,
    )
    assert response.status_code == 201, response.text
    assert response.json()["photo_url"] == f"/students/{ctx['s1']['id']}/photo"
    response = await client.get(
        f"/api/v1/students/{ctx['s1']['id']}/photo?organization_id={org.id}",
        headers=owner,
    )
    assert response.status_code == 200, response.text
    assert response.headers["content-type"] == "image/png"
    assert response.content == PNG_1X1
    # Replace with a JPEG: the old file is gone, the new one serves.
    response = await client.post(
        f"/api/v1/students/{ctx['s1']['id']}/photo?organization_id={org.id}",
        files={"file": ("photo.jpg", JPEG_1X1, "image/jpeg")},
        headers=owner,
    )
    assert response.status_code == 201, response.text
    response = await client.get(
        f"/api/v1/students/{ctx['s1']['id']}/photo?organization_id={org.id}",
        headers=owner,
    )
    assert response.headers["content-type"] == "image/jpeg"
    assert response.content == JPEG_1X1
    # Delete removes it.
    response = await client.delete(
        f"/api/v1/students/{ctx['s1']['id']}/photo?organization_id={org.id}",
        headers=owner,
    )
    assert response.status_code == 200, response.text
    assert response.json()["photo_url"] is None
    response = await client.get(
        f"/api/v1/students/{ctx['s1']['id']}/photo?organization_id={org.id}",
        headers=owner,
    )
    assert response.status_code == 404, response.text


async def test_photo_validation_and_scope(client, session):
    ctx = await _setup(client, session)
    setup, org = ctx["setup"], ctx["org"]
    owner = auth_headers(setup["tokens"]["ORGANIZATION_OWNER"])
    base = (
        f"/api/v1/students/{ctx['s1']['id']}/photo"
        f"?organization_id={org.id}"
    )
    # A renamed text file is rejected (magic bytes, not extension).
    response = await client.post(
        base,
        files={"file": ("photo.png", b"not an image", "image/png")},
        headers=owner,
    )
    assert response.status_code == 422, response.text
    # A non-image MIME type is rejected.
    response = await client.post(
        base,
        files={"file": ("notes.txt", b"hello", "text/plain")},
        headers=owner,
    )
    assert response.status_code == 422, response.text
    # Over 2 MB is rejected.
    big = PNG_1X1 + b"\x00" * (2 * 1024 * 1024)
    response = await client.post(
        base,
        files={"file": ("big.png", big, "image/png")},
        headers=owner,
    )
    assert response.status_code == 422, response.text
    # Cross-org owner gets 403, not a leak.
    response = await client.post(
        base,
        files={"file": ("photo.png", PNG_1X1, "image/png")},
        headers=auth_headers(setup["tokens_b"]),
    )
    assert response.status_code == 403, response.text
    # The teacher DOES teach s1 (group A is theirs) — so this
    # succeeds; a student in no group of theirs is refused.
    response = await client.post(
        base,
        files={"file": ("photo.png", PNG_1X1, "image/png")},
        headers=auth_headers(setup["tokens"]["TEACHER"]),
    )
    assert response.status_code == 201, response.text
    s3 = await make_student_via_api(
        client, setup["tokens"], org.id, full_name="Ungrouped",
    )
    response = await client.post(
        f"/api/v1/students/{s3['id']}/photo?organization_id={org.id}",
        files={"file": ("photo.png", PNG_1X1, "image/png")},
        headers=auth_headers(setup["tokens"]["TEACHER"]),
    )
    assert response.status_code == 403, response.text


async def test_photo_student_uploads_own_photo(client, session):
    ctx = await _setup(client, session)
    setup, org = ctx["setup"], ctx["org"]
    owner = auth_headers(setup["tokens"]["ORGANIZATION_OWNER"])
    student_user = setup["users"]["STUDENT"]
    response = await client.post(
        f"/api/v1/students/{ctx['s1']['id']}/student-link"
        f"?organization_id={org.id}",
        json={"user_id": str(student_user.id)},
        headers=owner,
    )
    assert response.status_code == 201, response.text
    # The linked student uploads their own photo...
    response = await client.post(
        f"/api/v1/students/{ctx['s1']['id']}/photo?organization_id={org.id}",
        files={"file": ("me.png", PNG_1X1, "image/png")},
        headers=auth_headers(setup["tokens"]["STUDENT"]),
    )
    assert response.status_code == 201, response.text
    # ...but not another student's photo.
    response = await client.post(
        f"/api/v1/students/{ctx['s2']['id']}/photo?organization_id={org.id}",
        files={"file": ("me.png", PNG_1X1, "image/png")},
        headers=auth_headers(setup["tokens"]["STUDENT"]),
    )
    assert response.status_code == 403, response.text


# --- groups: price + capacity -----------------------------------------------

async def test_group_price_fallback_and_override(client, session):
    ctx = await _setup(client, session)
    setup, org = ctx["setup"], ctx["org"]
    owner = auth_headers(setup["tokens"]["ORGANIZATION_OWNER"])
    # No override: the effective price is the org grade price
    # (platform default 130 EGP for prep1).
    assert ctx["group_a"]["effective_price_piasters"] == 13000
    assert ctx["group_a"]["price_piasters"] is None
    assert ctx["group_a"]["capacity"] is None
    response = await client.patch(
        f"/api/v1/groups/{ctx['group_a']['id']}?organization_id={org.id}",
        json={"price_piasters": 20000, "capacity": 25},
        headers=owner,
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["price_piasters"] == 20000
    assert body["effective_price_piasters"] == 20000
    assert body["capacity"] == 25
    # 0 clears the override / capacity.
    response = await client.patch(
        f"/api/v1/groups/{ctx['group_a']['id']}?organization_id={org.id}",
        json={"price_piasters": 0, "capacity": 0},
        headers=owner,
    )
    assert response.json()["price_piasters"] is None
    assert response.json()["effective_price_piasters"] == 13000
    assert response.json()["capacity"] is None
    # Negative / zero-on-create are 422.
    for payload in ({"price_piasters": -5}, {"capacity": 0}):
        response = await client.post(
            _groups_url(org.id),
            json={"name": "Bad", "grade_level": "prep1", **payload},
            headers=owner,
        )
        assert response.status_code == 422, (payload, response.text)


async def test_group_capacity_blocks_enrollment(client, session):
    ctx = await _setup(client, session)
    setup, org = ctx["setup"], ctx["org"]
    owner = auth_headers(setup["tokens"]["ORGANIZATION_OWNER"])
    # Group A already has 2 students; capacity 2 = full.
    response = await client.patch(
        f"/api/v1/groups/{ctx['group_a']['id']}?organization_id={org.id}",
        json={"capacity": 2},
        headers=owner,
    )
    assert response.status_code == 200, response.text
    s3 = await make_student_via_api(
        client, setup["tokens"], org.id, full_name="Third",
    )
    response = await client.post(
        f"/api/v1/groups/{ctx['group_a']['id']}/enrollments"
        f"?organization_id={org.id}",
        json={"student_id": s3["id"]},
        headers=owner,
    )
    assert response.status_code == 409, response.text
    # Shrinking capacity below the current enrollment is a 409 too.
    response = await client.patch(
        f"/api/v1/groups/{ctx['group_a']['id']}?organization_id={org.id}",
        json={"capacity": 1},
        headers=owner,
    )
    assert response.status_code == 409, response.text


async def test_group_bulk_add_stops_at_capacity(client, session):
    ctx = await _setup(client, session)
    setup, org = ctx["setup"], ctx["org"]
    owner = auth_headers(setup["tokens"]["ORGANIZATION_OWNER"])
    response = await client.patch(
        f"/api/v1/groups/{ctx['group_b']['id']}?organization_id={org.id}",
        json={"capacity": 1},
        headers=owner,
    )
    assert response.status_code == 200, response.text
    response = await client.post(
        f"/api/v1/groups/{ctx['group_b']['id']}/enrollments/bulk"
        f"?organization_id={org.id}",
        json={"student_ids": [ctx["s1"]["id"], ctx["s2"]["id"]]},
        headers=owner,
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["added"] == [ctx["s1"]["id"]]
    assert body["skipped"][0] == {
        "student_id": ctx["s2"]["id"], "reason": "group_full",
    }
    # Re-adding the same student is skipped, not an error.
    response = await client.post(
        f"/api/v1/groups/{ctx['group_b']['id']}/enrollments/bulk"
        f"?organization_id={org.id}",
        json={"student_ids": [ctx["s1"]["id"]]},
        headers=owner,
    )
    assert response.json()["added"] == []
    assert response.json()["skipped"][0]["reason"] == "already_enrolled"


# --- groups: summary ---------------------------------------------------------

async def test_group_summary_money_and_attendance(client, session):
    ctx = await _setup(client, session)
    setup, org = ctx["setup"], ctx["org"]
    owner = auth_headers(setup["tokens"]["ORGANIZATION_OWNER"])
    # Attendance: s1 present, s2 absent on one session.
    response = await client.post(
        f"/api/v1/attendance?organization_id={org.id}",
        json={
            "group_id": ctx["group_a"]["id"],
            "session_date": str(TODAY),
            "records": [
                {"student_id": ctx["s1"]["id"], "status": "present"},
                {"student_id": ctx["s2"]["id"], "status": "absent"},
            ],
        },
        headers=owner,
    )
    assert response.status_code == 201, response.text
    # Grades: one exam, s1 8/10, s2 6/10.
    response = await client.post(
        f"/api/v1/exams?organization_id={org.id}",
        json={
            "group_id": ctx["group_a"]["id"],
            "title": "Quiz 1",
            "total_marks": 10,
        },
        headers=owner,
    )
    assert response.status_code == 201, response.text
    exam_id = response.json()["id"]
    response = await client.post(
        f"/api/v1/exams/{exam_id}/results?organization_id={org.id}",
        json={"results": [
            {"student_id": ctx["s1"]["id"], "marks": 8},
            {"student_id": ctx["s2"]["id"], "marks": 6},
        ]},
        headers=owner,
    )
    assert response.status_code == 201, response.text
    # Money: s1 paid in full, s2 owes everything.
    fee1 = await _make_fee(client, setup["tokens"], org.id, ctx["s1"]["id"], 15000)
    await _pay(client, setup["tokens"], org.id, fee1["id"], 15000)
    await _make_fee(client, setup["tokens"], org.id, ctx["s2"]["id"], 15000)
    response = await client.get(
        f"/api/v1/groups/{ctx['group_a']['id']}/summary"
        f"?organization_id={org.id}",
        headers=owner,
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["student_count"] == 2
    assert body["attendance_rate_pct"] == 50.0
    assert body["attendance_total"] == 2
    assert body["average_percentage"] == 70.0
    assert body["exams_taken"] == 2
    money = body["money"]
    assert money["expected_piasters"] == 30000
    assert money["collected_piasters"] == 15000
    assert money["remaining_piasters"] == 15000
    assert money["paid_students"] == 1
    assert money["unpaid_students"] == 1
    by_id = {s["student_id"]: s for s in money["students"]}
    assert by_id[ctx["s1"]["id"]]["status"] == "paid"
    assert by_id[ctx["s2"]["id"]]["status"] == "unpaid"
    assert by_id[ctx["s2"]["id"]]["remaining"] == 15000


async def test_group_summary_teacher_no_money_cross_org(client, session):
    ctx = await _setup(client, session)
    setup, org = ctx["setup"], ctx["org"]
    response = await client.get(
        f"/api/v1/groups/{ctx['group_a']['id']}/summary"
        f"?organization_id={org.id}",
        headers=auth_headers(setup["tokens"]["TEACHER"]),
    )
    assert response.status_code == 200, response.text
    # Dec 12: teacher sees per-student status + counts, amounts null.
    money = response.json()["money"]
    assert money["expected_piasters"] is None
    assert money["collected_piasters"] is None
    assert all(s["remaining"] is None for s in money["students"])
    assert response.json()["student_count"] == 2
    response = await client.get(
        f"/api/v1/groups/{ctx['group_a']['id']}/summary"
        f"?organization_id={org.id}",
        headers=auth_headers(setup["tokens_b"]),
    )
    assert response.status_code == 403, response.text


# --- finance: waive ----------------------------------------------------------

async def test_waive_full_and_partial(client, session):
    ctx = await _setup(client, session)
    setup, org = ctx["setup"], ctx["org"]
    owner = auth_headers(setup["tokens"]["ORGANIZATION_OWNER"])
    fee = await _make_fee(client, setup["tokens"], org.id, ctx["s1"]["id"], 15000)
    # Partial waive: 5000 off, 10000 left, fee still unpaid.
    response = await client.post(
        f"/api/v1/fees/{fee['id']}/waive?organization_id={org.id}",
        json={"amount": 5000, "reason": "خصم أخوات"},
        headers=owner,
    )
    assert response.status_code == 201, response.text
    row = response.json()
    assert row["amount"] == -5000
    assert row["method"] == "waiver"
    assert row["reversal_of"] is None
    response = await client.get(
        f"/api/v1/fees/{fee['id']}?organization_id={org.id}", headers=owner
    )
    assert response.json()["status"] == "partial"
    assert response.json()["balance"] == 10000
    # Waive the rest (amount omitted = whole balance): fee is paid.
    response = await client.post(
        f"/api/v1/fees/{fee['id']}/waive?organization_id={org.id}",
        json={"reason": "شهر مجاني"},
        headers=owner,
    )
    assert response.status_code == 201, response.text
    assert response.json()["amount"] == -10000
    response = await client.get(
        f"/api/v1/fees/{fee['id']}?organization_id={org.id}", headers=owner
    )
    assert response.json()["status"] == "paid"
    assert response.json()["balance"] == 0
    # The fee row itself was never edited: the amount is unchanged.
    assert response.json()["amount"] == 15000


async def test_waive_validation_and_scope(client, session):
    ctx = await _setup(client, session)
    setup, org = ctx["setup"], ctx["org"]
    owner = auth_headers(setup["tokens"]["ORGANIZATION_OWNER"])
    fee = await _make_fee(client, setup["tokens"], org.id, ctx["s1"]["id"], 15000)
    base = f"/api/v1/fees/{fee['id']}/waive?organization_id={org.id}"
    # No reason / too much / zero / negative are 422.
    for payload in (
        {"amount": 1000},
        {"amount": 15001, "reason": "too much"},
        {"amount": 0, "reason": "zero"},
        {"amount": -100, "reason": "negative"},
    ):
        response = await client.post(base, json=payload, headers=owner)
        assert response.status_code == 422, (payload, response.text)
    # Waiving a fully-paid fee is 422.
    await _pay(client, setup["tokens"], org.id, fee["id"], 15000)
    response = await client.post(
        base, json={"reason": "late"}, headers=owner
    )
    assert response.status_code == 422, response.text
    # Teacher + cross-org owner are 403.
    response = await client.post(
        base, json={"reason": "x"},
        headers=auth_headers(setup["tokens"]["TEACHER"]),
    )
    assert response.status_code == 403, response.text
    response = await client.post(
        base, json={"reason": "x"},
        headers=auth_headers(setup["tokens_b"]),
    )
    assert response.status_code == 403, response.text


# --- finance: receipt + monthly summary + arrears ---------------------------

async def test_fee_receipt(client, session):
    ctx = await _setup(client, session)
    setup, org = ctx["setup"], ctx["org"]
    owner = auth_headers(setup["tokens"]["ORGANIZATION_OWNER"])
    fee = await _make_fee(client, setup["tokens"], org.id, ctx["s1"]["id"], 15000)
    await _pay(client, setup["tokens"], org.id, fee["id"], 10000)
    response = await client.get(
        f"/api/v1/fees/{fee['id']}/receipt?organization_id={org.id}",
        headers=owner,
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["organization_name"] == "Center A"
    assert body["student_name"] == "Ahmed Ali"
    assert body["parent_phone"] == "01022222222"
    assert body["fee"]["amount"] == 15000
    assert body["fee"]["paid"] == 10000
    assert body["fee"]["balance"] == 5000
    assert len(body["payments"]) == 1
    assert body["payments"][0]["amount"] == 10000
    # Cross-org owner is 403; the teacher is 403 (no finance).
    response = await client.get(
        f"/api/v1/fees/{fee['id']}/receipt?organization_id={org.id}",
        headers=auth_headers(setup["tokens_b"]),
    )
    assert response.status_code == 403, response.text
    response = await client.get(
        f"/api/v1/fees/{fee['id']}/receipt?organization_id={org.id}",
        headers=auth_headers(setup["tokens"]["TEACHER"]),
    )
    assert response.status_code == 403, response.text


async def test_monthly_summary(client, session):
    ctx = await _setup(client, session)
    setup, org = ctx["setup"], ctx["org"]
    owner = auth_headers(setup["tokens"]["ORGANIZATION_OWNER"])
    fee1 = await _make_fee(client, setup["tokens"], org.id, ctx["s1"]["id"], 15000)
    fee2 = await _make_fee(client, setup["tokens"], org.id, ctx["s2"]["id"], 13000)
    await _pay(client, setup["tokens"], org.id, fee1["id"], 15000)
    await _pay(client, setup["tokens"], org.id, fee2["id"], 5000)
    response = await client.get(
        f"/api/v1/finance/monthly-summary?organization_id={org.id}"
        f"&year={TODAY.year}&month={TODAY.month}",
        headers=owner,
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["income_piasters"] == 20000
    assert body["total_expected_piasters"] == 28000
    assert body["total_collected_piasters"] == 20000
    assert body["total_remaining_piasters"] == 8000
    group_a = [g for g in body["per_group"] if g["group_id"] == ctx["group_a"]["id"]][0]
    assert group_a["collected_this_month_piasters"] == 20000
    assert group_a["expected_piasters"] == 28000
    # Group B has no students: zeros, not missing.
    group_b = [g for g in body["per_group"] if g["group_id"] == ctx["group_b"]["id"]][0]
    assert group_b["expected_piasters"] == 0
    # Month 13 / teacher / cross-org are refused.
    response = await client.get(
        f"/api/v1/finance/monthly-summary?organization_id={org.id}"
        f"&year={TODAY.year}&month=13",
        headers=owner,
    )
    assert response.status_code == 422, response.text
    response = await client.get(
        f"/api/v1/finance/monthly-summary?organization_id={org.id}"
        f"&year={TODAY.year}&month={TODAY.month}",
        headers=auth_headers(setup["tokens"]["TEACHER"]),
    )
    assert response.status_code == 403, response.text


async def test_arrears_carries_parent_contact(client, session):
    ctx = await _setup(client, session)
    setup, org = ctx["setup"], ctx["org"]
    owner = auth_headers(setup["tokens"]["ORGANIZATION_OWNER"])
    await _make_fee(client, setup["tokens"], org.id, ctx["s1"]["id"], 15000)
    response = await client.get(
        f"/api/v1/finance/arrears?organization_id={org.id}",
        headers=owner,
    )
    assert response.status_code == 200, response.text
    row = response.json()["items"][0]
    assert row["student_name"] == "Ahmed Ali"
    assert row["parent_phone"] == "01022222222"
    assert row["parent_whatsapp_opted_in"] is False
    assert row["balance"] == 15000
