"""Authentication tests (Phase 4) — registration, login, JWT access/refresh,
rotation + reuse detection, logout, password reset, rate limiting, support
mode. All against the real test PostgreSQL database (no mocks).

NOTE: the bootstrap test recreates its first-run precondition itself
(demote/restore existing SUPER_ADMINs), so file order no longer matters.
"""

from datetime import UTC, timedelta

import pytest
from sqlalchemy import select

from app.auth import request_password_reset
from app.models import AuditLog, PasswordReset, User
from app.security import create_access_token
from tests.helpers import (
    STRONG_PASSWORD,
    _reset_rate_limiter,  # noqa: F401  (autouse fixture)
    auth_headers,
    client,  # noqa: F401  (fixture, used by the tests below)
    login,
    make_member,
    make_org,
    make_user,
    tokens_from_response,
    unique_email,
)

# --- registration ----------------------------------------------------------

async def test_bootstrap_first_super_admin(client, session):
    # Isolation (closure Dec 16 2026): the shared test DB may already
    # contain SUPER_ADMINs created by earlier files in the batch
    # (platform/super-admin files run first in the 213 batch), which
    # correctly closes unauthenticated bootstrap and made this test
    # order-dependent. Recreate the first-run precondition locally:
    # demote every existing super admin, free the bootstrap email if
    # a previous run left it, then restore everything afterwards so
    # later tests see the state they expect. The endpoint behaviour
    # under test is unchanged.
    existing = (
        await session.execute(
            select(User).where(User.is_super_admin.is_(True))
        )
    ).scalars().all()
    existing_ids = [u.id for u in existing]
    for u in existing:
        u.is_super_admin = False
    leftover = (
        await session.execute(
            select(User).where(User.email == "bootstrap@example.com")
        )
    ).scalar_one_or_none()
    if leftover is not None:
        leftover.email = unique_email("bootstrap-old")
    await session.commit()
    try:
        await _bootstrap_flow(client)
    finally:
        boot = (
            await session.execute(
                select(User).where(User.email == "bootstrap@example.com")
            )
        ).scalar_one_or_none()
        if boot is not None:
            boot.is_super_admin = False
        for uid in existing_ids:
            restored = await session.get(User, uid)
            if restored is not None:
                restored.is_super_admin = True
        await session.commit()


async def _bootstrap_flow(client):
    # No SUPER_ADMIN exists yet: unauthenticated bootstrap works.
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "bootstrap@example.com",
            "password": STRONG_PASSWORD,
            "full_name": "Bootstrap Admin",
            "is_super_admin": True,
        },
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["email"] == "bootstrap@example.com"
    assert body["is_super_admin"] is True
    assert "password_hash" not in body
    assert "password" not in body

    # A second unauthenticated bootstrap is refused.
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "bootstrap2@example.com",
            "password": STRONG_PASSWORD,
            "full_name": "Second Admin",
            "is_super_admin": True,
        },
    )
    assert response.status_code == 401

    # Unauthenticated registration of a plain user is refused too.
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "plain@example.com",
            "password": STRONG_PASSWORD,
            "full_name": "Plain User",
        },
    )
    assert response.status_code == 401


async def test_register_weak_and_common_password(client):
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "email": unique_email("weak"),
            "password": "short",
            "full_name": "Weak",
            "is_super_admin": True,
        },
    )
    assert response.status_code == 422
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "email": unique_email("common"),
            "password": "password123",
            "full_name": "Common",
            "is_super_admin": True,
        },
    )
    assert response.status_code == 422


async def test_register_duplicate_email(client, session):
    email = unique_email("dup")
    await make_user(session, email=email)
    # Register as an existing user: need a caller. Use the bootstrap admin
    # created by the first test (a SUPER_ADMIN exists by now).
    admin = await make_user(
        session, email=unique_email("admin"), is_super_admin=True
    )
    tokens = await login(client, admin.email)
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "password": STRONG_PASSWORD,
            "full_name": "Duplicate",
        },
        headers=auth_headers(tokens),
    )
    assert response.status_code == 409


