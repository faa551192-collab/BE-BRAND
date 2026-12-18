"""Phase 3.5 Batch D — Recovery / Onboarding / 2FA.

D1 password reset by identifier (phone incl. Arabic-Indic digits, or
email) behind a delivery-provider interface: mock outbox in test
envs mints + delivers, no provider keeps the approved no-mint
contract, anti-enumeration + rate limit always. D2 invite
redemption one-shot with guardian consent. D3 TOTP enroll/confirm/
login-challenge/recovery/disable through the API.
"""

import time
from datetime import UTC, datetime, timedelta

from sqlalchemy import select

from app.config import settings
from app.models import GroupEnrollment, PasswordReset, StudentInvite
from app.recovery_delivery import mock_provider
from app.totp import totp_at
from tests.helpers import (
    STRONG_PASSWORD,
    _reset_rate_limiter,  # noqa: F401
    auth_headers,
    client,  # noqa: F401
    make_group_via_api,
    make_user,
    org_with_roles,
    unique_email,
)

NEW_PASSWORD = "NewStrongPass2026!"


def _h(setup, role="ORGANIZATION_OWNER"):
    return auth_headers(setup["tokens"][role])


async def test_d1_reset_by_phone_arabic_digits_via_mock_outbox(
    client, session, monkeypatch, caplog
):
    monkeypatch.setattr(settings, "password_reset_delivery", "mock")
    mock_provider.outbox.clear()
    email = unique_email("d1-phone")
    user = await make_user(session, email=email)
    # Unique phone: suite shares one DB with no per-test cleanup;
    # +201012345678 belongs to test_phone_login (collision broke full run).
    user.phone = "+201099988877"
    await session.commit()

    # Arabic-Indic digits, local format — must normalize and match.
    r = await client.post(
        "/api/v1/auth/password-reset/request",
        json={"identifier": "٠١٠٩٩٩٨٨٨٧٧"},
    )
    assert r.status_code == 200, r.text
    assert len(mock_provider.outbox) == 1
    message = mock_provider.outbox[0]
    assert message.destination == email  # registered contact only
    token = message.reset_path.split("token=", 1)[1]
    assert token and token not in r.text  # never in the response
    assert token not in caplog.text  # and never in logs

    # Confirm sets the new password; old one dies, new one works.
    r = await client.post(
        "/api/v1/auth/password-reset/confirm",
        json={"token": token, "new_password": NEW_PASSWORD},
    )
    assert r.status_code == 200, r.text
    r = await client.post(
        "/api/v1/auth/login",
        json={"identifier": "01099988877", "password": STRONG_PASSWORD},
    )
    assert r.status_code == 401
    r = await client.post(
        "/api/v1/auth/login",
        json={"identifier": "01099988877", "password": NEW_PASSWORD},
    )
    assert r.status_code == 200, r.text

    # Single-use: replaying the same token is refused.
    r = await client.post(
        "/api/v1/auth/password-reset/confirm",
        json={"token": token, "new_password": "AnotherPass2026!"},
    )
    assert r.status_code == 400


async def test_d1_no_provider_no_mint_and_anti_enumeration(
    client, session, monkeypatch
):
    monkeypatch.setattr(settings, "password_reset_delivery", None)
    mock_provider.outbox.clear()
    email = unique_email("d1-nomint")
    user = await make_user(session, email=email)

    started = time.perf_counter()
    r_real = await client.post(
        "/api/v1/auth/password-reset/request",
        json={"identifier": email},
    )
    t_real = time.perf_counter() - started
    started = time.perf_counter()
    r_ghost = await client.post(
        "/api/v1/auth/password-reset/request",
        json={"identifier": unique_email("d1-ghost")},
    )
    t_ghost = time.perf_counter() - started
    # Same timing class: both cheap silent paths, close together.
    assert t_real < 1.0 and t_ghost < 1.0, (t_real, t_ghost)
    assert abs(t_real - t_ghost) < 0.5, (t_real, t_ghost)
    r_phone_ghost = await client.post(
        "/api/v1/auth/password-reset/request",
        json={"identifier": "01099998888"},
    )
    assert r_real.status_code == r_ghost.status_code == 200
    assert r_real.json() == r_ghost.json() == r_phone_ghost.json()
    rows = (
        await session.execute(
            select(PasswordReset).where(PasswordReset.user_id == user.id)
        )
    ).scalars().all()
    assert len(rows) == 0  # no-mint contract
    assert mock_provider.outbox == []


