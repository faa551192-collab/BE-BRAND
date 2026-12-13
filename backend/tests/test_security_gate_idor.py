"""Pre-launch security gate — Worker B: tenant isolation / IDOR.

Attack model: org A users (every role) try to READ and WRITE org B
resources by swapping IDs in the URL path, the ``organization_id``
query parameter, and request bodies. Same-org attacks: a parent of
child1 vs child2, a student vs another student. Plus expired/revoked
SUPER_ADMIN support grants, public org page / invite leaks, signed
video tokens, and RLS schema state.

Assumptions (Karpathy): 403/404 is the only acceptable answer for a
path-ID read/write against another org (never 200, never a body
containing the other org's marker data). For body-ID creates a 422
validation refusal is also acceptable ONLY if nothing was created.
List endpoints scoped to the caller's own org may return 200 but must
never contain org B rows/markers.

Note: the test DB user is a superuser, so PostgreSQL RLS is bypassed
in these runs — this proves the APPLICATION layer holds on its own.
"""

import uuid
from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy import select, text

from app.models import AuditLog, BackgroundJob, Notification
from tests.helpers import (
    auth_headers,
    client,  # noqa: F401  (fixture)
    login,
    make_branch,
    make_group_via_api,
    make_member,
    make_student_via_api,
    make_user,
    org_with_roles,
    unique_email,
    _reset_rate_limiter,  # noqa: F401  (autouse fixture)
)

BLOCKED = (403, 404)
MARK = "BSECRET"
ROLES = [
    "ORGANIZATION_OWNER",
    "ADMIN",
    "TEACHER",
    "ASSISTANT",
    "STUDENT",
    "PARENT",
]


async def _must(r, codes=(200, 201)):
    assert r.status_code in codes, r.text
    return r.json() if r.content else {}


