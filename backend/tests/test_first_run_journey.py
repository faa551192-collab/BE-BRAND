"""Stranger-teacher first-run journey (launch prep, Task C).

One scripted end-to-end walk of what a brand-new teacher actually
does on day one, through the real HTTP API only (the single DB seed
is the platform SUPER_ADMIN, who must exist before anyone can be
onboarded — self-registration is closed by design, see step 0):

 0. Stranger tries to self-register          -> closed, told why
 1. SUPER_ADMIN creates org + owner           -> trial org
 2. Owner logs in, GET /auth/me               -> sees own org identity
 3. Empty state: lists + teacher hub          -> onboarding next step
 4. Create first group (with weekly schedule)
 5. Add first student INTO that group         -> enrolled in one call
 6. Record attendance for today
 7. Create fee (amount omitted -> derived) + record payment
 8. Assign homework (no total_marks typed)    -> roster shows student
 9. Invite link -> public preview -> guardian-consent redeem
    -> second student auto-enrolled; replay is 410
10. Hub onboarding checklist is complete

Friction this journey exposed and the fixes it pins (backend only):
- closed self-registration answered a bare "Authentication
  required." with no next step for the stranger;
- /auth/me memberships carried only an org UUID (no name/slug), so
  a first login could not show the teacher their own center;
- the hub had no onboarding/empty-state signal — a brand-new org
  looked identical to a broken one (all zeros, no next action);
- adding a student could not enroll them: a second call was
  required before attendance/homework roster could see them, and a
  teacher who skipped it hit "must be enrolled" 422s;
- homework required total_marks even though marking is pass/fail.
"""

import uuid
from datetime import date, timedelta

from tests.helpers import (
    STRONG_PASSWORD,
    _reset_rate_limiter,  # noqa: F401  (fixture)
    auth_headers,
    client,  # noqa: F401  (fixture)
    login,
    make_user,
    unique_email,
)


def _slug() -> str:
    return f"stranger-{uuid.uuid4().hex[:10]}"


async def _hub(client, tokens, org_id):
    response = await client.get(
        f"/api/v1/teacher/hub?organization_id={org_id}",
        headers=auth_headers(tokens),
    )
    assert response.status_code == 200, response.text
    return response.json()


