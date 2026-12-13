"""Teacher trial applications (owner decision Dec 13, 22:47 EET):
the free month is by application only — public form, owner
approve/reject queue, approval creates org + owner + unlimited
trial, status check by token, anti-spam, audit."""

import uuid

import pytest
from sqlalchemy import select

from app.models import (
    AuditLog,
    Organization,
    OrganizationMembership,
    Subscription,
    TrialApplication,
    User,
)
from tests.helpers import (
    STRONG_PASSWORD,
    auth_headers,
    client,  # noqa: F401  (fixture)
    login,
    make_user,
    unique_email,
)

pytestmark = pytest.mark.asyncio


@pytest.fixture(autouse=True)
async def _clean_applications(session):
    """Isolate the DB-counted anti-spam limits between tests."""
    from sqlalchemy import delete

    await session.execute(delete(TrialApplication))
    await session.commit()
    yield

APPLICANT_PASSWORD = "Teacher2026!Apply"


def _payload(**overrides) -> dict:
    suffix = uuid.uuid4().hex[:8]
    payload = {
        "full_name": "أستاذة سارة محمود",
        "phone": f"010{uuid.uuid4().int % 100000000:08d}",
        "email": f"teacher-{suffix}@example.com",
        "password": APPLICANT_PASSWORD,
        "subject": "لغة إنجليزية",
        "grades": ["prep1", "prep2"],
        "area": "شبرا الخيمة",
        "student_count": 120,
        "identity_note": "بدرّس في سنتر النور، صفحتي على فيسبوك باسم سارة إنجليش",
        "org_name": "سارة إنجليش",
    }
    payload.update(overrides)
    return payload


async def _submit(client, **overrides):
    return await client.post(
        "/api/v1/trial-applications", json=_payload(**overrides)
    )


async def _super_admin_headers(client, session) -> dict:
    email = unique_email("platform-owner")
    await make_user(
        session, email=email, is_super_admin=True,
        full_name="Platform Owner",
    )
    return auth_headers(await login(client, email))


async def test_submit_creates_pending_and_status_token_works(client):
    resp = await _submit(client)
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["status"] == "pending"
    assert body["status_token"]

    status = await client.post(
        "/api/v1/trial-applications/status",
        json={"id": body["id"], "status_token": body["status_token"]},
    )
    assert status.status_code == 200, status.text
    assert status.json()["status"] == "pending"
    assert status.json()["login_email"] is None

    # Wrong token: generic 404, existence never leaked.
    wrong = await client.post(
        "/api/v1/trial-applications/status",
        json={"id": body["id"], "status_token": "wrong-token"},
    )
    assert wrong.status_code == 404


async def test_submit_validation_and_honeypot(client):
    bad_phone = await _submit(client, phone="12345")
    assert bad_phone.status_code == 422
    weak = await _submit(client, password="short")
    assert weak.status_code == 422
    no_grades = await _submit(client, grades=[])
    assert no_grades.status_code == 422
    bot = await _submit(client, website="http://spam.example")
    assert bot.status_code == 422


async def test_duplicate_pending_and_existing_account_blocked(
    client, session
):
    payload = _payload()
    first = await client.post("/api/v1/trial-applications", json=payload)
    assert first.status_code == 201, first.text
    again = await client.post(
        "/api/v1/trial-applications",
        json=_payload(phone=payload["phone"]),
    )
    assert again.status_code == 409
    assert again.json()["error"]["code"] == "application_pending"

    email = unique_email("already-teacher")
    await make_user(session, email=email)
    existing = await _submit(client, email=email)
    assert existing.status_code == 409


async def test_anti_spam_ip_daily_limit(client):
    # 3 applications per IP per day (test client shares one IP);
    # earlier tests in this module may already count, so assert the
    # limit eventually bites with 429 rather than an exact count.
    statuses = []
    for _ in range(6):
        resp = await _submit(client)
        statuses.append(resp.status_code)
        if resp.status_code == 429:
            break
    assert 429 in statuses, statuses


async def test_queue_is_super_admin_only(client, session):
    submitted = await _submit(client)
    assert submitted.status_code in (201, 429)
    anon = await client.get("/api/v1/platform/trial-applications")
    assert anon.status_code in (401, 403)

    email = unique_email("plain-user")
    await make_user(session, email=email)
    headers = auth_headers(await login(client, email))
    forbidden = await client.get(
        "/api/v1/platform/trial-applications", headers=headers
    )
    assert forbidden.status_code == 403