async def _world(session, client):
    """Org A (all roles) + org B fully populated, marker-named data."""
    ctx = await org_with_roles(session, client)
    org_a, org_b = ctx["org"], ctx["org_b"]
    branch_a = await make_branch(session, org=org_a)
    branch_b = await make_branch(session, org=org_b)
    hb = auth_headers(ctx["tokens_b"])  # owner B
    tok_b = {"ORGANIZATION_OWNER": ctx["tokens_b"]}

    # Org A baseline data (for body-ID mix attacks).
    group_a = await make_group_via_api(client, ctx["tokens"], org_a.id)
    student_a = await make_student_via_api(
        client, ctx["tokens"], org_a.id, full_name="A Student"
    )

    # Org B extra users: teacher, student account, parent account.
    teacher_b = await make_user(session, email=unique_email("teacher-b"))
    await make_member(session, org=org_b, user=teacher_b, role="TEACHER")
    student_user_b = await make_user(session, email=unique_email("student-b"))
    await make_member(session, org=org_b, user=student_user_b, role="STUDENT")
    parent_b = await make_user(session, email=unique_email("parent-b"))
    await make_member(session, org=org_b, user=parent_b, role="PARENT")
    tokens_student_b = await login(client, student_user_b.email)

    group_b = await make_group_via_api(
        client, tok_b, org_b.id, name=f"{MARK} Group"
    )
    student_b = await make_student_via_api(
        client,
        tok_b,
        org_b.id,
        full_name=f"{MARK} Student",
        phone="01099990001",
        parent_phone="01099990002",
    )
    await _must(await client.post(
        f"/api/v1/groups/{group_b['id']}/enrollments?organization_id={org_b.id}",
        json={"student_id": student_b["id"]}, headers=hb))
    await _must(await client.post(
        f"/api/v1/students/{student_b['id']}/student-link"
        f"?organization_id={org_b.id}",
        json={"user_id": str(student_user_b.id)}, headers=hb))
    await _must(await client.post(
        f"/api/v1/students/{student_b['id']}/guardians"
        f"?organization_id={org_b.id}",
        json={"parent_user_id": str(parent_b.id)}, headers=hb))

    exam_b = await _must(await client.post(
        f"/api/v1/exams?organization_id={org_b.id}",
        json={
            "title": f"{MARK} Exam", "total_marks": 10,
            "group_id": group_b["id"], "mode": "mcq",
            "questions": [{
                "question_text": f"{MARK} question?",
                "options": ["x", "y"], "correct_option": 0,
            }],
        }, headers=hb))
    await _must(await client.post(
        f"/api/v1/exams/{exam_b['id']}/results?organization_id={org_b.id}",
        json={"results": [{"student_id": student_b["id"], "marks": 7}]},
        headers=hb))

    fee_b = await _must(await client.post(
        f"/api/v1/fees?organization_id={org_b.id}",
        json={"student_id": student_b["id"], "amount": 15000}, headers=hb))
    await _must(await client.post(
        f"/api/v1/fees/{fee_b['id']}/payments?organization_id={org_b.id}",
        json={"amount": 5000, "method": "cash"}, headers=hb))

    hw_b = await _must(await client.post(
        f"/api/v1/homework?organization_id={org_b.id}",
        json={"group_id": group_b["id"], "title": f"{MARK} HW",
              "total_marks": 10}, headers=hb))
    sub_b = await _must(await client.post(
        f"/api/v1/homework/{hw_b['id']}/submissions"
        f"?organization_id={org_b.id}",
        json={"content": f"{MARK} answer"},
        headers=auth_headers(tokens_student_b)))

    att = await _must(await client.post(
        f"/api/v1/attendance?organization_id={org_b.id}",
        json={"group_id": group_b["id"],
              "session_date": date.today().isoformat(),
              "records": [{"student_id": student_b["id"],
                           "status": "present"}]}, headers=hb))
    attendance_b = att[0]

    material_b = await _must(await client.post(
        f"/api/v1/learning-materials/link?organization_id={org_b.id}",
        json={"group_id": group_b["id"], "title": f"{MARK} Lesson",
              "source_type": "youtube",
              "source_url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"},
        headers=hb))

    draft_b = await _must(await client.post(
        f"/api/v1/revision-quizzes?organization_id={org_b.id}",
        json={"group_id": group_b["id"], "title": f"{MARK} Draft",
              "lesson_text": f"{MARK} lesson text"}, headers=hb))

    speaking_b = await _must(await client.post(
        f"/api/v1/speaking-tasks?organization_id={org_b.id}",
        json={"group_id": group_b["id"], "title": f"{MARK} Speaking"},
        headers=hb))

    note_b = await _must(await client.post(
        f"/api/v1/teacher/students/{student_b['id']}/notes"
        f"?organization_id={org_b.id}",
        json={"note": f"{MARK} note"}, headers=hb))

    invite_b = await _must(await client.post(
        f"/api/v1/teacher/invites?organization_id={org_b.id}",
        json={"group_id": group_b["id"], "student_id": student_b["id"]},
        headers=hb))

    send_at = datetime.now(timezone.utc) + timedelta(hours=3)
    msg_b = await _must(await client.post(
        f"/api/v1/scheduled-messages?organization_id={org_b.id}",
        json={"title": f"{MARK} msg", "body": f"{MARK} body",
              "send_at": send_at.isoformat(),
              "student_id": student_b["id"]}, headers=hb))

    now = datetime.now(timezone.utc)
    delegation_b = await _must(await client.post(
        f"/api/v1/smart/delegations?organization_id={org_b.id}",
        json={"group_id": group_b["id"],
              "substitute_user_id": str(teacher_b.id),
              "starts_at": (now - timedelta(hours=1)).isoformat(),
              "ends_at": (now + timedelta(days=1)).isoformat()},
        headers=hb))

    voice_b = await _must(await client.post(
        f"/api/v1/smart/voice-feedback?organization_id={org_b.id}"
        f"&homework_submission_id={sub_b['id']}",
        files={"file": ("n.webm", b"\x1aE\xdf\xa3" + MARK.encode(),
                        "audio/webm")},
        headers=hb))

    notif = Notification(
        organization_id=org_b.id, user_id=ctx["owner_b"].id,
        type="fee_due", title=f"{MARK} notif", body=f"{MARK} body",
        student_id=uuid.UUID(student_b["id"]),
    )
    session.add(notif)
    job = BackgroundJob(
        organization_id=org_b.id, requested_by_user_id=ctx["owner_b"].id,
        job_name="export_group_report_job", status="succeeded",
        payload={"group_id": group_b["id"]}, result={"x": MARK},
    )
    session.add(job)
    await session.commit()

    return {
        **ctx, "branch_a": branch_a, "branch_b": branch_b,
        "group_a": group_a, "student_a": student_a,
        "teacher_b": teacher_b, "student_user_b": student_user_b,
        "parent_b": parent_b, "group_b": group_b, "student_b": student_b,
        "exam_b": exam_b, "fee_b": fee_b, "hw_b": hw_b, "sub_b": sub_b,
        "attendance_b": attendance_b, "material_b": material_b,
        "draft_b": draft_b, "speaking_b": speaking_b, "note_b": note_b,
        "invite_b": invite_b, "msg_b": msg_b,
        "delegation_b": delegation_b, "voice_b": voice_b,
        "notif_b": notif, "job_b": job, "hb": hb,
    }


