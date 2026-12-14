"""Staff-issued password reset links (phone-first recovery fallback).

Owner/admin/teacher issue a one-time link for a student/parent member
and hand it over (e.g. WhatsApp) when the WhatsApp OTP cannot reach
them. The link is account takeover if mis-scoped, so these tests pin
the privilege rules: issuer roles, target roles, no self, no staff
targets, no cross-org staff accounts, no support-grant minting,
single-use, prior tokens burned, audit without the token.
"""

import pytest
from sqlalchemy import select

from app.models import AuditLog
from tests.helpers import (
    auth_headers,
    client,  # noqa: F401  (fixture)
    login,
    make_member,
    make_org,
    make_user,
    org_with_roles,
    unique_email,
)

NEW_PASSWORD = "New-Strong-Pass-2026!"


def _url(org_id, user_id):
    return (
        f"/api/v1/organizations/{org_id}/members/{user_id}"
        "/password-reset-link"
    )


@pytest.mark.asyncio
async def test_teacher_issues_link_student_resets_and_logs_in(
    session, client
):
    ctx = await org_with_roles(session, client)
    org, users, tokens = ctx["org"], ctx["users"], ctx["tokens"]
    student = users["STUDENT"]

    r = await client.post(
        _url(org.id, student.id),
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 201, r.text
    assert r.headers.get("cache-control") == "no-store"
    body = r.json()
    assert body["role"] == "STUDENT"
    assert body["reset_path"].startswith("/reset-password?token=")
    token = body["reset_token"]
    assert body["reset_path"].endswith(token)

    # The holder sets their own password; staff never knew it.
    r = await client.post(
        "/api/v1/auth/password-reset/confirm",
        json={"token": token, "new_password": NEW_PASSWORD},
    )
    assert r.status_code == 200, r.text
    await login(client, student.email, NEW_PASSWORD)

    # Single-use: the same link cannot reset again.
    r = await client.post(
        "/api/v1/auth/password-reset/confirm",
        json={"token": token, "new_password": "Another-Strong-2026!"},
    )
    assert r.status_code == 400, r.text

    # Audit: issuance recorded, token nowhere in it.
    rows = (
        await session.execute(
            select(AuditLog).where(
                AuditLog.action == "auth.password_reset_issued_by_staff"
            )
        )
    ).scalars().all()
    assert len(rows) == 1
    assert rows[0].actor_user_id == users["TEACHER"].id
    assert rows[0].target_id == student.id
    assert token not in repr(rows[0].details)


@pytest.mark.asyncio
async def test_owner_and_admin_can_issue_assistant_cannot(
    session, client
):
    ctx = await org_with_roles(session, client)
    org, users, tokens = ctx["org"], ctx["users"], ctx["tokens"]
    for role in ("ORGANIZATION_OWNER", "ADMIN"):
        r = await client.post(
            _url(org.id, users["PARENT"].id),
            headers=auth_headers(tokens[role]),
        )
        assert r.status_code == 201, (role, r.text)
    for role in ("ASSISTANT", "STUDENT", "PARENT"):
        r = await client.post(
            _url(org.id, users["STUDENT"].id),
            headers=auth_headers(tokens[role]),
        )
        assert r.status_code == 403, (role, r.text)


@pytest.mark.asyncio
async def test_staff_targets_and_self_are_refused(session, client):
    ctx = await org_with_roles(session, client)
    org, users, tokens = ctx["org"], ctx["users"], ctx["tokens"]
    # Teacher cannot reset owner/admin/teacher/assistant accounts.
    for target_role in (
        "ORGANIZATION_OWNER", "ADMIN", "TEACHER", "ASSISTANT",
    ):
        r = await client.post(
            _url(org.id, users[target_role].id),
            headers=auth_headers(tokens["TEACHER"]),
        )
        assert r.status_code == 403, (target_role, r.text)
    # Nobody issues a link for themselves.
    r = await client.post(
        _url(org.id, users["ORGANIZATION_OWNER"].id),
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 403, r.text


@pytest.mark.asyncio
async def test_cross_org_staff_account_cannot_be_reset_via_parent_role(
    session, client
):
    """The password is global: a user who is TEACHER in org B and
    PARENT in org A must not be resettable by org A's staff."""
    ctx = await org_with_roles(session, client)
    org, org_b, tokens = ctx["org"], ctx["org_b"], ctx["tokens"]
    dual = await make_user(session, email=unique_email("dual"))
    await make_member(session, org=org, user=dual, role="PARENT")
    await make_member(session, org=org_b, user=dual, role="TEACHER")
    r = await client.post(
        _url(org.id, dual.id),
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 403, r.text


@pytest.mark.asyncio
async def test_other_org_staff_and_non_member_target_refused(
    session, client
):
    ctx = await org_with_roles(session, client)
    org, users = ctx["org"], ctx["users"]
    # Org B's owner has no membership in org A.
    r = await client.post(
        _url(org.id, users["STUDENT"].id),
        headers=auth_headers(ctx["tokens_b"]),
    )
    assert r.status_code == 403, r.text
    # Target who is not a member of the org at all.
    outsider = await make_user(session, email=unique_email("outsider"))
    r = await client.post(
        _url(org.id, outsider.id),
        headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 404, r.text


@pytest.mark.asyncio
async def test_super_admin_without_membership_cannot_mint(
    session, client
):
    """Support access must never mint credentials: a super admin with
    no real membership in the org gets 403 (support grant or not)."""
    ctx = await org_with_roles(session, client)
    org, users = ctx["org"], ctx["users"]
    root = await make_user(
        session, email=unique_email("root"), is_super_admin=True
    )
    root_tokens = await login(client, root.email)
    r = await client.post(
        _url(org.id, users["STUDENT"].id),
        headers=auth_headers(root_tokens),
    )
    assert r.status_code == 403, r.text


@pytest.mark.asyncio
async def test_new_link_burns_previous_and_unauthenticated_refused(
    session, client
):
    ctx = await org_with_roles(session, client)
    org, users, tokens = ctx["org"], ctx["users"], ctx["tokens"]
    url = _url(org.id, users["PARENT"].id)
    r = await client.post(url)  # no auth
    assert r.status_code == 401, r.text
    first = (
        await client.post(
            url, headers=auth_headers(tokens["ADMIN"])
        )
    ).json()["reset_token"]
    second = (
        await client.post(
            url, headers=auth_headers(tokens["ADMIN"])
        )
    ).json()["reset_token"]
    assert first != second
    r = await client.post(
        "/api/v1/auth/password-reset/confirm",
        json={"token": first, "new_password": NEW_PASSWORD},
    )
    assert r.status_code == 400, r.text  # burned by the newer link
    r = await client.post(
        "/api/v1/auth/password-reset/confirm",
        json={"token": second, "new_password": NEW_PASSWORD},
    )
    assert r.status_code == 200, r.text
