"""Pre-launch security gate — Worker C: authorization, mass
assignment, money tampering, exam/video/QR leaks, uploads.

Assumptions (stated per Karpathy rule 1):
- Overpayment of a fee is intentional product behaviour
  (test_finance.test_payment_overpayment_is_paid) — not capped here;
  only absurd magnitudes, reversal abuse and currency mismatch are.
- Untimed MCQ re-submit is intentional (test_phase19
  test_submit_resubmit_recomputes, revision practice) — only TIMED
  exams must be single-submit and deadline-bound.
- Assistant with a fees/grades/attendance job legitimately holds
  that slice; the plain ASSISTANT in org_with_roles has no job.
"""

import base64
import json
import uuid
from datetime import date, timedelta

import pytest

from tests.helpers import (
    STRONG_PASSWORD,
    _reset_rate_limiter,  # noqa: F401
    auth_headers,
    client,  # noqa: F401
    login,
    make_group_via_api,
    make_student_via_api,
    make_user,
    org_with_roles,
    unique_email,
)

HUGE = 10**15
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
HTML = b"<html><script>alert(1)</script></html>"
SVG = b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'


async def _setup(client, session):
    setup = await org_with_roles(session, client)
    org = setup["org"]
    teacher = setup["users"]["TEACHER"]
    group = await make_group_via_api(
        client, setup["tokens"], org.id,
        teacher_user_id=str(teacher.id), name="Prep 1 — Group A",
    )
    s1 = await make_student_via_api(
        client, setup["tokens"], org.id, full_name="Ahmed Hassan", code="1101"
    )
    owner_h = auth_headers(setup["tokens"]["ORGANIZATION_OWNER"])
    r = await client.post(
        f"/api/v1/groups/{group['id']}/enrollments?organization_id={org.id}",
        json={"student_id": s1["id"]}, headers=owner_h,
    )
    assert r.status_code == 201, r.text
    r = await client.post(
        f"/api/v1/students/{s1['id']}/student-link?organization_id={org.id}",
        json={"user_id": str(setup["users"]["STUDENT"].id)}, headers=owner_h,
    )
    assert r.status_code == 201, r.text
    return setup, org, group, s1


def _h(setup, role):
    return auth_headers(setup["tokens"][role])


async def _fee(client, setup, org, s1, amount=15000):
    r = await client.post(
        f"/api/v1/fees?organization_id={org.id}",
        json={"student_id": s1["id"], "amount": amount},
        headers=_h(setup, "ORGANIZATION_OWNER"),
    )
    assert r.status_code == 201, r.text
    return r.json()


async def _pay(client, setup, org, fee_id, amount, **extra):
    return await client.post(
        f"/api/v1/fees/{fee_id}/payments?organization_id={org.id}",
        json={"amount": amount, "method": "cash", **extra},
        headers=_h(setup, "ORGANIZATION_OWNER"),
    )


# --- 1. role escalation -------------------------------------------------------

async def test_low_roles_cannot_do_owner_admin_writes(client, session):
    setup, org, group, s1 = await _setup(client, session)
    fee = await _fee(client, setup, org, s1)
    student_user_id = setup["users"]["STUDENT"].id
    for role in ("STUDENT", "PARENT", "ASSISTANT", "TEACHER"):
        h = _h(setup, role)
        calls = [
            ("POST", f"/api/v1/fees?organization_id={org.id}",
             {"student_id": s1["id"], "amount": 100}),
            ("POST", f"/api/v1/fees/{fee['id']}/payments?organization_id={org.id}",
             {"amount": 100, "method": "cash"}),
            ("POST", f"/api/v1/fees/{fee['id']}/waive?organization_id={org.id}",
             {"reason": "x"}),
            ("PATCH", f"/api/v1/organizations/{org.id}/pricing",
             {"price_prep1_piasters": 1}),
            ("PATCH", f"/api/v1/organizations/{org.id}/identity",
             {"welcome_line": "pwned"}),
            ("PATCH", f"/api/v1/organizations/{org.id}/members/{student_user_id}",
             {"role": "ORGANIZATION_OWNER"}),
            ("POST", f"/api/v1/platform/organizations/{org.id}/suspend",
             {"reason": "x"}),
            ("POST", f"/api/v1/platform/organizations/{org.id}/warn",
             {"reason": "x"}),
            ("GET", "/api/v1/platform/money", None),
            ("GET", "/api/v1/platform/audit-logs", None),
            ("POST", "/api/v1/platform/plans",
             {"name": "x", "slug": f"x-{uuid.uuid4().hex[:6]}",
              "price_monthly_piasters": 0}),
            ("PATCH", f"/api/v1/platform/plans/{uuid.uuid4()}",
             {"price_monthly_piasters": 0}),
        ]
        for method, url, body in calls:
            r = await client.request(method, url, json=body, headers=h)
            assert r.status_code == 403, (role, method, url, r.status_code, r.text)