def _path_id_gets(w):
    s, g, e, f = (w["student_b"]["id"], w["group_b"]["id"],
                  w["exam_b"]["id"], w["fee_b"]["id"])
    h, m, d = w["hw_b"]["id"], w["material_b"]["id"], w["draft_b"]["id"]
    t, ob = w["speaking_b"]["id"], str(w["org_b"].id)
    return [
        f"/students/{s}", f"/students/{s}/qr", f"/students/{s}/photo",
        f"/students/{s}/guardians", f"/students/{s}/student-link",
        f"/students/{s}/results",
        f"/teacher/students/{s}/file", f"/teacher/students/{s}/notes",
        f"/reports/students/{s}",
        f"/groups/{g}", f"/groups/{g}/enrollments", f"/groups/{g}/summary",
        f"/reports/groups/{g}", f"/teacher/groups/{g}/print-sheet",
        f"/attendance/{w['attendance_b']['id']}",
        f"/exams/{e}", f"/exams/{e}/questions", f"/exams/{e}/take",
        f"/exams/{e}/results", f"/exams/{e}/cheating-flags",
        f"/fees/{f}", f"/fees/{f}/payments", f"/fees/{f}/receipt",
        f"/homework/{h}", f"/homework/{h}/submissions",
        f"/homework/{h}/submissions/{s}/file",
        f"/learning-materials/{m}", f"/learning-materials/{m}/watch",
        f"/learning-materials/{m}/watch-progress?student_id={s}",
        f"/revision-quizzes/{d}",
        f"/speaking-tasks/{t}", f"/speaking-tasks/{t}/submissions",
        f"/smart/voice-feedback/{w['voice_b']['id']}/audio",
        f"/jobs/{w['job_b'].id}",
        f"/organizations/{ob}", f"/organizations/{ob}/members",
        f"/organizations/{ob}/pricing",
        f"/organizations/{ob}/branches",
        f"/organizations/{ob}/branches/{w['branch_b'].id}",
        f"/organizations/{ob}/subscription",
    ]


def _org_list_gets(w):
    today = date.today()
    return [
        "/students", "/groups", "/exams", "/fees", "/homework",
        "/learning-materials", "/revision-quizzes", "/speaking-tasks",
        "/attendance", "/attendance/summary", "/exams/summary",
        f"/attendance?group_id={w['group_b']['id']}",
        f"/attendance?student_id={w['student_b']['id']}",
        f"/fees?student_id={w['student_b']['id']}",
        f"/exams/summary?student_id={w['student_b']['id']}",
        f"/leaderboard?group_id={w['group_b']['id']}",
        "/reports/at-risk", "/reports/attention", "/reports/groups/compare",
        "/reports/weekly-trend", "/finance/arrears",
        "/finance/monthly-summary?year=2026&month=12",
        "/teacher/hub", f"/teacher/invites?student_id={w['student_b']['id']}",
        "/scheduled-messages", "/org-export.xlsx", "/students/export",
        f"/smart/calendar?year={today.year}&month={today.month}",
        "/smart/today", "/smart/delegations", "/smart/support",
        "/notifications", "/notifications/unread-count", "/audit-logs",
        "/jobs",
    ]


@pytest.mark.asyncio
async def test_cross_org_path_id_reads_blocked_all_roles(session, client):
    """Every A role, B resource id in path, org=A and org=B variants."""
    w = await _world(session, client)
    failures = []
    for role in ROLES:
        headers = auth_headers(w["tokens"][role])
        for path in _path_id_gets(w):
            sep = "&" if "?" in path else "?"
            for org in (w["org"], w["org_b"]):
                # /organizations/{org_b}/... already carries the org in
                # the path; appending organization_id is harmless.
                url = f"/api/v1{path}{sep}organization_id={org.id}"
                r = await client.get(url, headers=headers)
                if r.status_code not in BLOCKED or MARK in r.text:
                    failures.append(
                        f"{role} GET {path} org={'A' if org is w['org'] else 'B'}"
                        f" -> {r.status_code} {r.text[:160]}"
                    )
    assert not failures, "\n".join(failures)


@pytest.mark.asyncio
async def test_cross_org_list_endpoints_never_leak(session, client):
    """org=B lists: blocked for A roles. org=A lists: no B marker."""
    w = await _world(session, client)
    failures = []
    for role in ROLES:
        headers = auth_headers(w["tokens"][role])
        for path in _org_list_gets(w):
            sep = "&" if "?" in path else "?"
            r = await client.get(
                f"/api/v1{path}{sep}organization_id={w['org_b'].id}",
                headers=headers)
            if r.status_code not in BLOCKED or MARK in r.text:
                failures.append(
                    f"{role} GET {path} org=B -> {r.status_code} "
                    f"{r.text[:160]}")
            r = await client.get(
                f"/api/v1{path}{sep}organization_id={w['org'].id}",
                headers=headers)
            if MARK in r.text or w["student_b"]["id"] in r.text:
                failures.append(
                    f"{role} GET {path} org=A leaked B data "
                    f"-> {r.status_code} {r.text[:160]}")
    assert not failures, "\n".join(failures)


