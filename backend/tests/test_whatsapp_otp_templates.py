"""WhatsApp templates catalog + OTP + manual fallback.

- Catalog (قوالب): absence / payment reminder / payment receipt /
  exam result (utility) and forgot-password / activation codes
  (authentication) are submission-ready for Meta: name, category,
  Arabic body with {{1}}.. placeholders, examples.
- OTP: 6-digit codes stored only as HMAC hashes, 10-minute expiry,
  single-use, attempt-capped, DB-counted rate limits, uniform
  public response (no account enumeration), honest OFF state while
  the owner's WhatsApp Business keys are pending.
- Manual fallback: ready wa.me payload for staff, opt-in gated,
  never for OTPs, always ``not_sent`` until a human taps it.

All sends use a fake provider / fake HTTP transport — no real Meta
call is ever made.
"""

import re
import uuid
from datetime import date, datetime, timedelta, timezone
from urllib.parse import unquote

import httpx
import pytest
from sqlalchemy import select

from app import otp as otp_service
from app.config import settings
from app.errors import ApiError
from app.jobs import deliver_notification
from app.messaging import (
    LogOnlyProvider,
    ProviderError,
    ProviderMisconfigured,
    WhatsAppCloudProvider,
    manual_fallback_payload,
    render_template_text,
    template_catalog,
    whatsapp_delivery_status,
)
from app.models import (
    Fee,
    GuardianConsent,
    NotificationDelivery,
    Payment,
    Student,
    WhatsappOtpCode,
)
from app.security import verify_password
from tests.helpers import (
    STRONG_PASSWORD,
    auth_headers,
    client,  # noqa: F401  (fixture)
    make_student_via_api,
    make_user,
    org_with_roles,
    unique_email,
    _reset_rate_limiter,  # noqa: F401  (autouse fixture)
)
from tests.test_notifications_phase_e import (
    FakeProvider,
    _notify,
    _opt_in,
    _parent_with_phone,
    _student_with_parent,
    _whatsapp_transport,
)

def _ip() -> str:
    # Unique per call: the OTP rate-limit ledger is DB-counted and
    # rows persist across tests, so a shared IP would trip the
    # per-IP cap between unrelated tests.
    n = uuid.uuid4().int
    return f"203.0.{(n >> 8) % 256}.{n % 256}"


def _unique_phone() -> str:
    return f"+2010{uuid.uuid4().int % 100_000_000:08d}"


async def _user_with_phone(session, phone=None, **kwargs):
    user = await make_user(
        session, email=unique_email("otp"), full_name="OTP User", **kwargs
    )
    user.phone = phone or _unique_phone()
    await session.commit()
    return user


# --- Template catalog ------------------------------------------------------


def test_catalog_has_all_required_templates_submission_ready():
    catalog = {t["name"]: t for t in template_catalog()}
    expected = {
        "be_absence_alert": "utility",
        "be_late_fee_reminder": "utility",
        "be_payment_receipt": "utility",
        "be_exam_result": "utility",
        "be_otp_password_reset": "authentication",
        "be_otp_account_activation": "authentication",
    }
    for name, category in expected.items():
        assert name in catalog, name
        entry = catalog[name]
        assert entry["category"] == category
        assert entry["language"] == "ar"
        # Placeholders in the body are exactly {{1}}..{{n}}, and
        # Meta gets one example per placeholder.
        placeholders = [
            int(n) for n in re.findall(r"\{\{(\d+)\}\}", entry["body"])
        ]
        assert sorted(placeholders) == list(
            range(1, len(entry["params"]) + 1)
        ), name
        assert len(entry["examples"]) == len(entry["params"]), name
    # Authentication templates carry the copy-code button.
    assert catalog["be_otp_password_reset"]["buttons"] == [
        {"type": "copy_code"}
    ]


def test_absence_body_says_absent_not_session_reminder():
    text = render_template_text(
        "be_absence_alert",
        {
            "student_name": "أحمد علي",
            "group_name": "مجموعة أ",
            "session_date": "2026-12-13",
        },
    )
    assert "غائبًا" in text and "أحمد علي" in text
    assert "{{" not in text


def test_render_receipt_text():
    text = render_template_text(
        "be_payment_receipt",
        {
            "student_name": "أحمد علي",
            "amount_egp": "150.00",
            "payment_date": "2026-12-13",
            "remaining_egp": "0.00",
        },
    )
    assert "تم استلام مبلغ 150.00 جنيه" in text
    assert "المتبقي من الرسوم: 0.00 جنيه" in text


