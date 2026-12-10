"""Phase 17 Step 3 — WhatsApp contact resolution + delivery integrity.

- Contact resolution (تحديد جهة الاتصال): deciding, for one
  notification, WHICH phone number the WhatsApp message goes to.
  One resolver, one policy (app/contacts.py): parent account phone
  -> linked guardian phone -> student parent_phone, all normalized
  to E.164 and validated; unresolvable/ambiguous = rejected, never
  guessed.
- E.164: the international phone format WhatsApp requires, e.g.
  +201012345678.
- Idempotency (منع التكرار): the same notification is sent at most
  once — a retry after a successful send returns "already_sent"
  without calling the provider again.
- Retry cap: a failed delivery is attempted at most 3 times in
  total, then stays failed with the error kept.
- Provider honesty: the log-only (fake) provider is dev-only. In
  any other environment without real WhatsApp credentials, sending
  FAILS LOUDLY (ProviderMisconfigured) — never recorded as sent.

All sends here use a fake provider (test-only, injected directly);
no real Meta call is ever made.
"""

import pytest
from sqlalchemy import select

from app.config import settings
from app.contacts import normalize_phone
from app.jobs import (
    MAX_DELIVERY_ATTEMPTS,
    deliver_notification,
    deliver_pending_whatsapp_job,
    find_pending_whatsapp_notifications,
    mark_notification_delivered,
)
from app.messaging import (
    LogOnlyProvider,
    ProviderError,
    ProviderMisconfigured,
    describe_active_provider,
    get_provider,
)
from app.models import GuardianLink, Student, StudentLink
from tests.helpers import (
    auth_headers,
    client,  # noqa: F401  (fixture)
    make_member,
    make_student_via_api,
    make_user,
    org_with_roles,
    unique_email,
    _reset_rate_limiter,  # noqa: F401  (autouse fixture)
)
from tests.test_notifications_phase_e import (
    FakeProvider,
    _delivery,
    _notify,
    _opt_in,
    _parent_with_phone,
    _student_with_parent,
)


# --- Phone normalization -------------------------------------------------


def test_normalize_egyptian_local_number():
    assert normalize_phone("01012345678") == "+201012345678"
    assert normalize_phone("01123456789") == "+201123456789"
    assert normalize_phone("01234567890") == "+201234567890"
    assert normalize_phone("01512345678") == "+201512345678"


def test_normalize_egyptian_number_with_separators():
    assert normalize_phone("010 1234 5678") == "+201012345678"
    assert normalize_phone("010-1234-5678") == "+201012345678"
    assert normalize_phone("(010) 12345678") == "+201012345678"


def test_normalize_egyptian_international_forms():
    assert normalize_phone("+201012345678") == "+201012345678"
    assert normalize_phone("201012345678") == "+201012345678"
    assert normalize_phone("00201012345678") == "+201012345678"


def test_normalize_rejects_invalid_numbers():
    # Too short / too long for an Egyptian mobile.
    assert normalize_phone("0101234567") is None
    assert normalize_phone("010123456789") is None
    # Landline (02...) is not a mobile — WhatsApp goes to mobiles.
    assert normalize_phone("0223456789") is None
    assert normalize_phone("+20223456789") is None
    # Wrong prefix.
    assert normalize_phone("01312345678") is None
    # Not a number at all.
    assert normalize_phone("abc") is None
    assert normalize_phone("") is None
    assert normalize_phone(None) is None


def test_normalize_accepts_non_egyptian_e164():
    # WhatsApp is international: a valid E.164 number from another
    # country is accepted as-is (only Egyptian numbers get the
    # strict mobile-prefix check).
    assert normalize_phone("+442071234567") == "+442071234567"
    assert normalize_phone("+123") is None  # too short for E.164


# --- Provider guard -------------------------------------------------------


def _no_whatsapp(monkeypatch, environment="production", allow_log_only=False):
    monkeypatch.setattr(settings, "app_environment", environment)
    monkeypatch.setattr(settings, "whatsapp_phone_number_id", None)
    monkeypatch.setattr(settings, "whatsapp_access_token", None)
    monkeypatch.setattr(settings, "messaging_allow_log_only", allow_log_only)