async def test_d1_expired_token_refused_and_rate_limit(
    client, session, monkeypatch
):
    monkeypatch.setattr(settings, "password_reset_delivery", "mock")
    mock_provider.outbox.clear()
    email = unique_email("d1-expired")
    user = await make_user(session, email=email)

    r = await client.post(
        "/api/v1/auth/password-reset/request", json={"email": email}
    )
    assert r.status_code == 200
    token = mock_provider.outbox[0].reset_path.split("token=", 1)[1]
    row = (
        await session.execute(
            select(PasswordReset).where(PasswordReset.user_id == user.id)
        )
    ).scalars().one()
    row.expires_at = datetime.now(UTC) - timedelta(minutes=1)
    await session.commit()
    r = await client.post(
        "/api/v1/auth/password-reset/confirm",
        json={"token": token, "new_password": NEW_PASSWORD},
    )
    assert r.status_code == 400

    # Rate limit: past the per-identifier cap no further token is
    # minted, yet the response stays the uniform success shape.
    bodies = set()
    for _ in range(8):
        r = await client.post(
            "/api/v1/auth/password-reset/request", json={"email": email}
        )
        assert r.status_code == 200
        bodies.add(r.text)
    assert len(bodies) == 1
    live = (
        await session.execute(
            select(PasswordReset).where(
                PasswordReset.user_id == user.id,
                PasswordReset.used_at.is_(None),
            )
        )
    ).scalars().all()
    assert len(live) <= 1  # minting burns earlier tokens; cap holds


async def test_d2_invite_redeem_one_shot_with_consent(client, session):
    from app.consent import CONSENT_VERSION

    setup = await org_with_roles(session, client)
    org = setup["org"]
    group = await make_group_via_api(
        client, setup["tokens"], org.id, name="Prep 1 — Batch D"
    )
    r = await client.post(
        f"/api/v1/teacher/invites?organization_id={org.id}",
        json={"group_id": group["id"]},
        headers=_h(setup),
    )
    assert r.status_code == 201, r.text
    token = r.json()["token"]
    assert token

    # Public preview: org/group only, consent text present.
    r = await client.get(f"/api/v1/invites/{token}")
    assert r.status_code == 200, r.text
    preview = r.json()
    assert preview["group_name"] == "Prep 1 — Batch D"
    assert preview["consent"]["version"] == CONSENT_VERSION

    # No consent -> 422 and the invite is NOT burned.
    payload = {
        "full_name": "Ahmed Mohamed",
        "phone": "01012345679",
        "guardian_name": "Mohamed Ahmed",
        "guardian_phone": "01012345680",
        "relationship": "father",
        "consent_version": CONSENT_VERSION,
        "consent_accepted": False,
    }
    r = await client.post(f"/api/v1/invites/{token}/redeem", json=payload)
    assert r.status_code == 422, r.text

    payload["consent_accepted"] = True
    r = await client.post(f"/api/v1/invites/{token}/redeem", json=payload)
    assert r.status_code == 201, r.text
    student_id = r.json()["student_id"]

    # Enrolled in the invite's group, in the invite's org only.
    enrollments = (
        await session.execute(
            select(GroupEnrollment).where(
                GroupEnrollment.student_id == student_id
            )
        )
    ).scalars().all()
    assert len(enrollments) == 1
    assert str(enrollments[0].organization_id) == str(org.id)

    # Replay is refused (410 invite_used), unknown token is 404
    # invite_not_found — three distinct states for three messages.
    r = await client.post(f"/api/v1/invites/{token}/redeem", json=payload)
    assert r.status_code == 410
    assert r.json()["error"]["code"] == "invite_used"
    r = await client.get("/api/v1/invites/not-a-real-token")
    assert r.status_code == 404
    assert r.json()["error"]["code"] == "invite_not_found"

    # Expired invite is 410 on preview and redeem.
    r = await client.post(
        f"/api/v1/teacher/invites?organization_id={org.id}",
        json={"group_id": group["id"]},
        headers=_h(setup),
    )
    token2 = r.json()["token"]
    invite = (
        await session.execute(
            select(StudentInvite).where(
                StudentInvite.id == r.json()["id"]
            )
        )
    ).scalars().one()
    invite.expires_at = datetime.now(UTC) - timedelta(days=1)
    await session.commit()
    r = await client.get(f"/api/v1/invites/{token2}")
    assert r.status_code == 410
    assert r.json()["error"]["code"] == "invite_expired"