@pytest.mark.asyncio
async def test_cross_org_writes_blocked_and_b_unchanged(session, client):
    w = await _world(session, client)
    s, g, e, f = (w["student_b"]["id"], w["group_b"]["id"],
                  w["exam_b"]["id"], w["fee_b"]["id"])
    h, m, d = w["hw_b"]["id"], w["material_b"]["id"], w["draft_b"]["id"]
    ob = str(w["org_b"].id)
    # (method, path, json) — tried as owner A with org=A and org=B,
    # plus a student/parent/teacher subset with org=A.
    writes = [
        ("PATCH", f"/students/{s}", {"full_name": "HACKED"}),
        ("DELETE", f"/students/{s}", None),
        ("POST", f"/students/{s}/archive", None),
        ("POST", f"/students/{s}/transfer",
         {"to_group_id": w["group_a"]["id"]}),
        ("POST", "/students/bulk",
         {"student_ids": [s], "action": "archive"}),
        ("POST", "/students/bulk",
         {"student_ids": [w["student_a"]["id"]], "action": "move_group",
          "group_id": g}),
        ("DELETE", f"/students/{s}/guardians/{w['parent_b'].id}", None),
        ("DELETE", f"/students/{s}/student-link/{w['student_user_b'].id}",
         None),
        ("PATCH", f"/groups/{g}", {"name": "HACKED"}),
        ("DELETE", f"/groups/{g}", None),
        ("POST", f"/groups/{w['group_a']['id']}/enrollments",
         {"student_id": s}),
        ("POST", f"/groups/{g}/enrollments",
         {"student_id": w["student_a"]["id"]}),
        ("DELETE", f"/groups/{g}/enrollments/{s}", None),
        ("POST", f"/groups/{w['group_a']['id']}/enrollments/bulk",
         {"student_ids": [s]}),
        ("PATCH", f"/attendance/{w['attendance_b']['id']}",
         {"status": "absent"}),
        ("PUT", f"/exams/{e}/questions",
         {"questions": [{"question_text": "q", "options": ["a", "b"],
                         "correct_option": 0}]}),
        ("POST", f"/exams/{e}/results",
         {"results": [{"student_id": s, "marks": 0}]}),
        ("PATCH", f"/exams/{e}/results/{s}", {"marks": 0}),
        ("POST", f"/exams/{e}/submit", {"answers": []}),
        ("POST", f"/fees/{f}/payments", {"amount": 100, "method": "cash"}),
        ("POST", f"/fees/{f}/waive", {"reason": "hack"}),
        ("POST", f"/fees/{f}/checkout-online", None),
        ("PATCH", f"/homework/{h}", {"title": "HACKED"}),
        ("DELETE", f"/homework/{h}", None),
        ("POST", f"/homework/{h}/submissions", {"content": "hack"}),
        ("PATCH", f"/homework/{h}/submissions/{s}", {"grade": 0}),
        ("DELETE", f"/learning-materials/{m}", None),
        ("POST", f"/learning-materials/{m}/watch-segments",
         {"segments": [{"start": 0, "end": 5}]}),
        ("PUT", f"/revision-quizzes/{d}/questions",
         {"questions": [{"question_text": "q", "options": ["a", "b"],
                         "correct_option": 0}]}),
        ("POST", f"/revision-quizzes/{d}/publish", None),
        ("POST", f"/revision-quizzes/{d}/generate", None),
        ("DELETE", f"/revision-quizzes/{d}", None),
        ("PATCH", f"/speaking-tasks/{w['speaking_b']['id']}"
                  f"/submissions/{s}", {"grade": 0}),
        ("POST", f"/teacher/students/{s}/notes", {"note": "hack"}),
        ("PATCH", f"/teacher/notes/{w['note_b']['id']}", {"note": "hack"}),
        ("DELETE", f"/teacher/notes/{w['note_b']['id']}", None),
        ("POST", f"/teacher/invites/{w['invite_b']['id']}/revoke", None),
        ("POST", f"/teacher/groups/{g}/duplicate", {}),
        ("POST", f"/teacher/exams/{e}/duplicate", {}),
        ("POST", f"/scheduled-messages/{w['msg_b']['id']}/cancel", None),
        ("POST", f"/scheduled-messages/{w['msg_b']['id']}/mark-sent", None),
        ("DELETE", f"/smart/delegations/{w['delegation_b']['id']}", None),
        ("PATCH", f"/notifications/{w['notif_b'].id}/read", None),
        ("PATCH", f"/organizations/{ob}", {"name": "HACKED"}),
        ("PATCH", f"/organizations/{ob}/identity",
         {"welcome_line": "HACKED"}),
        ("PATCH", f"/organizations/{ob}/pricing", {"prep1": 1}),
        ("POST", f"/organizations/{ob}/members",
         {"email": w["users"]["TEACHER"].email, "role": "ADMIN"}),
        ("PATCH", f"/organizations/{ob}/members/{w['owner_b'].id}",
         {"role": "STUDENT"}),
        ("DELETE", f"/organizations/{ob}/members/{w['owner_b'].id}", None),
        ("PATCH", f"/organizations/{ob}/branches/{w['branch_b'].id}",
         {"name": "HACKED"}),
        ("DELETE", f"/organizations/{ob}/branches/{w['branch_b'].id}",
         None),
        ("POST", f"/reports/groups/{g}/export", None),
    ]
    failures = []
    owner_a = auth_headers(w["tokens"]["ORGANIZATION_OWNER"])
    for method, path, payload in writes:
        for org in (w["org"], w["org_b"]):
            r = await client.request(
                method, f"/api/v1{path}?organization_id={org.id}",
                json=payload, headers=owner_a)
            # Bulk students is partial-success by design: a cross-org
            # id under org=A returns 200 with the id in `skipped`
            # (reason not_found — same as a nonexistent id, no leak)
            # and NOTHING archived/moved. That is a pass; any effect
            # is a hole. (Verified unchanged below too.)
            if path.endswith("/bulk") and org is w["org"] \
                    and r.status_code in (200, 201):
                body = r.json()
                if body.get("archived") or body.get("moved") or body.get("added"):
                    failures.append(
                        f"OWNER-A bulk org=A had effect: {r.text[:200]}")
                continue
            if r.status_code not in BLOCKED or MARK in r.text:
                failures.append(
                    f"OWNER-A {method} {path} "
                    f"org={'A' if org is w['org'] else 'B'} "
                    f"-> {r.status_code} {r.text[:160]}")
    # Other A roles, org=A variant (privilege + tenancy combined).
    for role in ("TEACHER", "ASSISTANT", "STUDENT", "PARENT"):
        headers = auth_headers(w["tokens"][role])
        for method, path, payload in writes:
            r = await client.request(
                method, f"/api/v1{path}?organization_id={w['org'].id}",
                json=payload, headers=headers)
            if path.endswith("/bulk") and r.status_code in (200, 201):
                body = r.json()
                if body.get("archived") or body.get("moved") or body.get("added"):
                    failures.append(
                        f"{role}-A bulk org=A had effect: {r.text[:200]}")
                continue
            if r.status_code not in BLOCKED or MARK in r.text:
                failures.append(
                    f"{role}-A {method} {path} org=A "
                    f"-> {r.status_code} {r.text[:160]}")
    assert not failures, "\n".join(failures)

    # Org B data byte-identical afterwards (owner B can still read it).
    r = await client.get(
        f"/api/v1/students/{s}?organization_id={ob}", headers=w["hb"])
    assert r.status_code == 200 and r.json()["full_name"] == f"{MARK} Student"
    r = await client.get(
        f"/api/v1/fees/{f}?organization_id={ob}", headers=w["hb"])
    assert r.status_code == 200 and r.json()["paid"] == 5000
    r = await client.get(
        f"/api/v1/groups/{g}?organization_id={ob}", headers=w["hb"])
    assert r.status_code == 200 and r.json()["name"] == f"{MARK} Group"