def test_get_provider_raises_outside_dev_without_credentials(monkeypatch):
    _no_whatsapp(monkeypatch, environment="production")
    with pytest.raises(ProviderMisconfigured, match="No WhatsApp provider"):
        get_provider()


def test_get_provider_raises_when_half_configured(monkeypatch):
    _no_whatsapp(monkeypatch, environment="production")
    monkeypatch.setattr(
        settings, "whatsapp_phone_number_id", "12345"
    )
    with pytest.raises(ProviderMisconfigured, match="half-configured"):
        get_provider()


def test_get_provider_allows_log_only_in_dev(monkeypatch):
    _no_whatsapp(monkeypatch, environment="development")
    assert isinstance(get_provider(), LogOnlyProvider)


def test_get_provider_allows_log_only_with_explicit_flag(monkeypatch):
    _no_whatsapp(
        monkeypatch, environment="staging", allow_log_only=True
    )
    assert isinstance(get_provider(), LogOnlyProvider)


def test_describe_active_provider_reports_misconfiguration(monkeypatch):
    _no_whatsapp(monkeypatch, environment="production")
    assert describe_active_provider().startswith("MISCONFIGURED")
    _no_whatsapp(monkeypatch, environment="development")
    assert describe_active_provider() == "log_only"


async def test_log_only_send_refuses_outside_dev(monkeypatch):
    _no_whatsapp(monkeypatch, environment="production")
    with pytest.raises(ProviderMisconfigured, match="dev-only"):
        await LogOnlyProvider().send(
            to="+201012345678",
            template="be_exam_result",
            params={"student_name": "Ahmed"},
        )


# --- Contact resolution ---------------------------------------------------

async def _student_user_with_phone(session, org, student_id, phone):
    """A STUDENT-role login linked to the student record."""
    user = await make_user(
        session, email=unique_email("student"), full_name="Student User"
    )
    user.phone = phone
    await make_member(session, org=org, user=user, role="STUDENT")
    session.add(
        StudentLink(
            organization_id=org.id,
            user_id=user.id,
            student_id=student_id,
        )
    )
    await session.commit()
    return user


async def _set_parent_flag(session, student_id, value: bool):
    row = (
        await session.execute(
            select(Student).where(Student.id == student_id)
        )
    ).scalars().first()
    row.parent_whatsapp_opted_in = value
    await session.commit()
    return row


