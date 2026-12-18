"""Regression tests for the Dec 13 backend security/pagination review."""

import asyncio
import logging
import uuid

import pytest

from app.models import BackgroundJob
from app.security import (
    _api_buckets,
    _login_failures,
    check_api_rate_limit,
    record_failed_login,
    reset_api_rate_limits,
    reset_login_attempts,
)
from tests.helpers import (
    STRONG_PASSWORD,
    auth_headers,
    client,  # noqa: F401  (pytest fixture)
    login,
    make_group_via_api,
    make_member,
    make_student_via_api,
    make_user,
    org_with_roles,
    unique_email,
)


def _h(ctx, role):
    return auth_headers(ctx["tokens"][role])


async def test_admin_cannot_register_or_remove_owner(client, session):
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    r = await client.post(
        "/api/v1/auth/register",
        json={
            "email": unique_email("evil-owner"),
            "password": STRONG_PASSWORD,
            "full_name": "Evil Owner",
            "organization_id": str(org.id),
            "role": "ORGANIZATION_OWNER",
        },
        headers=_h(ctx, "ADMIN"),
    )
    assert r.status_code == 403, r.text

    second_owner = await make_user(session, email=unique_email("owner2"))
    await make_member(session, org=org, user=second_owner, role="ORGANIZATION_OWNER")
    for method, path, body in [
        ("PATCH", f"/api/v1/organizations/{org.id}/members/{second_owner.id}", {"role": "ADMIN"}),
        ("DELETE", f"/api/v1/organizations/{org.id}/members/{second_owner.id}", None),
    ]:
        r = await client.request(method, path, json=body, headers=_h(ctx, "ADMIN"))
        assert r.status_code == 403, r.text


async def test_group_price_is_owner_only_for_supervision(client, session):
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    group = await make_group_via_api(
        client, ctx["tokens"], org.id, price_piasters=13000,
        teacher_user_id=str(ctx["users"]["TEACHER"].id),
    )
    assert group["price_piasters"] == 13000
    for role in ("ADMIN", "TEACHER", "ASSISTANT"):
        r = await client.get(
            f"/api/v1/groups/{group['id']}?organization_id={org.id}",
            headers=_h(ctx, role),
        )
        assert r.status_code == 200, r.text
        assert r.json()["price_piasters"] is None
        assert r.json()["effective_price_piasters"] is None
        r = await client.get(
            f"/api/v1/groups/{group['id']}/summary?organization_id={org.id}",
            headers=_h(ctx, role),
        )
        assert r.status_code == 200, r.text
        assert r.json()["group"]["price_piasters"] is None
        assert r.json()["group"]["effective_price_piasters"] is None

    r = await client.post(
        f"/api/v1/groups?organization_id={org.id}",
        json={"name": "Teacher priced", "grade_level": "prep1", "price_piasters": 9999},
        headers=_h(ctx, "TEACHER"),
    )
    assert r.status_code == 403, r.text
    r = await client.patch(
        f"/api/v1/groups/{group['id']}?organization_id={org.id}",
        json={"price_piasters": 9999},
        headers=_h(ctx, "ADMIN"),
    )
    assert r.status_code == 403, r.text


async def test_admin_job_result_money_is_redacted(client, session):
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    job = BackgroundJob(
        organization_id=org.id,
        requested_by_user_id=ctx["users"]["ORGANIZATION_OWNER"].id,
        job_name="export_group_report",
        status="failed",
        payload={},
        result={"finance": {"collected_piasters": 12345, "paid_students": 2}},
        error="redis://user:secret@internal:6379/0 exploded",
    )
    session.add(job)
    await session.commit()

    r = await client.get(
        f"/api/v1/jobs/{job.id}?organization_id={org.id}", headers=_h(ctx, "ADMIN")
    )
    assert r.status_code == 200, r.text
    assert r.json()["result"]["finance"]["collected_piasters"] is None
    assert r.json()["result"]["finance"]["paid_students"] == 2
    assert "secret" not in (r.json()["error"] or "")

    r = await client.get(
        f"/api/v1/jobs/{job.id}?organization_id={org.id}",
        headers=_h(ctx, "ORGANIZATION_OWNER"),
    )
    assert r.json()["result"]["finance"]["collected_piasters"] == 12345


