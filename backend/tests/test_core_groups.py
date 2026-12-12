"""Group + enrollment endpoints (Phase 6) — API_SPECIFICATION.md §2
(Groups) and RBAC_MATRIX.md.

- Create: OWNER/ADMIN/TEACHER (own only); a teacher cannot create a
  group for another teacher; the teacher must be a TEACHER member of
  the org (422 otherwise); ASSISTANT 403.
- List/get: owner all, teacher own only, assistant read-only org-wide,
  parent/student 403; student_count is live.
- Update: owner/admin any; teacher own only and cannot reassign the
  teacher; cross-org 403.
- Delete: OWNER/ADMIN only; soft; blocked 409 while students are
  enrolled; already-deleted 404.
- Enrollments: add (201, duplicate 409, cross-org student/group 403,
  teacher own-group only, assistant allowed), roster (excludes
  soft-deleted students), remove (200, missing 404).
- Isolation proofs: org A attempts against org B groups/enrollments
  all 403 and org B's data is unchanged.
"""

import uuid

from tests.helpers import (
    auth_headers,
    client,  # noqa: F401
    login,
    make_group_via_api,
    make_student_via_api,
    org_with_roles,
    _reset_rate_limiter,  # noqa: F401
)


def _url(org_id: uuid.UUID) -> str:
    return f"/api/v1/groups?organization_id={org_id}"


def _item_url(org_id: uuid.UUID, group_id) -> str:
    return f"/api/v1/groups/{group_id}?organization_id={org_id}"


def _enroll_url(org_id: uuid.UUID, group_id) -> str:
    return f"/api/v1/groups/{group_id}/enrollments?organization_id={org_id}"


# --- create ----------------------------------------------------------------

