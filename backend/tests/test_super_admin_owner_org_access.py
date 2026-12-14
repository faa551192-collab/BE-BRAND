"""SUPER_ADMIN who is also a real org owner (Dec 15 regression sweep).

The platform owner account carries ``is_super_admin=True`` AND real
ORGANIZATION_OWNER memberships (in more than one org). Role
resolution must use the real membership for the org being acted in —
never demand a time-limited support grant from the org's own owner,
and never resolve the role from a different org's membership.

Every domain surface is exercised in the SECOND org (org_b), so an
org-context mismatch (role/context resolved from the first
membership) fails here. A super admin with NO membership in an org
must still be refused on the same surfaces (support grant required).
"""

from datetime import UTC, date, datetime, timedelta

from tests.helpers import (
    _reset_rate_limiter,  # noqa: F401
    auth_headers,
    client,  # noqa: F401
    login,
    make_member,
    make_org,
    make_user,
    org_with_roles,
    unique_email,
)


async def _super_admin_owner_of_two_orgs(session, client):
    setup = await org_with_roles(session, client)
    owner = setup["users"]["ORGANIZATION_OWNER"]
    owner.is_super_admin = True
    await session.commit()
    # Second real ownership: the same account also owns org_b.
    await make_member(
        session, org=setup["org_b"], user=owner, role="ORGANIZATION_OWNER"
    )
    tokens = await login(client, owner.email)
    return setup, auth_headers(tokens)


