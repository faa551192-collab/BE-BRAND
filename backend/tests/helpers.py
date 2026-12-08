"""Shared seeding helpers for Phase 4 auth/RBAC tests.

All helpers use the real test database (the session fixture) and real
Argon2id hashes — nothing is mocked.
"""

import uuid

import httpx
import pytest

from app.models import Organization, OrganizationMembership, User
from app.security import hash_password, reset_login_attempts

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
    """Isolate login rate-limit state between tests."""
    reset_login_attempts()
    yield
    reset_login_attempts()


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