async def test_admin_cannot_grant_owner_or_brand_org(client, session):
    setup, org, group, s1 = await _setup(client, session)
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/members/{setup['users']['TEACHER'].id}",
        json={"role": "ORGANIZATION_OWNER"}, headers=_h(setup, "ADMIN"),
    )
    assert r.status_code == 403, r.text
    # Even the owner cannot self-declare the brand org.
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/identity",
        json={"is_brand_org": True}, headers=_h(setup, "ORGANIZATION_OWNER"),
    )
    assert r.status_code == 403, r.text


# --- 2. mass assignment --------------------------------------------------------

async def test_mass_assignment_ignored(client, session):
    setup, org, group, s1 = await _setup(client, session)
    # Student create: privileged extras must not stick.
    r = await client.post(
        f"/api/v1/students?organization_id={org.id}",
        json={"full_name": "Mallory", "grade_level": "prep1",
              "organization_id": str(setup["org_b"].id),
              "role": "ORGANIZATION_OWNER", "is_super_admin": True,
              "points": 999999, "balance": -5000, "id": str(uuid.uuid4())},
        headers=_h(setup, "ORGANIZATION_OWNER"),
    )
    assert r.status_code == 201, r.text
    assert r.json()["organization_id"] == str(org.id)
    # Student update: same.
    r = await client.patch(
        f"/api/v1/students/{s1['id']}?organization_id={org.id}",
        json={"organization_id": str(setup["org_b"].id), "points": 999999,
              "balance": 0, "archived_at": None, "is_super_admin": True},
        headers=_h(setup, "ORGANIZATION_OWNER"),
    )
    assert r.status_code == 200, r.text
    assert r.json()["organization_id"] == str(org.id)
    # Org update: subscription_status / slug / is_brand_org extras ignored.
    r = await client.patch(
        f"/api/v1/organizations/{org.id}",
        json={"subscription_status": "active", "slug": "hijacked",
              "is_brand_org": True},
        headers=_h(setup, "ORGANIZATION_OWNER"),
    )
    assert r.status_code == 200, r.text
    assert r.json()["slug"] == org.slug
    assert r.json()["is_brand_org"] is False
    # Register: a student caller cannot mint a super admin; anonymous
    # cannot register with a role (bootstrap already done? no super
    # admin exists in this DB, but role+org anonymous is still 401).
    r = await client.post(
        "/api/v1/auth/register",
        json={"email": unique_email("evil"), "password": STRONG_PASSWORD,
              "full_name": "Evil", "is_super_admin": True},
        headers=_h(setup, "STUDENT"),
    )
    assert r.status_code in (401, 403), r.text
    r = await client.post(
        "/api/v1/auth/register",
        json={"email": unique_email("evil2"), "password": STRONG_PASSWORD,
              "full_name": "Evil", "organization_id": str(org.id),
              "role": "ORGANIZATION_OWNER"},
    )
    assert r.status_code == 401, r.text


# --- 3. money tampering ---------------------------------------------------------

