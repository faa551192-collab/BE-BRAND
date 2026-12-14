"""P0 least-privilege scope (Dec 14, 2026 audit).

1. SUPER_ADMIN finance destination: the identity PATCH must not let a
   platform admin rewrite an org's Vodafone Cash destination with no
   support grant (money-redirection bypass), and a grant must not
   upgrade them to owner for finance either.
2. Support grant = ADMIN-equivalent supervision for finance/export,
   never ORGANIZATION_OWNER: amounts/destinations redacted, no money
   writes, no aggregates/pricing, no exports. Non-finance support
   (e.g. listing members/students) still works with a grant.
3. Assistant export = assigned groups + assigned function only:
   no org-wide student dump, no export without a job, no group
   report export outside an assigned group / function.
"""

import uuid
from datetime import UTC, datetime, timedelta

from app.auth import grant_support
from app.models import SubstituteDelegation
from tests.helpers import (
    _reset_rate_limiter,  # noqa: F401
    auth_headers,
    client,  # noqa: F401
    login,
    make_group_via_api,
    make_member,
    make_org,
    make_student_via_api,
    make_user,
    unique_email,
)

OWNER_NUMBER = "01012345678"
ATTACKER_NUMBER = "01098765432"


async def _world(client, session):
    org = await make_org(session, name="P0 Scope Org")
    owner = await make_user(session, email=unique_email("p0-owner"))
    await make_member(session, org=org, user=owner, role="ORGANIZATION_OWNER")
    owner_tokens = await login(client, owner.email)
    tokens = {"ORGANIZATION_OWNER": owner_tokens}
    student_a = await make_student_via_api(
        client, tokens, org.id, full_name="Assigned Student"
    )
    student_b = await make_student_via_api(
        client, tokens, org.id, full_name="Other Student",
        grade_level="prep2",
    )
    group_a = await make_group_via_api(client, tokens, org.id, name="Group A")
    group_b = await make_group_via_api(
        client, tokens, org.id, name="Group B", grade_level="prep2"
    )
    for group, student in ((group_a, student_a), (group_b, student_b)):
        r = await client.post(
            f"/api/v1/groups/{group['id']}/enrollments"
            f"?organization_id={org.id}",
            json={"student_id": student["id"]},
            headers=auth_headers(owner_tokens),
        )
        assert r.status_code == 201, r.text
    # Owner sets the finance destination + a fee with a known amount.
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/payment-methods",
        json={"vodafone_cash_number": OWNER_NUMBER},
        headers=auth_headers(owner_tokens),
    )
    assert r.status_code == 200, r.text
    r = await client.post(
        f"/api/v1/fees?organization_id={org.id}",
        json={
            "student_id": student_a["id"],
            "amount": 15000,
            "due_date": "2026-12-20",
        },
        headers=auth_headers(owner_tokens),
    )
    assert r.status_code == 201, r.text
    return {
        "org": org,
        "owner": owner,
        "owner_tokens": owner_tokens,
        "student_a": student_a,
        "student_b": student_b,
        "group_a": group_a,
        "group_b": group_b,
        "fee": r.json(),
    }


async def _super_admin(client, session, org, *, grant=False):
    sa = await make_user(
        session, email=unique_email("p0-sa"), is_super_admin=True
    )
    tokens = await login(client, sa.email)
    if grant:
        await grant_support(
            session,
            super_admin=sa,
            organization_id=org.id,
            duration_minutes=60,
            reason="p0 scope test",
        )
    return sa, tokens


async def _assistant(client, session, w, *, job, assigned_group=None):
    user = await make_user(session, email=unique_email("p0-asst"))
    membership = await make_member(
        session, org=w["org"], user=user, role="ASSISTANT"
    )
    membership.assistant_job = job
    if assigned_group is not None:
        now = datetime.now(UTC)
        session.add(
            SubstituteDelegation(
                organization_id=w["org"].id,
                group_id=uuid.UUID(assigned_group["id"]),
                substitute_user_id=user.id,
                granted_by=w["owner"].id,
                starts_at=now - timedelta(hours=1),
                ends_at=now + timedelta(hours=1),
            )
        )
    await session.commit()
    return user, await login(client, user.email)


# --- 1. finance destination requires grant, grant is not owner ------

async def test_super_admin_destination_no_grant_and_with_grant(
    client, session
):
    w = await _world(client, session)
    org = w["org"]
    _sa, sa_tokens = await _super_admin(client, session, org)
    h = auth_headers(sa_tokens)

    # No grant: identity PATCH must not redirect the money.
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/identity",
        json={"vodafone_cash_number": ATTACKER_NUMBER},
        headers=h,
    )
    assert r.status_code == 403, r.text

    # With a grant: still not the owner — finance destination is
    # owner-only, on every surface that can write it.
    await grant_support(
        session,
        super_admin=_sa,
        organization_id=org.id,
        duration_minutes=60,
        reason="p0 scope test",
    )
    for method, path, payload in (
        ("PATCH", f"/api/v1/organizations/{org.id}/identity",
         {"vodafone_cash_number": ATTACKER_NUMBER}),
        ("PATCH", f"/api/v1/organizations/{org.id}/payment-methods",
         {"vodafone_cash_number": ATTACKER_NUMBER}),
        ("PATCH", f"/api/v1/organizations/{org.id}/vodafone-cash",
         {"vodafone_cash_number": ATTACKER_NUMBER}),
    ):
        r = await client.request(method, path, json=payload, headers=h)
        assert r.status_code == 403, (path, r.text)

    # Destination unchanged and never disclosed to support.
    r = await client.get(
        f"/api/v1/organizations/{org.id}/payment-methods", headers=h
    )
    assert r.status_code == 200, r.text
    assert OWNER_NUMBER not in r.text
    assert r.json()["vodafone_cash_number"] is None
    r = await client.get(
        f"/api/v1/organizations/{org.id}/payment-methods",
        headers=auth_headers(w["owner_tokens"]),
    )
    assert r.json()["vodafone_cash_number"] == OWNER_NUMBER