async def test_register_by_super_admin_and_org_owner(client, session):
    org = await make_org(session, name="Reg Org")
    admin = await make_user(
        session, email=unique_email("sa"), is_super_admin=True
    )
    admin_tokens = await login(client, admin.email)

    # SUPER_ADMIN creates an ORG_OWNER inside the org.
    owner_email = unique_email("owner")
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "email": owner_email,
            "password": STRONG_PASSWORD,
            "full_name": "Org Owner",
            "organization_id": str(org.id),
            "role": "ORGANIZATION_OWNER",
        },
        headers=auth_headers(admin_tokens),
    )
    assert response.status_code == 201, response.text

    # The new owner logs in and creates a TEACHER in their own org.
    owner_tokens = await login(client, owner_email)
    teacher_email = unique_email("teacher")
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "email": teacher_email,
            "password": STRONG_PASSWORD,
            "full_name": "Teacher",
            "organization_id": str(org.id),
            "role": "TEACHER",
        },
        headers=auth_headers(owner_tokens),
    )
    assert response.status_code == 201, response.text

    # /me shows the teacher's membership with the right role and org.
    teacher_tokens = await login(client, teacher_email)
    response = await client.get(
        "/api/v1/auth/me", headers=auth_headers(teacher_tokens)
    )
    assert response.status_code == 200
    body = response.json()
    assert body["email"] == teacher_email
    assert body["memberships"] == [
        {
            "organization_id": str(org.id),
            "role": "TEACHER",
            "assistant_job": None,  # Phase 18: /me carries the job (null here)
            # First-run journey: /me names the org, not just its UUID.
            "organization_name": "Reg Org",
            "organization_slug": org.slug,
        }
    ]


async def test_register_denied_for_teacher_and_cross_org(client, session):
    org_a = await make_org(session, name="Org A")
    org_b = await make_org(session, name="Org B")
    owner_a = await make_user(session, email=unique_email("ownera"))
    await make_member(session, org=org_a, user=owner_a, role="ORGANIZATION_OWNER")
    teacher = await make_user(session, email=unique_email("teachera"))
    await make_member(session, org=org_a, user=teacher, role="TEACHER")

    owner_tokens = await login(client, owner_a.email)
    teacher_tokens = await login(client, teacher.email)

    # A TEACHER cannot create users, even in their own org.
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "email": unique_email("x"),
            "password": STRONG_PASSWORD,
            "full_name": "X",
            "organization_id": str(org_a.id),
            "role": "STUDENT",
        },
        headers=auth_headers(teacher_tokens),
    )
    assert response.status_code == 403

    # An ORG_OWNER cannot create a member in another org.
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "email": unique_email("y"),
            "password": STRONG_PASSWORD,
            "full_name": "Y",
            "organization_id": str(org_b.id),
            "role": "TEACHER",
        },
        headers=auth_headers(owner_tokens),
    )
    assert response.status_code == 403

    # An ORG_OWNER cannot create a SUPER_ADMIN.
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "email": unique_email("z"),
            "password": STRONG_PASSWORD,
            "full_name": "Z",
            "is_super_admin": True,
        },
        headers=auth_headers(owner_tokens),
    )
    assert response.status_code == 403


# --- login -----------------------------------------------------------------

async def test_login_success_and_me(client, session):
    email = unique_email("login")
    user = await make_user(session, email=email)
    tokens = await login(client, email)
    assert tokens["token_type"] == "bearer"
    assert tokens["access_token"]
    assert tokens["refresh_token"]
    assert tokens["expires_in"] == 15 * 60

    response = await client.get("/api/v1/auth/me", headers=auth_headers(tokens))
    assert response.status_code == 200
    body = response.json()
    assert body["id"] == str(user.id)
    assert body["email"] == email
    assert body["is_super_admin"] is False


async def test_login_wrong_password_and_unknown_user_same_message(client, session):
    email = unique_email("wrongpw")
    await make_user(session, email=email)
    wrong = await client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": "definitely-wrong-password"},
    )
    unknown = await client.post(
        "/api/v1/auth/login",
        json={"email": unique_email("ghost"), "password": "definitely-wrong-password"},
    )
    assert wrong.status_code == 401
    assert unknown.status_code == 401
    # No enumeration: the message is identical either way.
    assert wrong.json() == unknown.json()


async def test_login_inactive_user(client, session):
    email = unique_email("inactive")
    await make_user(session, email=email, is_active=False)
    response = await client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": STRONG_PASSWORD},
    )
    assert response.status_code == 401


async def test_me_without_token_is_401(client):
    response = await client.get("/api/v1/auth/me")
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "unauthorized"


# --- access tokens ---------------------------------------------------------

async def test_expired_access_token_is_rejected(client, session):
    user = await make_user(session, email=unique_email("expired"))
    token = create_access_token(
        user_id=str(user.id), expires_delta=timedelta(minutes=-1)
    )
    response = await client.get(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"}
    )
    assert response.status_code == 401


async def test_refresh_token_used_as_bearer_is_rejected(client, session):
    email = unique_email("refasbearer")
    await make_user(session, email=email)
    tokens = await login(client, email)
    response = await client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {tokens['refresh_token']}"},
    )
    assert response.status_code == 401