async def test_money_amount_validation(client, session):
    setup, org, group, s1 = await _setup(client, session)
    owner = _h(setup, "ORGANIZATION_OWNER")
    for bad in (0, -100, HUGE, 100.5, True, "15000"):
        r = await client.post(
            f"/api/v1/fees?organization_id={org.id}",
            json={"student_id": s1["id"], "amount": bad}, headers=owner,
        )
        assert r.status_code == 422, (bad, r.status_code, r.text)
    fee = await _fee(client, setup, org, s1)
    for bad in (0, HUGE, -HUGE, 10.5):
        r = await _pay(client, setup, org, fee["id"], bad)
        assert r.status_code == 422, (bad, r.status_code, r.text)
    # Org grade price + group price: negative/zero/huge rejected.
    for bad in (0, -1, HUGE):
        r = await client.patch(
            f"/api/v1/organizations/{org.id}/pricing",
            json={"price_prep1_piasters": bad}, headers=owner,
        )
        assert r.status_code == 422, (bad, r.text)
        r = await client.patch(
            f"/api/v1/groups/{group['id']}?organization_id={org.id}",
            json={"price_piasters": bad}, headers=owner,
        )
        if bad == 0:
            # 0 is the documented "clear group price" sentinel.
            assert r.status_code == 200 and r.json()["price_piasters"] is None
        else:
            assert r.status_code == 422, (bad, r.text)


async def test_reversal_abuse_and_currency_mismatch(client, session):
    setup, org, group, s1 = await _setup(client, session)
    fee = await _fee(client, setup, org, s1, amount=15000)
    paid = await _pay(client, setup, org, fee["id"], 10000)
    assert paid.status_code == 201, paid.text
    pid = paid.json()["id"]
    # Reversal larger than the original payment.
    r = await _pay(client, setup, org, fee["id"], -10001, reversal_of=pid)
    assert r.status_code == 422, r.text
    # Legit partial reversal, then cumulative overflow.
    r = await _pay(client, setup, org, fee["id"], -6000, reversal_of=pid)
    assert r.status_code == 201, r.text
    rev_id = r.json()["id"]
    r = await _pay(client, setup, org, fee["id"], -6000, reversal_of=pid)
    assert r.status_code == 422, r.text
    # Reversing a reversal (negative row) must not mint money.
    r = await _pay(client, setup, org, fee["id"], -1000, reversal_of=rev_id)
    assert r.status_code == 422, r.text
    # Currency mismatch: USD payment must not settle an EGP fee 1:1.
    r = await _pay(client, setup, org, fee["id"], 5000, currency="USD")
    assert r.status_code == 422, r.text
    r = await _pay(client, setup, org, fee["id"], 5000, currency="EGP")
    assert r.status_code == 201, r.text


async def test_plan_price_tampering(client, session):
    admin = await make_user(session, email=unique_email("root"),
                            is_super_admin=True)
    tokens = await login(client, admin.email)
    h = auth_headers(tokens)
    for bad in (-1, HUGE, 10.5):
        r = await client.post(
            "/api/v1/platform/plans",
            json={"name": "Bad", "slug": f"bad-{uuid.uuid4().hex[:6]}",
                  "price_monthly_piasters": bad},
            headers=h,
        )
        assert r.status_code == 422, (bad, r.status_code, r.text)
    r = await client.post(
        "/api/v1/platform/plans",
        json={"name": "BadTrial", "slug": f"bt-{uuid.uuid4().hex[:6]}",
              "price_monthly_piasters": 100, "trial_days": HUGE},
        headers=h,
    )
    assert r.status_code == 422, r.text
    r = await client.post(
        "/api/v1/platform/plans",
        json={"name": "Ok", "slug": f"ok-{uuid.uuid4().hex[:6]}",
              "price_monthly_piasters": 29900, "currency": "EGP!"},
        headers=h,
    )
    assert r.status_code == 422, r.text


# --- 4. exam integrity -----------------------------------------------------------

QUESTIONS = [
    {"question_text": "She ___ home.", "options": ["go", "goes"],
     "correct_option": 1},
    {"question_text": "They ___ happy.", "options": ["is", "are"],
     "correct_option": 1},
]


async def _exam(client, setup, org, group, **extra):
    body = {"group_id": group["id"], "title": "Quiz", "total_marks": "10",
            "mode": "mcq", "questions": QUESTIONS, **extra}
    r = await client.post(
        f"/api/v1/exams?organization_id={org.id}", json=body,
        headers=_h(setup, "TEACHER"),
    )
    assert r.status_code == 201, r.text
    return r.json()


