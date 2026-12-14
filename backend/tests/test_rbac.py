"""RBAC tests (Phase 4) — backend-enforced authorization (SEC-AUTHZ-01..06,
RBAC_MATRIX.md hard rules).

- require_org_access: role checks + org membership from the caller (never
  from the request); generic 403 whether the resource exists or not.
- SUPER_ADMIN has no org access by default (rule 5); only an active,
  time-limited support grant opens it.
- Role escalation is impossible via the API (rule 6).
- Error envelope shape (API_SPECIFICATION.md §1).
"""

import uuid

import pytest

from app.auth import (
    require_org_access,
    super_admin_has_support,
)
from app.errors import ApiError
from app.models import User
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


async def _seed_org_with_roles(session):
    org = await make_org(session, name="RBAC Org")
    owner = await make_user(session, email=unique_email("rbac-owner"))
    admin = await make_user(session, email=unique_email("rbac-admin"))
    teacher = await make_user(session, email=unique_email("rbac-teacher"))
    await make_member(session, org=org, user=owner, role="ORGANIZATION_OWNER")
    await make_member(session, org=org, user=admin, role="ADMIN")
    await make_member(session, org=org, user=teacher, role="TEACHER")
    return org, owner, admin, teacher


async def test_require_org_access_allows_matching_role(session):
    org, owner, admin, teacher = await _seed_org_with_roles(session)
    membership = await require_org_access(
        session, owner, org.id, {"ORGANIZATION_OWNER", "ADMIN"}
    )
    assert membership.role == "ORGANIZATION_OWNER"
    membership = await require_org_access(session, teacher, org.id, {"TEACHER"})
    assert membership.role == "TEACHER"


async def test_require_org_access_denies_wrong_role(session):
    org, owner, admin, teacher = await _seed_org_with_roles(session)
    # A TEACHER is a member, but not an ADMIN.
    with pytest.raises(ApiError) as exc_info:
        await require_org_access(session, teacher, org.id, {"ADMIN"})
    assert exc_info.value.status_code == 403
    assert exc_info.value.code == "forbidden"


async def test_require_org_access_denies_cross_org(session):
    org_a, owner_a, _, _ = await _seed_org_with_roles(session)
    org_b = await make_org(session, name="RBAC Org B")
    # Owner of org A has no access to org B.
    with pytest.raises(ApiError) as exc_info:
        await require_org_access(
            session, owner_a, org_b.id, {"ORGANIZATION_OWNER", "ADMIN"}
        )
    assert exc_info.value.status_code == 403


async def test_require_org_access_denies_non_member(session):
    org = await make_org(session, name="RBAC Org C")
    stranger = await make_user(session, email=unique_email("stranger"))
    with pytest.raises(ApiError) as exc_info:
        await require_org_access(
            session, stranger, org.id, {"ORGANIZATION_OWNER", "ADMIN", "TEACHER"}
        )
    assert exc_info.value.status_code == 403


async def test_super_admin_has_no_org_access_by_default(session):
    org = await make_org(session, name="RBAC Org D")
    admin = await make_user(
        session, email=unique_email("rbac-sa"), is_super_admin=True
    )
    assert (
        await super_admin_has_support(session, user=admin, organization_id=org.id)
        is False
    )
    # And require_org_access refuses a SUPER_ADMIN with no membership.
    with pytest.raises(ApiError) as exc_info:
        await require_org_access(
            session, admin, org.id, {"ORGANIZATION_OWNER", "ADMIN"}
        )
    assert exc_info.value.status_code == 403


async def test_super_admin_with_active_support_can_access(session):
    from app.auth import grant_support

    org = await make_org(session, name="RBAC Org E")
    admin = await make_user(
        session, email=unique_email("rbac-sa2"), is_super_admin=True
    )
    await grant_support(
        session,
        super_admin=admin,
        organization_id=org.id,
        duration_minutes=60,
        reason="support case",
    )
    assert (
        await super_admin_has_support(session, user=admin, organization_id=org.id)
        is True
    )


async def test_me_returns_all_memberships(client, session):
    org_a = await make_org(session, name="Me Org A")
    org_b = await make_org(session, name="Me Org B")
    user = await make_user(session, email=unique_email("multi"))
    await make_member(session, org=org_a, user=user, role="TEACHER")
    await make_member(session, org=org_b, user=user, role="PARENT")
    tokens = await login(client, user.email)
    response = await client.get("/api/v1/auth/me", headers=auth_headers(tokens))
    assert response.status_code == 200
    roles = {
        m["organization_id"]: m["role"] for m in response.json()["memberships"]
    }
    assert roles == {str(org_a.id): "TEACHER", str(org_b.id): "PARENT"}


async def test_error_envelope_shapes(client):
    # Unknown route -> 404 envelope.
    response = await client.get("/api/v1/nope")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "not_found"

    # Validation error -> 422 envelope with field details. (A malformed
    # identifier is deliberately a uniform 401 since phone-first login,
    # so validation is exercised with a missing password instead.)
    response = await client.post(
        "/api/v1/auth/login",
        json={"identifier": "01012345678"},
    )
    assert response.status_code == 422
    error = response.json()["error"]
    assert error["code"] == "validation_error"
    assert "details" in error


async def test_user_record_never_leaks_password_hash(client, session):
    user = await make_user(session, email=unique_email("noleak"))
    tokens = await login(client, user.email)
    response = await client.get("/api/v1/auth/me", headers=auth_headers(tokens))
    body = response.json()
    assert "password_hash" not in body
    assert "password" not in str(body).lower()