async def test_authentication_template_payload_has_copy_code_button():
    captured: list[dict] = []
    provider = WhatsAppCloudProvider(
        phone_number_id="12345",
        access_token="test-token",
        client=httpx.AsyncClient(
            transport=_whatsapp_transport(captured)
        ),
    )
    await provider.send(
        to="+201001111111",
        template="be_otp_password_reset",
        params={"code": "123456"},
    )
    components = captured[0]["json"]["template"]["components"]
    assert components[0]["parameters"][0]["text"] == "123456"
    assert components[1] == {
        "type": "button",
        "sub_type": "url",
        "index": "0",
        "parameters": [{"type": "text", "text": "123456"}],
    }


# --- Manual wa.me fallback ---------------------------------------------------


def test_manual_fallback_opted_in_is_not_sent_until_tapped():
    payload = manual_fallback_payload(
        to="01012345678",
        template="be_absence_alert",
        params={
            "student_name": "أحمد علي",
            "group_name": "مجموعة أ",
            "session_date": "2026-12-13",
        },
        opted_in=True,
    )
    assert payload["status"] == "manual_action_required"
    assert payload["delivery"] == "not_sent"
    assert payload["whatsapp_url"].startswith(
        "https://wa.me/201012345678?text="
    )
    assert "غائبًا" in unquote(payload["whatsapp_url"])


def test_manual_fallback_blocked_without_opt_in_leaks_nothing():
    payload = manual_fallback_payload(
        to="01012345678",
        template="be_late_fee_reminder",
        params={
            "student_name": "أحمد علي",
            "amount_egp": "150.00",
            "due_date": "2026-12-15",
        },
        opted_in=False,
    )
    assert payload["status"] == "blocked_opt_out"
    assert payload["whatsapp_url"] is None
    assert payload["message"] is None


def test_manual_fallback_invalid_phone_and_otp_refused():
    payload = manual_fallback_payload(
        to="0223456789",  # landline
        template="be_absence_alert",
        params={
            "student_name": "أحمد",
            "group_name": "أ",
            "session_date": "2026-12-13",
        },
        opted_in=True,
    )
    assert payload["status"] == "blocked_invalid_phone"
    assert payload["whatsapp_url"] is None
    with pytest.raises(ProviderError, match="no manual wa.me fallback"):
        manual_fallback_payload(
            to="01012345678",
            template="be_otp_password_reset",
            params={"code": "123456"},
            opted_in=True,
        )


def test_delivery_status_honest_off_states(monkeypatch):
    monkeypatch.setattr(settings, "whatsapp_phone_number_id", None)
    monkeypatch.setattr(settings, "whatsapp_access_token", None)
    monkeypatch.setattr(settings, "messaging_allow_log_only", False)
    monkeypatch.setattr(settings, "app_environment", "production")
    status = whatsapp_delivery_status()
    assert status["available"] is False
    assert status["mode"] == "off_no_keys"
    assert status["manual_fallback_available"] is True
    monkeypatch.setattr(settings, "whatsapp_phone_number_id", "123")
    assert (
        whatsapp_delivery_status()["mode"]
        == "misconfigured_half_configured"
    )
    monkeypatch.setattr(settings, "whatsapp_access_token", "SECRET-TOKEN-XYZ")
    status = whatsapp_delivery_status()
    assert status["available"] is True
    assert status["mode"] == "whatsapp_cloud"
    # No key material, no approval claim.
    assert "SECRET-TOKEN-XYZ" not in str(status.values())
    assert status["templates_must_be_approved_in_meta"] is True


# --- OTP service -------------------------------------------------------------


async def test_otp_issue_dispatch_verify_single_use(session):
    user = await _user_with_phone(session)
    fake = FakeProvider()
    prepared = await otp_service.request_otp(
        session, phone=user.phone, purpose="password_reset",
        client_ip=_ip(), provider=fake,
    )
    assert prepared.internal_status == "issued"
    assert re.fullmatch(r"\d{6}", prepared.code)
    assert fake.sent[0]["template"] == "be_otp_password_reset"
    assert fake.sent[0]["params"] == {"code": prepared.code}
    row = await session.get(WhatsappOtpCode, prepared.otp_id)
    # Hashed at rest: the stored value is not (and does not contain)
    # the code; delivery recorded honestly as sent via the fake.
    assert row.code_hmac != prepared.code
    assert prepared.code not in row.code_hmac
    assert len(row.code_hmac) == 64
    assert row.delivery_status == "sent"
    verified = await otp_service.verify_otp(
        session, phone=user.phone, purpose="password_reset",
        code=prepared.code, client_ip=_ip(),
    )
    assert verified.id == user.id
    # Single-use: the same code never verifies twice.
    assert (
        await otp_service.verify_otp(
            session, phone=user.phone, purpose="password_reset",
            code=prepared.code, client_ip=_ip(),
        )
        is None
    )


