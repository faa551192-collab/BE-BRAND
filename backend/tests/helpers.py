"""Shared seeding helpers for Phase 4 auth/RBAC tests.

All helpers use the real test database (the session fixture) and real
Argon2id hashes — nothing is mocked.
"""

import uuid

import httpx
import pytest

from app.models import Organization, OrganizationMembership, User
from app.security import (
    hash_password,
    reset_api_rate_limits,
    reset_login_attempts,
)

STRONG_PASSWORD = "correct-horse-battery-staple-42"


@pytest.fixture
async def client():
    """httpx client over the ASGI app (same pattern as test_health.py)."""
    from app.main import app

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


@pytest.fixture(autouse=True)
def _reset_rate_limiter():
    """Isolate login + API rate-limit state between tests."""
    reset_login_attempts()
    reset_api_rate_limits()
    yield
    reset_login_attempts()
    reset_api_rate_limits()


async def make_user(
    session,
    *,
    email: str,
    password: str = STRONG_PASSWORD,
    full_name: str = "Test User",
    is_super_admin: bool = False,
    is_active: bool = True,
) -> User:
    user = User(
        email=email,
        full_name=full_name,
        password_hash=hash_password(password),
        is_super_admin=is_super_admin,
        is_active=is_active,
    )
    session.add(user)
    await session.flush()
    await session.commit()
    return user


async def make_org(session, *, name: str = "Org", slug: str | None = None) -> Organization:
    org = Organization(name=name, slug=slug or f"org-{uuid.uuid4().hex[:8]}")
    session.add(org)
    await session.flush()
    await session.commit()
    return org


async def make_member(session, *, org: Organization, user: User, role: str):
    membership = OrganizationMembership(
        organization_id=org.id, user_id=user.id, role=role
    )
    session.add(membership)
    await session.flush()
    await session.commit()
    return membership


async def login(client, email: str, password: str = STRONG_PASSWORD) -> dict:
    response = await client.post(
        "/api/v1/auth/login", json={"email": email, "password": password}
    )
    assert response.status_code == 200, response.text
    return response.json()


def auth_headers(tokens: dict) -> dict:
    return {"Authorization": f"Bearer {tokens['access_token']}"}


def unique_email(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:8]}@example.com"


async def org_with_roles(session, client):
    """Create one org (DB-level) with one user per role, all logged in.

    Returns a dict: org, and per-role (tokens, user) for owner, admin,
    teacher, assistant, parent, student_user. A second org (org_b) with
    its own owner is included for cross-org tests.
    """
    org = await make_org(session, name="Center A")
    org_b = await make_org(session, name="Center B")
    users = {}
    tokens = {}
    for role, prefix in [
        ("ORGANIZATION_OWNER", "owner"),
        ("ADMIN", "admin"),
        ("TEACHER", "teacher"),
        ("ASSISTANT", "assistant"),
        ("PARENT", "parent"),
        ("STUDENT", "student"),
    ]:
        user = await make_user(session, email=unique_email(prefix))
        await make_member(session, org=org, user=user, role=role)
        users[role] = user
        tokens[role] = await login(client, user.email)
    owner_b = await make_user(session, email=unique_email("owner-b"))
    await make_member(session, org=org_b, user=owner_b, role="ORGANIZATION_OWNER")
    tokens_b = await login(client, owner_b.email)
    return {
        "org": org,
        "org_b": org_b,
        "users": users,
        "tokens": tokens,
        "owner_b": owner_b,
        "tokens_b": tokens_b,
    }


async def make_student_via_api(client, tokens, org_id, **overrides):
    """Create one student via the API as the org owner."""
    payload = {
        "full_name": "Ahmed Ali",
        "grade_level": "prep1",
        "phone": "01011111111",
        "parent_phone": "01022222222",
        "notes": None,
    }
    payload.update(overrides)
    response = await client.post(
        f"/api/v1/students?organization_id={org_id}",
        json=payload,
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 201, response.text
    return response.json()


async def make_group_via_api(client, tokens, org_id, **overrides):
    """Create one group via the API as the org owner."""
    payload = {
        "name": "Prep 1 — Saturday 4pm",
        "grade_level": "prep1",
        "teacher_user_id": None,
        "schedule_note": None,
    }
    payload.update(overrides)
    response = await client.post(
        f"/api/v1/groups?organization_id={org_id}",
        json=payload,
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 201, response.text
    return response.json()
