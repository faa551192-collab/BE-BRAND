"""Student import (Excel/CSV) and export (Phase 6) —
PRODUCT_REQUIREMENTS.md MVP scope items 5 and 13, API_SPECIFICATION.md §2.

- Import: OWNER/ADMIN only; CSV and .xlsx; atomic (one bad row rejects
  the whole file and nothing is created); per-row errors with row
  numbers; missing required columns, unknown file type, empty file,
  oversize file all 422; teacher/assistant 403.
- Export: CSV download with the same role scoping and filters as the
  list endpoint; teacher sees only own-group students; cross-org
  export leaks nothing.
"""

import io
import uuid

import openpyxl

from tests.helpers import (
    auth_headers,
    client,  # noqa: F401
    make_group_via_api,
    make_student_via_api,
    org_with_roles,
    _reset_rate_limiter,  # noqa: F401
)


def _csv_bytes(rows: list[list[str]]) -> bytes:
    text = "\n".join(",".join(row) for row in rows)
    return text.encode("utf-8")


def _xlsx_bytes(rows: list[list]) -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    for row in rows:
        ws.append(row)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _import_url(org_id: uuid.UUID) -> str:
    return f"/api/v1/students/import?organization_id={org_id}"


def _export_url(org_id: uuid.UUID) -> str:
    return f"/api/v1/students/export?organization_id={org_id}"


GOOD_CSV = _csv_bytes(
    [
        ["full_name", "grade_level", "phone", "parent_phone", "notes"],
        ["Ahmed Ali", "prep1", "01011111111", "01022222222", "good"],
        ["Mona Hassan", "prep2", "", "", ""],
    ]
)


# --- CSV import --------------------------------------------------------------

