"""Launch blockers: guardian consent + 2FA enrollment contract.

Consent capture points: public invite registration, parent account,
staff-recorded in-person agreement. Version tracking, withdrawal,
tenant/role isolation. Plus the enroll QR the 2FA UI renders.
"""

import uuid

import pytest
from sqlalchemy import select

from app.consent import CONSENT_VERSION
from app.models import GuardianConsent, Student
from tests.helpers import (
    STRONG_PASSWORD,
    auth_headers,
    client,  # noqa: F401
    make_group_via_api,
    make_student_via_api,
    org_with_roles,
    _reset_rate_limiter,  # noqa: F401
)

CONSENT_OK = {
    "guardian_name": "Fatma Ali",
    "guardian_phone": "01055556666",
    "relationship": "الأم",
    "consent_version": CONSENT_VERSION,
    "consent_accepted": True,
    "whatsapp_opt_in": True,
}


async def _setup(client, session):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    student = await make_student_via_api(
        client, tokens, org.id, parent_phone="01055556666",
    )
    # Link the PARENT user to the student.
    r = await client.post(
        f"/api/v1/students/{student['id']}/guardians"
        f"?organization_id={org.id}",
        json={"parent_user_id": str(ctx["users"]["PARENT"].id)},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    return ctx, student


def _h(ctx, role):
    return auth_headers(ctx["tokens"][role])


# --- invite capture ----------------------------------------------------------

async def test_invite_redeem_requires_guardian_consent(client, session):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    group = await make_group_via_api(client, tokens, org.id)
    r = await client.post(
        f"/api/v1/teacher/invites?organization_id={org.id}",
        json={"group_id": group["id"]},
        headers=_h(ctx, "ORGANIZATION_OWNER"),
    )
    assert r.status_code == 201, r.text
    token = r.json()["token"]

    # Public preview carries the current consent text + version.
    r = await client.get(f"/api/v1/invites/{token}")
    assert r.status_code == 200, r.text
    assert r.json()["consent"]["version"] == CONSENT_VERSION
    assert "ولي أمر" in r.json()["consent"]["text_ar"]

    # No consent -> 422, and the invite is NOT burned.
    r = await client.post(
        f"/api/v1/invites/{token}/redeem",
        json={"full_name": "New Student"},
    )
    assert r.status_code == 422, r.text
    assert r.json()["error"]["code"] == "consent_required"

    # Stale consent version -> 422 (never agree to unseen text).
    r = await client.post(
        f"/api/v1/invites/{token}/redeem",
        json={
            "full_name": "New Student",
            **CONSENT_OK, "consent_version": "1999-01-01-v0",
        },
    )
    assert r.status_code == 422, r.text
    assert r.json()["error"]["code"] == "consent_version_stale"

    # Bad guardian phone -> 422.
    r = await client.post(
        f"/api/v1/invites/{token}/redeem",
        json={
            "full_name": "New Student",
            **CONSENT_OK, "guardian_phone": "123",
        },
    )
    assert r.status_code == 422, r.text

    # With consent -> enrolled + grant recorded + WhatsApp opt-in on.
    r = await client.post(
        f"/api/v1/invites/{token}/redeem",
        json={"full_name": "New Student", **CONSENT_OK},
    )
    assert r.status_code == 201, r.text
    student_id = uuid.UUID(r.json()["student_id"])
    rows = (
        await session.execute(
            select(GuardianConsent).where(
                GuardianConsent.student_id == student_id
            )
        )
    ).scalars().all()
    assert len(rows) == 1
    assert rows[0].source == "invite"
    assert rows[0].consent_version == CONSENT_VERSION
    assert rows[0].guardian_name == "Fatma Ali"
    assert rows[0].withdrawn_at is None
    student = await session.get(Student, student_id)
    await session.refresh(student)
    assert student.parent_phone == "01055556666"
    assert student.parent_whatsapp_opted_in is True


# --- parent account ------------------------------------------------------------

async def test_parent_grant_withdraw_regrant(client, session):
    ctx, student = await _setup(client, session)
    org = ctx["org"]
    parent_h = _h(ctx, "PARENT")

    r = await client.get(
        f"/api/v1/me/consents?organization_id={org.id}", headers=parent_h
    )
    assert r.status_code == 200, r.text
    assert r.json()["consent"]["version"] == CONSENT_VERSION
    assert r.json()["children"][0]["status"] == "missing"

    # Grant without accepting -> 422.
    r = await client.post(
        f"/api/v1/me/consents?organization_id={org.id}",
        json={
            "student_id": student["id"],
            "guardian_phone": "01055556666",
            "consent_version": CONSENT_VERSION,
            "consent_accepted": False,
        },
        headers=parent_h,
    )
    assert r.status_code == 422, r.text

    r = await client.post(
        f"/api/v1/me/consents?organization_id={org.id}",
        json={
            "student_id": student["id"],
            "guardian_phone": "01055556666",
            "relationship": "الأم",
            "consent_version": CONSENT_VERSION,
            "consent_accepted": True,
            "whatsapp_opt_in": True,
        },
        headers=parent_h,
    )
    assert r.status_code == 201, r.text
    consent_id = r.json()["id"]
    assert r.json()["source"] == "parent_account"
    assert r.json()["status"] == "granted"

    r = await client.get(
        f"/api/v1/me/consents?organization_id={org.id}", headers=parent_h
    )
    assert r.json()["children"][0]["status"] == "granted"

    # Withdraw: status flips, WhatsApp flag off, history kept.
    r = await client.post(
        f"/api/v1/me/consents/{consent_id}/withdraw"
        f"?organization_id={org.id}",
        headers=parent_h,
    )
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "withdrawn"
    assert r.json()["withdrawn_at"] is not None
    row = await session.get(Student, uuid.UUID(student["id"]))
    await session.refresh(row)
    assert row.parent_whatsapp_opted_in is False

    # Double withdrawal -> 409.
    r = await client.post(
        f"/api/v1/me/consents/{consent_id}/withdraw"
        f"?organization_id={org.id}",
        headers=parent_h,
    )
    assert r.status_code == 409, r.text

    r = await client.get(
        f"/api/v1/me/consents?organization_id={org.id}", headers=parent_h
    )
    assert r.json()["children"][0]["status"] == "withdrawn"

    # Re-grant creates a NEW row; status granted again.
    r = await client.post(
        f"/api/v1/me/consents?organization_id={org.id}",
        json={
            "student_id": student["id"],
            "guardian_phone": "01055556666",
            "consent_version": CONSENT_VERSION,
            "consent_accepted": True,
        },
        headers=parent_h,
    )
    assert r.status_code == 201, r.text
    rows = (
        await session.execute(
            select(GuardianConsent).where(
                GuardianConsent.student_id == uuid.UUID(student["id"])
            )
        )
    ).scalars().all()
    assert len(rows) == 2


async def test_parent_cannot_touch_unlinked_or_cross_org(client, session):
    ctx, student = await _setup(client, session)
    org, org_b = ctx["org"], ctx["org_b"]
    parent_h = _h(ctx, "PARENT")
    other = await make_student_via_api(
        client, ctx["tokens"], org.id, full_name="Other Kid",
    )

    # Unlinked student in the same org -> generic 403.
    r = await client.post(
        f"/api/v1/me/consents?organization_id={org.id}",
        json={
            "student_id": other["id"],
            "guardian_phone": "01055556666",
            "consent_version": CONSENT_VERSION,
            "consent_accepted": True,
        },
        headers=parent_h,
    )
    assert r.status_code == 403, r.text

    # Parent has no membership in org B -> 403 everywhere.
    r = await client.get(
        f"/api/v1/me/consents?organization_id={org_b.id}",
        headers=parent_h,
    )
    assert r.status_code == 403, r.text

    # Non-parent roles cannot use the parent endpoints.
    for role in ("STUDENT", "TEACHER", "ORGANIZATION_OWNER"):
        r = await client.get(
            f"/api/v1/me/consents?organization_id={org.id}",
            headers=_h(ctx, role),
        )
        assert r.status_code == 403, (role, r.text)


async def test_outdated_version_reads_outdated_until_regranted(
    client, session
):
    ctx, student = await _setup(client, session)
    org = ctx["org"]
    session.add(GuardianConsent(
        organization_id=org.id,
        student_id=uuid.UUID(student["id"]),
        guardian_name="Fatma Ali",
        guardian_phone="01055556666",
        consent_version="2020-01-01-v0",
        whatsapp_opt_in=False,
        source="staff_recorded",
    ))
    await session.commit()

    r = await client.get(
        f"/api/v1/me/consents?organization_id={org.id}",
        headers=_h(ctx, "PARENT"),
    )
    assert r.json()["children"][0]["status"] == "outdated"

    r = await client.post(
        f"/api/v1/me/consents?organization_id={org.id}",
        json={
            "student_id": student["id"],
            "guardian_phone": "01055556666",
            "consent_version": CONSENT_VERSION,
            "consent_accepted": True,
        },
        headers=_h(ctx, "PARENT"),
    )
    assert r.status_code == 201, r.text
    r = await client.get(
        f"/api/v1/me/consents?organization_id={org.id}",
        headers=_h(ctx, "PARENT"),
    )
    assert r.json()["children"][0]["status"] == "granted"


# --- staff ---------------------------------------------------------------------

async def test_staff_record_list_withdraw_and_roles(client, session):
    ctx, student = await _setup(client, session)
    org = ctx["org"]
    url = (
        f"/api/v1/students/{student['id']}/consents"
        f"?organization_id={org.id}"
    )

    # Assistant + parent + student: no staff view (guardian phone).
    for role in ("ASSISTANT", "PARENT", "STUDENT"):
        r = await client.get(url, headers=_h(ctx, role))
        assert r.status_code == 403, (role, r.text)

    # Teacher records an in-person agreement; attestation required.
    r = await client.post(
        url,
        json={**CONSENT_OK, "attested": False,
              "consent_accepted": True},
        headers=_h(ctx, "TEACHER"),
    )
    assert r.status_code == 422, r.text

    payload = {
        "guardian_name": "Fatma Ali",
        "guardian_phone": "01055556666",
        "relationship": "الأم",
        "consent_version": CONSENT_VERSION,
        "attested": True,
        "whatsapp_opt_in": True,
    }
    r = await client.post(url, json=payload, headers=_h(ctx, "TEACHER"))
    assert r.status_code == 201, r.text
    assert r.json()["source"] == "staff_recorded"
    consent_id = r.json()["id"]

    r = await client.get(url, headers=_h(ctx, "TEACHER"))
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "granted"
    assert len(r.json()["history"]) == 1

    # Teacher cannot withdraw; owner can.
    wurl = (
        f"/api/v1/students/{student['id']}/consents/{consent_id}"
        f"/withdraw?organization_id={org.id}"
    )
    r = await client.post(wurl, headers=_h(ctx, "TEACHER"))
    assert r.status_code == 403, r.text
    r = await client.post(wurl, headers=_h(ctx, "ORGANIZATION_OWNER"))
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "withdrawn"

    # Cross-org owner: generic 403, no existence leak.
    r = await client.get(
        url, headers=auth_headers(ctx["tokens_b"])
    )
    assert r.status_code == 403, r.text
    r = await client.post(
        url, json=payload, headers=auth_headers(ctx["tokens_b"])
    )
    assert r.status_code == 403, r.text


# --- 2FA enrollment contract (UI renders this) --------------------------------

async def test_totp_enroll_returns_qr_svg_and_recovery_codes(
    client, session
):
    ctx = await org_with_roles(session, client)
    r = await client.post(
        "/api/v1/auth/2fa/enroll",
        json={"password": STRONG_PASSWORD},
        headers=_h(ctx, "ORGANIZATION_OWNER"),
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["secret"]
    assert body["otpauth_uri"].startswith("otpauth://totp/")
    assert "<svg" in body["qr_svg"]
    assert len(body["recovery_codes"]) == 8

    # Students/parents/teachers are not eligible (opt-in admin only).
    for role in ("STUDENT", "PARENT", "TEACHER", "ASSISTANT"):
        r = await client.post(
            "/api/v1/auth/2fa/enroll",
            json={"password": STRONG_PASSWORD},
            headers=_h(ctx, role),
        )
        assert r.status_code == 403, (role, r.text)
        r = await client.get(
            "/api/v1/auth/2fa/status", headers=_h(ctx, role)
        )
        assert r.json()["eligible"] is False, role
