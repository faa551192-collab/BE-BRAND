"""Organization endpoints (Phase 5) — API_SPECIFICATION.md §2 (Organizations
& users) and RBAC_MATRIX.md.

- POST /organizations: SUPER_ADMIN only; creates org + owner in one
  transaction; duplicate slug 409; bad slug 422; a failed owner creation
  rolls the org back (no orphan org).
- GET /organizations/{id}: member (any role) or SUPER_ADMIN; non-member
  gets a generic 403; SUPER_ADMIN asking for a missing org gets 404.
- PATCH /organizations/{id}: ORG_OWNER/ADMIN; slug + subscription_status
  are immutable here.
- Members: list/add/change-role/remove — ORG_OWNER/ADMIN (or active
  SUPER_ADMIN support); no self role change; only OWNER grants OWNER;
  the last owner cannot be demoted or removed; removal deletes the
  membership only, never the user account.
"""

import uuid

import pytest

from app.auth import grant_support
from tests.helpers import (
    STRONG_PASSWORD,
    _reset_rate_limiter,  # noqa: F401
    auth_headers,
    client,  # noqa: F401
    login,
    make_member,
    make_org,
    make_user,
    unique_email,
)


def _slug() -> str:
    return f"org-{uuid.uuid4().hex[:10]}"


async def _super_admin(client, session):
    user = await make_user(
        session, email=unique_email("sa"), is_super_admin=True
    )
    return user, await login(client, user.email)


async def _org_with_owner(client, session, slug=None):
    """Create an org + owner via the API; return (org_id, owner_tokens,
    owner_user)."""
    sa, sa_tokens = await _super_admin(client, session)
    slug = slug or _slug()
    owner_email = unique_email("owner")
    response = await client.post(
        "/api/v1/organizations",
        json={
            "name": "Test Center",
            "slug": slug,
            "phone": "01000000000",
            "address": "Manty",
            "owner_email": owner_email,
            "owner_password": STRONG_PASSWORD,
            "owner_full_name": "Org Owner",
        },
        headers=auth_headers(sa_tokens),
    )
    assert response.status_code == 201, response.text
    org = response.json()
    owner_tokens = await login(client, owner_email)
    return org, owner_tokens, owner_email


# --- create ----------------------------------------------------------------

async def test_create_organization_by_super_admin(client, session):
    org, owner_tokens, owner_email = await _org_with_owner(client, session)
    assert org["name"] == "Test Center"
    assert org["slug"].startswith("org-")
    assert org["subscription_status"] == "trial"
    assert org["settings"] == {}
    assert "password_hash" not in str(org)
    # The owner is a member with the owner role and can log in.
    response = await client.get(
        f"/api/v1/organizations/{org['id']}/members",
        headers=auth_headers(owner_tokens),
    )
    assert response.status_code == 200
    members = response.json()
    assert members["total"] == 1
    assert members["items"][0]["email"] == owner_email
    assert members["items"][0]["role"] == "ORGANIZATION_OWNER"


async def test_create_organization_arabic_name(client, session):
    """Regression (Dec 16 break-system): an Arabic org name lands in
    audit_logs.details JSONB; escaped \\uXXXX JSON made PostgreSQL
    reject the insert ("unsupported Unicode escape sequence") and
    org creation returned 500. The engine JSON serializer must send
    raw UTF-8."""
    from sqlalchemy import select

    from app.models import AuditLog

    sa, sa_tokens = await _super_admin(client, session)
    response = await client.post(
        "/api/v1/organizations",
        json={
            "name": "مركز الاختبار العربي",
            "slug": _slug(),
            "owner_email": unique_email("owner-ar"),
            "owner_password": STRONG_PASSWORD,
            "owner_full_name": "مالك عربي",
        },
        headers=auth_headers(sa_tokens),
    )
    assert response.status_code == 201, response.text
    assert response.json()["name"] == "مركز الاختبار العربي"
    row = (
        await session.execute(
            select(AuditLog).where(
                AuditLog.action == "org.created",
                AuditLog.organization_id
                == uuid.UUID(response.json()["id"]),
            )
        )
    ).scalars().first()
    assert row is not None
    assert row.details["name"] == "مركز الاختبار العربي"
    # The serializer itself is the guard: on a UTF-8 test DB the
    # escaped form would also insert, so assert raw Arabic output.
    from app.db import engine

    serialized = engine.dialect._json_serializer(
        {"name": "مركز الاختبار العربي"}
    )
    assert "مركز الاختبار العربي" in serialized
    assert "\\u" not in serialized


