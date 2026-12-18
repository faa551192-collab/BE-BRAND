"""Gap-audit fix wave (backend): durable DB file storage,
change-password, TOTP 2FA, plan-resolution determinism, finance
completeness, integration-honesty (VAPID/Sentry/AI).

Each test here reproduces a gap found in the audit first; the fix
makes it pass. Redeploy simulation = wipe the on-disk storage tree
(the container disk Railway throws away) and prove the bytes are
still served from the database.
"""

import base64
import hashlib
import hmac
import shutil
import struct
import time
import uuid
from pathlib import Path

import pytest
from sqlalchemy import select

from app.config import settings
from tests.helpers import (
    STRONG_PASSWORD,
    _reset_rate_limiter,  # noqa: F401
    auth_headers,
    client,  # noqa: F401
    login,
    make_member,
    make_org,
    make_student_via_api,
    make_user,
    org_with_roles,
    unique_email,
)

PNG_BYTES = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
NEW_PASSWORD = "N3w-Strong-Passphrase-42"


def _wipe_disk_storage():
    """Simulate a Railway redeploy: the container disk is gone."""
    root = Path(__file__).resolve().parent.parent / settings.storage_dir
    shutil.rmtree(root, ignore_errors=True)


def _totp_code(secret_b32: str, at: float | None = None) -> str:
    """Independent RFC 6238 implementation for the tests."""
    key = base64.b32decode(secret_b32)
    counter = int((at if at is not None else time.time()) // 30)
    digest = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    value = struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7FFFFFFF
    return f"{value % 1_000_000:06d}"


# --- 1. durable file storage -------------------------------------------------

async def test_logo_survives_redeploy_and_is_not_ephemeral(client, session):
    setup = await org_with_roles(session, client)
    org, tokens = setup["org"], setup["tokens"]
    r = await client.post(
        f"/api/v1/organizations/{org.id}/logo",
        files={"file": ("logo.png", PNG_BYTES, "image/png")},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 200, r.text
    assert r.json()["ephemeral"] is False
    _wipe_disk_storage()
    r = await client.get(f"/api/v1/public/orgs/{org.slug}/logo")
    assert r.status_code == 200, r.text
    assert r.content == PNG_BYTES


async def test_signature_survives_redeploy(client, session):
    setup = await org_with_roles(session, client)
    org, tokens = setup["org"], setup["tokens"]
    r = await client.post(
        f"/api/v1/organizations/{org.id}/signature",
        files={"file": ("sig.png", PNG_BYTES, "image/png")},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 200, r.text
    assert r.json()["ephemeral"] is False
    _wipe_disk_storage()
    r = await client.get(f"/api/v1/public/orgs/{org.slug}/signature")
    assert r.status_code == 200, r.text
    assert r.content == PNG_BYTES


async def test_student_photo_survives_redeploy_and_delete(client, session):
    setup = await org_with_roles(session, client)
    org, tokens = setup["org"], setup["tokens"]
    student = await make_student_via_api(client, tokens, org.id)
    url = f"/api/v1/students/{student['id']}/photo?organization_id={org.id}"
    r = await client.post(
        url,
        files={"file": ("p.png", PNG_BYTES, "image/png")},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    _wipe_disk_storage()
    r = await client.get(url, headers=auth_headers(tokens["ORGANIZATION_OWNER"]))
    assert r.status_code == 200, r.text
    assert r.content == PNG_BYTES
    # Delete removes the DB bytes too (no resurrection).
    r = await client.delete(url, headers=auth_headers(tokens["ORGANIZATION_OWNER"]))
    assert r.status_code == 200, r.text
    r = await client.get(url, headers=auth_headers(tokens["ORGANIZATION_OWNER"]))
    assert r.status_code == 404


async def test_homework_file_survives_redeploy(client, session):
    from tests.helpers import make_group_via_api

    setup = await org_with_roles(session, client)
    org, tokens = setup["org"], setup["tokens"]
    student = await make_student_via_api(client, tokens, org.id)
    group = await make_group_via_api(client, tokens, org.id)
    # Enroll + link the student user, create homework.
    r = await client.post(
        f"/api/v1/groups/{group['id']}/enrollments?organization_id={org.id}",
        json={"student_id": student["id"]},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code in (200, 201), r.text
    r = await client.post(
        f"/api/v1/students/{student['id']}/student-link?organization_id={org.id}",
        json={"user_id": str(setup["users"]["STUDENT"].id)},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code in (200, 201), r.text
    r = await client.post(
        f"/api/v1/homework?organization_id={org.id}",
        json={"group_id": group["id"], "title": "HW1",
              "description": "Do it", "total_marks": 10},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    hw_id = r.json()["id"]
    r = await client.post(
        f"/api/v1/homework/{hw_id}/submissions/file?organization_id={org.id}",
        files={"file": ("hw.png", PNG_BYTES, "image/png")},
        headers=auth_headers(tokens["STUDENT"]),
    )
    assert r.status_code == 201, r.text
    _wipe_disk_storage()
    r = await client.get(
        f"/api/v1/homework/{hw_id}/submissions/{student['id']}/file"
        f"?organization_id={org.id}",
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 200, r.text
    assert r.content == PNG_BYTES


async def test_stored_file_size_cap_enforced_in_storage_layer(session):
    from app.errors import ApiError
    from app.storage import put_stored_file

    org = await make_org(session)
    with pytest.raises(ApiError) as exc:
        await put_stored_file(
            session, organization_id=org.id, kind="logo",
            storage_key="org-logos/x/logo.png", mime_type="image/png",
            data=b"x" * (2 * 1024 * 1024 + 1),
        )
    assert exc.value.status_code == 422


# --- 2. change password ------------------------------------------------------

async def test_change_password_flow(client, session):
    user = await make_user(session, email=unique_email("cp"))
    tokens_a = await login(client, user.email)
    tokens_b = await login(client, user.email)  # second device

    # Wrong current password: 401, nothing changes.
    r = await client.post(
        "/api/v1/auth/change-password",
        json={"current_password": "wrong-password-1",
              "new_password": NEW_PASSWORD},
        headers=auth_headers(tokens_a),
    )
    assert r.status_code == 401, r.text

    # Weak new password: 422.
    r = await client.post(
        "/api/v1/auth/change-password",
        json={"current_password": STRONG_PASSWORD, "new_password": "short"},
        headers=auth_headers(tokens_a),
    )
    assert r.status_code == 422, r.text

    # Same as current: 422.
    r = await client.post(
        "/api/v1/auth/change-password",
        json={"current_password": STRONG_PASSWORD,
              "new_password": STRONG_PASSWORD},
        headers=auth_headers(tokens_a),
    )
    assert r.status_code == 422, r.text

    # Correct change, presenting device A's refresh token as current.
    r = await client.post(
        "/api/v1/auth/change-password",
        json={"current_password": STRONG_PASSWORD,
              "new_password": NEW_PASSWORD,
              "refresh_token": tokens_a["refresh_token"]},
        headers=auth_headers(tokens_a),
    )
    assert r.status_code == 200, r.text
    assert r.json()["other_sessions_revoked"] >= 1

    # Device B's refresh token is revoked; device A's still rotates.
    r = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": tokens_b["refresh_token"]},
    )
    assert r.status_code == 401, r.text
    r = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": tokens_a["refresh_token"]},
    )
    assert r.status_code == 200, r.text
    client.cookies.clear()

    # Old password no longer logs in; the new one does.
    r = await client.post(
        "/api/v1/auth/login",
        json={"email": user.email, "password": STRONG_PASSWORD},
    )
    assert r.status_code == 401
    await login(client, user.email, NEW_PASSWORD)

    # Audit row exists.
    from app.models import AuditLog

    rows = (await session.execute(
        select(AuditLog).where(
            AuditLog.action == "auth.password_changed",
            AuditLog.actor_user_id == user.id,
        )
    )).scalars().all()
    assert len(rows) == 1


async def test_change_password_rate_limited(client, session):
    user = await make_user(session, email=unique_email("cprl"))
    tokens = await login(client, user.email)
    for _ in range(5):
        r = await client.post(
            "/api/v1/auth/change-password",
            json={"current_password": "wrong-password-1",
                  "new_password": NEW_PASSWORD},
            headers=auth_headers(tokens),
        )
        assert r.status_code == 401
    r = await client.post(
        "/api/v1/auth/change-password",
        json={"current_password": STRONG_PASSWORD,
              "new_password": NEW_PASSWORD},
        headers=auth_headers(tokens),
    )
    assert r.status_code == 429, r.text


# --- 3. get_plan_for_grade determinism ---------------------------------------

async def test_get_plan_for_grade_two_active_plans_latest_wins(session):
    from app.models import SubscriptionPlan
    from app.subscriptions import get_plan_for_grade

    older = SubscriptionPlan(
        name="Prep1 old", slug=f"prep1-old-{uuid.uuid4().hex[:8]}",
        grade_level="prep1", price_monthly_piasters=11100, is_active=True,
    )
    session.add(older)
    await session.commit()
    newer = SubscriptionPlan(
        name="Prep1 new", slug=f"prep1-new-{uuid.uuid4().hex[:8]}",
        grade_level="prep1", price_monthly_piasters=22200, is_active=True,
    )
    session.add(newer)
    await session.commit()
    # Must not raise MultipleResultsFound; newest active plan wins.
    plan = await get_plan_for_grade(session, "prep1")
    assert plan is not None
    assert plan.id == newer.id
    # Cleanup (gap-final): the shared test DB persists across files;
    # leaving these active reprices prep1 for every later test
    # (broke test_pricing_phase17 in the full-suite run).
    older.is_active = False
    newer.is_active = False
    await session.commit()


async def test_get_default_plan_two_defaults_latest_wins(session):
    from app.models import SubscriptionPlan
    from app.subscriptions import get_default_plan

    a = SubscriptionPlan(
        name="Default A", slug=f"def-a-{uuid.uuid4().hex[:8]}",
        price_monthly_piasters=0, is_active=True, is_default=True,
    )
    session.add(a)
    await session.commit()
    b = SubscriptionPlan(
        name="Default B", slug=f"def-b-{uuid.uuid4().hex[:8]}",
        price_monthly_piasters=0, is_active=True, is_default=True,
    )
    session.add(b)
    await session.commit()
    plan = await get_default_plan(session)
    assert plan is not None and plan.id == b.id
    # Cleanup: see grade-plan test above (default-plan pollution
    # broke test_new_org_trial_lasts_30_days in the full run).
    a.is_default = False
    b.is_default = False
    a.is_active = False
    b.is_active = False
    await session.commit()


# --- 4. finance completeness -------------------------------------------------

async def _fee_setup(client, session):
    setup = await org_with_roles(session, client)
    org, tokens = setup["org"], setup["tokens"]
    student = await make_student_via_api(client, tokens, org.id)
    r = await client.post(
        f"/api/v1/fees?organization_id={org.id}",
        json={"student_id": student["id"], "amount": 10000},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    return setup, student, r.json()


async def test_idempotency_key_reuse_with_different_amount_conflicts(
    client, session
):
    setup, student, fee = await _fee_setup(client, session)
    org, tokens = setup["org"], setup["tokens"]
    url = f"/api/v1/fees/{fee['id']}/payments?organization_id={org.id}"
    headers = {**auth_headers(tokens["ORGANIZATION_OWNER"]),
               "Idempotency-Key": f"gap-{uuid.uuid4().hex}"}
    r = await client.post(url, json={"amount": 5000, "method": "cash"},
                          headers=headers)
    assert r.status_code == 201, r.text
    # Same key, same payload: replay, 200, same payment.
    r2 = await client.post(url, json={"amount": 5000, "method": "cash"},
                           headers=headers)
    assert r2.status_code == 200 and r2.json()["id"] == r.json()["id"]
    # Same key, DIFFERENT amount: must conflict, never silently
    # return the first payment as if the second landed.
    r3 = await client.post(url, json={"amount": 9000, "method": "cash"},
                           headers=headers)
    assert r3.status_code == 409, r3.text


async def test_zero_amount_fee_status_is_paid():
    from app.core import _derive_fee_status

    assert _derive_fee_status(0, 0, 0) == "paid"
    assert _derive_fee_status(10000, 0, 0) == "unpaid"


async def test_double_waive_cannot_exceed_balance(client, session):
    setup, student, fee = await _fee_setup(client, session)
    org, tokens = setup["org"], setup["tokens"]
    url = f"/api/v1/fees/{fee['id']}/waive?organization_id={org.id}"
    headers = auth_headers(tokens["ORGANIZATION_OWNER"])
    r = await client.post(url, json={"amount": 7000, "reason": "discount"},
                          headers=headers)
    assert r.status_code in (200, 201), r.text
    r = await client.post(url, json={"amount": 7000, "reason": "again"},
                          headers=headers)
    assert r.status_code == 422, r.text


# --- 6. TOTP 2FA -------------------------------------------------------------

async def _owner(client, session):
    org = await make_org(session)
    user = await make_user(session, email=unique_email("owner2fa"))
    await make_member(session, org=org, user=user, role="ORGANIZATION_OWNER")
    tokens = await login(client, user.email)
    return org, user, tokens


async def test_totp_enroll_confirm_login_replay_recovery_disable(
    client, session
):
    org, user, tokens = await _owner(client, session)
    headers = auth_headers(tokens)

    r = await client.get("/api/v1/auth/2fa/status", headers=headers)
    assert r.status_code == 200 and r.json()["enabled"] is False
    assert r.json()["eligible"] is True

    r = await client.post("/api/v1/auth/2fa/enroll", json={"password": STRONG_PASSWORD}, headers=headers)
    assert r.status_code == 200, r.text
    secret = r.json()["secret"]
    assert r.json()["otpauth_uri"].startswith("otpauth://totp/")
    recovery = r.json()["recovery_codes"]
    assert len(recovery) == 8

    # Wrong code does not enable.
    r = await client.post("/api/v1/auth/2fa/confirm",
                          json={"code": "000000"}, headers=headers)
    assert r.status_code == 401, r.text
    code = _totp_code(secret)
    r = await client.post("/api/v1/auth/2fa/confirm",
                          json={"code": code}, headers=headers)
    assert r.status_code == 200, r.text

    # Re-enroll while enabled: 409.
    r = await client.post("/api/v1/auth/2fa/enroll", json={"password": STRONG_PASSWORD}, headers=headers)
    assert r.status_code == 409, r.text

    # Login now stops at the TOTP step: no session cookies.
    r = await client.post(
        "/api/v1/auth/login",
        json={"email": user.email, "password": STRONG_PASSWORD},
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["status"] == "totp_required"
    assert "be-brand-access" not in ";".join(
        r.headers.get_list("set-cookie"))
    challenge = body["challenge_token"]

    # Replaying the confirm code (same counter) is refused.
    r = await client.post("/api/v1/auth/login/totp",
                          json={"challenge_token": challenge, "code": code})
    assert r.status_code == 401, r.text

    # A recovery code works once...
    r = await client.post(
        "/api/v1/auth/login/totp",
        json={"challenge_token": challenge, "code": recovery[0]},
    )
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "ok"
    client.cookies.clear()
    # ...and only once.
    r = await client.post(
        "/api/v1/auth/login",
        json={"email": user.email, "password": STRONG_PASSWORD},
    )
    challenge2 = r.json()["challenge_token"]
    r = await client.post(
        "/api/v1/auth/login/totp",
        json={"challenge_token": challenge2, "code": recovery[0]},
    )
    assert r.status_code == 401, r.text

    # Disable needs password + a fresh code.
    fresh = _totp_code(secret, at=time.time() + 30)
    r = await client.post(
        "/api/v1/auth/2fa/disable",
        json={"password": STRONG_PASSWORD, "code": fresh},
        headers=headers,
    )
    assert r.status_code == 200, r.text
    # Login is single-step again.
    await login(client, user.email)


async def test_totp_student_not_eligible(client, session):
    org = await make_org(session)
    user = await make_user(session, email=unique_email("stu2fa"))
    await make_member(session, org=org, user=user, role="STUDENT")
    tokens = await login(client, user.email)
    r = await client.post("/api/v1/auth/2fa/enroll",
                          json={"password": STRONG_PASSWORD},
                          headers=auth_headers(tokens))
    assert r.status_code == 403, r.text
    r = await client.get("/api/v1/auth/2fa/status",
                         headers=auth_headers(tokens))
    assert r.json()["eligible"] is False


def test_totp_rfc6238_vector():
    from app.totp import totp_at

    # RFC 6238 Appendix B: secret "12345678901234567890" (SHA-1).
    secret = base64.b32encode(b"12345678901234567890").decode()
    assert totp_at(secret, 59) == "94287082"[-6:]
    assert totp_at(secret, 1111111109) == "07081804"[-6:]


# --- 7. integration honesty --------------------------------------------------

def test_push_enabled_rejects_garbage_vapid_keys(monkeypatch):
    from app import smart

    monkeypatch.setattr(settings, "vapid_public_key", "not-a-key")
    monkeypatch.setattr(settings, "vapid_private_key", "also-not")
    monkeypatch.setattr(settings, "vapid_subject", "mailto:a@b.c")
    assert smart.push_enabled() is False
    # Well-formed shapes: 65-byte uncompressed point + 32-byte scalar.
    pub = base64.urlsafe_b64encode(b"\x04" + b"\x01" * 64).rstrip(b"=").decode()
    priv = base64.urlsafe_b64encode(b"\x02" * 32).rstrip(b"=").decode()
    monkeypatch.setattr(settings, "vapid_public_key", pub)
    monkeypatch.setattr(settings, "vapid_private_key", priv)
    assert smart.push_enabled() is True
    monkeypatch.setattr(settings, "vapid_subject", "not-a-subject")
    assert smart.push_enabled() is False


async def test_health_reports_integration_state(client):
    r = await client.get("/health")
    assert r.status_code == 200
    integrations = r.json()["integrations"]
    # Booleans only — never key material. AI generation is not wired
    # to a provider, so it must report False even if a key exists.
    assert integrations["ai_generation"] is False
    assert isinstance(integrations["sentry"], bool)
    assert isinstance(integrations["web_push"], bool)