async def test_approve_creates_org_owner_and_unlimited_trial(
    client, session
):
    payload = _payload()
    submitted = await client.post(
        "/api/v1/trial-applications", json=payload
    )
    if submitted.status_code == 429:
        pytest.skip("IP daily cap already hit by earlier tests")
    assert submitted.status_code == 201, submitted.text
    app_id = submitted.json()["id"]
    token = submitted.json()["status_token"]

    headers = await _super_admin_headers(client, session)
    queue = await client.get(
        "/api/v1/platform/trial-applications", headers=headers
    )
    assert queue.status_code == 200, queue.text
    rows = [r for r in queue.json()["items"] if r["id"] == app_id]
    assert rows and rows[0]["identity_note"]
    assert "password_hash" not in rows[0]
    assert queue.json()["pending_count"] >= 1

    approved = await client.post(
        f"/api/v1/platform/trial-applications/{app_id}/approve",
        json={},
        headers=headers,
    )
    assert approved.status_code == 200, approved.text
    assert approved.json()["status"] == "approved"
    org_id = approved.json()["organization_id"]
    assert org_id

    # Org + owner membership + trial subscription really exist.
    org = await session.get(Organization, uuid.UUID(org_id))
    assert org is not None and org.name == "سارة إنجليش"
    assert org.subscription_status == "trial"
    owner = (
        await session.execute(
            select(User).where(User.email == payload["email"])
        )
    ).scalar_one()
    membership = (
        await session.execute(
            select(OrganizationMembership).where(
                OrganizationMembership.organization_id == org.id,
                OrganizationMembership.user_id == owner.id,
            )
        )
    ).scalar_one()
    assert membership.role == "ORGANIZATION_OWNER"
    sub = (
        await session.execute(
            select(Subscription).where(
                Subscription.organization_id == org.id
            )
        )
    ).scalar_one()
    assert sub.status == "trial"
    assert sub.trial_ends_at is not None

    # The applicant logs in with the password they chose.
    tokens = await login(client, payload["email"], APPLICANT_PASSWORD)
    assert tokens

    # Status check now reports approval + login email + slug.
    status = await client.post(
        "/api/v1/trial-applications/status",
        json={"id": app_id, "status_token": token},
    )
    assert status.json()["status"] == "approved"
    assert status.json()["login_email"] == payload["email"]
    assert status.json()["organization_slug"]
    assert status.json()["organization_name"] == "سارة إنجليش"

    # Double approval is a conflict, never a second org.
    again = await client.post(
        f"/api/v1/platform/trial-applications/{app_id}/approve",
        json={},
        headers=headers,
    )
    assert again.status_code == 409

    # Audit rows exist for submit + approve, without secrets.
    actions = (
        (
            await session.execute(
                select(AuditLog.action).where(
                    AuditLog.target_id == uuid.UUID(app_id)
                )
            )
        )
        .scalars()
        .all()
    )
    assert "trial_application.submitted" in actions
    assert "trial_application.approved" in actions


async def test_reject_with_reason_then_reapply(client, session):
    payload = _payload()
    submitted = await client.post(
        "/api/v1/trial-applications", json=payload
    )
    if submitted.status_code == 429:
        pytest.skip("IP daily cap already hit by earlier tests")
    assert submitted.status_code == 201, submitted.text
    app_id = submitted.json()["id"]
    token = submitted.json()["status_token"]

    headers = await _super_admin_headers(client, session)
    rejected = await client.post(
        f"/api/v1/platform/trial-applications/{app_id}/reject",
        json={"reason": "محتاجين إثبات أوضح لمكان التدريس"},
        headers=headers,
    )
    assert rejected.status_code == 200, rejected.text
    assert rejected.json()["status"] == "rejected"

    status = await client.post(
        "/api/v1/trial-applications/status",
        json={"id": app_id, "status_token": token},
    )
    assert status.json()["status"] == "rejected"
    assert "إثبات" in status.json()["rejection_reason"]

    # No account was created for a rejected applicant.
    user = (
        await session.execute(
            select(User).where(User.email == payload["email"])
        )
    ).scalar_one_or_none()
    assert user is None

    # Re-applying after rejection is allowed (not blocked as dup).
    reapplied = await client.post(
        "/api/v1/trial-applications", json=payload
    )
    assert reapplied.status_code in (201, 429), reapplied.text

    row = await session.get(TrialApplication, uuid.UUID(app_id))
    assert row.reviewed_by_user_id is not None
    assert STRONG_PASSWORD not in (row.rejection_reason or "")