async def test_import_csv_success(client, session):
    setup = await org_with_roles(session, client)
    org = setup["org"]
    response = await client.post(
        _import_url(org.id),
        files={"file": ("students.csv", GOOD_CSV, "text/csv")},
        headers=auth_headers(setup["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["created"] == 2
    assert len(body["student_ids"]) == 2
    # The students are really there, with the right fields.
    response = await client.get(
        f"/api/v1/students?organization_id={org.id}",
        headers=auth_headers(setup["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert response.json()["total"] == 2
    names = {i["full_name"] for i in response.json()["items"]}
    assert names == {"Ahmed Ali", "Mona Hassan"}


async def test_import_csv_atomic_on_bad_row(client, session):
    setup = await org_with_roles(session, client)
    org = setup["org"]
    owner = setup["tokens"]["ORGANIZATION_OWNER"]
    bad = _csv_bytes(
        [
            ["full_name", "grade_level"],
            ["Good One", "prep1"],
            ["", "prep2"],
            ["Bad Grade", "prep9"],
        ]
    )
    response = await client.post(
        _import_url(org.id),
        files={"file": ("students.csv", bad, "text/csv")},
        headers=auth_headers(owner),
    )
    assert response.status_code == 422, response.text
    body = response.json()
    assert body["error"]["code"] == "validation_error"
    details = body["error"]["details"]
    assert {d["row"] for d in details} == {3, 4}
    assert {d["field"] for d in details} == {"full_name", "grade_level"}
    # Atomic: nothing was created, not even the valid first row.
    response = await client.get(
        f"/api/v1/students?organization_id={org.id}",
        headers=auth_headers(owner),
    )
    assert response.json()["total"] == 0


async def test_import_csv_missing_columns_and_bad_type(client, session):
    setup = await org_with_roles(session, client)
    org = setup["org"]
    owner = setup["tokens"]["ORGANIZATION_OWNER"]
    no_grade = _csv_bytes([["full_name"], ["Ahmed"]])
    response = await client.post(
        _import_url(org.id),
        files={"file": ("students.csv", no_grade, "text/csv")},
        headers=auth_headers(owner),
    )
    assert response.status_code == 422
    assert "grade_level" in response.json()["error"]["message"]
    response = await client.post(
        _import_url(org.id),
        files={"file": ("students.txt", b"hello", "text/plain")},
        headers=auth_headers(owner),
    )
    assert response.status_code == 422
    response = await client.post(
        _import_url(org.id),
        files={"file": ("empty.csv", b"", "text/csv")},
        headers=auth_headers(owner),
    )
    assert response.status_code == 422


async def test_import_forbidden_roles(client, session):
    setup = await org_with_roles(session, client)
    org = setup["org"]
    for role in ("TEACHER", "ASSISTANT", "PARENT", "STUDENT"):
        response = await client.post(
            _import_url(org.id),
            files={"file": ("students.csv", GOOD_CSV, "text/csv")},
            headers=auth_headers(setup["tokens"][role]),
        )
        assert response.status_code == 403, role
    # Cross-org owner cannot import into org A.
    response = await client.post(
        _import_url(org.id),
        files={"file": ("students.csv", GOOD_CSV, "text/csv")},
        headers=auth_headers(setup["tokens_b"]),
    )
    assert response.status_code == 403


# --- XLSX import ---------------------------------------------------------------

async def test_import_xlsx_success_and_atomic(client, session):
    setup = await org_with_roles(session, client)
    org = setup["org"]
    owner = setup["tokens"]["ORGANIZATION_OWNER"]
    good = _xlsx_bytes(
        [
            ["full_name", "grade_level", "phone"],
            ["Laila", "prep3", "01033333333"],
            ["Omar", "prep1", ""],
        ]
    )
    response = await client.post(
        _import_url(org.id),
        files={"file": ("students.xlsx", good, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        headers=auth_headers(owner),
    )
    assert response.status_code == 201, response.text
    assert response.json()["created"] == 2
    bad = _xlsx_bytes(
        [
            ["full_name", "grade_level"],
            ["Fine", "prep1"],
            ["Wrong", "prep7"],
        ]
    )
    response = await client.post(
        _import_url(org.id),
        files={"file": ("students.xlsx", bad, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        headers=auth_headers(owner),
    )
    assert response.status_code == 422
    # Still only the first two students.
    response = await client.get(
        f"/api/v1/students?organization_id={org.id}",
        headers=auth_headers(owner),
    )
    assert response.json()["total"] == 2


# --- export --------------------------------------------------------------------

async def test_export_csv_owner_and_filters(client, session):
    setup = await org_with_roles(session, client)
    org = setup["org"]
    owner = setup["tokens"]["ORGANIZATION_OWNER"]
    await make_student_via_api(
        client, setup["tokens"], org.id, full_name="Ahmed Ali", grade_level="prep1"
    )
    await make_student_via_api(
        client, setup["tokens"], org.id, full_name="Mona", grade_level="prep2"
    )
    response = await client.get(_export_url(org.id), headers=auth_headers(owner))
    assert response.status_code == 200, response.text
    assert "text/csv" in response.headers["content-type"]
    assert "attachment" in response.headers["content-disposition"]
    lines = response.text.strip().splitlines()
    assert lines[0] == "full_name,phone,parent_phone,grade_level,notes"
    assert len(lines) == 3
    assert any("Ahmed Ali" in line for line in lines)
    # Grade filter applies to the export too.
    response = await client.get(
        _export_url(org.id) + "&grade_level=prep2", headers=auth_headers(owner)
    )
    assert len(response.text.strip().splitlines()) == 2


async def test_export_csv_teacher_own_scope_and_cross_org(client, session):
    setup = await org_with_roles(session, client)
    org = setup["org"]
    teacher = setup["users"]["TEACHER"]
    group = await make_group_via_api(
        client, setup["tokens"], org.id, teacher_user_id=str(teacher.id)
    )
    s_mine = await make_student_via_api(client, setup["tokens"], org.id)
    s_other = await make_student_via_api(
        client, setup["tokens"], org.id, full_name="Other"
    )
    owner = setup["tokens"]["ORGANIZATION_OWNER"]
    response = await client.post(
        f"/api/v1/groups/{group['id']}/enrollments?organization_id={org.id}",
        json={"student_id": s_mine["id"]},
        headers=auth_headers(owner),
    )
    assert response.status_code == 201
    # Teacher export contains only their own-group student.
    response = await client.get(
        _export_url(org.id), headers=auth_headers(setup["tokens"]["TEACHER"])
    )
    assert response.status_code == 200
    assert "Ahmed Ali" in response.text
    assert "Other" not in response.text
    # Org B's owner exporting org A -> 403, and org B's export is empty.
    response = await client.get(
        _export_url(org.id), headers=auth_headers(setup["tokens_b"])
    )
    assert response.status_code == 403
    response = await client.get(
        _export_url(setup["org_b"].id), headers=auth_headers(setup["tokens_b"])
    )
    assert response.text.strip().splitlines() == [
        "full_name,phone,parent_phone,grade_level,notes"
    ]
    _ = s_other