async def test_exam_answers_never_leak_to_student(client, session):
    setup, org, group, s1 = await _setup(client, session)
    exam = await _exam(client, setup, org, group)
    stu = _h(setup, "STUDENT")
    for url in (f"/api/v1/exams/{exam['id']}/take?organization_id={org.id}",
                f"/api/v1/exams/{exam['id']}?organization_id={org.id}",
                f"/api/v1/exams?organization_id={org.id}"):
        r = await client.get(url, headers=stu)
        assert r.status_code == 200, r.text
        assert "correct_option" not in r.text, url
    # Teacher questions view (with answers) is staff-only.
    r = await client.get(
        f"/api/v1/exams/{exam['id']}/questions?organization_id={org.id}",
        headers=stu,
    )
    assert r.status_code == 403, r.text
    r = await client.get(
        f"/api/v1/exams/{exam['id']}/questions?organization_id={org.id}",
        headers=_h(setup, "PARENT"),
    )
    assert r.status_code == 403, r.text


async def test_timed_exam_deadline_and_single_submit(client, session):
    setup, org, group, s1 = await _setup(client, session)
    exam = await _exam(client, setup, org, group, time_limit_minutes=30)
    stu = _h(setup, "STUDENT")
    # Need question ids without opening the take view as the student:
    # read them as teacher.
    r = await client.get(
        f"/api/v1/exams/{exam['id']}/questions?organization_id={org.id}",
        headers=_h(setup, "TEACHER"),
    )
    qids = [q["id"] for q in r.json()["questions"]]
    answers = {"answers": [{"question_id": q, "selected_option": 0}
                           for q in qids]}
    submit = f"/api/v1/exams/{exam['id']}/submit?organization_id={org.id}"
    # HOLE: submit-first never started the server clock -> no deadline.
    r = await client.post(submit, json=answers, headers=stu)
    assert r.status_code == 422, r.text
    # Proper flow: open (starts clock), submit once.
    r = await client.get(
        f"/api/v1/exams/{exam['id']}/take?organization_id={org.id}", headers=stu
    )
    assert r.status_code == 200 and r.json()["deadline_at"], r.text
    r = await client.post(submit, json=answers, headers=stu)
    assert r.status_code == 200, r.text
    # HOLE: timed re-submit with correct_count feedback = brute force.
    better = {"answers": [{"question_id": q, "selected_option": 1}
                          for q in qids]}
    r = await client.post(submit, json=better, headers=stu)
    assert r.status_code == 422, r.text


async def test_future_exam_questions_hidden_from_student(client, session):
    setup, org, group, s1 = await _setup(client, session)
    future = (date.today() + timedelta(days=7)).isoformat()
    exam = await _exam(client, setup, org, group, exam_date=future)
    stu = _h(setup, "STUDENT")
    r = await client.get(
        f"/api/v1/exams/{exam['id']}/take?organization_id={org.id}", headers=stu
    )
    assert r.status_code in (403, 422), r.text
    assert "She ___" not in r.text
    # Staff preview still works.
    r = await client.get(
        f"/api/v1/exams/{exam['id']}/take?organization_id={org.id}",
        headers=_h(setup, "TEACHER"),
    )
    assert r.status_code == 200, r.text


async def test_model_answer_hidden_before_deadline(client, session):
    setup, org, group, s1 = await _setup(client, session)
    due = (date.today() + timedelta(days=3)).isoformat()
    r = await client.post(
        f"/api/v1/homework?organization_id={org.id}",
        json={"group_id": group["id"], "title": "HW", "due_date": due,
              "total_marks": "10", "model_answer": "SECRET ANSWER"},
        headers=_h(setup, "TEACHER"),
    )
    assert r.status_code == 201, r.text
    hw_id = r.json()["id"]
    for role in ("STUDENT", "PARENT"):
        r = await client.get(
            f"/api/v1/homework/{hw_id}?organization_id={org.id}",
            headers=_h(setup, role),
        )
        assert "SECRET ANSWER" not in r.text, (role, r.text)
        r = await client.get(
            f"/api/v1/homework?organization_id={org.id}",
            headers=_h(setup, role),
        )
        assert "SECRET ANSWER" not in r.text, (role, r.text)