async def test_stranger_teacher_first_run_journey(client, session):
    # -- 0. Self-registration is closed, and says so ------------------
    stranger_email = unique_email("stranger")
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "email": stranger_email,
            "password": STRONG_PASSWORD,
            "full_name": "Stranger Teacher",
        },
    )
    assert response.status_code == 401, response.text
    message = response.json()["error"]["message"].lower()
    assert "closed" in message and "platform admin" in message, message

    # -- 1. SUPER_ADMIN creates the org + owner in one call -----------
    sa = await make_user(
        session, email=unique_email("sa"), is_super_admin=True
    )
    sa_tokens = await login(client, sa.email)
    slug = _slug()
    response = await client.post(
        "/api/v1/organizations",
        json={
            "name": "Stranger English Center",
            "slug": slug,
            "phone": "01000000000",
            "owner_email": stranger_email,
            "owner_password": STRONG_PASSWORD,
            "owner_full_name": "Stranger Teacher",
        },
        headers=auth_headers(sa_tokens),
    )
    assert response.status_code == 201, response.text
    org = response.json()
    org_id = org["id"]
    assert org["subscription_status"] == "trial"

    # -- 2. Owner first login: /auth/me names their own center --------
    owner = await login(client, stranger_email)
    headers = auth_headers(owner)
    response = await client.get("/api/v1/auth/me", headers=headers)
    assert response.status_code == 200, response.text
    me = response.json()
    assert me["is_super_admin"] is False
    assert len(me["memberships"]) == 1
    membership = me["memberships"][0]
    assert membership["organization_id"] == org_id
    assert membership["role"] == "ORGANIZATION_OWNER"
    assert membership["organization_name"] == "Stranger English Center"
    assert membership["organization_slug"] == slug

    # -- 3. Empty state is empty AND points at the first action -------
    for path in ("groups", "students", "fees", "homework"):
        response = await client.get(
            f"/api/v1/{path}?organization_id={org_id}", headers=headers
        )
        assert response.status_code == 200, (path, response.text)
        assert response.json()["total"] == 0, path
    hub = await _hub(client, owner, org_id)
    assert hub["business"]["expected_piasters"] == 0
    onboarding = hub["onboarding"]
    assert onboarding["completed"] == 0
    assert onboarding["is_complete"] is False
    assert onboarding["next_step"] == "create_group"
    assert [s["key"] for s in onboarding["steps"]] == [
        "create_group",
        "add_student",
        "record_attendance",
        "create_fee",
        "assign_homework",
        "share_invite_link",
    ]
    assert all(s["done"] is False for s in onboarding["steps"])

    # -- 4. First group, with a real weekly schedule ------------------
    response = await client.post(
        f"/api/v1/groups?organization_id={org_id}",
        json={
            "name": "Prep 1 — Saturday 4pm",
            "grade_level": "prep1",
            "schedules": [
                {"weekday": 6, "start_time": "16:00", "end_time": "17:30"}
            ],
        },
        headers=headers,
    )
    assert response.status_code == 201, response.text
    group = response.json()
    group_id = group["id"]
    assert group["student_count"] == 0
    assert group["branch_id"]  # default branch auto-assigned
    hub = await _hub(client, owner, org_id)
    assert hub["onboarding"]["next_step"] == "add_student"

    # -- 5. First student, enrolled into the group in the same call ---
    response = await client.post(
        f"/api/v1/students?organization_id={org_id}",
        json={
            "full_name": "Ahmed Ali",
            "grade_level": "prep1",
            "phone": "01011111111",
            "parent_phone": "01022222222",
            "group_id": group_id,
        },
        headers=headers,
    )
    assert response.status_code == 201, response.text
    student = response.json()
    student_id = student["id"]
    assert student["code"]  # auto-generated QR code from day one
    response = await client.get(
        f"/api/v1/groups/{group_id}/enrollments"
        f"?organization_id={org_id}",
        headers=headers,
    )
    assert response.status_code == 200, response.text
    assert [e["student_id"] for e in response.json()] == [student_id]

    # -- 6. Attendance for today (no separate enroll step needed) -----
    response = await client.post(
        f"/api/v1/attendance?organization_id={org_id}",
        json={
            "group_id": group_id,
            "session_date": date.today().isoformat(),
            "records": [{"student_id": student_id, "status": "present"}],
        },
        headers=headers,
    )
    assert response.status_code == 201, response.text
    assert response.json()[0]["status"] == "present"
    assert response.json()[0]["student_name"] == "Ahmed Ali"

    # -- 7. Fee with amount omitted derives the grade price, then pay -
    response = await client.post(
        f"/api/v1/fees?organization_id={org_id}",
        json={
            "student_id": student_id,
            "due_date": (date.today() + timedelta(days=7)).isoformat(),
            "description": "First month",
        },
        headers=headers,
    )
    assert response.status_code == 201, response.text
    fee = response.json()
    assert fee["amount"] == 13000  # platform default: 130 EGP prep1
    assert fee["status"] == "unpaid"
    assert fee["balance"] == 13000
    response = await client.post(
        f"/api/v1/fees/{fee['id']}/payments?organization_id={org_id}",
        json={"amount": 13000, "method": "cash"},
        headers=headers,
    )
    assert response.status_code == 201, response.text
    response = await client.get(
        f"/api/v1/fees/{fee['id']}?organization_id={org_id}",
        headers=headers,
    )
    assert response.json()["status"] == "paid"
    assert response.json()["balance"] == 0

    # -- 8. Homework without typing total_marks (pass/fail marking) ---
    response = await client.post(
        f"/api/v1/homework?organization_id={org_id}",
        json={
            "group_id": group_id,
            "title": "Unit 1 exercises",
            "due_date": (date.today() + timedelta(days=2)).isoformat(),
        },
        headers=headers,
    )
    assert response.status_code == 201, response.text
    homework = response.json()
    assert homework["total_marks"] == 10
    response = await client.get(
        f"/api/v1/homework/{homework['id']}/roster"
        f"?organization_id={org_id}",
        headers=headers,
    )
    assert response.status_code == 200, response.text
    roster = response.json()
    assert roster["counts"]["total"] == 1
    assert roster["students"][0]["student_id"] == student_id
    assert roster["students"][0]["state"] == "missing"

    # -- 9. Invite link: preview, consent redeem, replay refused ------
    response = await client.post(
        f"/api/v1/teacher/invites?organization_id={org_id}",
        json={"group_id": group_id},
        headers=headers,
    )
    assert response.status_code == 201, response.text
    invite = response.json()
    assert invite["url"] == f"/invite/{invite['token']}"
    # Public preview (no auth): org/group identity + consent text.
    client.cookies.clear()
    response = await client.get(f"/api/v1/invites/{invite['token']}")
    assert response.status_code == 200, response.text
    preview = response.json()
    assert preview["organization_name"] == "Stranger English Center"
    assert preview["group_name"] == "Prep 1 — Saturday 4pm"
    consent_version = preview["consent"]["version"]
    redeem = {
        "full_name": "Mona Samy",
        "phone": "01033333333",
        "parent_phone": "01044444444",
        "guardian_name": "Samy Mona",
        "guardian_phone": "01044444444",
        "relationship": "father",
        "consent_version": consent_version,
        "consent_accepted": True,
        "whatsapp_opt_in": True,
    }
    response = await client.post(
        f"/api/v1/invites/{invite['token']}/redeem", json=redeem
    )
    assert response.status_code == 201, response.text
    response = await client.get(
        f"/api/v1/groups/{group_id}/enrollments"
        f"?organization_id={org_id}",
        headers=headers,
    )
    names = {e["full_name"] for e in response.json()}
    assert names == {"Ahmed Ali", "Mona Samy"}
    # One-shot: the same link cannot register a second student.
    response = await client.post(
        f"/api/v1/invites/{invite['token']}/redeem", json=redeem
    )
    assert response.status_code == 410, response.text

    # -- 10. Onboarding checklist complete; student file has it all ---
    hub = await _hub(client, owner, org_id)
    onboarding = hub["onboarding"]
    assert onboarding["completed"] == onboarding["total"] == 6
    assert onboarding["is_complete"] is True
    assert onboarding["next_step"] is None
    response = await client.get(
        f"/api/v1/teacher/students/{student_id}/file"
        f"?organization_id={org_id}",
        headers=headers,
    )
    assert response.status_code == 200, response.text
    student_file = response.json()
    assert student_file["student"]["full_name"] == "Ahmed Ali"


async def test_add_student_with_unknown_group_creates_nothing(
    client, session
):
    """group_id on student-create is atomic: a bad group must not
    leave an orphan student behind (the teacher would re-add them
    and end up with duplicates)."""
    sa = await make_user(
        session, email=unique_email("sa"), is_super_admin=True
    )
    sa_tokens = await login(client, sa.email)
    owner_email = unique_email("owner")
    response = await client.post(
        "/api/v1/organizations",
        json={
            "name": "Atomic Center",
            "slug": _slug(),
            "owner_email": owner_email,
            "owner_password": STRONG_PASSWORD,
            "owner_full_name": "Atomic Owner",
        },
        headers=auth_headers(sa_tokens),
    )
    assert response.status_code == 201, response.text
    org_id = response.json()["id"]
    owner = await login(client, owner_email)
    headers = auth_headers(owner)

    response = await client.post(
        f"/api/v1/students?organization_id={org_id}",
        json={
            "full_name": "Orphan Risk",
            "grade_level": "prep1",
            "group_id": str(uuid.uuid4()),
        },
        headers=headers,
    )
    assert response.status_code == 404, response.text
    response = await client.get(
        f"/api/v1/students?organization_id={org_id}", headers=headers
    )
    assert response.json()["total"] == 0
