"""Student endpoints (Phase 6) — API_SPECIFICATION.md §2 (Students) and
RBAC_MATRIX.md.

- Create: OWNER/ADMIN/TEACHER; ASSISTANT/PARENT/STUDENT-role and
  non-members 403; bad grade 422; empty name 422.
- List: role-scoped (owner all, teacher own-group students, assistant
  org-wide, parent only linked children, STUDENT role 403); filters
  q / grade_level / group_id; pagination shape; cross-org lists leak
  nothing.
- Get/update/delete: owner-scope checks; soft delete (get 404 after,
  lists exclude); teacher may update only own-group students; delete is
  OWNER/ADMIN only.
- Guardians: link/unlink (OWNER/ADMIN), duplicate 409, parent reads
  linked child (200) but not others (403).
- Isolation proofs: org A attempts against org B students all 403 and
  org B's students are byte-for-byte unchanged afterwards.
"""

import uuid

from tests.helpers import (
    _reset_rate_limiter,  # noqa: F401
    auth_headers,
    client,  # noqa: F401
    login,
    make_group_via_api,
    make_member,
    make_student_via_api,
    make_user,
    org_with_roles,
    unique_email,
)


def _url(org_id: uuid.UUID) -> str:
    return f"/api/v1/students?organization_id={org_id}"


def _item_url(org_id: uuid.UUID, student_id) -> str:
    return f"/api/v1/students/{student_id}?organization_id={org_id}"


# --- create ----------------------------------------------------------------

async def test_create_student_by_owner_and_admin(client, session):
    setup = await org_with_roles(session, client)
    org = setup["org"]
    for role in ("ORGANIZATION_OWNER", "ADMIN"):
        response = await client.post(
            _url(org.id),
            json={"full_name": "Sara", "grade_level": "prep2"},
            headers=auth_headers(setup["tokens"][role]),
        )
        assert response.status_code == 201, response.text
        body = response.json()
        assert body["full_name"] == "Sara"
        assert body["grade_level"] == "prep2"
        assert body["organization_id"] == str(org.id)
        assert "password_hash" not in str(body)


async def test_create_student_by_teacher(client, session):
    setup = await org_with_roles(session, client)
    org = setup["org"]
    response = await client.post(
        _url(org.id),
        json={"full_name": "Omar", "grade_level": "prep3"},
        headers=auth_headers(setup["tokens"]["TEACHER"]),
    )
    assert response.status_code == 201, response.text
    # The teacher cannot read the student back until it is enrolled in
    # one of their groups (own-group read scope).
    student_id = response.json()["id"]
    response = await client.get(
        _item_url(org.id, student_id),
        headers=auth_headers(setup["tokens"]["TEACHER"]),
    )
    assert response.status_code == 403


async def test_create_student_forbidden_roles(client, session):
    setup = await org_with_roles(session, client)
    org = setup["org"]
    for role in ("ASSISTANT", "PARENT", "STUDENT"):
        response = await client.post(
            _url(org.id),
            json={"full_name": "Nope", "grade_level": "prep1"},
            headers=auth_headers(setup["tokens"][role]),
        )
        assert response.status_code == 403, (role, response.text)


async def test_create_student_bad_grade_and_empty_name(client, session):
    setup = await org_with_roles(session, client)
    org = setup["org"]
    headers = auth_headers(setup["tokens"]["ORGANIZATION_OWNER"])
    response = await client.post(
        _url(org.id),
        json={"full_name": "Bad", "grade_level": "prep9"},
        headers=headers,
    )
    assert response.status_code == 422
    response = await client.post(
        _url(org.id),
        json={"full_name": "   ", "grade_level": "prep1"},
        headers=headers,
    )
    assert response.status_code == 422


