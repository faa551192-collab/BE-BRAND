"""Gap wave homework (owner spec Dec 12).

- Student submits MULTIPLE photos/PDF (append, cap 10), deletes own
  file before marking; marked submission is final.
- Teacher mark exactly pass (ناجح ويعدي) / fail (فاشل), incl. a
  non-submitter (fail = not solved); invalid mark 422; assistant /
  student / parent / other-group teacher / org B cannot mark.
- Roster: whole group student->files, derived states
  submitted_pending/pass/fail/missing + counts; student/parent 403.
- «بلّغ ولي الأمر»: fail/missing only; in-app parent notification +
  wa.me link with homework name + result; pass/pending 422.
- Per-file inline/download auth scope (parent linked child only,
  student own only, org B 403); student/parent see own mark.
"""

import uuid
from datetime import date, timedelta
from urllib.parse import unquote

import pytest
from sqlalchemy import select

from app.models import Notification
from tests.helpers import (
    auth_headers,
    client,  # noqa: F401
    login,  # noqa: F401
    make_group_via_api,
    make_member,
    make_student_via_api,
    make_user,
    org_with_roles,
    unique_email,
    _reset_rate_limiter,  # noqa: F401
)

JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 64 + b"\xff\xd9"
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
PDF = b"%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF\n"


def _future() -> str:
    return (date.today() + timedelta(days=7)).isoformat()