# --- 5. signed video URLs --------------------------------------------------------

def test_signed_watch_token_tampering():
    from app.signed_urls import sign_watch_token, verify_watch_token

    m, u, o = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    token = sign_watch_token(m, u, o, ttl_seconds=900)
    assert verify_watch_token(token) == (m, u, o)
    body, sig = token.split(".")
    payload = json.loads(base64.urlsafe_b64decode(body + "=="))
    # Tamper student id / material / expiry, keep old signature.
    for key, val in (("u", str(uuid.uuid4())), ("m", str(uuid.uuid4())),
                     ("o", str(uuid.uuid4())), ("e", payload["e"] + 999999),
                     ("p", "download")):
        forged = dict(payload, **{key: val})
        fb = base64.urlsafe_b64encode(
            json.dumps(forged, separators=(",", ":"), sort_keys=True).encode()
        ).rstrip(b"=").decode()
        with pytest.raises(ValueError):
            verify_watch_token(f"{fb}.{sig}")
    # Flip a signature char, truncate, garbage, expired.
    with pytest.raises(ValueError):
        verify_watch_token(f"{body}.{'A' if sig[0] != 'A' else 'B'}{sig[1:]}")
    with pytest.raises(ValueError):
        verify_watch_token("not-a-token")
    expired = sign_watch_token(m, u, o, ttl_seconds=-10)
    with pytest.raises(ValueError):
        verify_watch_token(expired)


# --- 6. QR ------------------------------------------------------------------------

async def test_qr_scan_requires_staff_auth(client, session):
    setup, org, group, s1 = await _setup(client, session)
    url = f"/api/v1/attendance/scan?organization_id={org.id}"
    payload = {"group_id": group["id"], "qr_payload": "1101"}
    r = await client.post(url, json=payload)  # anonymous, guessed code
    assert r.status_code == 401, r.text
    for role in ("STUDENT", "PARENT"):
        r = await client.post(url, json=payload, headers=_h(setup, role))
        assert r.status_code == 403, (role, r.text)
    # No unauthenticated fetch-by-code either.
    r = await client.get(f"/api/v1/students?organization_id={org.id}&q=1101")
    assert r.status_code == 401, r.text


# --- 7. uploads ---------------------------------------------------------------------

async def _homework(client, setup, org, group):
    r = await client.post(
        f"/api/v1/homework?organization_id={org.id}",
        json={"group_id": group["id"], "title": "HW", "total_marks": "10"},
        headers=_h(setup, "TEACHER"),
    )
    assert r.status_code == 201, r.text
    return r.json()["id"]


async def test_homework_upload_magic_bytes(client, session):
    setup, org, group, s1 = await _setup(client, session)
    hw = await _homework(client, setup, org, group)
    url = f"/api/v1/homework/{hw}/submissions/file?organization_id={org.id}"
    stu = _h(setup, "STUDENT")
    # HTML/SVG/exe bytes wearing an image/png content-type.
    for name, data in (("x.png", HTML), ("x.png", SVG),
                       ("x.png", b"MZ" + b"\x00" * 64),
                       ("x.pdf", HTML)):
        mime = "application/pdf" if name.endswith(".pdf") else "image/png"
        r = await client.post(url, files={"file": (name, data, mime)},
                              headers=stu)
        assert r.status_code == 422, (name, data[:10], r.text)
    # SVG content-type outright.
    r = await client.post(url, files={"file": ("x.svg", SVG, "image/svg+xml")},
                          headers=stu)
    assert r.status_code == 422, r.text
    # Real PNG magic passes; download is nosniff + inline.
    r = await client.post(
        url, files={"file": ("../../evil.png", PNG, "image/png")}, headers=stu
    )
    assert r.status_code == 201, r.text
    assert r.json()["file_original_name"] == "evil.png"
    r = await client.get(
        f"/api/v1/homework/{hw}/submissions/{s1['id']}/file"
        f"?organization_id={org.id}",
        headers=_h(setup, "TEACHER"),
    )
    assert r.status_code == 200, r.text
    assert r.headers.get("x-content-type-options") == "nosniff"
    # Another student cannot fetch it (parent of nobody here either).
    r = await client.get(
        f"/api/v1/homework/{hw}/submissions/{s1['id']}/file"
        f"?organization_id={org.id}",
        headers=_h(setup, "PARENT"),
    )
    assert r.status_code == 403, r.text