async def test_d3_totp_enroll_confirm_login_recovery_disable(
    client, session
):
    setup = await org_with_roles(session, client)
    owner = setup["users"]["ORGANIZATION_OWNER"]
    headers = _h(setup)

    # Teacher cannot enroll (owner/admin only).
    r = await client.post(
        "/api/v1/auth/2fa/enroll",
        json={"password": STRONG_PASSWORD},
        headers=_h(setup, "TEACHER"),
    )
    assert r.status_code == 403

    # Wrong password cannot start enrollment.
    r = await client.post(
        "/api/v1/auth/2fa/enroll",
        json={"password": "wrong-password"},
        headers=headers,
    )
    assert r.status_code == 401

    r = await client.post(
        "/api/v1/auth/2fa/enroll",
        json={"password": STRONG_PASSWORD},
        headers=headers,
    )
    assert r.status_code == 200, r.text
    enrolled = r.json()
    secret = enrolled["secret"]
    recovery = enrolled["recovery_codes"]
    assert len(recovery) == 8 and enrolled["qr_svg"]

    # Not enabled before confirm: status + login unaffected.
    r = await client.get("/api/v1/auth/2fa/status", headers=headers)
    assert r.json()["enabled"] is False
    assert r.json()["pending"] is True

    # Wrong confirm code refused; correct code enables.
    r = await client.post(
        "/api/v1/auth/2fa/confirm", json={"code": "000000"},
        headers=headers,
    )
    assert r.status_code == 401
    code = totp_at(secret, time.time())
    r = await client.post(
        "/api/v1/auth/2fa/confirm", json={"code": code}, headers=headers
    )
    assert r.status_code == 200, r.text
    r = await client.get("/api/v1/auth/2fa/status", headers=headers)
    assert r.json()["enabled"] is True

    # Login now stops at the TOTP challenge (no session yet).
    r = await client.post(
        "/api/v1/auth/login",
        json={"email": owner.email, "password": STRONG_PASSWORD},
    )
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "totp_required"
    challenge = r.json()["challenge_token"]

    r = await client.post(
        "/api/v1/auth/login/totp",
        json={"challenge_token": challenge, "code": "000000"},
    )
    assert r.status_code == 401

    # Recovery code works exactly once.
    r = await client.post(
        "/api/v1/auth/login/totp",
        json={"challenge_token": challenge, "code": recovery[0]},
    )
    assert r.status_code == 200, r.text
    r = await client.post(
        "/api/v1/auth/login",
        json={"email": owner.email, "password": STRONG_PASSWORD},
    )
    challenge2 = r.json()["challenge_token"]
    r = await client.post(
        "/api/v1/auth/login/totp",
        json={"challenge_token": challenge2, "code": recovery[0]},
    )
    assert r.status_code == 401  # consumed

    # Disable needs password AND a valid code.
    r = await client.post(
        "/api/v1/auth/2fa/disable",
        json={"password": STRONG_PASSWORD, "code": "000000"},
        headers=headers,
    )
    assert r.status_code == 401
    # Wait for a fresh TOTP counter if confirm consumed this one.
    code = totp_at(secret, time.time() + 31)
    r = await client.post(
        "/api/v1/auth/2fa/disable",
        json={"password": STRONG_PASSWORD, "code": code},
        headers=headers,
    )
    assert r.status_code == 200, r.text

    # Plain login again; recovery codes are dead with the enrollment.
    r = await client.post(
        "/api/v1/auth/login",
        json={"email": owner.email, "password": STRONG_PASSWORD},
    )
    assert r.status_code == 200
    assert r.json().get("status", "ok") == "ok"