async def test_otp_wrong_attempts_burn_the_code(session):
    user = await _user_with_phone(session)
    prepared = await otp_service.request_otp(
        session, phone=user.phone, purpose="password_reset",
        client_ip=_ip(), provider=FakeProvider(),
    )
    wrong = "000000" if prepared.code != "000000" else "111111"
    for _ in range(settings.otp_max_verify_attempts):
        assert (
            await otp_service.verify_otp(
                session, phone=user.phone, purpose="password_reset",
                code=wrong, client_ip=_ip(),
            )
            is None
        )
    # Burned: even the correct code is refused now.
    assert (
        await otp_service.verify_otp(
            session, phone=user.phone, purpose="password_reset",
            code=prepared.code, client_ip=_ip(),
        )
        is None
    )


async def test_otp_expired_code_refused(session):
    user = await _user_with_phone(session)
    prepared = await otp_service.request_otp(
        session, phone=user.phone, purpose="account_activation",
        client_ip=_ip(), provider=FakeProvider(),
    )
    row = await session.get(WhatsappOtpCode, prepared.otp_id)
    row.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
    await session.commit()
    assert (
        await otp_service.verify_otp(
            session, phone=user.phone, purpose="account_activation",
            code=prepared.code, client_ip=_ip(),
        )
        is None
    )


async def test_otp_new_code_supersedes_old(session, monkeypatch):
    monkeypatch.setattr(settings, "otp_resend_cooldown_seconds", 0)
    user = await _user_with_phone(session)
    first = await otp_service.request_otp(
        session, phone=user.phone, purpose="password_reset",
        client_ip=_ip(), provider=FakeProvider(),
    )
    second = await otp_service.request_otp(
        session, phone=user.phone, purpose="password_reset",
        client_ip=_ip(), provider=FakeProvider(),
    )
    assert second.internal_status == "issued"
    if first.code != second.code:
        assert (
            await otp_service.verify_otp(
                session, phone=user.phone, purpose="password_reset",
                code=first.code, client_ip=_ip(),
            )
            is None
        )
    assert (
        await otp_service.verify_otp(
            session, phone=user.phone, purpose="password_reset",
            code=second.code, client_ip=_ip(),
        )
    ).id == user.id


async def test_otp_rate_limit_per_phone_and_cooldown(session, monkeypatch):
    user = await _user_with_phone(session)
    first = await otp_service.request_otp(
        session, phone=user.phone, purpose="password_reset",
        client_ip=_ip(), provider=FakeProvider(),
    )
    assert first.internal_status == "issued"
    # Immediate resend hits the cooldown.
    again = await otp_service.request_otp(
        session, phone=user.phone, purpose="password_reset",
        client_ip=_ip(), provider=FakeProvider(),
    )
    assert again.internal_status == "rate_limited"
    # With cooldown off, the per-phone window cap still applies.
    monkeypatch.setattr(settings, "otp_resend_cooldown_seconds", 0)
    for _ in range(settings.otp_max_requests_per_phone - 1):
        ok = await otp_service.request_otp(
            session, phone=user.phone, purpose="password_reset",
            client_ip=_ip(), provider=FakeProvider(),
        )
        assert ok.internal_status == "issued"
    capped = await otp_service.request_otp(
        session, phone=user.phone, purpose="password_reset",
        client_ip=_ip(), provider=FakeProvider(),
    )
    assert capped.internal_status == "rate_limited"
    assert capped.code is None


async def test_otp_unknown_and_inactive_numbers_mint_nothing(session):
    unknown = await otp_service.request_otp(
        session, phone=_unique_phone(), purpose="password_reset",
        client_ip=_ip(), provider=FakeProvider(),
    )
    assert unknown.internal_status == "no_account"
    inactive = await _user_with_phone(session, is_active=False)
    refused = await otp_service.request_otp(
        session, phone=inactive.phone, purpose="password_reset",
        client_ip=_ip(), provider=FakeProvider(),
    )
    assert refused.internal_status == "no_account"
    rows = (
        await session.execute(
            select(WhatsappOtpCode).where(
                WhatsappOtpCode.user_id == inactive.id
            )
        )
    ).scalars().all()
    assert rows == []