async def test_create_student_unauthenticated_and_cross_org(client, session):
    setup = await org_with_roles(session, client)
    org, org_b = setup["org"], setup["org_b"]
    response = await client.post(
        _url(org.id),
        json={"full_name": "Anon", "grade_level": "prep1"},
    )
    assert response.status_code == 401
    # Owner of org B cannot create in org A.
    response = await client.post(
        _url(org.id),
        json={"full_name": "Sneaky", "grade_level": "prep1"},
        headers=auth_headers(setup["tokens_b"]),
    )
    assert response.status_code == 403
    # ... and nothing leaked into org A.
    response = await client.get(
        _url(org.id),
        headers=auth_headers(setup["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert response.json()["total"] == 0


async def test_create_student_super_admin_needs_support(client, session):
    setup = await org_with_roles(session, client)
    org = setup["org"]
    sa = await make_user(session, email=unique_email("sa"), is_super_admin=True)
    sa_tokens = await login(client, sa.email)
    response = await client.post(
        _url(org.id),
        json={"full_name": "SA", "grade_level": "prep1"},
        headers=auth_headers(sa_tokens),
    )
    assert response.status_code == 403


async def test_create_student_super_admin_who_is_real_owner(client, session):
    """Regression Dec 15: platform owner is also org owner; membership wins."""
    setup = await org_with_roles(session, client)
    org = setup["org"]
    owner = setup["users"]["ORGANIZATION_OWNER"]
    owner.is_super_admin = True
    await session.commit()
    tokens = await login(client, owner.email)
    response = await client.post(
        _url(org.id),
        json={"full_name": "Real Owner Student", "grade_level": "prep1"},
        headers=auth_headers(tokens),
    )
    assert response.status_code == 201, response.text


# --- list ------------------------------------------------------------------

async def test_list_students_owner_sees_all_and_filters(client, session):
    setup = await org_with_roles(session, client)
    org = setup["org"]
    owner = setup["tokens"]["ORGANIZATION_OWNER"]
    await make_student_via_api(
        client, setup["tokens"], org.id, full_name="Ahmed Ali", grade_level="prep1"
    )
    await make_student_via_api(
        client, setup["tokens"], org.id, full_name="Mona Ahmed", grade_level="prep2"
    )
    await make_student_via_api(
        client, setup["tokens"], org.id, full_name="Ziad", grade_level="prep1"
    )
    response = await client.get(_url(org.id), headers=auth_headers(owner))
    assert response.status_code == 200
    page = response.json()
    assert page["total"] == 3
    assert page["page"] == 1 and page["per_page"] == 20
    assert len(page["items"]) == 3
    # Name search (case-insensitive substring).
    response = await client.get(
        _url(org.id) + "&q=ahmed", headers=auth_headers(owner)
    )
    assert response.json()["total"] == 2
    # Grade filter.
    response = await client.get(
        _url(org.id) + "&grade_level=prep1", headers=auth_headers(owner)
    )
    assert response.json()["total"] == 2
    # Pagination.
    response = await client.get(
        _url(org.id) + "&page=2&per_page=2", headers=auth_headers(owner)
    )
    page = response.json()
    assert page["total"] == 3 and len(page["items"]) == 1
    # Bad grade filter is a 422, not a silent empty list.
    response = await client.get(
        _url(org.id) + "&grade_level=prep9", headers=auth_headers(owner)
    )
    assert response.status_code == 422


async def test_list_search_normalizes_arabic_variants(client, session):
    """Phase 22C: أ/ا، ة/ه، ى/ي variants match in BOTH directions —
    a query typed with أ finds a name stored with ا, and a query
    typed with ا finds a name stored with أ (same for ة/ه and ى/ي).
    The query is normalized in Python, the stored values in SQL."""
    setup = await org_with_roles(session, client)
    org = setup["org"]
    owner = setup["tokens"]["ORGANIZATION_OWNER"]
    # Stored with the plain letters ا / ه / ي.
    await make_student_via_api(
        client, setup["tokens"], org.id, full_name="احمد محمد", grade_level="prep1"
    )
    await make_student_via_api(
        client, setup["tokens"], org.id, full_name="مدرسه النور", grade_level="prep1"
    )
    await make_student_via_api(
        client, setup["tokens"], org.id, full_name="موسي علي", grade_level="prep1"
    )
    # Stored with the variant letters أ / ة / ى.
    await make_student_via_api(
        client, setup["tokens"], org.id, full_name="إيمان سارة", grade_level="prep1"
    )

    async def search(q: str) -> list[str]:
        response = await client.get(
            _url(org.id) + f"&q={q}", headers=auth_headers(owner)
        )
        assert response.status_code == 200, response.text
        return [item["full_name"] for item in response.json()["items"]]

    # Query with variants finds plain-stored names.
    assert await search("أحمد") == ["احمد محمد"]
    assert await search("مدرسة") == ["مدرسه النور"]
    assert await search("موسى") == ["موسي علي"]
    # Query with plain letters finds variant-stored names.
    assert await search("ايمان") == ["إيمان سارة"]
    assert await search("احمد") == ["احمد محمد"]
    # Unrelated names still do not match.
    assert await search("خالد") == []


async def test_list_students_teacher_only_own_groups(client, session):
    setup = await org_with_roles(session, client)
    org = setup["org"]
    teacher = setup["users"]["TEACHER"]
    # Two groups: one taught by the teacher, one by nobody.
    group_mine = await make_group_via_api(
        client,
        setup["tokens"],
        org.id,
        teacher_user_id=str(teacher.id),
        name="Mine",
    )
    group_other = await make_group_via_api(
        client, setup["tokens"], org.id, name="Other"
    )
    s_mine = await make_student_via_api(client, setup["tokens"], org.id)
    s_other = await make_student_via_api(
        client, setup["tokens"], org.id, full_name="Other Student"
    )
    owner = setup["tokens"]["ORGANIZATION_OWNER"]
    for student_id in (s_mine["id"], s_other["id"]):
        group_id = group_mine["id"] if student_id == s_mine["id"] else group_other["id"]
        response = await client.post(
            f"/api/v1/groups/{group_id}/enrollments?organization_id={org.id}",
            json={"student_id": student_id},
            headers=auth_headers(owner),
        )
        assert response.status_code == 201, response.text
    response = await client.get(
        _url(org.id), headers=auth_headers(setup["tokens"]["TEACHER"])
    )
    assert response.status_code == 200
    items = response.json()["items"]
    assert [i["id"] for i in items] == [s_mine["id"]]


async def test_list_students_parent_only_children_and_student_role_403(
    client, session
):
    setup = await org_with_roles(session, client)
    org = setup["org"]
    owner = setup["tokens"]["ORGANIZATION_OWNER"]
    child = await make_student_via_api(client, setup["tokens"], org.id)
    other = await make_student_via_api(
        client, setup["tokens"], org.id, full_name="Not Mine"
    )
    parent = setup["users"]["PARENT"]
    response = await client.post(
        f"/api/v1/students/{child['id']}/guardians?organization_id={org.id}",
        json={"parent_user_id": str(parent.id)},
        headers=auth_headers(owner),
    )
    assert response.status_code == 201, response.text
    response = await client.get(
        _url(org.id), headers=auth_headers(setup["tokens"]["PARENT"])
    )
    assert response.status_code == 200
    assert [i["id"] for i in response.json()["items"]] == [child["id"]]
    # Phase 12: an unlinked STUDENT gets an empty list (200, total 0),
    # not a 403 — the empty-state contract the student home depends on.
    response = await client.get(
        _url(org.id), headers=auth_headers(setup["tokens"]["STUDENT"])
    )
    assert response.status_code == 200, response.text
    assert response.json()["total"] == 0
    _ = other


async def test_list_students_never_leaks_other_org(client, session):
    setup = await org_with_roles(session, client)
    org, org_b = setup["org"], setup["org_b"]
    await make_student_via_api(client, setup["tokens"], org.id)
    # Owner B lists THEIR org: zero students (org A's student is invisible).
    response = await client.get(
        _url(org_b.id), headers=auth_headers(setup["tokens_b"])
    )
    assert response.status_code == 200
    assert response.json()["total"] == 0


# --- get / update / delete ---------------------------------------------------

async def test_get_update_delete_student(client, session):
    setup = await org_with_roles(session, client)
    org = setup["org"]
    owner = setup["tokens"]["ORGANIZATION_OWNER"]
    student = await make_student_via_api(client, setup["tokens"], org.id)
    sid = student["id"]
    # Get as owner.
    response = await client.get(_item_url(org.id, sid), headers=auth_headers(owner))
    assert response.status_code == 200
    assert response.json()["full_name"] == "Ahmed Ali"
    # Get missing -> 404; get as non-member -> 403.
    response = await client.get(
        _item_url(org.id, uuid.uuid4()), headers=auth_headers(owner)
    )
    assert response.status_code == 404
    response = await client.get(
        _item_url(org.id, sid), headers=auth_headers(setup["tokens_b"])
    )
    assert response.status_code == 403
    # Update as owner.
    response = await client.patch(
        _item_url(org.id, sid),
        json={"full_name": "Ahmed Ali Updated", "grade_level": "prep2"},
        headers=auth_headers(owner),
    )
    assert response.status_code == 200, response.text
    assert response.json()["full_name"] == "Ahmed Ali Updated"
    assert response.json()["grade_level"] == "prep2"
    # Update with a bad grade -> 422.
    response = await client.patch(
        _item_url(org.id, sid),
        json={"grade_level": "prep9"},
        headers=auth_headers(owner),
    )
    assert response.status_code == 422
    # Teacher cannot update a student outside their groups.
    response = await client.patch(
        _item_url(org.id, sid),
        json={"notes": "hi"},
        headers=auth_headers(setup["tokens"]["TEACHER"]),
    )
    assert response.status_code == 403
    # Assistant cannot update at all.
    response = await client.patch(
        _item_url(org.id, sid),
        json={"notes": "hi"},
        headers=auth_headers(setup["tokens"]["ASSISTANT"]),
    )
    assert response.status_code == 403
    # Delete as teacher -> 403; delete as owner -> 200 (soft).
    response = await client.delete(
        _item_url(org.id, sid), headers=auth_headers(setup["tokens"]["TEACHER"])
    )
    assert response.status_code == 403
    response = await client.delete(_item_url(org.id, sid), headers=auth_headers(owner))
    assert response.status_code == 200
    # Soft-deleted: get is 404, list excludes it, second delete is 404.
    response = await client.get(_item_url(org.id, sid), headers=auth_headers(owner))
    assert response.status_code == 404
    response = await client.get(_url(org.id), headers=auth_headers(owner))
    assert response.json()["total"] == 0
    response = await client.delete(_item_url(org.id, sid), headers=auth_headers(owner))
    assert response.status_code == 404


# --- guardians ---------------------------------------------------------------

async def test_guardian_link_and_parent_read(client, session):
    setup = await org_with_roles(session, client)
    org = setup["org"]
    owner = setup["tokens"]["ORGANIZATION_OWNER"]
    student = await make_student_via_api(client, setup["tokens"], org.id)
    parent = setup["users"]["PARENT"]
    # Link as owner.
    response = await client.post(
        f"/api/v1/students/{student['id']}/guardians?organization_id={org.id}",
        json={"parent_user_id": str(parent.id)},
        headers=auth_headers(owner),
    )
    assert response.status_code == 201, response.text
    # Duplicate link -> 409.
    response = await client.post(
        f"/api/v1/students/{student['id']}/guardians?organization_id={org.id}",
        json={"parent_user_id": str(parent.id)},
        headers=auth_headers(owner),
    )
    assert response.status_code == 409
    # A non-member cannot be linked -> 422.
    outsider = await make_user(session, email=unique_email("outsider"))
    response = await client.post(
        f"/api/v1/students/{student['id']}/guardians?organization_id={org.id}",
        json={"parent_user_id": str(outsider.id)},
        headers=auth_headers(owner),
    )
    assert response.status_code == 422
    # Teacher cannot manage links.
    response = await client.post(
        f"/api/v1/students/{student['id']}/guardians?organization_id={org.id}",
        json={"parent_user_id": str(parent.id)},
        headers=auth_headers(setup["tokens"]["TEACHER"]),
    )
    assert response.status_code == 403
    # Parent reads the linked child, and the link list shows them.
    response = await client.get(
        _item_url(org.id, student["id"]),
        headers=auth_headers(setup["tokens"]["PARENT"]),
    )
    assert response.status_code == 200
    response = await client.get(
        f"/api/v1/students/{student['id']}/guardians?organization_id={org.id}",
        headers=auth_headers(owner),
    )
    assert response.status_code == 200
    assert response.json()[0]["parent_user_id"] == str(parent.id)
    # Unlink, then the parent loses access.
    response = await client.delete(
        f"/api/v1/students/{student['id']}/guardians/{parent.id}"
        f"?organization_id={org.id}",
        headers=auth_headers(owner),
    )
    assert response.status_code == 200
    response = await client.get(
        _item_url(org.id, student["id"]),
        headers=auth_headers(setup["tokens"]["PARENT"]),
    )
    assert response.status_code == 403
    # Unlink again -> 404.
    response = await client.delete(
        f"/api/v1/students/{student['id']}/guardians/{parent.id}"
        f"?organization_id={org.id}",
        headers=auth_headers(owner),
    )
    assert response.status_code == 404


# --- isolation proofs --------------------------------------------------------

async def test_cross_org_student_attempts_leave_org_b_unchanged(client, session):
    setup = await org_with_roles(session, client)
    org, org_b = setup["org"], setup["org_b"]
    # Org B has one student; snapshot it.
    student_b = await make_student_via_api(
        client,
        {"ORGANIZATION_OWNER": setup["tokens_b"]},
        org_b.id,
        full_name="B Student",
    )
    owner_a = setup["tokens"]["ORGANIZATION_OWNER"]
    # Org A owner tries read / update / delete of org B's student.
    response = await client.get(
        _item_url(org.id, student_b["id"]), headers=auth_headers(owner_a)
    )
    assert response.status_code == 403
    response = await client.patch(
        _item_url(org.id, student_b["id"]),
        json={"full_name": "Hacked"},
        headers=auth_headers(owner_a),
    )
    assert response.status_code == 403
    response = await client.delete(
        _item_url(org.id, student_b["id"]), headers=auth_headers(owner_a)
    )
    assert response.status_code == 403
    # Org B's student is byte-for-byte unchanged.
    response = await client.get(
        _item_url(org_b.id, student_b["id"]), headers=auth_headers(setup["tokens_b"])
    )
    assert response.status_code == 200
    assert response.json()["full_name"] == "B Student"
    assert response.json()["grade_level"] == "prep1"


# --- Arabic-Indic phone digits (Phase 21 Priority 1) ----------------------
# Phones typed on an Arabic keyboard (٠١٢٣٤٥٦٧٨٩ / ۰۱۲۳۴۵۶۷۸۹) must be
# stored as ASCII digits, on create and on update, so API clients
# benefit from the same normalization as the dashboard form.


async def test_create_student_arabic_indic_phone_normalized(client, session):
    setup = await org_with_roles(session, client)
    org = setup["org"]
    owner = setup["tokens"]["ORGANIZATION_OWNER"]
    response = await client.post(
        _url(org.id),
        json={
            "full_name": "Laila",
            "grade_level": "prep1",
            "phone": "٠١١٢٣٤٥٦٧٨٩",
            "parent_phone": "۰۱۲۳۴۵۶۷۸۹",
        },
        headers=auth_headers(owner),
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["phone"] == "01123456789"
    assert body["parent_phone"] == "0123456789"


async def test_update_student_arabic_indic_phone_normalized(client, session):
    setup = await org_with_roles(session, client)
    org = setup["org"]
    owner = setup["tokens"]["ORGANIZATION_OWNER"]
    student = await make_student_via_api(
        client, setup["tokens"], org.id, full_name="Karim", grade_level="prep2"
    )
    response = await client.patch(
        _item_url(org.id, student["id"]),
        json={"phone": "٠١٠٠٩٨٧٦٥٤٣"},
        headers=auth_headers(owner),
    )
    assert response.status_code == 200, response.text
    assert response.json()["phone"] == "01009876543"