async def test_delivery_uses_parent_account_phone(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    parent = await _parent_with_phone(session, org, phone="01012345678")
    student = await _student_with_parent(session, client, org, tokens, parent)
    row = await _notify(
        session, org, parent.id, student["id"], "absence",
        title="غياب — 2026-12-09",
    )
    await _opt_in(session, org, parent.id)
    fake = FakeProvider()
    await deliver_notification(session, row.id, provider=fake)
    assert len(fake.sent) == 1
    # Local form normalized to E.164 before sending.
    assert fake.sent[0]["to"] == "+201012345678"
    delivery = await _delivery(session, row.id)
    assert delivery.status == "sent"
    assert delivery.attempts == 1
    assert delivery.idempotency_key == f"whatsapp:{row.id}"
    assert delivery.last_attempt_at is not None


async def test_delivery_falls_back_to_parent_phone_when_flag_set(
    session, client
):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    # The parent account has NO phone — Phase E skipped this. The
    # number on the student record (01022222222, set by the helper)
    # is now used, once the parent's consent is on file.
    parent = await _parent_with_phone(session, org, phone=None)
    student = await _student_with_parent(session, client, org, tokens, parent)
    await _set_parent_flag(session, student["id"], True)
    row = await _notify(
        session, org, parent.id, student["id"], "absence",
        title="غياب — 2026-12-09",
    )
    fake = FakeProvider()
    await deliver_notification(session, row.id, provider=fake)
    assert len(fake.sent) == 1
    assert fake.sent[0]["to"] == "+201022222222"
    delivery = await _delivery(session, row.id)
    assert delivery.status == "sent"


async def test_delivery_skips_parent_phone_without_consent(
    session, client
):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    parent = await _parent_with_phone(session, org, phone=None)
    student = await _student_with_parent(session, client, org, tokens, parent)
    # parent_whatsapp_opted_in stays False (the default).
    row = await _notify(
        session, org, parent.id, student["id"], "absence",
        title="غياب — 2026-12-09",
    )
    await _opt_in(session, org, parent.id)
    fake = FakeProvider()
    await deliver_notification(session, row.id, provider=fake)
    assert fake.sent == []
    delivery = await _delivery(session, row.id)
    assert delivery.status == "skipped"
    assert "opt-in" in (delivery.error or "")
    assert "parent phone" in (delivery.error or "")


async def test_delivery_skips_when_parent_phone_invalid(
    session, client
):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    parent = await _parent_with_phone(session, org, phone=None)
    student = await make_student_via_api(
        client, tokens, org.id,
        full_name="Bad Number",
        parent_phone="not-a-number",
    )
    session.add(
        GuardianLink(
            organization_id=org.id,
            parent_user_id=parent.id,
            student_id=student["id"],
        )
    )
    await session.commit()
    await _set_parent_flag(session, student["id"], True)
    row = await _notify(
        session, org, parent.id, student["id"], "absence",
        title="غياب — 2026-12-09",
    )
    await _opt_in(session, org, parent.id)
    fake = FakeProvider()
    await deliver_notification(session, row.id, provider=fake)
    assert fake.sent == []
    delivery = await _delivery(session, row.id)
    assert delivery.status == "skipped"
    assert "no usable phone" in (delivery.error or "")


async def test_student_recipient_uses_guardian_phone_not_own(
    session, client
):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    parent = await _parent_with_phone(session, org)
    student = await _student_with_parent(session, client, org, tokens, parent)
    # The student's own account HAS a phone — the old code sent the
    # parent-written template to it. The resolver must not use it.
    student_user = await _student_user_with_phone(
        session, org, student["id"], "01099999999"
    )
    row = await _notify(
        session, org, student_user.id, student["id"], "absence",
        title="غياب — 2026-12-09",
    )
    await _opt_in(session, org, parent.id)
    fake = FakeProvider()
    await deliver_notification(session, row.id, provider=fake)
    assert len(fake.sent) == 1
    assert fake.sent[0]["to"] == parent.phone
    assert fake.sent[0]["to"] != "+201099999999"


async def test_student_recipient_with_two_guardians_is_ambiguous(
    session, client
):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    parent1 = await _parent_with_phone(session, org)
    parent2 = await _parent_with_phone(session, org)
    student = await _student_with_parent(session, client, org, tokens, parent1)
    session.add(
        GuardianLink(
            organization_id=org.id,
            parent_user_id=parent2.id,
            student_id=student["id"],
        )
    )
    await session.commit()
    student_user = await _student_user_with_phone(
        session, org, student["id"], None
    )
    row = await _notify(
        session, org, student_user.id, student["id"], "absence",
        title="غياب — 2026-12-09",
    )
    await _opt_in(session, org, parent1.id)
    await _opt_in(session, org, parent2.id)
    fake = FakeProvider()
    await deliver_notification(session, row.id, provider=fake)
    assert fake.sent == []
    delivery = await _delivery(session, row.id)
    assert delivery.status == "skipped"
    assert "ambiguous" in (delivery.error or "")


async def test_student_recipient_no_guardian_uses_parent_phone(
    session, client
):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    # No parent account at all — the common case. The number on the
    # student record + the consent flag carry the message.
    student = await make_student_via_api(
        client, tokens, org.id, full_name="No Guardian"
    )
    await _set_parent_flag(session, student["id"], True)
    student_user = await _student_user_with_phone(
        session, org, student["id"], None
    )
    row = await _notify(
        session, org, student_user.id, student["id"], "absence",
        title="غياب — 2026-12-09",
    )
    fake = FakeProvider()
    await deliver_notification(session, row.id, provider=fake)
    assert len(fake.sent) == 1
    assert fake.sent[0]["to"] == "+201022222222"


async def test_guardian_phone_requires_guardian_opt_in(
    session, client
):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    parent = await _parent_with_phone(session, org)
    student = await _student_with_parent(session, client, org, tokens, parent)
    student_user = await _student_user_with_phone(
        session, org, student["id"], None
    )
    row = await _notify(
        session, org, student_user.id, student["id"], "absence",
        title="غياب — 2026-12-09",
    )
    # The guardian did NOT opt in — no send, even though the number
    # is known. Recorded as skipped-opt-out, not as sent.
    fake = FakeProvider()
    await deliver_notification(session, row.id, provider=fake)
    assert fake.sent == []
    delivery = await _delivery(session, row.id)
    assert delivery.status == "skipped"
    assert "opt-in" in (delivery.error or "")


# --- Delivery integrity ---------------------------------------------------


async def test_resend_is_idempotent(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    parent = await _parent_with_phone(session, org)
    student = await _student_with_parent(session, client, org, tokens, parent)
    row = await _notify(
        session, org, parent.id, student["id"], "absence",
        title="غياب — 2026-12-09",
    )
    await _opt_in(session, org, parent.id)
    fake = FakeProvider()
    first = await deliver_notification(session, row.id, provider=fake)
    assert first["status"] == "sent"
    second = await deliver_notification(session, row.id, provider=fake)
    assert second["status"] == "already_sent"
    assert second["provider_message_id"] == "fake-1"
    assert len(fake.sent) == 1  # the provider was called once only
    delivery = await _delivery(session, row.id)
    assert delivery.status == "sent"
    assert delivery.attempts == 1


async def test_retry_cap_stops_after_three_attempts(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    parent = await _parent_with_phone(session, org)
    student = await _student_with_parent(session, client, org, tokens, parent)
    row = await _notify(
        session, org, parent.id, student["id"], "absence",
        title="غياب — 2026-12-09",
    )
    await _opt_in(session, org, parent.id)

    class CountingFailingProvider:
        name = "counting-failing"
        calls = 0

        async def send(self, *, to, template, params):
            type(self).calls += 1
            raise ProviderError("WhatsApp API refused (HTTP 401)")

    failing = CountingFailingProvider()
    for _ in range(MAX_DELIVERY_ATTEMPTS):
        with pytest.raises(ProviderError):
            await deliver_notification(session, row.id, provider=failing)
    assert CountingFailingProvider.calls == MAX_DELIVERY_ATTEMPTS
    delivery = await _delivery(session, row.id)
    assert delivery.status == "failed"
    assert delivery.attempts == MAX_DELIVERY_ATTEMPTS
    # The 4th call does NOT touch the provider at all.
    result = await deliver_notification(session, row.id, provider=failing)
    assert result["status"] == "max_attempts_reached"
    assert CountingFailingProvider.calls == MAX_DELIVERY_ATTEMPTS
    delivery = await _delivery(session, row.id)
    assert delivery.attempts == MAX_DELIVERY_ATTEMPTS
    assert "max delivery attempts" in (delivery.error or "")


async def test_failed_delivery_is_retryable_by_finder(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    parent = await _parent_with_phone(session, org)
    student = await _student_with_parent(session, client, org, tokens, parent)
    row = await _notify(
        session, org, parent.id, student["id"], "absence",
        title="غياب — 2026-12-09",
    )
    await _opt_in(session, org, parent.id)

    class FailingProvider:
        name = "failing"

        async def send(self, *, to, template, params):
            raise ProviderError("boom")

    with pytest.raises(ProviderError):
        await deliver_notification(session, row.id, provider=FailingProvider())
    # 1 failed attempt < cap: the cron finder picks it up again.
    found = await find_pending_whatsapp_notifications(session)
    assert row.id in {n.id for n in found}
    # A sent notification is never picked up again.
    fake = FakeProvider()
    await deliver_notification(session, row.id, provider=fake)
    found = await find_pending_whatsapp_notifications(session)
    assert row.id not in {n.id for n in found}


async def test_mark_notification_delivered(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    parent = await _parent_with_phone(session, org)
    student = await _student_with_parent(session, client, org, tokens, parent)
    row = await _notify(
        session, org, parent.id, student["id"], "absence",
        title="غياب — 2026-12-09",
    )
    await _opt_in(session, org, parent.id)
    fake = FakeProvider()
    await deliver_notification(session, row.id, provider=fake)
    updated = await mark_notification_delivered(session, row.id)
    assert updated is not None
    assert updated.status == "delivered"
    # A second call is a no-op (only "sent" rows move).
    again = await mark_notification_delivered(session, row.id)
    assert again.status == "delivered"


class _FakeRedisPool:
    """Minimal stand-in for the arq Redis pool: records enqueues."""

    def __init__(self):
        self.enqueued: list[tuple] = []

    async def enqueue_job(self, job_name, job_id, **kwargs):
        self.enqueued.append((job_name, job_id, kwargs))


async def test_cron_marks_delivery_queued_and_never_double_enqueues(
    session, client
):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    parent = await _parent_with_phone(session, org)
    student = await _student_with_parent(session, client, org, tokens, parent)
    row = await _notify(
        session, org, parent.id, student["id"], "absence",
        title="غياب — 2026-12-09",
    )
    pool = _FakeRedisPool()
    await deliver_pending_whatsapp_job({"redis": pool})
    # Exactly one enqueue targets THIS notification (other tests may
    # have left their own pending notifications behind — the cron
    # enqueues those too, which is correct behaviour).
    mine = [
        e for e in pool.enqueued
        if e[2].get("notification_id") == str(row.id)
    ]
    assert len(mine) == 1
    assert mine[0][0] == "deliver_notification_job"
    delivery = await _delivery(session, row.id)
    assert delivery.status == "queued"
    # Second cron run: the queued delivery is not enqueued again.
    await deliver_pending_whatsapp_job({"redis": pool})
    mine = [
        e for e in pool.enqueued
        if e[2].get("notification_id") == str(row.id)
    ]
    assert len(mine) == 1


# --- Misconfigured provider fails loudly -----------------------------------


async def test_misconfigured_provider_fails_loudly_not_sent(
    session, client, monkeypatch
):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    parent = await _parent_with_phone(session, org)
    student = await _student_with_parent(session, client, org, tokens, parent)
    row = await _notify(
        session, org, parent.id, student["id"], "absence",
        title="غياب — 2026-12-09",
    )
    await _opt_in(session, org, parent.id)
    _no_whatsapp(monkeypatch, environment="production")
    # No provider injected: production path calls get_provider(),
    # which must raise — and the delivery must be "failed", never
    # "sent" with a fake id.
    with pytest.raises(ProviderMisconfigured):
        await deliver_notification(session, row.id)
    delivery = await _delivery(session, row.id)
    assert delivery.status == "failed"
    assert "No WhatsApp provider" in (delivery.error or "")
    assert delivery.provider_message_id is None


# --- Student API: the consent flag -----------------------------------------


async def test_student_api_sets_parent_whatsapp_opt_in(session, client):
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    tokens = ctx["tokens"]["ORGANIZATION_OWNER"]
    created = await client.post(
        f"/api/v1/students?organization_id={org.id}",
        json={
            "full_name": "Consent Kid",
            "grade_level": "prep1",
            "parent_phone": "01033333333",
            "parent_whatsapp_opted_in": True,
        },
        headers=auth_headers(tokens),
    )
    assert created.status_code == 201
    assert created.json()["parent_whatsapp_opted_in"] is True
    student_id = created.json()["id"]
    updated = await client.patch(
        f"/api/v1/students/{student_id}?organization_id={org.id}",
        json={"parent_whatsapp_opted_in": False},
        headers=auth_headers(tokens),
    )
    assert updated.status_code == 200
    assert updated.json()["parent_whatsapp_opted_in"] is False