# --- 2. support grant: supervision for finance/export, not owner ----

async def test_support_grant_finance_and_export_least_privilege(
    client, session
):
    w = await _world(client, session)
    org = w["org"]
    _sa, sa_tokens = await _super_admin(client, session, org, grant=True)
    h = auth_headers(sa_tokens)
    q = f"organization_id={org.id}"

    # Non-finance support still works (the grant is not useless).
    r = await client.get(f"/api/v1/students?{q}", headers=h)
    assert r.status_code == 200, r.text
    r = await client.get(f"/api/v1/organizations/{org.id}/members", headers=h)
    assert r.status_code == 200, r.text

    # Finance read: status only, amounts redacted (supervision).
    r = await client.get(f"/api/v1/fees/{w['fee']['id']}?{q}", headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["amount"] is None
    assert "15000" not in r.text

    # No money writes, aggregates, pricing or exports as "owner".
    checks = [
        ("POST", f"/api/v1/fees?{q}",
         {"student_id": w["student_a"]["id"], "amount": 100,
          "due_date": "2026-12-21"}),
        ("POST", f"/api/v1/fees/{w['fee']['id']}/payments?{q}",
         {"amount": 100, "method": "cash"}),
        ("GET", f"/api/v1/finance/monthly-summary?{q}&year=2026&month=12",
         None),
        ("GET", f"/api/v1/organizations/{org.id}/pricing", None),
        ("PATCH", f"/api/v1/organizations/{org.id}/pricing",
         {"prep1": 100}),
        ("GET", f"/api/v1/students/export?{q}", None),
        ("GET", f"/api/v1/org-export.xlsx?{q}", None),
        ("POST", f"/api/v1/reports/groups/{w['group_a']['id']}/export?{q}",
         None),
    ]
    for method, path, payload in checks:
        r = await client.request(method, path, json=payload, headers=h)
        assert r.status_code == 403, (method, path, r.status_code, r.text)


# --- 3. assistant export: assigned groups/functions only ------------

async def test_assistant_export_scoped_to_assigned_group_and_job(
    client, session
):
    w = await _world(client, session)
    org = w["org"]
    q = f"organization_id={org.id}"

    # No assigned job: no export at all (fail closed).
    _u, tokens = await _assistant(client, session, w, job=None,
                                 assigned_group=w["group_a"])
    r = await client.get(f"/api/v1/students/export?{q}",
                         headers=auth_headers(tokens))
    assert r.status_code == 403, r.text

    # Job assigned but no assigned group: no org-wide dump.
    _u, tokens = await _assistant(client, session, w, job="attendance")
    r = await client.get(f"/api/v1/students/export?{q}",
                         headers=auth_headers(tokens))
    assert r.status_code == 403, r.text

    # Job + assigned group A: export contains A only, never B.
    _u, tokens = await _assistant(client, session, w, job="attendance",
                                 assigned_group=w["group_a"])
    h = auth_headers(tokens)
    r = await client.get(f"/api/v1/students/export?{q}", headers=h)
    assert r.status_code == 200, r.text
    assert "Assigned Student" in r.text
    assert "Other Student" not in r.text
    # Explicitly asking for the unassigned group is refused.
    r = await client.get(
        f"/api/v1/students/export?{q}&group_id={w['group_b']['id']}",
        headers=h,
    )
    assert r.status_code == 403, r.text


async def test_assistant_group_report_export_scope(client, session,
                                                    monkeypatch):
    w = await _world(client, session)
    org = w["org"]
    q = f"organization_id={org.id}"

    async def fake_enqueue(job_name, job_id, pool=None, **kwargs):
        return None

    monkeypatch.setattr("app.routers.reports.enqueue_job", fake_enqueue)

    # Fees-only assistant assigned to group A: the report carries
    # attendance+grades, outside their function -> 403.
    _u, tokens = await _assistant(client, session, w, job="fees",
                                 assigned_group=w["group_a"])
    r = await client.post(
        f"/api/v1/reports/groups/{w['group_a']['id']}/export?{q}",
        headers=auth_headers(tokens),
    )
    assert r.status_code == 403, r.text

    # Attendance assistant: assigned group queues, other group 403.
    _u, tokens = await _assistant(client, session, w, job="attendance",
                                 assigned_group=w["group_a"])
    h = auth_headers(tokens)
    r = await client.post(
        f"/api/v1/reports/groups/{w['group_b']['id']}/export?{q}",
        headers=h,
    )
    assert r.status_code == 403, r.text
    r = await client.post(
        f"/api/v1/reports/groups/{w['group_a']['id']}/export?{q}",
        headers=h,
    )
    assert r.status_code == 202, r.text