@pytest.mark.asyncio
async def test_cross_org_body_id_creates_blocked(session, client):
    """Create under org A referencing org B ids in the body (and the
    reverse org=B create by an A user). Nothing may be created."""
    w = await _world(session, client)
    s, g = w["student_b"]["id"], w["group_b"]["id"]
    sa, ga = w["student_a"]["id"], w["group_a"]["id"]
    owner_a = auth_headers(w["tokens"]["ORGANIZATION_OWNER"])
    send_at = (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat()
    creates = [
        ("POST", "/fees", {"student_id": s, "amount": 100}),
        ("POST", "/exams", {"title": "x", "total_marks": 10,
                            "group_id": g}),
        ("POST", "/homework", {"group_id": g, "title": "x",
                               "total_marks": 10}),
        ("POST", "/learning-materials/link",
         {"group_id": g, "title": "x", "source_type": "youtube",
          "source_url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"}),
        ("POST", "/revision-quizzes",
         {"group_id": g, "title": "x", "lesson_text": "y"}),
        ("POST", "/speaking-tasks", {"group_id": g, "title": "x"}),
        ("POST", "/attendance",
         {"group_id": ga, "session_date": date.today().isoformat(),
          "records": [{"student_id": s, "status": "present"}]}),
        ("POST", "/attendance",
         {"group_id": g, "session_date": date.today().isoformat(),
          "records": [{"student_id": sa, "status": "present"}]}),
        ("POST", "/attendance/scan",
         {"group_id": ga, "qr_payload": f"BE-BRAND:ATTEND:{w['org_b'].id}:"
                                       f"{w['student_b'].get('code') or 'x'}"}),
        ("POST", "/scheduled-messages",
         {"title": "x", "body": "y", "send_at": send_at, "student_id": s}),
        ("POST", "/scheduled-messages",
         {"title": "x", "body": "y", "send_at": send_at, "group_id": g}),
        ("POST", "/students/contacts/import",
         {"rows": [{"full_name": "New Kid", "phone": "01012345678"}],
          "default_grade_level": "prep1", "group_id": g}),
        ("POST", "/teacher/invites", {"group_id": g}),
        ("POST", "/teacher/invites", {"group_id": ga, "student_id": s}),
        ("POST", "/smart/delegations",
         {"group_id": g,
          "substitute_user_id": str(w["users"]["TEACHER"].id),
          "starts_at": datetime.now(timezone.utc).isoformat(),
          "ends_at": (datetime.now(timezone.utc)
                      + timedelta(days=1)).isoformat()}),
        ("POST", "/smart/delegations",
         {"group_id": ga, "substitute_user_id": str(w["owner_b"].id),
          "starts_at": datetime.now(timezone.utc).isoformat(),
          "ends_at": (datetime.now(timezone.utc)
                      + timedelta(days=1)).isoformat()}),
        ("POST", f"/students/{sa}/guardians",
         {"parent_user_id": str(w["parent_b"].id)}),
        ("POST", f"/students/{sa}/student-link",
         {"user_id": str(w["student_user_b"].id)}),
        ("POST", "/groups",
         {"name": "x", "grade_level": "prep1",
          "teacher_user_id": str(w["owner_b"].id)}),
        ("POST", "/students",
         {"full_name": "x", "grade_level": "prep1",
          "branch_id": str(w["branch_b"].id)}),
        ("PATCH", f"/students/{sa}", {"branch_id": str(w["branch_b"].id)}),
        ("PATCH", f"/groups/{ga}",
         {"teacher_user_id": str(w["owner_b"].id)}),
    ]
    failures = []
    for method, path, payload in creates:
        r = await client.request(
            method, f"/api/v1{path}?organization_id={w['org'].id}",
            json=payload, headers=owner_a)
        if r.status_code < 400 or MARK in r.text:
            failures.append(
                f"OWNER-A {method} {path} org=A body=B-id "
                f"-> {r.status_code} {r.text[:200]}")
        # Same create aimed at org B itself (A user is not a member).
        r = await client.request(
            method, f"/api/v1{path}?organization_id={w['org_b'].id}",
            json=payload, headers=owner_a)
        if r.status_code not in BLOCKED or MARK in r.text:
            failures.append(
                f"OWNER-A {method} {path} org=B "
                f"-> {r.status_code} {r.text[:200]}")
    # Voice feedback against B's submission (multipart, query id).
    r = await client.post(
        f"/api/v1/smart/voice-feedback?organization_id={w['org'].id}"
        f"&homework_submission_id={w['sub_b']['id']}",
        files={"file": ("n.webm", b"\x1aE\xdf\xa3x", "audio/webm")},
        headers=owner_a)
    if r.status_code < 400:
        failures.append(f"voice-feedback on B submission -> {r.status_code}")
    assert not failures, "\n".join(failures)

    # Nothing landed in org B: still exactly one student / one fee.
    r = await client.get(
        f"/api/v1/students?organization_id={w['org_b'].id}", headers=w["hb"])
    assert r.json()["total"] == 1, r.text
    r = await client.get(
        f"/api/v1/fees?organization_id={w['org_b'].id}", headers=w["hb"])
    assert r.json()["total"] == 1, r.text


@pytest.mark.asyncio
async def test_same_org_parent_and_student_isolation(session, client):
    """Parent of child1 / student1 vs child2 in the SAME org."""
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    owner = auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"])
    group = await make_group_via_api(client, ctx["tokens"], org.id)
    child1 = await make_student_via_api(
        client, ctx["tokens"], org.id, full_name="Child One")
    child2 = await make_student_via_api(
        client, ctx["tokens"], org.id, full_name="CHILD2SECRET")
    for child in (child1, child2):
        await _must(await client.post(
            f"/api/v1/groups/{group['id']}/enrollments"
            f"?organization_id={org.id}",
            json={"student_id": child["id"]}, headers=owner))
    await _must(await client.post(
        f"/api/v1/students/{child1['id']}/guardians"
        f"?organization_id={org.id}",
        json={"parent_user_id": str(ctx["users"]["PARENT"].id)},
        headers=owner))
    await _must(await client.post(
        f"/api/v1/students/{child1['id']}/student-link"
        f"?organization_id={org.id}",
        json={"user_id": str(ctx["users"]["STUDENT"].id)}, headers=owner))
    fee2 = await _must(await client.post(
        f"/api/v1/fees?organization_id={org.id}",
        json={"student_id": child2["id"], "amount": 9900}, headers=owner))
    exam = await _must(await client.post(
        f"/api/v1/exams?organization_id={org.id}",
        json={"title": "Quiz", "total_marks": 10,
              "group_id": group["id"]}, headers=owner))
    await _must(await client.post(
        f"/api/v1/exams/{exam['id']}/results?organization_id={org.id}",
        json={"results": [{"student_id": child2["id"], "marks": 9}]},
        headers=owner))
    await _must(await client.post(
        f"/api/v1/attendance?organization_id={org.id}",
        json={"group_id": group["id"],
              "session_date": date.today().isoformat(),
              "records": [{"student_id": child2["id"],
                           "status": "absent"}]}, headers=owner))

    c2 = child2["id"]
    blocked_paths = [
        f"/students/{c2}", f"/students/{c2}/qr",
        f"/teacher/students/{c2}/file", f"/students/{c2}/results",
        f"/reports/students/{c2}", f"/fees/{fee2['id']}",
        f"/fees/{fee2['id']}/receipt", f"/fees/{fee2['id']}/payments",
    ]
    # List/filter endpoints may 200 with own-scope data only.
    # (Exam results list is scoped to own/linked rows: 200 + empty
    # for child2's exam is a pass, child2's row would be a leak.)
    filtered_paths = [
        f"/fees?student_id={c2}", f"/attendance?student_id={c2}",
        f"/exams/summary?student_id={c2}", "/students",
        f"/groups/{group['id']}/enrollments",
        f"/exams/{exam['id']}/results",
    ]
    failures = []
    for role in ("PARENT", "STUDENT"):
        headers = auth_headers(ctx["tokens"][role])
        for path in blocked_paths:
            sep = "&" if "?" in path else "?"
            r = await client.get(
                f"/api/v1{path}{sep}organization_id={org.id}",
                headers=headers)
            if r.status_code not in BLOCKED or "CHILD2SECRET" in r.text:
                failures.append(
                    f"{role} GET {path} -> {r.status_code} {r.text[:160]}")
        for path in filtered_paths:
            sep = "&" if "?" in path else "?"
            r = await client.get(
                f"/api/v1{path}{sep}organization_id={org.id}",
                headers=headers)
            if "CHILD2SECRET" in r.text or fee2["id"] in r.text:
                failures.append(
                    f"{role} GET {path} leaked child2 "
                    f"-> {r.status_code} {r.text[:160]}")
        # Writes against child2.
        for method, path, payload in [
            ("PATCH", f"/students/{c2}", {"full_name": "HACKED"}),
            ("POST", f"/fees/{fee2['id']}/payments",
             {"amount": 100, "method": "cash"}),
            ("POST", f"/fees/{fee2['id']}/checkout-online", None),
        ]:
            r = await client.request(
                method, f"/api/v1{path}?organization_id={org.id}",
                json=payload, headers=headers)
            if r.status_code not in BLOCKED:
                failures.append(
                    f"{role} {method} {path} -> {r.status_code} "
                    f"{r.text[:160]}")
    assert not failures, "\n".join(failures)


@pytest.mark.asyncio
async def test_support_grant_expiry_and_revoke_enforced(session, client):
    """SUPER_ADMIN without grant / expired grant / revoked grant must
    not read or write org data; an active grant is the control."""
    w = await _world(session, client)
    admin = await make_user(session, email=unique_email("root"),
                            is_super_admin=True)
    headers = auth_headers(await login(client, admin.email))
    org_b = w["org_b"].id
    students_url = f"/api/v1/students?organization_id={org_b}"

    r = await client.get(students_url, headers=headers)
    assert r.status_code == 403 and MARK not in r.text, r.text

    # Active grant works (control).
    r = await client.post("/api/v1/auth/support/grant", json={
        "organization_id": str(org_b), "duration_minutes": 30,
        "reason": "gate test"}, headers=headers)
    assert r.status_code == 201, r.text
    r = await client.get(students_url, headers=headers)
    assert r.status_code == 200 and MARK in r.text, r.text

    # Expire it in the audit row (time travel): access must die.
    row = (await session.execute(
        select(AuditLog).where(
            AuditLog.organization_id == org_b,
            AuditLog.actor_user_id == admin.id,
            AuditLog.action == "support_access_granted",
        ).order_by(AuditLog.created_at.desc()).limit(1)
    )).scalar_one()
    past = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
    row.details = {**(row.details or {}), "ends_at": past}
    await session.commit()
    r = await client.get(students_url, headers=headers)
    assert r.status_code == 403 and MARK not in r.text, r.text
    r = await client.post(
        f"/api/v1/students?organization_id={org_b}",
        json={"full_name": "x", "grade_level": "prep1"}, headers=headers)
    assert r.status_code == 403, r.text

    # Fresh grant, then revoke: access must die immediately.
    r = await client.post("/api/v1/auth/support/grant", json={
        "organization_id": str(org_b), "duration_minutes": 30,
        "reason": "gate test 2"}, headers=headers)
    assert r.status_code == 201, r.text
    r = await client.post("/api/v1/auth/support/revoke", json={
        "organization_id": str(org_b), "reason": "done"}, headers=headers)
    assert r.status_code in (200, 201, 204), r.text
    r = await client.get(students_url, headers=headers)
    assert r.status_code == 403 and MARK not in r.text, r.text


@pytest.mark.asyncio
async def test_public_org_page_and_invite_leak_nothing_private(
        session, client):
    w = await _world(session, client)
    slug = w["org_b"].slug
    for path in (f"/api/v1/public/orgs/{slug}",
                 f"/api/v1/public/orgs/{slug}/login"):
        r = await client.get(path)  # no auth
        assert r.status_code in (200, 404), r.text
        for secret in (f"{MARK} Student", "01099990001", "01099990002",
                       w["fee_b"]["id"], w["student_b"]["id"]):
            assert secret not in r.text, (path, secret, r.text[:300])
    # Unknown slug: 404, no enumeration oracle beyond existence.
    r = await client.get("/api/v1/public/orgs/no-such-org-xyz")
    assert r.status_code == 404, r.text

    # Invite preview: token holder sees org/group/student name only —
    # never phones, fees, or ids of other students.
    token = w["invite_b"]["token"]
    r = await client.get(f"/api/v1/invites/{token}")
    assert r.status_code == 200, r.text
    for secret in ("01099990001", "01099990002", w["fee_b"]["id"]):
        assert secret not in r.text, r.text
    # Guessed / malformed tokens: 404.
    for bad in ("x", uuid.uuid4().hex, token[:-2] + "aa"):
        r = await client.get(f"/api/v1/invites/{bad}")
        assert r.status_code == 404, (bad, r.text)
    # Redeem is one-shot: second redeem of the same token is refused.
    from app.consent import CONSENT_VERSION

    r = await client.post(
        f"/api/v1/invites/{token}/redeem",
        json={
            "full_name": f"{MARK} Student",
            "guardian_name": "Guardian",
            "guardian_phone": "01099990002",
            "consent_version": CONSENT_VERSION,
            "consent_accepted": True,
        },
    )
    assert r.status_code == 201, r.text
    r = await client.post(f"/api/v1/invites/{token}/redeem",
                          json={"full_name": "Replay Attacker"})
    assert r.status_code in (404, 410), r.text


@pytest.mark.asyncio
async def test_signed_video_token_cannot_be_forged_or_swapped(
        session, client):
    """A watch token minted for org B's material must not be usable
    after swapping user/org/material in the payload (HMAC), and an
    org A user cannot mint one for B's lesson (covered in reads)."""
    import base64
    import json

    from app.signed_urls import sign_watch_token

    w = await _world(session, client)
    material_id = uuid.UUID(w["material_b"]["id"])
    legit = sign_watch_token(material_id, w["student_user_b"].id,
                             w["org_b"].id)
    body, sig = legit.split(".", 1)
    payload = json.loads(base64.urlsafe_b64decode(
        body + "=" * (-len(body) % 4)))
    # Swap the user to an org A user, keep the old signature.
    payload["u"] = str(w["users"]["STUDENT"].id)
    forged_body = base64.urlsafe_b64encode(json.dumps(
        payload, separators=(",", ":"), sort_keys=True
    ).encode()).rstrip(b"=").decode()
    for token in (f"{forged_body}.{sig}", "garbage.token", legit + "x"):
        r = await client.get(f"/api/v1/stream/{token}")
        assert r.status_code in BLOCKED, (token, r.status_code, r.text[:200])
    # Expired token for the right user/material is refused too.
    expired = sign_watch_token(material_id, w["student_user_b"].id,
                               w["org_b"].id, ttl_seconds=-60)
    r = await client.get(f"/api/v1/stream/{expired}")
    assert r.status_code in BLOCKED, r.text


@pytest.mark.asyncio
async def test_rls_enabled_and_forced_on_tenant_tables(session, client):
    """Schema truth: tenant tables must have RLS ENABLED + FORCED and
    a policy. (Enforcement additionally requires the app DB user to
    be non-superuser / NOBYPASSRLS — see gate report.)"""
    rows = (await session.execute(text(
        "SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity, "
        "(SELECT count(*) FROM pg_policies p WHERE p.tablename = c.relname) "
        "FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace "
        "WHERE n.nspname = 'public' AND c.relkind = 'r'"
    ))).all()
    state = {r[0]: (r[1], r[2], r[3]) for r in rows}
    tenant_tables = [
        "students", "groups", "group_enrollments", "attendance_records",
        "exams", "exam_results", "fees", "payments", "homework",
        "homework_submissions", "learning_materials", "notifications",
        "organization_memberships", "guardian_links", "student_links",
        "branches", "background_jobs", "audit_logs",
    ]
    missing = [t for t in tenant_tables
               if state.get(t, (False, False, 0)) != (True, True, state.get(t, (0, 0, 0))[2])
               or state.get(t, (False, False, 0))[2] == 0]
    assert not missing, {t: state.get(t) for t in missing}
    # Report (via assertion message only on failure) which tables have
    # NO rls at all — informational for the gate report.
    no_rls = sorted(t for t, (en, fo, pol) in state.items() if not en)
    assert isinstance(no_rls, list)


@pytest.mark.asyncio
async def test_same_org_background_jobs_not_readable_by_members(
        session, client):
    """HOLE found by this gate: GET /jobs and /jobs/{id} required only
    org membership, so a student/parent/assistant could read every
    job's result — incl. an owner's group-report export (roster +
    finance) and import results. Only OWNER/ADMIN or the job's own
    requester may read a job."""
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    job = BackgroundJob(
        organization_id=org.id,
        requested_by_user_id=ctx["users"]["ORGANIZATION_OWNER"].id,
        job_name="export_group_report_job", status="succeeded",
        payload={"group_id": str(uuid.uuid4())},
        result={"finance": "JOBSECRET", "roster": ["JOBSECRET"]},
    )
    session.add(job)
    await session.commit()
    failures = []
    for role in ("TEACHER", "ASSISTANT", "STUDENT", "PARENT"):
        headers = auth_headers(ctx["tokens"][role])
        r = await client.get(
            f"/api/v1/jobs/{job.id}?organization_id={org.id}",
            headers=headers)
        if r.status_code not in BLOCKED or "JOBSECRET" in r.text:
            failures.append(
                f"{role} GET /jobs/{{id}} -> {r.status_code} {r.text[:160]}")
        r = await client.get(
            f"/api/v1/jobs?organization_id={org.id}", headers=headers)
        if "JOBSECRET" in r.text:
            failures.append(
                f"{role} GET /jobs leaked result -> {r.status_code}")
    assert not failures, "\n".join(failures)
    # Control: owner (requester + manager) still reads it.
    r = await client.get(
        f"/api/v1/jobs/{job.id}?organization_id={org.id}",
        headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]))
    assert r.status_code == 200 and "JOBSECRET" in r.text, r.text