async def test_create_group_owner_admin_teacher(client, session):
    setup = await org_with_roles(session, client)
    org = setup["org"]
    teacher = setup["users"]["TEACHER"]
    # Owner assigns a teacher.
    response = await client.post(
        _url(org.id),
        json={
            "name": "Prep 2 — Sunday",
            "grade_level": "prep2",
            "teacher_user_id": str(teacher.id),
        },
        headers=auth_headers(setup["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["teacher_user_id"] == str(teacher.id)
    assert body["student_count"] == 0
    # Admin creates an unassigned group.
    response = await client.post(
        _url(org.id),
        json={"name": "Open", "grade_level": "prep1"},
        headers=auth_headers(setup["tokens"]["ADMIN"]),
    )
    assert response.status_code == 201
    assert response.json()["teacher_user_id"] is None
    # Teacher creates their own group (teacher forced to caller).
    response = await client.post(
        _url(org.id),
        json={"name": "My Class", "grade_level": "prep3"},
        headers=auth_headers(setup["tokens"]["TEACHER"]),
    )
    assert response.status_code == 201
    assert response.json()["teacher_user_id"] == str(teacher.id)


async def test_create_group_teacher_for_another_teacher_forbidden(client, session):
    setup = await org_with_roles(session, client)
    org = setup["org"]
    admin = setup["users"]["ADMIN"]
    response = await client.post(
        _url(org.id),
        json={
            "name": "Sneaky",
            "grade_level": "prep1",
            "teacher_user_id": str(admin.id),
        },
        headers=auth_headers(setup["tokens"]["TEACHER"]),
    )
    assert response.status_code == 403


async def test_create_group_bad_teacher_and_forbidden_roles(client, session):
    setup = await org_with_roles(session, client)
    org = setup["org"]
    owner = setup["tokens"]["ORGANIZATION_OWNER"]
    admin_user = setup["users"]["ADMIN"]
    # An ADMIN is not a TEACHER member -> 422.
    response = await client.post(
        _url(org.id),
        json={
            "name": "Bad",
            "grade_level": "prep1",
            "teacher_user_id": str(admin_user.id),
        },
        headers=auth_headers(owner),
    )
    assert response.status_code == 422
    # A missing user -> 404.
    response = await client.post(
        _url(org.id),
        json={
            "name": "Bad",
            "grade_level": "prep1",
            "teacher_user_id": str(uuid.uuid4()),
        },
        headers=auth_headers(owner),
    )
    assert response.status_code == 404
    # Assistant / parent / student-role cannot create.
    for role in ("ASSISTANT", "PARENT", "STUDENT"):
        response = await client.post(
            _url(org.id),
            json={"name": "Nope", "grade_level": "prep1"},
            headers=auth_headers(setup["tokens"][role]),
        )
        assert response.status_code == 403, role
    # Bad grade -> 422.
    response = await client.post(
        _url(org.id),
        json={"name": "Bad", "grade_level": "prep9"},
        headers=auth_headers(owner),
    )
    assert response.status_code == 422


# --- list / get --------------------------------------------------------------

async def test_list_and_get_groups_scoped(client, session):
    setup = await org_with_roles(session, client)
    org = setup["org"]
    teacher = setup["users"]["TEACHER"]
    mine = await make_group_via_api(
        client, setup["tokens"], org.id,
        teacher_user_id=str(teacher.id), name="Mine",
    )
    other = await make_group_via_api(
        client, setup["tokens"], org.id, name="Other"
    )
    # Owner sees both; teacher sees only their own; assistant sees both
    # read-only; parent and student-role see none (403).
    response = await client.get(
        _url(org.id), headers=auth_headers(setup["tokens"]["ORGANIZATION_OWNER"])
    )
    assert response.json()["total"] == 2
    response = await client.get(
        _url(org.id), headers=auth_headers(setup["tokens"]["TEACHER"])
    )
    assert [g["id"] for g in response.json()["items"]] == [mine["id"]]
    response = await client.get(
        _url(org.id), headers=auth_headers(setup["tokens"]["ASSISTANT"])
    )
    assert response.json()["total"] == 2
    # Phase 12: a parent with no linked children and an unlinked
    # student get empty lists (200, total 0), not a 403.
    for role in ("PARENT", "STUDENT"):
        response = await client.get(
            _url(org.id), headers=auth_headers(setup["tokens"][role])
        )
        assert response.status_code == 200, role
        assert response.json()["total"] == 0, role
    # Get: teacher own 200, other group 403; cross-org 403; missing 404.
    response = await client.get(
        _item_url(org.id, mine["id"]),
        headers=auth_headers(setup["tokens"]["TEACHER"]),
    )
    assert response.status_code == 200
    assert response.json()["student_count"] == 0
    response = await client.get(
        _item_url(org.id, other["id"]),
        headers=auth_headers(setup["tokens"]["TEACHER"]),
    )
    assert response.status_code == 403
    response = await client.get(
        _item_url(org.id, mine["id"]), headers=auth_headers(setup["tokens_b"])
    )
    assert response.status_code == 403
    response = await client.get(
        _item_url(org.id, uuid.uuid4()),
        headers=auth_headers(setup["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 404
    # Grade filter + name search.
    response = await client.get(
        _url(org.id) + "&q=mine",
        headers=auth_headers(setup["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert response.json()["total"] == 1


# --- update / delete -----------------------------------------------------------

async def test_update_group(client, session):
    setup = await org_with_roles(session, client)
    org = setup["org"]
    teacher = setup["users"]["TEACHER"]
    group = await make_group_via_api(
        client, setup["tokens"], org.id,
        teacher_user_id=str(teacher.id), name="Old",
    )
    owner = setup["tokens"]["ORGANIZATION_OWNER"]
    # Owner renames and reassigns (to the same teacher).
    response = await client.patch(
        _item_url(org.id, group["id"]),
        json={"name": "New", "schedule_note": "Sat 4pm"},
        headers=auth_headers(owner),
    )
    assert response.status_code == 200, response.text
    assert response.json()["name"] == "New"
    assert response.json()["schedule_note"] == "Sat 4pm"
    # Teacher updates their own group (name only).
    response = await client.patch(
        _item_url(org.id, group["id"]),
        json={"name": "Mine Now"},
        headers=auth_headers(setup["tokens"]["TEACHER"]),
    )
    assert response.status_code == 200
    # Teacher cannot reassign the teacher.
    response = await client.patch(
        _item_url(org.id, group["id"]),
        json={"teacher_user_id": str(setup["users"]["ADMIN"].id)},
        headers=auth_headers(setup["tokens"]["TEACHER"]),
    )
    assert response.status_code == 403
    # Assistant cannot update.
    response = await client.patch(
        _item_url(org.id, group["id"]),
        json={"name": "Nope"},
        headers=auth_headers(setup["tokens"]["ASSISTANT"]),
    )
    assert response.status_code == 403


async def test_delete_group_cascade_owner_typed_confirm(client, session):
    """Retention (Dec 12): delete = hard cascade, OWNER only, typed
    exact-name confirmation. Enrolled students survive."""
    setup = await org_with_roles(session, client)
    org = setup["org"]
    owner = setup["tokens"]["ORGANIZATION_OWNER"]
    group = await make_group_via_api(
        client, setup["tokens"], org.id, name="Delete Me"
    )
    student = await make_student_via_api(client, setup["tokens"], org.id)
    response = await client.post(
        _enroll_url(org.id, group["id"]),
        json={"student_id": student["id"]},
        headers=auth_headers(owner),
    )
    assert response.status_code == 201
    # No confirmation / wrong name -> 422, group untouched.
    for payload in (None, {"confirm_name": "nope"}):
        response = await client.request(
            "DELETE", _item_url(org.id, group["id"]),
            json=payload, headers=auth_headers(owner),
        )
        assert response.status_code == 422, response.text
    # Teacher and ADMIN cannot delete at all (OWNER only).
    for role in ("TEACHER", "ADMIN"):
        response = await client.request(
            "DELETE", _item_url(org.id, group["id"]),
            json={"confirm_name": "Delete Me"},
            headers=auth_headers(setup["tokens"][role]),
        )
        assert response.status_code == 403, (role, response.text)
    # Owner + exact name -> cascade even while enrolled.
    response = await client.request(
        "DELETE", _item_url(org.id, group["id"]),
        json={"confirm_name": "Delete Me"},
        headers=auth_headers(owner),
    )
    assert response.status_code == 200, response.text
    assert response.json()["deleted_counts"]["group_enrollments"] == 1
    # Group gone; second delete 404; student survives.
    response = await client.get(
        _item_url(org.id, group["id"]), headers=auth_headers(owner)
    )
    assert response.status_code == 404
    response = await client.request(
        "DELETE", _item_url(org.id, group["id"]),
        json={"confirm_name": "Delete Me"},
        headers=auth_headers(owner),
    )
    assert response.status_code == 404
    response = await client.get(
        f"/api/v1/students/{student['id']}?organization_id={org.id}",
        headers=auth_headers(owner),
    )
    assert response.status_code == 200, response.text

# --- enrollments ---------------------------------------------------------------

async def test_enrollments_add_roster_remove(client, session):
    setup = await org_with_roles(session, client)
    org = setup["org"]
    teacher = setup["users"]["TEACHER"]
    group = await make_group_via_api(
        client, setup["tokens"], org.id, teacher_user_id=str(teacher.id)
    )
    s1 = await make_student_via_api(client, setup["tokens"], org.id)
    s2 = await make_student_via_api(
        client, setup["tokens"], org.id, full_name="Second"
    )
    owner = setup["tokens"]["ORGANIZATION_OWNER"]
    # Owner enrolls both.
    for student in (s1, s2):
        response = await client.post(
            _enroll_url(org.id, group["id"]),
            json={"student_id": student["id"]},
            headers=auth_headers(owner),
        )
        assert response.status_code == 201, response.text
    # Duplicate -> 409.
    response = await client.post(
        _enroll_url(org.id, group["id"]),
        json={"student_id": s1["id"]},
        headers=auth_headers(owner),
    )
    assert response.status_code == 409
    # Roster shows both, with student_count live on the group.
    response = await client.get(
        _enroll_url(org.id, group["id"]), headers=auth_headers(owner)
    )
    assert response.status_code == 200
    assert [r["student_id"] for r in response.json()] == [s1["id"], s2["id"]]
    response = await client.get(
        _item_url(org.id, group["id"]), headers=auth_headers(owner)
    )
    assert response.json()["student_count"] == 2
    # Teacher (own group) removes one; assistant can enroll too.
    response = await client.delete(
        f"/api/v1/groups/{group['id']}/enrollments/{s2['id']}"
        f"?organization_id={org.id}",
        headers=auth_headers(setup["tokens"]["TEACHER"]),
    )
    assert response.status_code == 200
    response = await client.post(
        _enroll_url(org.id, group["id"]),
        json={"student_id": s2["id"]},
        headers=auth_headers(setup["tokens"]["ASSISTANT"]),
    )
    assert response.status_code == 201
    # Removing a missing enrollment -> 404.
    response = await client.delete(
        f"/api/v1/groups/{group['id']}/enrollments/{uuid.uuid4()}"
        f"?organization_id={org.id}",
        headers=auth_headers(owner),
    )
    assert response.status_code == 404
    # Soft-deleting a student removes them from the roster.
    response = await client.delete(
        f"/api/v1/students/{s1['id']}?organization_id={org.id}",
        headers=auth_headers(owner),
    )
    assert response.status_code == 200
    response = await client.get(
        _enroll_url(org.id, group["id"]), headers=auth_headers(owner)
    )
    assert [r["student_id"] for r in response.json()] == [s2["id"]]


async def test_enrollment_scope_and_cross_org(client, session):
    setup = await org_with_roles(session, client)
    org, org_b = setup["org"], setup["org_b"]
    teacher = setup["users"]["TEACHER"]
    own_group = await make_group_via_api(
        client, setup["tokens"], org.id, teacher_user_id=str(teacher.id)
    )
    other_group = await make_group_via_api(
        client, setup["tokens"], org.id, name="Not Mine"
    )
    student = await make_student_via_api(client, setup["tokens"], org.id)
    # Teacher cannot enroll into a group they don't teach.
    response = await client.post(
        _enroll_url(org.id, other_group["id"]),
        json={"student_id": student["id"]},
        headers=auth_headers(setup["tokens"]["TEACHER"]),
    )
    assert response.status_code == 403
    # Parent cannot enroll anyone.
    response = await client.post(
        _enroll_url(org.id, own_group["id"]),
        json={"student_id": student["id"]},
        headers=auth_headers(setup["tokens"]["PARENT"]),
    )
    assert response.status_code == 403
    # Org B's owner cannot enroll org A's student into org A's group.
    response = await client.post(
        _enroll_url(org.id, own_group["id"]),
        json={"student_id": student["id"]},
        headers=auth_headers(setup["tokens_b"]),
    )
    assert response.status_code == 403
    # Enrolling a student from org B into org A's group -> 403.
    student_b = await make_student_via_api(
        client,
        {"ORGANIZATION_OWNER": setup["tokens_b"]},
        org_b.id,
        full_name="B Student",
    )
    response = await client.post(
        _enroll_url(org.id, own_group["id"]),
        json={"student_id": student_b["id"]},
        headers=auth_headers(setup["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 403


# --- isolation proofs ----------------------------------------------------------

async def test_cross_org_group_attempts_leave_org_b_unchanged(client, session):
    setup = await org_with_roles(session, client)
    org, org_b = setup["org"], setup["org_b"]
    group_b = await make_group_via_api(
        client,
        {"ORGANIZATION_OWNER": setup["tokens_b"]},
        org_b.id,
        name="B Group",
    )
    owner_a = setup["tokens"]["ORGANIZATION_OWNER"]
    # Org A owner tries read / update / delete of org B's group.
    response = await client.get(
        _item_url(org.id, group_b["id"]), headers=auth_headers(owner_a)
    )
    assert response.status_code == 403
    response = await client.patch(
        _item_url(org.id, group_b["id"]),
        json={"name": "Hacked"},
        headers=auth_headers(owner_a),
    )
    assert response.status_code == 403
    response = await client.delete(
        _item_url(org.id, group_b["id"]), headers=auth_headers(owner_a)
    )
    assert response.status_code == 403
    # Org B's group is unchanged.
    response = await client.get(
        _item_url(org_b.id, group_b["id"]), headers=auth_headers(setup["tokens_b"])
    )
    assert response.status_code == 200
    assert response.json()["name"] == "B Group"