async def _setup(client, session):
    """Org, group (teacher) with 3 students; s1 linked to STUDENT
    user + PARENT guardian; teacher2 owns another group."""
    setup = await org_with_roles(session, client)
    org, tokens = setup["org"], setup["tokens"]
    teacher2 = await make_user(session, email=unique_email("teacher2"))
    await make_member(session, org=org, user=teacher2, role="TEACHER")
    setup["tokens2"] = await login(client, teacher2.email)
    group = await make_group_via_api(
        client, tokens, org.id,
        teacher_user_id=str(setup["users"]["TEACHER"].id),
    )
    students = []
    for name in ("Ahmed Ali", "Sara Mohamed", "Omar Khaled"):
        student = await make_student_via_api(
            client, tokens, org.id, full_name=name,
            # Recorded WhatsApp consent for parent_phone: the
            # notify-parent wa.me link is opt-in gated.
            parent_whatsapp_opted_in=True,
        )
        r = await client.post(
            f"/api/v1/groups/{group['id']}/enrollments"
            f"?organization_id={org.id}",
            json={"student_id": student["id"]},
            headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
        )
        assert r.status_code == 201, r.text
        students.append(student)
    s1 = students[0]
    for path, payload in (
        (f"/api/v1/students/{s1['id']}/guardians",
         {"parent_user_id": str(setup["users"]["PARENT"].id)}),
        (f"/api/v1/students/{s1['id']}/student-link",
         {"user_id": str(setup["users"]["STUDENT"].id)}),
    ):
        r = await client.post(
            f"{path}?organization_id={org.id}", json=payload,
            headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
        )
        assert r.status_code == 201, r.text
    r = await client.post(
        f"/api/v1/homework?organization_id={org.id}",
        json={
            "group_id": group["id"], "title": "واجب الدرس الأول",
            "due_date": _future(), "total_marks": 10,
        },
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 201, r.text
    setup.update({"group": group, "students": students, "hw": r.json()})
    return setup


def _sub(setup, suffix=""):
    return (
        f"/api/v1/homework/{setup['hw']['id']}/submissions{suffix}"
        f"?organization_id={setup['org'].id}"
    )


async def _upload(client, setup, name, data, mime, role="STUDENT"):
    return await client.post(
        _sub(setup, "/file"),
        files={"file": (name, data, mime)},
        headers=auth_headers(setup["tokens"][role]),
    )


@pytest.mark.asyncio
async def test_multi_file_submit_append_delete_and_scope(session, client):
    setup = await _setup(client, session)
    tokens, org = setup["tokens"], setup["org"]
    s1, s2 = setup["students"][0], setup["students"][1]

    # Three pages append (photo, photo, PDF) — none replaces another.
    r = await _upload(client, setup, "page1.jpg", JPEG, "image/jpeg")
    assert r.status_code == 201, r.text
    assert len(r.json()["files"]) == 1
    assert r.json()["state"] == "submitted_pending"
    r = await _upload(client, setup, "page2.png", PNG, "image/png")
    assert r.status_code == 201, r.text
    r = await _upload(client, setup, "hw.pdf", PDF, "application/pdf")
    assert r.status_code == 201, r.text
    body = r.json()
    assert [f["original_name"] for f in body["files"]] == [
        "page1.jpg", "page2.png", "hw.pdf",
    ]
    assert body["file_available"] is True
    file_ids = [f["id"] for f in body["files"]]

    # Teacher views inline + downloads; parent (linked) too.
    for role in ("TEACHER", "PARENT", "STUDENT"):
        r = await client.get(
            _sub(setup, f"/{s1['id']}/files/{file_ids[0]}"),
            headers=auth_headers(tokens[role]),
        )
        assert r.status_code == 200, (role, r.text)
        assert r.content == JPEG
        assert r.headers["content-disposition"].startswith("inline")
    r = await client.get(
        _sub(setup, f"/{s1['id']}/files/{file_ids[2]}") + "&download=true",
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 200
    assert r.headers["content-disposition"].startswith("attachment")
    assert r.content == PDF

    # Student cannot read another student's file; org B cannot either.
    r = await client.get(
        _sub(setup, f"/{s2['id']}/files/{file_ids[0]}"),
        headers=auth_headers(tokens["STUDENT"]),
    )
    assert r.status_code in (403, 404)
    r = await client.get(
        f"/api/v1/homework/{setup['hw']['id']}/submissions/{s1['id']}"
        f"/files/{file_ids[0]}?organization_id={org.id}",
        headers=auth_headers(setup["tokens_b"]),
    )
    assert r.status_code == 403

    # Delete own wrong page; the rest stay.
    r = await client.delete(
        _sub(setup, f"/files/{file_ids[1]}"),
        headers=auth_headers(tokens["STUDENT"]),
    )
    assert r.status_code == 200, r.text
    assert [f["original_name"] for f in r.json()["files"]] == [
        "page1.jpg", "hw.pdf",
    ]
    # Teacher may not delete a student's file.
    r = await client.delete(
        _sub(setup, f"/files/{file_ids[0]}"),
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 403


@pytest.mark.asyncio
async def test_mark_pass_fail_missing_roster_and_notify(session, client):
    setup = await _setup(client, session)
    tokens = setup["tokens"]
    s1, s2, s3 = setup["students"]

    # s1 submits; s2/s3 never submit.
    r = await _upload(client, setup, "page1.jpg", JPEG, "image/jpeg")
    assert r.status_code == 201, r.text

    # Roster before marking: 1 pending, 2 missing (automatic).
    r = await client.get(
        f"/api/v1/homework/{setup['hw']['id']}/roster"
        f"?organization_id={setup['org'].id}",
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 200, r.text
    roster = r.json()
    assert roster["counts"] == {
        "submitted_pending": 1, "pass": 0, "fail": 0,
        "missing": 2, "total": 3,
    }
    states = {e["student_id"]: e["state"] for e in roster["students"]}
    assert states[s1["id"]] == "submitted_pending"
    assert states[s2["id"]] == "missing"
    entry = next(e for e in roster["students"]
                 if e["student_id"] == s1["id"])
    assert len(entry["submission"]["files"]) == 1
    assert entry["parent_phone"] == "01022222222"

    # Student/parent never see the whole-group roster.
    for role in ("STUDENT", "PARENT"):
        r = await client.get(
            f"/api/v1/homework/{setup['hw']['id']}/roster"
            f"?organization_id={setup['org'].id}",
            headers=auth_headers(tokens[role]),
        )
        assert r.status_code == 403, role

    # Mark s1 pass, s2 fail without any submission (not solved).
    r = await client.patch(
        _sub(setup, f"/{s1['id']}/mark"), json={"mark": "pass"},
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 200, r.text
    assert r.json()["mark"] == "pass" and r.json()["state"] == "pass"
    r = await client.patch(
        _sub(setup, f"/{s2['id']}/mark"),
        json={"mark": "fail", "feedback": "لم يحل الواجب"},
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 200, r.text
    assert r.json()["state"] == "fail"

    # Exactly two states: anything else is 422.
    r = await client.patch(
        _sub(setup, f"/{s3['id']}/mark"), json={"mark": "good"},
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 422

    # Assistant / student / other teacher / org B cannot mark.
    for headers in (
        auth_headers(tokens["ASSISTANT"]),
        auth_headers(tokens["STUDENT"]),
        auth_headers(setup["tokens2"]),
        auth_headers(setup["tokens_b"]),
    ):
        r = await client.patch(
            _sub(setup, f"/{s3['id']}/mark"), json={"mark": "fail"},
            headers=headers,
        )
        assert r.status_code == 403, r.text

    # Marked submission is final for the student.
    r = await _upload(client, setup, "late.jpg", JPEG, "image/jpeg")
    assert r.status_code == 422

    # Student sees own result; parent sees child's.
    for role in ("STUDENT", "PARENT"):
        r = await client.get(
            _sub(setup), headers=auth_headers(tokens[role])
        )
        assert r.status_code == 200, r.text
        items = r.json()["items"]
        assert len(items) == 1
        assert items[0]["mark"] == "pass"
        assert items[0]["state"] == "pass"

    # Counts after marking.
    r = await client.get(
        f"/api/v1/homework/{setup['hw']['id']}/roster"
        f"?organization_id={setup['org'].id}",
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.json()["counts"] == {
        "submitted_pending": 0, "pass": 1, "fail": 1,
        "missing": 1, "total": 3,
    }

    # Notify parent: pass is refused; fail + missing work.
    r = await client.post(
        _sub(setup, f"/{s1['id']}/notify-parent"),
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 422
    # s2 has no linked parent account: wa.me only, 0 in-app.
    r = await client.post(
        _sub(setup, f"/{s2['id']}/notify-parent"),
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["state"] == "fail"
    assert body["in_app_recipients"] == 0
    assert body["whatsapp_url"].startswith("https://wa.me/201022222222")
    assert "واجب الدرس الأول" in unquote(body["whatsapp_url"])
    assert "فاشل" in body["message"]

    # s3 missing: message says لم يسلّم; assistant cannot notify.
    r = await client.post(
        _sub(setup, f"/{s3['id']}/notify-parent"),
        headers=auth_headers(tokens["ASSISTANT"]),
    )
    assert r.status_code == 403
    r = await client.post(
        _sub(setup, f"/{s3['id']}/notify-parent"),
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 200, r.text
    assert r.json()["state"] == "missing"
    assert "لم يسلّم" in r.json()["message"]

    # In-app: fail s1 (re-mark) then notify -> parent account gets it.
    r = await client.patch(
        _sub(setup, f"/{s1['id']}/mark"), json={"mark": "fail"},
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 200, r.text
    r = await client.post(
        _sub(setup, f"/{s1['id']}/notify-parent"),
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 200, r.text
    assert r.json()["in_app_recipients"] == 1
    rows = (
        await session.execute(
            select(Notification).where(
                Notification.organization_id == setup["org"].id,
                Notification.user_id == setup["users"]["PARENT"].id,
                Notification.type == "homework_result",
            )
        )
    ).scalars().all()
    assert len(rows) == 1
    assert "واجب الدرس الأول" in rows[0].body
    assert "فاشل" in rows[0].body


@pytest.mark.asyncio
async def test_file_cap_and_bad_type(session, client):
    setup = await _setup(client, session)
    # Bad type still refused.
    r = await _upload(client, setup, "x.txt", b"hello", "text/plain")
    assert r.status_code == 422
    for i in range(10):
        r = await _upload(
            client, setup, f"p{i}.jpg", JPEG, "image/jpeg"
        )
        assert r.status_code == 201, (i, r.text)
    r = await _upload(client, setup, "p11.jpg", JPEG, "image/jpeg")
    assert r.status_code == 422
    assert len(r.json().get("files", [])) == 0  # error body, no files


@pytest.mark.asyncio
async def test_mark_unknown_student_404(session, client):
    setup = await _setup(client, session)
    r = await client.patch(
        _sub(setup, f"/{uuid.uuid4()}/mark"), json={"mark": "fail"},
        headers=auth_headers(setup["tokens"]["TEACHER"]),
    )
    assert r.status_code == 404