async def test_otp_provider_off_mints_nothing_outside_dev(
    session, monkeypatch
):
    monkeypatch.setattr(settings, "app_environment", "production")
    monkeypatch.setattr(settings, "whatsapp_phone_number_id", None)
    monkeypatch.setattr(settings, "whatsapp_access_token", None)
    monkeypatch.setattr(settings, "messaging_allow_log_only", False)
    user = await _user_with_phone(session)
    prepared = await otp_service.prepare_otp(
        session, phone=user.phone, purpose="password_reset",
        client_ip=_ip(),
    )
    assert prepared.internal_status == "provider_off"
    assert prepared.code is None
    rows = (
        await session.execute(
            select(WhatsappOtpCode).where(
                WhatsappOtpCode.user_id == user.id
            )
        )
    ).scalars().all()
    assert rows == []


async def test_otp_log_only_dispatch_recorded_not_sent(session):
    user = await _user_with_phone(session)
    prepared = await otp_service.prepare_otp(
        session, phone=user.phone, purpose="password_reset",
        client_ip=_ip(), provider=LogOnlyProvider(),
    )
    status = await otp_service.dispatch_otp(
        prepared, provider=LogOnlyProvider(), session=session
    )
    assert status == "log_only"
    row = await session.get(WhatsappOtpCode, prepared.otp_id)
    assert row.delivery_status == "log_only"
    assert row.provider_message_id is None


async def test_otp_password_reset_confirm_changes_password(session):
    user = await _user_with_phone(session)
    prepared = await otp_service.request_otp(
        session, phone=user.phone, purpose="password_reset",
        client_ip=_ip(), provider=FakeProvider(),
    )
    # Weak password refused WITHOUT consuming the code.
    with pytest.raises(ApiError):
        await otp_service.confirm_password_reset_otp(
            session, phone=user.phone, code=prepared.code,
            new_password="short", client_ip=_ip(),
        )
    ok = await otp_service.confirm_password_reset_otp(
        session, phone=user.phone, code=prepared.code,
        new_password="NewStrongPass-2026", client_ip=_ip(),
    )
    assert ok is True
    await session.refresh(user)
    assert verify_password("NewStrongPass-2026", user.password_hash)
    assert not verify_password(STRONG_PASSWORD, user.password_hash)


async def test_otp_activation_verifies_phone(session):
    # Stored in local format at enrollment; lookup still finds it.
    local = "010" + f"{uuid.uuid4().int % 100_000_000:08d}"
    user = await _user_with_phone(session, phone=local)
    prepared = await otp_service.request_otp(
        session, phone=local, purpose="account_activation",
        client_ip=_ip(), provider=FakeProvider(),
    )
    assert prepared.internal_status == "issued"
    ok = await otp_service.confirm_account_activation_otp(
        session, phone=local, code=prepared.code, client_ip=_ip()
    )
    assert ok is True
    await session.refresh(user)
    assert user.phone == "+20" + local[1:]
    assert user.phone_verified_at is not None
    assert user.is_active is True


# --- OTP endpoints: uniform response ----------------------------------------


async def test_otp_request_endpoint_uniform_known_vs_unknown(
    session, client
):
    user = await _user_with_phone(session)
    known = await client.post(
        "/api/v1/auth/otp/password-reset/request",
        json={"phone": user.phone},
    )
    unknown = await client.post(
        "/api/v1/auth/otp/password-reset/request",
        json={"phone": _unique_phone()},
    )
    assert known.status_code == unknown.status_code == 200
    assert known.json() == unknown.json()
    assert known.json() == otp_service.uniform_request_response()


async def test_otp_status_endpoint_honest(session, client, monkeypatch):
    monkeypatch.setattr(settings, "whatsapp_phone_number_id", None)
    monkeypatch.setattr(settings, "whatsapp_access_token", None)
    monkeypatch.setattr(settings, "app_environment", "production")
    monkeypatch.setattr(settings, "messaging_allow_log_only", False)
    r = await client.get("/api/v1/auth/whatsapp-otp/status")
    assert r.status_code == 200
    body = r.json()
    assert body["available"] is False
    assert body["mode"] == "off_no_keys"
    assert "be_otp_password_reset" in body["template_names"]


async def test_otp_confirm_endpoint_wrong_code_generic(session, client):
    user = await _user_with_phone(session)
    r = await client.post(
        "/api/v1/auth/otp/password-reset/confirm",
        json={
            "phone": user.phone,
            "code": "123456",
            "new_password": "NewStrongPass-2026",
        },
    )
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "invalid_code"


# --- Delivery job: receipt + consent opt-in + fallback -----------------------