async def test_token_paths_are_not_logged(client, caplog):
    secret = "SECRET-TOKEN-VALUE-123"
    with caplog.at_level(logging.INFO, logger="bebrand.http"):
        await client.get(f"/api/v1/stream/{secret}")
        await client.get(f"/api/v1/invites/{secret}")
    rendered = "\n".join(
        f"{record.getMessage()} {record.__dict__}" for record in caplog.records
    )
    assert secret not in rendered


async def test_totp_enroll_requires_password(client, session):
    ctx = await org_with_roles(session, client)
    r = await client.post("/api/v1/auth/2fa/enroll", headers=_h(ctx, "ADMIN"))
    assert r.status_code in (401, 422), r.text
    r = await client.post(
        "/api/v1/auth/2fa/enroll",
        json={"password": "wrong-password"},
        headers=_h(ctx, "ADMIN"),
    )
    assert r.status_code == 401, r.text
    r = await client.post(
        "/api/v1/auth/2fa/enroll",
        json={"password": STRONG_PASSWORD},
        headers=_h(ctx, "ADMIN"),
    )
    assert r.status_code == 200, r.text


def test_rate_limiter_state_is_bounded():
    reset_login_attempts()
    reset_api_rate_limits()
    try:
        for i in range(6000):
            record_failed_login(f"probe-{i}@example.com")
            check_api_rate_limit(f"10.0.{i // 256}.{i % 256}")
        assert len(_login_failures) <= 4096
        assert len(_api_buckets) <= 4096
    finally:
        reset_login_attempts()
        reset_api_rate_limits()


async def test_concurrent_waivers_cannot_over_waive(client, session):
    from app import core
    from app.db import AsyncSessionLocal
    from app.errors import ApiError

    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    student = await make_student_via_api(client, ctx["tokens"], org.id)
    r = await client.post(
        f"/api/v1/fees?organization_id={org.id}",
        json={
            "student_id": student["id"],
            "title": "December",
            "amount": 10000,
            "due_date": "2026-12-31",
        },
        headers=_h(ctx, "ORGANIZATION_OWNER"),
    )
    assert r.status_code == 201, r.text
    fee_id = uuid.UUID(r.json()["id"])
    owner = ctx["users"]["ORGANIZATION_OWNER"]

    async def waive():
        async with AsyncSessionLocal() as s:
            try:
                await core.waive_fee(
                    s, user=owner, organization_id=org.id, fee_id=fee_id,
                    amount=10000, reason="free month",
                )
                return "ok"
            except ApiError as exc:
                await s.rollback()
                return exc.status_code

    results = await asyncio.gather(waive(), waive())
    assert sorted(map(str, results)) == ["422", "ok"], results


async def test_pagination_caps(client, session):
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    group = await make_group_via_api(client, ctx["tokens"], org.id)
    student = await make_student_via_api(client, ctx["tokens"], org.id)
    owner = _h(ctx, "ORGANIZATION_OWNER")
    urls = [
        f"/api/v1/students?organization_id={org.id}&per_page=51",
        f"/api/v1/students?organization_id={org.id}&page=10001",
        f"/api/v1/jobs?organization_id={org.id}&limit=51",
        f"/api/v1/finance/payment-claims?organization_id={org.id}&per_page=51",
        f"/api/v1/scheduled-messages?organization_id={org.id}&per_page=51",
        f"/api/v1/teacher/invites?organization_id={org.id}&per_page=51",
        f"/api/v1/teacher/students/{student['id']}/notes?organization_id={org.id}&per_page=51",
        f"/api/v1/groups/{group['id']}/enrollments?organization_id={org.id}&per_page=51",
        f"/api/v1/teacher/students/{student['id']}/file?organization_id={org.id}&attendance_limit=51",
    ]
    for url in urls:
        r = await client.get(url, headers=owner)
        assert r.status_code == 422, (url, r.text)


async def test_queue_error_does_not_leak_internals(client, session, monkeypatch):
    from app.jobs import QueueUnavailable
    from app.routers import students as students_router

    ctx = await org_with_roles(session, client)
    org = ctx["org"]

    async def boom(*args, **kwargs):
        raise QueueUnavailable("redis://user:topsecret@internal-host:6379/0")

    monkeypatch.setattr(students_router, "enqueue_job", boom)
    r = await client.post(
        f"/api/v1/students/import-async?organization_id={org.id}",
        files={"file": ("students.csv", b"full_name,grade_level\nA,prep1\n", "text/csv")},
        headers=_h(ctx, "ORGANIZATION_OWNER"),
    )
    assert r.status_code == 503, r.text
    assert "topsecret" not in r.text
    assert "internal-host" not in r.text