# --- refresh / rotation / reuse -------------------------------------------

async def test_refresh_rotation(client, session):
    email = unique_email("rotate")
    await make_user(session, email=email)
    tokens = await login(client, email)

    rotated = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": tokens["refresh_token"]},
    )
    assert rotated.status_code == 200, rotated.text
    # Phase 17 Step 8 (D-03): rotated tokens arrive in httpOnly
    # cookies, never in the JSON body.
    assert "access_token" not in rotated.json()
    assert "refresh_token" not in rotated.json()
    new_tokens = tokens_from_response(rotated)
    assert new_tokens["refresh_token"] != tokens["refresh_token"]
    assert new_tokens["access_token"] != tokens["access_token"]

    # The new refresh token works (rotation chains forward), and the new
    # access token is usable. (Presenting the OLD refresh token after
    # rotation is reuse, not a plain "dead token" — that is covered by
    # test_refresh_reuse_revokes_whole_family.)
    again = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": new_tokens["refresh_token"]},
    )
    assert again.status_code == 200
    me = await client.get(
        "/api/v1/auth/me", headers=auth_headers(tokens_from_response(again))
    )
    assert me.status_code == 200


async def test_refresh_reuse_revokes_whole_family(client, session):
    email = unique_email("reuse")
    user = await make_user(session, email=email)
    tokens = await login(client, email)
    first_refresh = tokens["refresh_token"]

    rotated = await client.post(
        "/api/v1/auth/refresh", json={"refresh_token": first_refresh}
    )
    assert rotated.status_code == 200
    second_refresh = tokens_from_response(rotated)["refresh_token"]

    # Present the already-rotated token again: reuse.
    reuse = await client.post(
        "/api/v1/auth/refresh", json={"refresh_token": first_refresh}
    )
    assert reuse.status_code == 401

    # The whole family is revoked: the second (still valid-looking) refresh
    # token no longer works either.
    after = await client.post(
        "/api/v1/auth/refresh", json={"refresh_token": second_refresh}
    )
    assert after.status_code == 401

    # A security event was logged for the reuse.
    rows = (
        await session.execute(
            select(AuditLog).where(
                AuditLog.action == "auth.refresh_token_reuse",
                AuditLog.actor_user_id == user.id,
            )
        )
    ).scalars().all()
    assert len(rows) == 1


async def test_logout_revokes_refresh_token(client, session):
    email = unique_email("logout")
    await make_user(session, email=email)
    tokens = await login(client, email)
    response = await client.post(
        "/api/v1/auth/logout",
        json={"refresh_token": tokens["refresh_token"]},
    )
    assert response.status_code == 200
    after = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": tokens["refresh_token"]},
    )
    assert after.status_code == 401


# --- password reset --------------------------------------------------------

async def test_password_reset_request_is_generic(client, session):
    email = unique_email("reset")
    await make_user(session, email=email)
    known = await client.post(
        "/api/v1/auth/password-reset/request", json={"email": email}
    )
    unknown = await client.post(
        "/api/v1/auth/password-reset/request",
        json={"email": unique_email("nobody")},
    )
    assert known.status_code == 200
    assert unknown.status_code == 200
    # Identical response: no account enumeration.
    assert known.json() == unknown.json()


async def test_password_reset_full_flow(client, session):
    email = unique_email("resetflow")
    user = await make_user(session, email=email)
    tokens = await login(client, email)
    old_refresh = tokens["refresh_token"]

    raw_token = await request_password_reset(session, email=email)
    assert raw_token is not None

    response = await client.post(
        "/api/v1/auth/password-reset/confirm",
        json={"token": raw_token, "new_password": "brand-new-password-99"},
    )
    assert response.status_code == 200, response.text

    # New password works, old password does not.
    await login(client, email, password="brand-new-password-99")
    bad = await client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": STRONG_PASSWORD},
    )
    assert bad.status_code == 401

    # The reset token is single-use.
    again = await client.post(
        "/api/v1/auth/password-reset/confirm",
        json={"token": raw_token, "new_password": "another-new-password-1"},
    )
    assert again.status_code == 400

    # The reset revoked all sessions: the pre-reset refresh token is dead.
    after = await client.post(
        "/api/v1/auth/refresh", json={"refresh_token": old_refresh}
    )
    assert after.status_code == 401