async def test_payment_received_sends_receipt_template(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    parent = await _parent_with_phone(session, org)
    student = await _student_with_parent(session, client, org, tokens, parent)
    fee = Fee(
        organization_id=org.id, student_id=student["id"],
        amount=15000, currency="EGP", due_date=date(2026, 12, 15),
    )
    session.add(fee)
    await session.flush()
    payment = Payment(
        organization_id=org.id, fee_id=fee.id,
        student_id=student["id"], amount=10000, currency="EGP",
        method="cash", received_by=ctx["users"]["ORGANIZATION_OWNER"].id,
    )
    session.add(payment)
    await session.commit()
    row = await _notify(
        session, org, parent.id, student["id"], "payment_received",
        entity_type="payment", entity_id=payment.id,
    )
    await _opt_in(session, org, parent.id)
    fake = FakeProvider()
    result = await deliver_notification(session, row.id, provider=fake)
    assert result["status"] == "sent"
    assert fake.sent[0]["template"] == "be_payment_receipt"
    assert fake.sent[0]["params"]["amount_egp"] == "100.00"
    assert fake.sent[0]["params"]["remaining_egp"] == "50.00"


async def test_guardian_consent_opt_in_covers_parent_phone(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    student = await make_student_via_api(
        client, tokens, org.id, full_name="Ahmed Ali",
        parent_phone="01022222222", parent_whatsapp_opted_in=False,
    )
    session.add(
        GuardianConsent(
            organization_id=org.id, student_id=student["id"],
            guardian_name="Parent", guardian_phone="01022222222",
            consent_version="test", whatsapp_opt_in=True,
            source="staff_recorded",
        )
    )
    await session.commit()
    row = await _notify(
        session, org, ctx["users"]["ORGANIZATION_OWNER"].id,
        student["id"], "absence", title="غياب — 2026-12-13",
    )
    fake = FakeProvider()
    result = await deliver_notification(session, row.id, provider=fake)
    assert result["status"] == "sent"
    assert fake.sent[0]["to"] == "+201022222222"
    assert fake.sent[0]["template"] == "be_absence_alert"


async def test_withdrawn_consent_does_not_opt_in(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    student = await make_student_via_api(
        client, tokens, org.id, full_name="Ahmed Ali",
        parent_phone="01022222222", parent_whatsapp_opted_in=False,
    )
    session.add(
        GuardianConsent(
            organization_id=org.id, student_id=student["id"],
            guardian_name="Parent", guardian_phone="01022222222",
            consent_version="test", whatsapp_opt_in=True,
            source="staff_recorded",
            withdrawn_at=datetime.now(timezone.utc),
        )
    )
    await session.commit()
    row = await _notify(
        session, org, ctx["users"]["ORGANIZATION_OWNER"].id,
        student["id"], "absence", title="غياب — 2026-12-13",
    )
    fake = FakeProvider()
    result = await deliver_notification(session, row.id, provider=fake)
    assert result["status"] == "skipped"
    assert fake.sent == []


async def test_misconfigured_delivery_carries_manual_fallback(
    session, client, monkeypatch
):
    monkeypatch.setattr(settings, "app_environment", "production")
    monkeypatch.setattr(settings, "whatsapp_phone_number_id", None)
    monkeypatch.setattr(settings, "whatsapp_access_token", None)
    monkeypatch.setattr(settings, "messaging_allow_log_only", False)
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    parent = await _parent_with_phone(session, org)
    student = await _student_with_parent(session, client, org, tokens, parent)
    row = await _notify(
        session, org, parent.id, student["id"], "absence",
        title="غياب — 2026-12-13",
    )
    await _opt_in(session, org, parent.id)
    with pytest.raises(ProviderMisconfigured) as excinfo:
        await deliver_notification(session, row.id)
    fallback = excinfo.value.manual_fallback
    assert fallback["status"] == "manual_action_required"
    assert fallback["delivery"] == "not_sent"
    assert fallback["whatsapp_url"].startswith("https://wa.me/")
    delivery = (
        await session.execute(
            select(NotificationDelivery).where(
                NotificationDelivery.notification_id == row.id
            )
        )
    ).scalars().one()
    assert delivery.status == "failed"  # never recorded as sent


async def test_homework_notify_parent_wa_link_opt_in_gated(session, client):
    from tests.test_homework_gap import _setup, _sub

    setup = await _setup(client, session)
    s2 = setup["students"][1]
    student = await session.get(Student, uuid.UUID(s2["id"]))
    student.parent_whatsapp_opted_in = False
    await session.commit()
    r = await client.post(
        _sub(setup, f"/{s2['id']}/notify-parent"),
        headers=auth_headers(setup["tokens"]["TEACHER"]),
    )
    assert r.status_code == 200, r.text
    assert r.json()["whatsapp_url"] is None
    assert r.json()["whatsapp_opted_in"] is False