async def test_create_organization_forbidden_for_org_member(client, session):
    org, owner_tokens, _ = await _org_with_owner(client, session)
    response = await client.post(
        "/api/v1/organizations",
        json={
            "name": "Sneaky",
            "slug": _slug(),
            "owner_email": unique_email("sneaky"),
            "owner_password": STRONG_PASSWORD,
            "owner_full_name": "Sneaky",
        },
        headers=auth_headers(owner_tokens),
    )
    assert response.status_code == 403


async def test_create_organization_duplicate_slug(client, session):
    slug = _slug()
    await _org_with_owner(client, session, slug=slug)
    sa, sa_tokens = await _super_admin(client, session)
    response = await client.post(
        "/api/v1/organizations",
        json={
            "name": "Second",
            "slug": slug,
            "owner_email": unique_email("second"),
            "owner_password": STRONG_PASSWORD,
            "owner_full_name": "Second",
        },
        headers=auth_headers(sa_tokens),
    )
    assert response.status_code == 409


async def test_create_organization_bad_slug(client, session):
    sa, sa_tokens = await _super_admin(client, session)
    for bad in ["Bad Slug!", "-leading", "trailing-", ""]:
        response = await client.post(
            "/api/v1/organizations",
            json={
                "name": "Bad",
                "slug": bad,
                "owner_email": unique_email("bad"),
                "owner_password": STRONG_PASSWORD,
                "owner_full_name": "Bad",
            },
            headers=auth_headers(sa_tokens),
        )
        assert response.status_code == 422, (bad, response.text)


async def test_create_organization_slug_is_normalized_lowercase(client, session):
    sa, sa_tokens = await _super_admin(client, session)
    response = await client.post(
        "/api/v1/organizations",
        json={
            "name": "Upper",
            "slug": "UPPER-Case",
            "owner_email": unique_email("upper"),
            "owner_password": STRONG_PASSWORD,
            "owner_full_name": "Upper",
        },
        headers=auth_headers(sa_tokens),
    )
    assert response.status_code == 201, response.text
    assert response.json()["slug"] == "upper-case"


async def test_create_organization_rolls_back_on_duplicate_owner(client, session):
    """Owner email already taken -> 409 and NO org is left behind (the
    same slug works again with a different owner email)."""
    existing = await make_user(session, email=unique_email("taken"))
    sa, sa_tokens = await _super_admin(client, session)
    slug = _slug()
    response = await client.post(
        "/api/v1/organizations",
        json={
            "name": "Doomed",
            "slug": slug,
            "owner_email": existing.email,
            "owner_password": STRONG_PASSWORD,
            "owner_full_name": "Doomed",
        },
        headers=auth_headers(sa_tokens),
    )
    assert response.status_code == 409
    retry = await client.post(
        "/api/v1/organizations",
        json={
            "name": "Doomed 2",
            "slug": slug,
            "owner_email": unique_email("fresh"),
            "owner_password": STRONG_PASSWORD,
            "owner_full_name": "Fresh",
        },
        headers=auth_headers(sa_tokens),
    )
    assert retry.status_code == 201, retry.text


# --- read / update ---------------------------------------------------------

async def test_get_organization_as_member(client, session):
    org, owner_tokens, _ = await _org_with_owner(client, session)
    response = await client.get(
        f"/api/v1/organizations/{org['id']}", headers=auth_headers(owner_tokens)
    )
    assert response.status_code == 200
    assert response.json()["id"] == org["id"]


async def test_get_organization_as_super_admin(client, session):
    org, _, _ = await _org_with_owner(client, session)
    _, sa_tokens = await _super_admin(client, session)
    response = await client.get(
        f"/api/v1/organizations/{org['id']}", headers=auth_headers(sa_tokens)
    )
    assert response.status_code == 200


async def test_get_organization_as_non_member(client, session):
    org, _, _ = await _org_with_owner(client, session)
    stranger = await make_user(session, email=unique_email("stranger"))
    tokens = await login(client, stranger.email)
    response = await client.get(
        f"/api/v1/organizations/{org['id']}", headers=auth_headers(tokens)
    )
    assert response.status_code == 403
    # Generic message — must not reveal whether the org exists.
    assert "not found" not in response.json()["error"]["message"].lower()