async def test_password_reset_expired_token_rejected(client, session):
    email = unique_email("resetexp")
    await make_user(session, email=email)
    raw_token = await request_password_reset(session, email=email)
    assert raw_token is not None
    # Expire the token directly in the DB.
    from app.security import hash_token

    row = (
        await session.execute(
            select(PasswordReset).where(
                PasswordReset.token_hash == hash_token(raw_token)
            )
        )
    ).scalar_one()
    from datetime import datetime, timezone

    row.expires_at = datetime.now(UTC) - timedelta(minutes=1)
    await session.commit()
    response = await client.post(
        "/api/v1/auth/password-reset/confirm",
        json={"token": raw_token, "new_password": "brand-new-password-99"},
    )
    assert response.status_code == 400


# --- rate limiting ---------------------------------------------------------

async def test_login_lockout_after_repeated_failures(client, session):
    email = unique_email("lockout")
    await make_user(session, email=email)
    for _ in range(5):
        response = await client.post(
            "/api/v1/auth/login",
            json={"email": email, "password": "wrong-password-123"},
        )
        assert response.status_code == 401
    # Even the correct password is refused while locked out.
    locked = await client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": STRONG_PASSWORD},
    )
    assert locked.status_code == 429
    assert locked.json()["error"]["code"] == "rate_limited"


# --- support mode ----------------------------------------------------------

async def test_support_grant_revoke_and_status(client, session):
    org = await make_org(session, name="Support Org")
    admin = await make_user(
        session, email=unique_email("supadmin"), is_super_admin=True
    )
    admin_tokens = await login(client, admin.email)

    # Grant 60 minutes.
    response = await client.post(
        "/api/v1/auth/support/grant",
        json={
            "organization_id": str(org.id),
            "duration_minutes": 60,
            "reason": "Investigating a support ticket",
        },
        headers=auth_headers(admin_tokens),
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["organization_id"] == str(org.id)

    status = await client.get(
        "/api/v1/auth/support/status",
        params={"organization_id": str(org.id)},
        headers=auth_headers(admin_tokens),
    )
    assert status.status_code == 200
    assert status.json()["support_active"] is True

    # Revoke: status flips to inactive.
    revoked = await client.post(
        "/api/v1/auth/support/revoke",
        json={"organization_id": str(org.id), "reason": "Done"},
        headers=auth_headers(admin_tokens),
    )
    assert revoked.status_code == 200
    status = await client.get(
        "/api/v1/auth/support/status",
        params={"organization_id": str(org.id)},
        headers=auth_headers(admin_tokens),
    )
    assert status.json()["support_active"] is False


async def test_support_grant_rules(client, session):
    org = await make_org(session, name="Support Rules Org")
    admin = await make_user(
        session, email=unique_email("supadmin2"), is_super_admin=True
    )
    owner = await make_user(session, email=unique_email("supowner"))
    await make_member(session, org=org, user=owner, role="ORGANIZATION_OWNER")
    admin_tokens = await login(client, admin.email)
    owner_tokens = await login(client, owner.email)

    # A non-super-admin cannot grant support.
    response = await client.post(
        "/api/v1/auth/support/grant",
        json={
            "organization_id": str(org.id),
            "duration_minutes": 60,
            "reason": "x",
        },
        headers=auth_headers(owner_tokens),
    )
    assert response.status_code == 403

    # A grant longer than the maximum is rejected (never open-ended).
    response = await client.post(
        "/api/v1/auth/support/grant",
        json={
            "organization_id": str(org.id),
            "duration_minutes": 99999,
            "reason": "x",
        },
        headers=auth_headers(admin_tokens),
    )
    assert response.status_code == 422

    # A grant for a missing org is a 404.
    response = await client.post(
        "/api/v1/auth/support/grant",
        json={
            "organization_id": "00000000-0000-0000-0000-000000000000",
            "duration_minutes": 60,
            "reason": "x",
        },
        headers=auth_headers(admin_tokens),
    )
    assert response.status_code == 404


async def test_support_expired_grant_is_inactive(client, session):
    """A grant whose end time has passed is inactive (auto-expiry)."""
    from datetime import datetime, timezone

    from app.audit import log_audit

    org = await make_org(session, name="Support Expired Org")
    admin = await make_user(
        session, email=unique_email("supadmin3"), is_super_admin=True
    )
    past = datetime.now(UTC) - timedelta(minutes=10)
    await log_audit(
        session,
        action="support_access_granted",
        actor_user_id=admin.id,
        organization_id=org.id,
        target_type="organization",
        target_id=org.id,
        details={
            "starts_at": (past - timedelta(minutes=60)).isoformat(),
            "ends_at": past.isoformat(),
            "reason": "expired grant",
        },
    )
    await session.commit()

    admin_tokens = await login(client, admin.email)
    status = await client.get(
        "/api/v1/auth/support/status",
        params={"organization_id": str(org.id)},
        headers=auth_headers(admin_tokens),
    )
    assert status.status_code == 200
    assert status.json()["support_active"] is False