async def test_super_admin_owner_second_org_all_domains(client, session):
    setup, h = await _super_admin_owner_of_two_orgs(session, client)
    org = setup["org_b"]  # act in the second org, not the first
    q = f"?organization_id={org.id}"

    async def call(method, url, json=None, expect=(200, 201)):
        r = await client.request(method, url, json=json, headers=h)
        assert r.status_code in expect, (method, url, r.status_code, r.text)
        return r

    # groups + students + enrollment
    group = (await call("POST", f"/api/v1/groups{q}", {
        "name": "Prep 1 — Second Org", "grade_level": "prep1",
    })).json()
    student = (await call("POST", f"/api/v1/students{q}", {
        "full_name": "Second Org Student", "grade_level": "prep1",
    })).json()
    await call(
        "POST", f"/api/v1/groups/{group['id']}/enrollments{q}",
        {"student_id": student["id"]},
    )
    await call("GET", f"/api/v1/groups{q}")
    await call("GET", f"/api/v1/groups/{group['id']}/summary{q}")

    # attendance
    await call("POST", f"/api/v1/attendance{q}", {
        "group_id": group["id"],
        "session_date": date.today().isoformat(),
        "records": [{"student_id": student["id"], "status": "present"}],
    })
    await call("GET", f"/api/v1/attendance{q}")
    await call("GET", f"/api/v1/attendance/summary{q}")

    # finance (owner sees amounts; waive is owner-only)
    fee = (await call("POST", f"/api/v1/fees{q}", {
        "student_id": student["id"], "amount": 13000,
        "description": "December",
    })).json()
    assert fee["amount"] == 13000
    await call("GET", f"/api/v1/fees{q}")
    await call("POST", f"/api/v1/fees/{fee['id']}/waive{q}",
               {"reason": "owner waiver"})

    # exams
    exam = (await call("POST", f"/api/v1/exams{q}", {
        "group_id": group["id"], "title": "Unit 1", "total_marks": 20,
    })).json()
    await call("GET", f"/api/v1/exams{q}")
    await call("GET", f"/api/v1/exams/{exam['id']}/results{q}")

    # homework + retention month close (retention._resolve_role mirror)
    hw = (await call("POST", f"/api/v1/homework{q}", {
        "group_id": group["id"], "title": "HW 1", "total_marks": 10,
        "due_date": (date.today() + timedelta(days=3)).isoformat(),
    })).json()
    await call("GET", f"/api/v1/homework{q}")
    await call("GET", f"/api/v1/homework/months{q}&group_id={group['id']}")
    month = (date.today() + timedelta(days=3)).strftime("%Y-%m")
    await call("POST", f"/api/v1/homework/months/close{q}",
               {"group_id": group["id"], "month": month})

    # lessons (link material)
    await call("POST", f"/api/v1/learning-materials/link{q}", {
        "group_id": group["id"], "title": "Lesson 1",
        "external_url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    })
    await call("GET", f"/api/v1/learning-materials{q}")

    # smart (require_org_member surfaces)
    await call("GET", f"/api/v1/smart/today{q}")
    today = date.today()
    await call(
        "GET",
        f"/api/v1/smart/calendar{q}&year={today.year}&month={today.month}",
    )
    await call("GET", f"/api/v1/smart/delegations{q}")
    await call("GET", f"/api/v1/smart/push/status{q}")

    # notifications
    await call("GET", f"/api/v1/notifications{q}")
    await call("GET", f"/api/v1/notifications/unread-count{q}")
    await call("POST", f"/api/v1/notifications/read-all{q}")

    # members + prices (owner-only pricing)
    await call("GET", f"/api/v1/organizations/{org.id}/members")
    teacher = setup["users"]["TEACHER"]
    await call("POST", f"/api/v1/organizations/{org.id}/members", {
        "email": teacher.email, "role": "ASSISTANT",
        "assistant_job": "attendance",
    })
    await call(
        "PATCH",
        f"/api/v1/organizations/{org.id}/members/{teacher.id}/job",
        {"assistant_job": "fees"},
    )
    await call(
        "PATCH", f"/api/v1/organizations/{org.id}/members/{teacher.id}",
        {"role": "TEACHER"},
    )
    await call(
        "DELETE", f"/api/v1/organizations/{org.id}/members/{teacher.id}",
    )
    await call("GET", f"/api/v1/organizations/{org.id}/pricing")
    priced = (await call(
        "PATCH", f"/api/v1/organizations/{org.id}/pricing",
        {"price_prep1_piasters": 13000},
    )).json()
    assert priced["prices"]["prep1"]["override_piasters"] == 13000

    # reports (core scopes + require_org_member export gate is
    # exercised via jobs list; the export queue itself needs Redis)
    await call("GET", f"/api/v1/reports/at-risk{q}")
    await call("GET", f"/api/v1/reports/attention{q}")
    await call("GET", f"/api/v1/reports/groups/{group['id']}{q}")
    await call("GET", f"/api/v1/reports/students/{student['id']}{q}")
    await call("GET", f"/api/v1/jobs{q}")

    # scheduled messages (phase23b)
    send_at = (datetime.now(UTC) + timedelta(days=1)).isoformat()
    msg = (await call("POST", f"/api/v1/scheduled-messages{q}", {
        "title": "Reminder", "body": "Class tomorrow",
        "send_at": send_at, "group_id": group["id"],
    })).json()
    await call("GET", f"/api/v1/scheduled-messages{q}")
    await call("POST", f"/api/v1/scheduled-messages/{msg['id']}/cancel{q}")

    # subscription self-service (auth.require_org_access dependency)
    await call("GET", f"/api/v1/organizations/{org.id}/subscription/plans")

    # group cascade delete is OWNER-only via retention._resolve_role:
    # a super-admin owner must not be demoted to support-ADMIN here.
    spare = (await call("POST", f"/api/v1/groups{q}", {
        "name": "Spare Group", "grade_level": "prep1",
    })).json()
    await call(
        "DELETE", f"/api/v1/groups/{spare['id']}{q}",
        {"confirm_name": "Spare Group"}, expect=(200,),
    )


async def test_super_admin_without_membership_still_refused(client, session):
    """No membership + no support grant: the same owner-only surfaces
    stay closed (the fix must not turn is_super_admin into a bypass)."""
    setup, h = await _super_admin_owner_of_two_orgs(session, client)
    other = await make_org(session, name="Not Mine")
    q = f"?organization_id={other.id}"
    # A real group in the foreign org (homework-month close loads
    # the group before resolving the role, so a fake id would 404
    # and prove nothing about authorization).
    other_owner = await make_user(
        session, email=unique_email("other-owner")
    )
    await make_member(
        session, org=other, user=other_owner, role="ORGANIZATION_OWNER"
    )
    other_h = auth_headers(await login(client, other_owner.email))
    r = await client.post(
        f"/api/v1/groups{q}",
        json={"name": "Foreign Group", "grade_level": "prep1"},
        headers=other_h,
    )
    assert r.status_code == 201, r.text
    group_id = r.json()["id"]
    for method, url, payload in [
        ("GET", f"/api/v1/organizations/{other.id}/members", None),
        ("GET", f"/api/v1/organizations/{other.id}/pricing", None),
        ("GET", f"/api/v1/smart/today{q}", None),
        ("GET", f"/api/v1/reports/at-risk{q}", None),
        ("GET", f"/api/v1/scheduled-messages{q}", None),
        ("POST", f"/api/v1/homework/months/close{q}",
         {"group_id": group_id, "month": "2026-12"}),
        ("DELETE", f"/api/v1/groups/{group_id}{q}",
         {"confirm_name": "Foreign Group"}),
    ]:
        r = await client.request(method, url, json=payload, headers=h)
        assert r.status_code == 403, (method, url, r.status_code, r.text)