async def test_get_organization_super_admin_missing_org(client, session):
    _, sa_tokens = await _super_admin(client, session)
    response = await client.get(
        f"/api/v1/organizations/{uuid.uuid4()}", headers=auth_headers(sa_tokens)
    )
    assert response.status_code == 404


async def test_patch_organization_by_owner(client, session):
    org, owner_tokens, _ = await _org_with_owner(client, session)
    response = await client.patch(
        f"/api/v1/organizations/{org['id']}",
        json={
            "name": "Renamed Center",
            "phone": "01111111111",
            "settings": {"theme": "dark"},
            "slug": "hacked-slug",
            "subscription_status": "suspended",
        },
        headers=auth_headers(owner_tokens),
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["name"] == "Renamed Center"
    assert body["phone"] == "01111111111"
    assert body["settings"] == {"theme": "dark"}
    # slug and subscription_status are immutable here.
    assert body["slug"] == org["slug"]
    assert body["subscription_status"] == "trial"


async def test_patch_organization_by_admin(client, session):
    org, owner_tokens, _ = await _org_with_owner(client, session)
    admin = await make_user(session, email=unique_email("admin"))
    await make_member(session, org=await _org_row(session, org["id"]), user=admin, role="ADMIN")
    tokens = await login(client, admin.email)
    response = await client.patch(
        f"/api/v1/organizations/{org['id']}",
        json={"address": "Shubra"},
        headers=auth_headers(tokens),
    )
    assert response.status_code == 200
    assert response.json()["address"] == "Shubra"


async def test_patch_organization_by_teacher_forbidden(client, session):
    org, owner_tokens, _ = await _org_with_owner(client, session)
    teacher = await make_user(session, email=unique_email("teacher"))
    await make_member(session, org=await _org_row(session, org["id"]), user=teacher, role="TEACHER")
    tokens = await login(client, teacher.email)
    response = await client.patch(
        f"/api/v1/organizations/{org['id']}",
        json={"name": "Nope"},
        headers=auth_headers(tokens),
    )
    assert response.status_code == 403


async def _org_row(session, org_id):
    from app.models import Organization

    return await session.get(Organization, org_id)


# --- members: list ---------------------------------------------------------

async def test_list_members_by_owner(client, session):
    org, owner_tokens, owner_email = await _org_with_owner(client, session)
    response = await client.get(
        f"/api/v1/organizations/{org['id']}/members",
        headers=auth_headers(owner_tokens),
    )
    assert response.status_code == 200
    body = response.json()
    assert body["total"] == 1
    assert body["page"] == 1 and body["per_page"] == 20
    assert "password_hash" not in str(body)
    assert body["items"][0]["email"] == owner_email


async def test_list_members_by_teacher_forbidden(client, session):
    org, owner_tokens, _ = await _org_with_owner(client, session)
    teacher = await make_user(session, email=unique_email("t2"))
    await make_member(session, org=await _org_row(session, org["id"]), user=teacher, role="TEACHER")
    tokens = await login(client, teacher.email)
    response = await client.get(
        f"/api/v1/organizations/{org['id']}/members",
        headers=auth_headers(tokens),
    )
    assert response.status_code == 403


async def test_list_members_super_admin_needs_support(client, session):
    org, _, _ = await _org_with_owner(client, session)
    sa, sa_tokens = await _super_admin(client, session)
    response = await client.get(
        f"/api/v1/organizations/{org['id']}/members",
        headers=auth_headers(sa_tokens),
    )
    assert response.status_code == 403
    # With an active support grant, the same call works.
    await grant_support(
        session,
        super_admin=sa,
        organization_id=uuid.UUID(org["id"]),
        duration_minutes=60,
        reason="support case",
    )
    response = await client.get(
        f"/api/v1/organizations/{org['id']}/members",
        headers=auth_headers(sa_tokens),
    )
    assert response.status_code == 200


# --- members: add ----------------------------------------------------------

async def test_add_member_existing_user(client, session):
    org, owner_tokens, _ = await _org_with_owner(client, session)
    teacher = await make_user(session, email=unique_email("t3"))
    response = await client.post(
        f"/api/v1/organizations/{org['id']}/members",
        json={"email": teacher.email, "role": "TEACHER"},
        headers=auth_headers(owner_tokens),
    )
    assert response.status_code == 201, response.text
    assert response.json()["role"] == "TEACHER"
    assert response.json()["user_id"] == str(teacher.id)


async def test_add_member_new_user(client, session):
    org, owner_tokens, _ = await _org_with_owner(client, session)
    email = unique_email("newbie")
    response = await client.post(
        f"/api/v1/organizations/{org['id']}/members",
        json={
            "email": email,
            "role": "ASSISTANT",
            # ASSISTANT requires exactly one job (organizations.py);
            # stale payload fixed Wave 2A.
            "assistant_job": "all",
            "password": STRONG_PASSWORD,
            "full_name": "New Assistant",
        },
        headers=auth_headers(owner_tokens),
    )
    assert response.status_code == 201, response.text
    # The new user can log in.
    tokens = await login(client, email)
    assert tokens["access_token"]


async def test_add_member_duplicate_conflict(client, session):
    org, owner_tokens, owner_email = await _org_with_owner(client, session)
    response = await client.post(
        f"/api/v1/organizations/{org['id']}/members",
        json={"email": owner_email, "role": "ADMIN"},
        headers=auth_headers(owner_tokens),
    )
    assert response.status_code == 409


async def test_add_member_unknown_email_needs_password(client, session):
    org, owner_tokens, _ = await _org_with_owner(client, session)
    response = await client.post(
        f"/api/v1/organizations/{org['id']}/members",
        json={"email": unique_email("ghost"), "role": "TEACHER"},
        headers=auth_headers(owner_tokens),
    )
    assert response.status_code == 422


async def test_add_member_admin_cannot_grant_owner(client, session):
    org, owner_tokens, _ = await _org_with_owner(client, session)
    admin = await make_user(session, email=unique_email("adm2"))
    await make_member(session, org=await _org_row(session, org["id"]), user=admin, role="ADMIN")
    tokens = await login(client, admin.email)
    response = await client.post(
        f"/api/v1/organizations/{org['id']}/members",
        json={
            "email": unique_email("wouldbe"),
            "role": "ORGANIZATION_OWNER",
            "password": STRONG_PASSWORD,
            "full_name": "Would Be Owner",
        },
        headers=auth_headers(tokens),
    )
    assert response.status_code == 403


# --- members: change role / remove -----------------------------------------

async def _org_with_admin_teacher(client, session):
    org, owner_tokens, owner_email = await _org_with_owner(client, session)
    org_row = await _org_row(session, org["id"])
    admin = await make_user(session, email=unique_email("adm3"))
    teacher = await make_user(session, email=unique_email("tch3"))
    await make_member(session, org=org_row, user=admin, role="ADMIN")
    await make_member(session, org=org_row, user=teacher, role="TEACHER")
    return org, owner_tokens, admin, teacher


async def test_change_role_by_owner(client, session):
    org, owner_tokens, admin, teacher = await _org_with_admin_teacher(client, session)
    response = await client.patch(
        f"/api/v1/organizations/{org['id']}/members/{teacher.id}",
        json={"role": "ASSISTANT"},
        headers=auth_headers(owner_tokens),
    )
    assert response.status_code == 200, response.text
    assert response.json()["role"] == "ASSISTANT"


async def test_change_role_self_forbidden(client, session):
    org, owner_tokens, admin, teacher = await _org_with_admin_teacher(client, session)
    admin_tokens = await login(client, admin.email)
    response = await client.patch(
        f"/api/v1/organizations/{org['id']}/members/{admin.id}",
        json={"role": "TEACHER"},
        headers=auth_headers(admin_tokens),
    )
    assert response.status_code == 403


async def test_change_role_admin_granting_owner_forbidden(client, session):
    org, owner_tokens, admin, teacher = await _org_with_admin_teacher(client, session)
    admin_tokens = await login(client, admin.email)
    response = await client.patch(
        f"/api/v1/organizations/{org['id']}/members/{teacher.id}",
        json={"role": "ORGANIZATION_OWNER"},
        headers=auth_headers(admin_tokens),
    )
    assert response.status_code == 403


async def test_change_role_demote_last_owner_conflict(client, session):
    org, owner_tokens, admin, teacher = await _org_with_admin_teacher(client, session)
    # Find the owner's user id from the member list.
    members = await client.get(
        f"/api/v1/organizations/{org['id']}/members",
        headers=auth_headers(owner_tokens),
    )
    owner_id = next(
        m["user_id"] for m in members.json()["items"]
        if m["role"] == "ORGANIZATION_OWNER"
    )
    # The owner cannot demote themselves (self-change rule fires first).
    response = await client.patch(
        f"/api/v1/organizations/{org['id']}/members/{owner_id}",
        json={"role": "ADMIN"},
        headers=auth_headers(owner_tokens),
    )
    assert response.status_code == 403
    # A second owner CAN be demoted, but not the last one: add a second
    # owner first, demote the first, then demoting the remaining one 409s.
    second = await make_user(session, email=unique_email("owner2"))
    await make_member(session, org=await _org_row(session, org["id"]), user=second, role="ORGANIZATION_OWNER")
    second_tokens = await login(client, second.email)
    response = await client.patch(
        f"/api/v1/organizations/{org['id']}/members/{owner_id}",
        json={"role": "ADMIN"},
        headers=auth_headers(second_tokens),
    )
    assert response.status_code == 200
    # `second` is now the only owner. The (now ADMIN) first owner tries
    # to demote them -> 409.
    response = await client.patch(
        f"/api/v1/organizations/{org['id']}/members/{second.id}",
        json={"role": "ADMIN"},
        headers=auth_headers(owner_tokens),
    )
    assert response.status_code == 409


async def test_change_role_non_member_target(client, session):
    org, owner_tokens, admin, teacher = await _org_with_admin_teacher(client, session)
    response = await client.patch(
        f"/api/v1/organizations/{org['id']}/members/{uuid.uuid4()}",
        json={"role": "ADMIN"},
        headers=auth_headers(owner_tokens),
    )
    assert response.status_code == 404


async def test_remove_member_by_owner(client, session):
    org, owner_tokens, admin, teacher = await _org_with_admin_teacher(client, session)
    response = await client.delete(
        f"/api/v1/organizations/{org['id']}/members/{teacher.id}",
        headers=auth_headers(owner_tokens),
    )
    assert response.status_code == 200
    # Membership is gone, but the user account survives and can log in.
    members = await client.get(
        f"/api/v1/organizations/{org['id']}/members",
        headers=auth_headers(owner_tokens),
    )
    ids = {m["user_id"] for m in members.json()["items"]}
    assert str(teacher.id) not in ids
    tokens = await login(client, teacher.email)
    assert tokens["access_token"]


async def test_remove_member_self_forbidden(client, session):
    org, owner_tokens, admin, teacher = await _org_with_admin_teacher(client, session)
    admin_tokens = await login(client, admin.email)
    response = await client.delete(
        f"/api/v1/organizations/{org['id']}/members/{admin.id}",
        headers=auth_headers(admin_tokens),
    )
    assert response.status_code == 403


async def test_remove_last_owner_conflict(client, session):
    org, owner_tokens, admin, teacher = await _org_with_admin_teacher(client, session)
    members = await client.get(
        f"/api/v1/organizations/{org['id']}/members",
        headers=auth_headers(owner_tokens),
    )
    owner_id = next(
        m["user_id"] for m in members.json()["items"]
        if m["role"] == "ORGANIZATION_OWNER"
    )
    # Add a second owner; the second owner removes the first (200).
    second = await make_user(session, email=unique_email("owner3"))
    await make_member(session, org=await _org_row(session, org["id"]), user=second, role="ORGANIZATION_OWNER")
    second_tokens = await login(client, second.email)
    response = await client.delete(
        f"/api/v1/organizations/{org['id']}/members/{owner_id}",
        headers=auth_headers(second_tokens),
    )
    assert response.status_code == 200
    # `second` is now the only owner. An ADMIN trying to remove them
    # must get 409 (last owner), not a silent success.
    admin2 = await make_user(session, email=unique_email("adm4"))
    await make_member(session, org=await _org_row(session, org["id"]), user=admin2, role="ADMIN")
    admin2_tokens = await login(client, admin2.email)
    response = await client.delete(
        f"/api/v1/organizations/{org['id']}/members/{second.id}",
        headers=auth_headers(admin2_tokens),
    )
    assert response.status_code == 409
