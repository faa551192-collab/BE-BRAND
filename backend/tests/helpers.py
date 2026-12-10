"""Shared seeding helpers for Phase 4 auth/RBAC tests.

All helpers use the real test database (the session fixture) and real
Argon2id hashes — nothing is mocked.
"""

import subprocess
import uuid
from functools import lru_cache

import httpx
import pytest


@lru_cache(maxsize=None)
def make_test_video_bytes(duration: int = 2, size: str = "320x240") -> bytes:
    """A tiny REAL video (ffmpeg testsrc pattern, H.264 MP4) for
    upload tests. Phase 17 Step 6: uploads are transcoded with
    ffmpeg at upload time, so fake bytes are rejected (422) — any
    test that uploads must use a real video. Generated once per
    process and cached. Requires ffmpeg on PATH (installed in CI
    and on the dev VM); tests that need it skip when it is absent.
    """
    proc = subprocess.run(
        [
            "ffmpeg",
            "-v", "error",
            "-f", "lavfi",
            "-i", f"testsrc=duration={duration}:size={size}:rate=15",
            "-c:v", "libx264",
            "-pix_fmt", "yuv420p",
            "-f", "mp4",
            "-movflags", "frag_keyframe+empty_moov",
            "-",
        ],
        capture_output=True,
        timeout=60,
        check=True,
    )
    assert proc.stdout.startswith(b"\x00\x00\x00"), "ffmpeg produced no MP4"
    return proc.stdout


def ffmpeg_available() -> bool:
    """True when ffmpeg is on PATH (the watermark tests need it)."""
    import shutil

    return shutil.which("ffmpeg") is not None

from app.models import Branch, Organization, OrganizationMembership, User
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


async def make_branch(
    session,
    *,
    org: Organization,
    name: str = "Main branch",
    is_default: bool = True,
    is_active: bool = True,
) -> Branch:
    """Phase 17 Step 2: a branch for direct-DB seeding. Students and
    groups carry a NOT NULL branch_id, so tests that build them
    directly (not through the API) need one of these first."""
    branch = Branch(
        organization_id=org.id,
        name=name,
        is_default=is_default,
        is_active=is_active,
    )
    session.add(branch)
    await session.flush()
    await session.commit()
    return branch


async def make_member(session, *, org: Organization, user: User, role: str):
    membership = OrganizationMembership(
        organization_id=org.id, user_id=user.id, role=role
    )
    session.add(membership)
    await session.flush()
    await session.commit()
    return membership


def tokens_from_response(response) -> dict:
    """Parse the token pair out of a login/refresh response's
    Set-Cookie headers (Phase 17 Step 8, D-03: tokens travel in
    httpOnly cookies, never in the JSON body)."""
    from http.cookies import SimpleCookie

    values: dict[str, str] = {}
    for raw in response.headers.get_list("set-cookie"):
        jar = SimpleCookie()
        jar.load(raw)
        for name, morsel in jar.items():
            values[name] = morsel.value
    assert "be-brand-access" in values, "response must set the access cookie"
    assert "be-brand-refresh" in values, "response must set the refresh cookie"
    return {
        "access_token": values["be-brand-access"],
        "refresh_token": values["be-brand-refresh"],
        "token_type": "bearer",
        "expires_in": response.json().get("expires_in", 900),
    }


async def login(client, email: str, password: str = STRONG_PASSWORD) -> dict:
    """Log in and return the token pair.

    Phase 17 Step 8 (D-03): tokens arrive as httpOnly cookies, never
    in the JSON body — so they are parsed out of the Set-Cookie
    headers here. The client's cookie jar is then CLEARED: tests
    authenticate explicitly via auth_headers(), and ambient cookies
    would otherwise make an "anonymous" call later in the same test
    authenticated by accident (a test asserting 401 would pass for
    the wrong reason — or fail for the wrong reason).
    """
    response = await client.post(
        "/api/v1/auth/login", json={"email": email, "password": password}
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert "access_token" not in body, "login body must not carry a token"
    assert "refresh_token" not in body, "login body must not carry a token"
    tokens = tokens_from_response(response)
    client.cookies.clear()
    return tokens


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
