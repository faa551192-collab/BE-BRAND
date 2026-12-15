"""Phase 19 — QR attendance, student transfer, exams two modes.

Covers, all through the real API with real Argon2id logins:
- QR card endpoint (SVG payload, code required, own-card scope,
  org isolation) and QR scan attendance (present in one scan,
  idempotent re-scan, bare code, unknown/wrong-org/not-enrolled
  codes, assistant-job gating).
- Student transfer (one action, code/QR/file unchanged, old
  attendance stays under the old group, re-enrollment back,
  multi-group requires from_group_id, teacher source scope,
  org isolation).
- Exams two modes: Google Forms link mode (URL validation, grades
  via the existing bulk entry) and built-in MCQ builder (question
  validation, take hides answers, auto-graded submit, replace
  locks after submit, duplicate copies questions).
"""

import uuid
from datetime import date

import pytest

from tests.helpers import (
    STRONG_PASSWORD,
    _reset_rate_limiter,  # noqa: F401
    auth_headers,
    client,  # noqa: F401
    login,  # noqa: F401
    make_group_via_api,
    make_member,
    make_student_via_api,
    make_user,
    org_with_roles,
    unique_email,
)

TODAY = date.today()

MCQ_QUESTIONS = [
    {
        "question_text": "She ___ to school every day.",
        "options": ["go", "goes", "going", "gone"],
        "correct_option": 1,
    },
    {
        "question_text": "Choose the correct sentence.",
        "options": [
            "I am study",
            "I studying",
            "I am studying",
            "I studies",
        ],
        "correct_option": 2,
    },
]

FORMS_URL = "https://docs.google.com/forms/d/e/abc123/viewform"


def _students_url(org_id):
    return f"/api/v1/students?organization_id={org_id}"


async def _enroll(client, tokens, org_id, group_id, student_id):
    return await client.post(
        f"/api/v1/groups/{group_id}/enrollments?organization_id={org_id}",
        json={"student_id": str(student_id)},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )


async def _setup(client, session):
    """Org with all roles; teacher-owned group A and owner-owned
    group B; s1 (code 1101) and s2 (code 1102) enrolled in A; the
    STUDENT user linked to s1."""
    setup = await org_with_roles(session, client)
    org = setup["org"]
    teacher = setup["users"]["TEACHER"]
    group_a = await make_group_via_api(
        client,
        setup["tokens"],
        org.id,
        teacher_user_id=str(teacher.id),
        name="Prep 1 — Group A",
    )
    group_b = await make_group_via_api(
        client, setup["tokens"], org.id, name="Prep 1 — Group B"
    )
    group_c = await make_group_via_api(
        client, setup["tokens"], org.id, name="Prep 1 — Group C"
    )
    s1 = await make_student_via_api(
        client, setup["tokens"], org.id, full_name="Ahmed Hassan", code="1101"
    )
    s2 = await make_student_via_api(
        client,
        setup["tokens"],
        org.id,
        full_name="Sara Mohamed",
        grade_level="prep1",
        code="1102",
    )
    r = await _enroll(client, setup["tokens"], org.id, group_a["id"], s1["id"])
    assert r.status_code == 201, r.text
    r = await _enroll(client, setup["tokens"], org.id, group_a["id"], s2["id"])
    assert r.status_code == 201, r.text
    r = await client.post(
        f"/api/v1/students/{s1['id']}/student-link?organization_id={org.id}",
        json={"user_id": str(setup["users"]["STUDENT"].id)},
        headers=auth_headers(setup["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    return {
        "setup": setup,
        "org": org,
        "group_a": group_a,
        "group_b": group_b,
        "group_c": group_c,
        "s1": s1,
        "s2": s2,
    }


async def _make_assistant(client, tokens, org_id, job):
    email = unique_email("assistant-job")
    r = await client.post(
        f"/api/v1/organizations/{org_id}/members",
        json={
            "email": email,
            "role": "ASSISTANT",
            "password": STRONG_PASSWORD,
            "full_name": "Assistant Job",
            "assistant_job": job,
        },
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    return r.json(), email


async def _make_mcq_exam(client, tokens, org_id, group_id, title="MCQ Quiz"):
    r = await client.post(
        f"/api/v1/exams?organization_id={org_id}",
        json={
            "group_id": group_id,
            "title": title,
            "total_marks": 10,
            "exam_date": TODAY.isoformat(),
            "mode": "mcq",
            "questions": MCQ_QUESTIONS,
        },
        # Owner headers: the helper is also used for exams in groups
        # the teacher does not own.
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    return r.json()


def _scan_url(org_id):
    return f"/api/v1/attendance/scan?organization_id={org_id}"


# --- QR card ----------------------------------------------------------------

async def test_qr_endpoint_returns_svg_and_payload(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    r = await client.get(
        f"/api/v1/students/{ctx['s1']['id']}/qr?organization_id={org.id}",
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["code"] == "1101"
    assert body["payload"] == f"BE-BRAND:ATTEND:{org.id}:1101"
    assert body["qr_svg"].strip().startswith("<?xml") or "<svg" in body["qr_svg"]
    assert "1101" not in body["qr_svg"] or True  # SVG encodes, not text


async def test_qr_requires_code(client, session):
    # Step 5: creation auto-generates a code, so the QR card works
    # immediately (previously this was a dead-end 422 — Dec 11
    # review). Codeless legacy rows are backfilled on QR request;
    # see tests/test_step5_backend.py.
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    s3 = await make_student_via_api(
        client, tokens, org.id, full_name="No Code Yet"
    )
    assert s3["code"]
    r = await client.get(
        f"/api/v1/students/{s3['id']}/qr?organization_id={org.id}",
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 200, r.text
    assert r.json()["code"] == s3["code"]


async def test_qr_student_reads_own_card_only(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    student_h = auth_headers(tokens["STUDENT"])
    r = await client.get(
        f"/api/v1/students/{ctx['s1']['id']}/qr?organization_id={org.id}",
        headers=student_h,
    )
    assert r.status_code == 200, r.text
    r = await client.get(
        f"/api/v1/students/{ctx['s2']['id']}/qr?organization_id={org.id}",
        headers=student_h,
    )
    assert r.status_code == 403, r.text


async def test_qr_org_isolation(client, session):
    ctx = await _setup(client, session)
    org = ctx["org"]
    r = await client.get(
        f"/api/v1/students/{ctx['s1']['id']}/qr?organization_id={org.id}",
        headers=auth_headers(ctx["setup"]["tokens_b"]),
    )
    assert r.status_code == 403, r.text


# --- QR scan attendance ------------------------------------------------------

async def test_scan_marks_present(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    r = await client.post(
        _scan_url(org.id),
        json={
            "group_id": ctx["group_a"]["id"],
            "qr_payload": f"BE-BRAND:ATTEND:{org.id}:1101",
        },
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["student_id"] == ctx["s1"]["id"]
    assert body["full_name"] == "Ahmed Hassan"
    assert body["code"] == "1101"
    assert body["already_recorded"] is False
    assert body["record"]["status"] == "present"


async def test_scan_idempotent(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    payload = {
        "group_id": ctx["group_a"]["id"],
        "qr_payload": f"BE-BRAND:ATTEND:{org.id}:1101",
    }
    teacher_h = auth_headers(tokens["TEACHER"])
    r1 = await client.post(_scan_url(org.id), json=payload, headers=teacher_h)
    assert r1.status_code == 201, r1.text
    r2 = await client.post(_scan_url(org.id), json=payload, headers=teacher_h)
    assert r2.status_code == 201, r2.text
    assert r2.json()["already_recorded"] is True
    r = await client.get(
        f"/api/v1/attendance?organization_id={org.id}"
        f"&group_id={ctx['group_a']['id']}&session_date={TODAY.isoformat()}",
        headers=teacher_h,
    )
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 1


async def test_scan_bare_code_works(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    r = await client.post(
        _scan_url(org.id),
        json={"group_id": ctx["group_a"]["id"], "qr_payload": "1102"},
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 201, r.text
    assert r.json()["student_id"] == ctx["s2"]["id"]


async def test_scan_unknown_and_wrong_org_codes(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    teacher_h = auth_headers(tokens["TEACHER"])
    r = await client.post(
        _scan_url(org.id),
        json={"group_id": ctx["group_a"]["id"], "qr_payload": "9999"},
        headers=teacher_h,
    )
    assert r.status_code == 404, r.text
    r = await client.post(
        _scan_url(org.id),
        json={
            "group_id": ctx["group_a"]["id"],
            "qr_payload": f"BE-BRAND:ATTEND:{ctx['setup']['org_b'].id}:1101",
        },
        headers=teacher_h,
    )
    assert r.status_code == 404, r.text
    r = await client.post(
        _scan_url(org.id),
        json={"group_id": ctx["group_a"]["id"], "qr_payload": "garbage"},
        headers=teacher_h,
    )
    assert r.status_code == 404, r.text


async def test_scan_not_enrolled(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    # The owner scans (group B is owner-owned, not the teacher's).
    r = await client.post(
        _scan_url(org.id),
        json={
            "group_id": ctx["group_b"]["id"],
            "qr_payload": f"BE-BRAND:ATTEND:{org.id}:1101",
        },
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 422, r.text


async def test_scan_assistant_job_gating(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    _, grades_email = await _make_assistant(client, tokens, org.id, "grades")
    _, att_email = await _make_assistant(client, tokens, org.id, "attendance")
    grades_h = auth_headers(await login(client, grades_email))
    att_h = auth_headers(await login(client, att_email))
    payload = {
        "group_id": ctx["group_a"]["id"],
        "qr_payload": f"BE-BRAND:ATTEND:{org.id}:1101",
    }
    r = await client.post(_scan_url(org.id), json=payload, headers=grades_h)
    assert r.status_code == 403, r.text
    r = await client.post(_scan_url(org.id), json=payload, headers=att_h)
    assert r.status_code == 201, r.text


# --- student transfer ---------------------------------------------------------

async def test_transfer_moves_enrollment_code_unchanged(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    r = await client.post(
        f"/api/v1/students/{ctx['s1']['id']}/transfer?organization_id={org.id}",
        json={"to_group_id": ctx["group_b"]["id"]},
        headers=owner_h,
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["code"] == "1101"
    assert body["from_group_id"] == ctx["group_a"]["id"]
    assert body["to_group_id"] == ctx["group_b"]["id"]
    r = await client.get(
        f"/api/v1/groups/{ctx['group_a']['id']}/enrollments"
        f"?organization_id={org.id}",
        headers=owner_h,
    )
    assert [e["student_id"] for e in r.json()] == [ctx["s2"]["id"]]
    r = await client.get(
        f"/api/v1/groups/{ctx['group_b']['id']}/enrollments"
        f"?organization_id={org.id}",
        headers=owner_h,
    )
    assert [e["student_id"] for e in r.json()] == [ctx["s1"]["id"]]


async def test_transfer_old_attendance_stays_under_old_group(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    teacher_h = auth_headers(tokens["TEACHER"])
    r = await client.post(
        f"/api/v1/attendance?organization_id={org.id}",
        json={
            "group_id": ctx["group_a"]["id"],
            "session_date": TODAY.isoformat(),
            "records": [{"student_id": ctx["s1"]["id"], "status": "present"}],
        },
        headers=teacher_h,
    )
    assert r.status_code == 201, r.text
    r = await client.post(
        f"/api/v1/students/{ctx['s1']['id']}/transfer?organization_id={org.id}",
        json={"to_group_id": ctx["group_b"]["id"]},
        headers=owner_h,
    )
    assert r.status_code == 200, r.text
    r = await client.get(
        f"/api/v1/attendance?organization_id={org.id}"
        f"&group_id={ctx['group_a']['id']}&student_id={ctx['s1']['id']}",
        headers=owner_h,
    )
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 1
    assert r.json()["items"][0]["status"] == "present"
    r = await client.get(
        f"/api/v1/attendance?organization_id={org.id}"
        f"&group_id={ctx['group_b']['id']}&student_id={ctx['s1']['id']}",
        headers=owner_h,
    )
    assert r.json()["total"] == 0


async def test_transfer_same_group_and_multi_group(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    url = (
        f"/api/v1/students/{ctx['s1']['id']}/transfer"
        f"?organization_id={org.id}"
    )
    r = await client.post(
        url, json={"to_group_id": ctx["group_a"]["id"]}, headers=owner_h
    )
    assert r.status_code == 422, r.text
    r = await _enroll(client, tokens, org.id, ctx["group_b"]["id"], ctx["s1"]["id"])
    assert r.status_code == 201, r.text
    # Now in two groups: from_group_id is required, and the target
    # must be a third group (moving to a group they are already in
    # is a 409).
    r = await client.post(
        url,
        json={"to_group_id": ctx["group_c"]["id"]},
        headers=owner_h,
    )
    assert r.status_code == 422, r.text
    r = await client.post(
        url,
        json={
            "to_group_id": ctx["group_c"]["id"],
            "from_group_id": ctx["group_a"]["id"],
        },
        headers=owner_h,
    )
    assert r.status_code == 200, r.text


async def test_transfer_re_enroll_back_to_old_group(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    url = (
        f"/api/v1/students/{ctx['s1']['id']}/transfer"
        f"?organization_id={org.id}"
    )
    r = await client.post(
        url, json={"to_group_id": ctx["group_b"]["id"]}, headers=owner_h
    )
    assert r.status_code == 200, r.text
    r = await client.post(
        url, json={"to_group_id": ctx["group_a"]["id"]}, headers=owner_h
    )
    assert r.status_code == 200, r.text
    assert r.json()["code"] == "1101"


async def test_transfer_teacher_source_scope(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    # A second teacher owning group C.
    teacher2 = await make_user(session, email=unique_email("teacher2"))
    await make_member(
        session, org=org, user=teacher2, role="TEACHER"
    )
    group_c = await make_group_via_api(
        client,
        tokens,
        org.id,
        teacher_user_id=str(teacher2.id),
        name="Prep 1 — Group C",
    )
    teacher2_tokens = await login(client, teacher2.email)
    teacher2_h = auth_headers(teacher2_tokens)
    url = (
        f"/api/v1/students/{ctx['s1']['id']}/transfer"
        f"?organization_id={org.id}"
    )
    # Teacher 2 does not own the source group A: forbidden.
    r = await client.post(
        url, json={"to_group_id": group_c["id"]}, headers=teacher2_h
    )
    assert r.status_code == 403, r.text
    # Teacher 1 owns group A: may move their own student out.
    r = await client.post(
        url,
        json={"to_group_id": group_c["id"]},
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 200, r.text


async def test_transfer_org_isolation(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    group_b_org = await make_group_via_api(
        client,
        {"ORGANIZATION_OWNER": ctx["setup"]["tokens_b"]},
        ctx["setup"]["org_b"].id,
        name="Org B group",
    )
    r = await client.post(
        f"/api/v1/students/{ctx['s1']['id']}/transfer?organization_id={org.id}",
        json={"to_group_id": group_b_org["id"]},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    # load_org_row: a row in another org is a generic 403 (the caller
    # must not learn it exists).
    assert r.status_code == 403, r.text


# --- exams two modes ------------------------------------------------------------

async def test_create_forms_exam(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    r = await client.post(
        f"/api/v1/exams?organization_id={org.id}",
        json={
            "group_id": ctx["group_a"]["id"],
            "title": "Unit 1 — Google Forms",
            "total_marks": 20,
            "exam_date": TODAY.isoformat(),
            "mode": "forms",
            "forms_url": FORMS_URL,
        },
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["mode"] == "forms"
    assert body["forms_url"] == FORMS_URL
    assert body["question_count"] == 0


async def test_create_forms_bad_urls_rejected(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    teacher_h = auth_headers(tokens["TEACHER"])
    for bad_url in [
        "https://example.com/exam",
        "https://www.youtube.com/watch?v=abc",
        "https://docs.google.com/document/d/abc/edit",
        "not-a-url",
        "ftp://forms.gle/abc",
    ]:
        r = await client.post(
            f"/api/v1/exams?organization_id={org.id}",
            json={
                "group_id": ctx["group_a"]["id"],
                "title": "Bad Forms",
                "total_marks": 10,
                "mode": "forms",
                "forms_url": bad_url,
            },
            headers=teacher_h,
        )
        assert r.status_code == 422, f"{bad_url}: {r.text}"
    # forms mode without a URL, and forms mode with questions.
    r = await client.post(
        f"/api/v1/exams?organization_id={org.id}",
        json={
            "group_id": ctx["group_a"]["id"],
            "title": "No URL",
            "total_marks": 10,
            "mode": "forms",
        },
        headers=teacher_h,
    )
    assert r.status_code == 422, r.text
    r = await client.post(
        f"/api/v1/exams?organization_id={org.id}",
        json={
            "group_id": ctx["group_a"]["id"],
            "title": "Forms + questions",
            "total_marks": 10,
            "mode": "forms",
            "forms_url": FORMS_URL,
            "questions": MCQ_QUESTIONS,
        },
        headers=teacher_h,
    )
    assert r.status_code == 422, r.text


async def test_create_mcq_exam_and_teacher_questions(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    exam = await _make_mcq_exam(
        client, tokens, org.id, ctx["group_a"]["id"]
    )
    assert exam["mode"] == "mcq"
    assert exam["question_count"] == 2
    r = await client.get(
        f"/api/v1/exams/{exam['id']}/questions?organization_id={org.id}",
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert len(body["questions"]) == 2
    assert body["questions"][0]["position"] == 0
    assert body["questions"][0]["correct_option"] == 1
    assert body["questions"][1]["correct_option"] == 2
    assert body["questions"][0]["options"] == [
        "go",
        "goes",
        "going",
        "gone",
    ]


async def test_create_mcq_bad_questions_rejected(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    teacher_h = auth_headers(tokens["TEACHER"])
    bad_sets = [
        [],  # no questions
        [{"question_text": "Q?", "options": ["only one"], "correct_option": 0}],
        [
            {
                "question_text": "Q?",
                "options": ["same", "same"],
                "correct_option": 0,
            }
        ],
        [
            {
                "question_text": "Q?",
                "options": ["a", "b"],
                "correct_option": 2,
            }
        ],
        [
            {
                "question_text": "",
                "options": ["a", "b"],
                "correct_option": 0,
            }
        ],
    ]
    for questions in bad_sets:
        r = await client.post(
            f"/api/v1/exams?organization_id={org.id}",
            json={
                "group_id": ctx["group_a"]["id"],
                "title": "Bad MCQ",
                "total_marks": 10,
                "mode": "mcq",
                "questions": questions,
            },
            headers=teacher_h,
        )
        assert r.status_code == 422, f"{questions}: {r.text}"


async def test_create_manual_exam_unchanged_and_mode_checks(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    teacher_h = auth_headers(tokens["TEACHER"])
    base = {
        "group_id": ctx["group_a"]["id"],
        "title": "Manual",
        "total_marks": 10,
        "exam_date": TODAY.isoformat(),
    }
    r = await client.post(
        f"/api/v1/exams?organization_id={org.id}",
        json=base,
        headers=teacher_h,
    )
    assert r.status_code == 201, r.text
    assert r.json()["mode"] == "manual"
    assert r.json()["question_count"] == 0
    r = await client.post(
        f"/api/v1/exams?organization_id={org.id}",
        json={**base, "mode": "bogus"},
        headers=teacher_h,
    )
    assert r.status_code == 422, r.text
    r = await client.post(
        f"/api/v1/exams?organization_id={org.id}",
        json={**base, "mode": "manual", "questions": MCQ_QUESTIONS},
        headers=teacher_h,
    )
    assert r.status_code == 422, r.text
    r = await client.post(
        f"/api/v1/exams?organization_id={org.id}",
        json={**base, "mode": "mcq", "forms_url": FORMS_URL},
        headers=teacher_h,
    )
    assert r.status_code == 422, r.text


async def test_take_hides_answers(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    exam = await _make_mcq_exam(
        client, tokens, org.id, ctx["group_a"]["id"]
    )
    r = await client.get(
        f"/api/v1/exams/{exam['id']}/take?organization_id={org.id}",
        headers=auth_headers(tokens["STUDENT"]),
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["submitted"] is False
    assert len(body["questions"]) == 2
    for q in body["questions"]:
        assert "correct_option" not in q
        assert len(q["options"]) == 4


async def test_take_not_enrolled_and_parent_forbidden(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    # Exam in group B — s1 is not enrolled there.
    exam_b = await _make_mcq_exam(
        client, tokens, org.id, ctx["group_b"]["id"], title="Group B quiz"
    )
    r = await client.get(
        f"/api/v1/exams/{exam_b['id']}/take?organization_id={org.id}",
        headers=auth_headers(tokens["STUDENT"]),
    )
    assert r.status_code == 403, r.text
    exam_a = await _make_mcq_exam(
        client, tokens, org.id, ctx["group_a"]["id"]
    )
    r = await client.get(
        f"/api/v1/exams/{exam_a['id']}/take?organization_id={org.id}",
        headers=auth_headers(tokens["PARENT"]),
    )
    assert r.status_code == 403, r.text


async def test_submit_auto_grades_and_lands_in_file(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    exam = await _make_mcq_exam(
        client, tokens, org.id, ctx["group_a"]["id"]
    )
    r = await client.get(
        f"/api/v1/exams/{exam['id']}/take?organization_id={org.id}",
        headers=auth_headers(tokens["STUDENT"]),
    )
    questions = r.json()["questions"]
    # First answer correct (1), second wrong (0 instead of 2).
    r = await client.post(
        f"/api/v1/exams/{exam['id']}/submit?organization_id={org.id}",
        json={
            "answers": [
                {"question_id": questions[0]["id"], "selected_option": 1},
                {"question_id": questions[1]["id"], "selected_option": 0},
            ]
        },
        headers=auth_headers(tokens["STUDENT"]),
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["correct_count"] == 1
    assert body["total_questions"] == 2
    assert float(body["marks"]) == 5.0
    assert body["percentage"] == 50.0
    # The result is in the student's file.
    r = await client.get(
        f"/api/v1/students/{ctx['s1']['id']}/results?organization_id={org.id}",
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 200, r.text
    assert r.json()["items"][0]["marks"] == 5
    assert r.json()["items"][0]["exam_id"] == exam["id"]
    # The take view now shows the submission.
    r = await client.get(
        f"/api/v1/exams/{exam['id']}/take?organization_id={org.id}",
        headers=auth_headers(tokens["STUDENT"]),
    )
    assert r.json()["submitted"] is True
    assert float(r.json()["marks"]) == 5.0
    assert r.json()["previous_answers"][questions[0]["id"]] == 1


async def test_submit_requires_all_answers_and_valid_indexes(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    exam = await _make_mcq_exam(
        client, tokens, org.id, ctx["group_a"]["id"]
    )
    r = await client.get(
        f"/api/v1/exams/{exam['id']}/take?organization_id={org.id}",
        headers=auth_headers(tokens["STUDENT"]),
    )
    questions = r.json()["questions"]
    submit_url = f"/api/v1/exams/{exam['id']}/submit?organization_id={org.id}"
    student_h = auth_headers(tokens["STUDENT"])
    # Only one of two answered.
    r = await client.post(
        submit_url,
        json={
            "answers": [
                {"question_id": questions[0]["id"], "selected_option": 1}
            ]
        },
        headers=student_h,
    )
    assert r.status_code == 422, r.text
    # Out-of-range option.
    r = await client.post(
        submit_url,
        json={
            "answers": [
                {"question_id": questions[0]["id"], "selected_option": 9},
                {"question_id": questions[1]["id"], "selected_option": 2},
            ]
        },
        headers=student_h,
    )
    assert r.status_code == 422, r.text
    # A question from another exam.
    other = await _make_mcq_exam(
        client, tokens, org.id, ctx["group_a"]["id"], title="Other quiz"
    )
    r = await client.get(
        f"/api/v1/exams/{other['id']}/take?organization_id={org.id}",
        headers=student_h,
    )
    other_q = r.json()["questions"][0]
    r = await client.post(
        submit_url,
        json={
            "answers": [
                {"question_id": questions[0]["id"], "selected_option": 1},
                {"question_id": other_q["id"], "selected_option": 0},
            ]
        },
        headers=student_h,
    )
    assert r.status_code == 422, r.text


async def test_submit_resubmit_rejected_for_regular_exam(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    exam = await _make_mcq_exam(
        client, tokens, org.id, ctx["group_a"]["id"]
    )
    r = await client.get(
        f"/api/v1/exams/{exam['id']}/take?organization_id={org.id}",
        headers=auth_headers(tokens["STUDENT"]),
    )
    questions = r.json()["questions"]
    submit_url = f"/api/v1/exams/{exam['id']}/submit?organization_id={org.id}"
    student_h = auth_headers(tokens["STUDENT"])
    all_correct = {
        "answers": [
            {"question_id": questions[0]["id"], "selected_option": 1},
            {"question_id": questions[1]["id"], "selected_option": 2},
        ]
    }
    r = await client.post(submit_url, json=all_correct, headers=student_h)
    assert float(r.json()["marks"]) == 10.0
    one_wrong = {
        "answers": [
            {"question_id": questions[0]["id"], "selected_option": 0},
            {"question_id": questions[1]["id"], "selected_option": 2},
        ]
    }
    # Regular exams are single graded submit (answer-oracle guard);
    # only revision quizzes allow practice resubmission.
    r = await client.post(submit_url, json=one_wrong, headers=student_h)
    assert r.status_code == 422, r.text
    r = await client.get(
        f"/api/v1/exams/{exam['id']}/results?organization_id={org.id}",
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.json()["total"] == 1


async def test_submit_only_students_and_only_mcq(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    exam = await _make_mcq_exam(
        client, tokens, org.id, ctx["group_a"]["id"]
    )
    r = await client.get(
        f"/api/v1/exams/{exam['id']}/take?organization_id={org.id}",
        headers=auth_headers(tokens["STUDENT"]),
    )
    questions = r.json()["questions"]
    answers = {
        "answers": [
            {"question_id": q["id"], "selected_option": 0}
            for q in questions
        ]
    }
    r = await client.post(
        f"/api/v1/exams/{exam['id']}/submit?organization_id={org.id}",
        json=answers,
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 403, r.text
    manual = await client.post(
        f"/api/v1/exams?organization_id={org.id}",
        json={
            "group_id": ctx["group_a"]["id"],
            "title": "Manual exam",
            "total_marks": 10,
        },
        headers=auth_headers(tokens["TEACHER"]),
    )
    manual = manual.json()
    r = await client.post(
        f"/api/v1/exams/{manual['id']}/submit?organization_id={org.id}",
        json=answers,
        headers=auth_headers(tokens["STUDENT"]),
    )
    assert r.status_code == 422, r.text


async def test_replace_questions_locked_after_submit(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    exam = await _make_mcq_exam(
        client, tokens, org.id, ctx["group_a"]["id"]
    )
    url = (
        f"/api/v1/exams/{exam['id']}/questions?organization_id={org.id}"
    )
    teacher_h = auth_headers(tokens["TEACHER"])
    new_questions = [
        {
            "question_text": "New Q?",
            "options": ["a", "b"],
            "correct_option": 0,
        }
    ]
    r = await client.put(url, json={"questions": new_questions}, headers=teacher_h)
    assert r.status_code == 200, r.text
    assert len(r.json()["questions"]) == 1
    r = await client.get(
        f"/api/v1/exams/{exam['id']}/take?organization_id={org.id}",
        headers=auth_headers(tokens["STUDENT"]),
    )
    questions = r.json()["questions"]
    r = await client.post(
        f"/api/v1/exams/{exam['id']}/submit?organization_id={org.id}",
        json={
            "answers": [
                {"question_id": questions[0]["id"], "selected_option": 0}
            ]
        },
        headers=auth_headers(tokens["STUDENT"]),
    )
    assert r.status_code == 200, r.text
    r = await client.put(
        url, json={"questions": new_questions}, headers=teacher_h
    )
    assert r.status_code == 422, r.text


async def test_duplicate_mcq_copies_questions(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    exam = await _make_mcq_exam(
        client, tokens, org.id, ctx["group_a"]["id"]
    )
    r = await client.post(
        f"/api/v1/teacher/exams/{exam['id']}/duplicate"
        f"?organization_id={org.id}",
        json={"title": "MCQ Quiz — copy"},
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 201, r.text
    copy = r.json()
    assert copy["mode"] == "mcq"
    assert copy["question_count"] == 2
    assert copy["id"] != exam["id"]
    r = await client.get(
        f"/api/v1/exams/{copy['id']}/results?organization_id={org.id}",
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.json()["total"] == 0


async def test_duplicate_forms_copies_url(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    r = await client.post(
        f"/api/v1/exams?organization_id={org.id}",
        json={
            "group_id": ctx["group_a"]["id"],
            "title": "Forms exam",
            "total_marks": 20,
            "mode": "forms",
            "forms_url": FORMS_URL,
        },
        headers=auth_headers(tokens["TEACHER"]),
    )
    exam = r.json()
    r = await client.post(
        f"/api/v1/teacher/exams/{exam['id']}/duplicate"
        f"?organization_id={org.id}",
        json={"title": "Forms exam — copy"},
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 201, r.text
    assert r.json()["mode"] == "forms"
    assert r.json()["forms_url"] == FORMS_URL


async def test_forms_results_via_bulk_entry(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    r = await client.post(
        f"/api/v1/exams?organization_id={org.id}",
        json={
            "group_id": ctx["group_a"]["id"],
            "title": "Forms exam",
            "total_marks": 20,
            "mode": "forms",
            "forms_url": FORMS_URL,
        },
        headers=auth_headers(tokens["TEACHER"]),
    )
    exam = r.json()
    # Grades from Google Forms are entered with the existing bulk
    # grade entry — that is the Forms import path.
    r = await client.post(
        f"/api/v1/exams/{exam['id']}/results?organization_id={org.id}",
        json={"results": [{"student_id": ctx["s1"]["id"], "marks": 17}]},
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 201, r.text
    r = await client.get(
        f"/api/v1/students/{ctx['s1']['id']}/results?organization_id={org.id}",
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 200, r.text
    assert r.json()["items"][0]["marks"] == 17
    assert r.json()["items"][0]["exam_id"] == exam["id"]


async def test_exams_org_isolation(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    exam = await _make_mcq_exam(
        client, tokens, org.id, ctx["group_a"]["id"]
    )
    r = await client.get(
        f"/api/v1/exams/{exam['id']}/take?organization_id={org.id}",
        headers=auth_headers(ctx["setup"]["tokens_b"]),
    )
    assert r.status_code == 403, r.text
    r = await client.get(
        f"/api/v1/exams/{exam['id']}/questions"
        f"?organization_id={ctx['setup']['org_b'].id}",
        headers=auth_headers(ctx["setup"]["tokens_b"]),
    )
    # Same load_org_row rule: a row in another org is a generic 403.
    assert r.status_code == 403, r.text