async def test_logo_and_photo_svg_and_magic_rejected(client, session):
    setup, org, group, s1 = await _setup(client, session)
    owner = _h(setup, "ORGANIZATION_OWNER")
    for name, data, mime in (("logo.svg", SVG, "image/svg+xml"),
                             ("logo.png", HTML, "image/png"),
                             ("logo.png", SVG, "image/png")):
        r = await client.post(
            f"/api/v1/organizations/{org.id}/logo",
            files={"file": (name, data, mime)}, headers=owner,
        )
        assert r.status_code == 422, (name, mime, r.text)
        r = await client.post(
            f"/api/v1/students/{s1['id']}/photo?organization_id={org.id}",
            files={"file": (name, data, mime)}, headers=owner,
        )
        assert r.status_code == 422, (name, mime, r.text)
    # Oversize logo (>2MB) rejected.
    big = PNG + b"\x00" * (2 * 1024 * 1024)
    r = await client.post(
        f"/api/v1/organizations/{org.id}/logo",
        files={"file": ("logo.png", big, "image/png")}, headers=owner,
    )
    assert r.status_code == 422, r.text


async def test_voice_note_magic_and_size(client, session):
    setup, org, group, s1 = await _setup(client, session)
    hw = await _homework(client, setup, org, group)
    # Student submits text so a submission row exists.
    r = await client.post(
        f"/api/v1/homework/{hw}/submissions?organization_id={org.id}",
        json={"content": "my answer"}, headers=_h(setup, "STUDENT"),
    )
    assert r.status_code == 201, r.text
    sub_id = r.json()["id"]
    url = (f"/api/v1/smart/voice-feedback?organization_id={org.id}"
           f"&homework_submission_id={sub_id}")
    teacher = _h(setup, "TEACHER")
    # HTML wearing audio/webm.
    r = await client.post(url, files={"file": ("v.webm", HTML, "audio/webm")},
                          headers=teacher)
    assert r.status_code == 422, r.text
    # Oversize (>2MB) with valid webm magic.
    big = b"\x1a\x45\xdf\xa3" + b"\x00" * (2 * 1024 * 1024)
    r = await client.post(url, files={"file": ("v.webm", big, "audio/webm")},
                          headers=teacher)
    assert r.status_code == 422, r.text
    # Valid small webm passes; audio served nosniff.
    r = await client.post(
        url, files={"file": ("v.webm", b"\x1a\x45\xdf\xa3" + b"\x00" * 100,
                             "audio/webm")},
        headers=teacher,
    )
    assert r.status_code == 201, r.text
    voice_id = r.json()["id"]
    r = await client.get(
        f"/api/v1/smart/voice-feedback/{voice_id}/audio"
        f"?organization_id={org.id}",
        headers=teacher,
    )
    assert r.status_code == 200, r.text
    assert r.headers.get("x-content-type-options") == "nosniff"


async def test_import_async_filename_traversal(client, session, tmp_path):
    """../../x.csv must never write outside the job staging dir.
    Queue is down in tests, so the endpoint 503s after staging —
    the traversal write (and the cleanup unlink) happen before that."""
    setup, org, group, s1 = await _setup(client, session)
    from pathlib import Path

    from app.config import settings

    storage = Path(settings.storage_dir)
    escape = storage / "gate_c_escape.csv"
    escape.parent.mkdir(parents=True, exist_ok=True)
    escape.write_bytes(b"sentinel")
    try:
        r = await client.post(
            f"/api/v1/students/import-async?organization_id={org.id}",
            files={"file": ("../gate_c_escape.csv",
                            b"full_name,grade_level\nX,prep1\n", "text/csv")},
            headers=_h(setup, "ORGANIZATION_OWNER"),
        )
        assert r.status_code in (202, 503), r.text
        # Sentinel untouched: no overwrite, no cleanup-unlink.
        assert escape.read_bytes() == b"sentinel"
    finally:
        escape.unlink(missing_ok=True)
