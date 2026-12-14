"""Phase E notification-delivery tests — WhatsApp provider, parent
opt-in, and the delivery job.

- Provider (مزود): an outside service that delivers a message to a
  parent's phone. The app talks to providers only through one
  interface, so WhatsApp can be swapped for SMS later.
- Template (قالب): a named, Meta-approved WhatsApp message with
  placeholders. The three templates here must be created and approved
  in Meta's WhatsApp Manager before any real message can be sent.
- Opt-in (موافقة مسبقة): a parent must explicitly agree to WhatsApp
  messages before anything is sent — the delivery job enforces it.
- The WhatsApp adapter is tested with a fake HTTP transport (no real
  Meta call, no real token); delivery is tested with a fake provider
  that records what it was asked to send.
"""

import json
from datetime import date
from decimal import Decimal

import httpx
import pytest

from app.jobs import deliver_notification, find_pending_whatsapp_notifications
from app.messaging import (
    LogOnlyProvider,
    ProviderError,
    WhatsAppCloudProvider,
    template_for_notification_type,
)
from app.models import (
    Exam,
    ExamResult,
    Fee,
    Group,
    GuardianLink,
    Notification,
    NotificationDelivery,
    NotificationPreference,
    Student,
)
from tests.helpers import (
    _reset_rate_limiter,  # noqa: F401  (autouse fixture)
    auth_headers,
    client,  # noqa: F401  (fixture)
    login,
    make_group_via_api,
    make_member,
    make_org,
    make_student_via_api,
    make_user,
    org_with_roles,
    unique_email,
)


class FakeProvider:
    """Records every send; returns a fake provider message id."""

    name = "fake"

    def __init__(self):
        self.sent: list[dict] = []

    async def send(self, *, to, template, params):
        self.sent.append({"to": to, "template": template, "params": params})
        return {"provider_message_id": f"fake-{len(self.sent)}"}


def _whatsapp_transport(captured: list, *, status: int = 200):
    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(
            {
                "url": str(request.url),
                "headers": dict(request.headers),
                "json": json.loads(request.content.decode()),
            }
        )
        if status >= 400:
            return httpx.Response(
                status,
                json={"error": {"message": "bad credentials", "code": 190}},
            )
        return httpx.Response(
            status, json={"messages": [{"id": "wamid.TEST123"}]}
        )

    return httpx.MockTransport(handler)


_phone_counter = 0


def _unique_phone() -> str:
    # Users.phone is UNIQUE — every test parent needs its own number.
    # Valid Egyptian mobile in E.164: +20 + 10 + 8 digits.
    global _phone_counter
    _phone_counter += 1
    return f"+2010{_phone_counter:08d}"


async def _parent_with_phone(session, org, phone="__generate__"):
    parent = await make_user(
        session,
        email=unique_email("parent"),
        full_name="Parent One",
    )
    if phone == "__generate__":
        phone = _unique_phone()
    parent.phone = phone
    await make_member(session, org=org, user=parent, role="PARENT")
    return parent


async def _student_with_parent(session, client, org, tokens, parent):
    student = await make_student_via_api(
        client, tokens, org.id, full_name="Ahmed Ali"
    )
    session.add(
        GuardianLink(
            organization_id=org.id,
            parent_user_id=parent.id,
            student_id=student["id"],
        )
    )
    await session.commit()
    return student


async def _notify(session, org, user_id, student_id, type, **kwargs):
    row = Notification(
        organization_id=org.id,
        user_id=user_id,
        type=type,
        title=kwargs.get("title", f"test {type}"),
        body=kwargs.get("body", "test body"),
        entity_type=kwargs.get("entity_type"),
        entity_id=kwargs.get("entity_id"),
        student_id=student_id,
    )
    session.add(row)
    await session.commit()
    return row


# --- Provider: WhatsApp adapter ---------------------------------------


async def test_whatsapp_adapter_sends_template_with_correct_shape():
    captured: list[dict] = []
    provider = WhatsAppCloudProvider(
        phone_number_id="12345",
        access_token="tok",
        client=httpx.AsyncClient(
            transport=_whatsapp_transport(captured)
        ),
    )
    result = await provider.send(
        to="+201001111111",
        template="be_exam_result",
        params={
            "student_name": "Ahmed Ali",
            "exam_title": "Quiz 1",
            "marks": "9",
            "total_marks": "10",
        },
    )
    assert result == {"provider_message_id": "wamid.TEST123"}
    assert len(captured) == 1
    req = captured[0]
    assert req["url"] == (
        "https://graph.facebook.com/v19.0/12345/messages"
    )
    assert req["headers"]["authorization"] == "Bearer tok"
    body = req["json"]
    assert body["messaging_product"] == "whatsapp"
    assert body["recipient_type"] == "individual"
    assert body["to"] == "+201001111111"
    assert body["type"] == "template"
    assert body["template"]["name"] == "be_exam_result"
    assert body["template"]["language"] == {"code": "ar"}
    params = body["template"]["components"][0]["parameters"]
    assert [p["text"] for p in params] == [
        "Ahmed Ali",
        "Quiz 1",
        "9",
        "10",
    ]


async def test_whatsapp_adapter_refuses_on_http_error():
    captured: list[dict] = []
    provider = WhatsAppCloudProvider(
        phone_number_id="12345",
        access_token="tok",
        client=httpx.AsyncClient(
            transport=_whatsapp_transport(captured, status=401)
        ),
    )
    with pytest.raises(ProviderError, match="401"):
        await provider.send(
            to="+201001111111",
            template="be_exam_result",
            params={
                "student_name": "Ahmed Ali",
                "exam_title": "Quiz 1",
                "marks": "9",
                "total_marks": "10",
            },
        )


async def test_whatsapp_adapter_rejects_unknown_template_without_http():
    captured: list[dict] = []
    provider = WhatsAppCloudProvider(
        phone_number_id="12345",
        access_token="tok",
        client=httpx.AsyncClient(
            transport=_whatsapp_transport(captured)
        ),
    )
    with pytest.raises(ProviderError, match="unknown template"):
        await provider.send(
            to="+201001111111",
            template="be_no_such_template",
            params={},
        )
    assert captured == []  # no HTTP call was made


async def test_whatsapp_adapter_rejects_missing_param():
    captured: list[dict] = []
    provider = WhatsAppCloudProvider(
        phone_number_id="12345",
        access_token="tok",
        client=httpx.AsyncClient(
            transport=_whatsapp_transport(captured)
        ),
    )
    with pytest.raises(ProviderError, match="missing params"):
        await provider.send(
            to="+201001111111",
            template="be_exam_result",
            params={"student_name": "Ahmed Ali"},
        )
    assert captured == []


async def test_log_only_provider_returns_fake_id_and_sends_nothing():
    provider = LogOnlyProvider()
    result = await provider.send(
        to="+201001111111",
        template="be_exam_result",
        params={"student_name": "Ahmed Ali"},
    )
    assert result["provider_message_id"].startswith("log-only-")


def test_template_mapping():
    assert (
        template_for_notification_type("absence")
        == "be_absence_alert"
    )
    assert (
        template_for_notification_type("fee_due")
        == "be_late_fee_reminder"
    )
    assert (
        template_for_notification_type("grade_posted")
        == "be_exam_result"
    )
    assert (
        template_for_notification_type("payment_received")
        == "be_payment_receipt"
    )
    # Types with no WhatsApp template are never sent.
    assert template_for_notification_type("exam_created") is None


# --- Opt-in endpoints ---------------------------------------------------


async def test_parent_can_opt_in_but_not_self_disable(session, client):
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    parent = await _parent_with_phone(session, org)
    tokens = await login(client, parent.email)

    get = await client.get(
        f"/api/v1/me/notification-preferences?organization_id={org.id}",
        headers=auth_headers(tokens),
    )
    assert get.status_code == 200
    assert get.json() == {"organization_id": str(org.id),
                          "channel": "whatsapp", "opted_in": False}

    put = await client.put(
        "/api/v1/me/notification-preferences",
        json={
            "organization_id": str(org.id),
            "channel": "whatsapp",
            "opted_in": True,
        },
        headers=auth_headers(tokens),
    )
    assert put.status_code == 200
    assert put.json()["opted_in"] is True

    get2 = await client.get(
        f"/api/v1/me/notification-preferences?organization_id={org.id}",
        headers=auth_headers(tokens),
    )
    assert get2.json()["opted_in"] is True

    # Safe consent (Dec 14): a parent cannot self-disable WhatsApp
    # reminders — they ask the teacher/staff, who record the
    # explicit request. The preference stays opted in.
    put2 = await client.put(
        "/api/v1/me/notification-preferences",
        json={
            "organization_id": str(org.id),
            "channel": "whatsapp",
            "opted_in": False,
        },
        headers=auth_headers(tokens),
    )
    assert put2.status_code == 403
    assert "whatsapp_consent_staff_managed" in put2.text
    get3 = await client.get(
        f"/api/v1/me/notification-preferences?organization_id={org.id}",
        headers=auth_headers(tokens),
    )
    assert get3.json()["opted_in"] is True


async def test_opt_in_requires_membership(session, client):
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    outsider = await make_user(session, email=unique_email("outsider"))
    tokens = await login(client, outsider.email)
    response = await client.put(
        "/api/v1/me/notification-preferences",
        json={
            "organization_id": str(org.id),
            "channel": "whatsapp",
            "opted_in": True,
        },
        headers=auth_headers(tokens),
    )
    assert response.status_code == 403


# --- Delivery job -------------------------------------------------------


async def _opt_in(session, org, user_id):
    session.add(
        NotificationPreference(
            organization_id=org.id,
            user_id=user_id,
            channel="whatsapp",
            opted_in=True,
        )
    )
    await session.commit()


async def _delivery(session, notification_id):
    from sqlalchemy import select

    return (
        await session.execute(
            select(NotificationDelivery).where(
                NotificationDelivery.notification_id == notification_id
            )
        )
    ).scalars().first()


async def test_delivery_sends_exam_result_when_opted_in(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    parent = await _parent_with_phone(session, org)
    student = await _student_with_parent(session, client, org, tokens, parent)
    exam = Exam(
        organization_id=org.id,
        title="Quiz 1",
        total_marks=Decimal("10"),
        exam_date=date(2026, 12, 9),
    )
    session.add(exam)
    await session.flush()
    session.add(
        ExamResult(
            organization_id=org.id,
            exam_id=exam.id,
            student_id=student["id"],
            marks=Decimal("9"),
        )
    )
    await session.commit()
    row = await _notify(
        session,
        org,
        parent.id,
        student["id"],
        "grade_posted",
        title="نتيجة جديدة — Quiz 1",
        body="درجة Ahmed Ali في Quiz 1: 9 من 10.",
        entity_type="exam",
        entity_id=exam.id,
    )
    await _opt_in(session, org, parent.id)
    fake = FakeProvider()
    await deliver_notification(session, row.id, provider=fake)
    assert len(fake.sent) == 1
    sent = fake.sent[0]
    assert sent["to"] == parent.phone
    assert sent["template"] == "be_exam_result"
    assert sent["params"] == {
        "student_name": "Ahmed Ali",
        "exam_title": "Quiz 1",
        "marks": "9",
        "total_marks": "10",
    }
    delivery = await _delivery(session, row.id)
    assert delivery is not None
    assert delivery.status == "sent"
    assert delivery.provider_message_id == "fake-1"


async def test_delivery_skips_when_not_opted_in(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    parent = await _parent_with_phone(session, org)
    student = await _student_with_parent(session, client, org, tokens, parent)
    row = await _notify(
        session, org, parent.id, student["id"], "absence",
        title="غياب — 2026-12-09",
        entity_type="group", entity_id=None,
    )
    fake = FakeProvider()
    await deliver_notification(session, row.id, provider=fake)
    assert fake.sent == []
    delivery = await _delivery(session, row.id)
    assert delivery.status == "skipped"
    assert "opt-in" in (delivery.error or "")


async def test_delivery_skips_when_parent_has_no_phone(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    parent = await _parent_with_phone(session, org, phone=None)
    student = await _student_with_parent(session, client, org, tokens, parent)
    row = await _notify(
        session, org, parent.id, student["id"], "absence",
        title="غياب — 2026-12-09",
        entity_type="group", entity_id=None,
    )
    await _opt_in(session, org, parent.id)
    fake = FakeProvider()
    await deliver_notification(session, row.id, provider=fake)
    assert fake.sent == []
    delivery = await _delivery(session, row.id)
    assert delivery.status == "skipped"
    assert "phone" in (delivery.error or "")


async def test_delivery_sends_attendance_reminder(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    parent = await _parent_with_phone(session, org)
    student = await _student_with_parent(session, client, org, tokens, parent)
    group = await make_group_via_api(client, tokens, org.id, name="Prep 3 — A")
    row = await _notify(
        session,
        org,
        parent.id,
        student["id"],
        "absence",
        title="غياب — 2026-12-09",
        body="تم تسجيل غياب Ahmed Ali في مجموعة Prep 3 — A بتاريخ 2026-12-09.",
        entity_type="group",
        entity_id=group["id"],
    )
    await _opt_in(session, org, parent.id)
    fake = FakeProvider()
    await deliver_notification(session, row.id, provider=fake)
    assert len(fake.sent) == 1
    assert fake.sent[0]["template"] == "be_absence_alert"
    assert fake.sent[0]["params"] == {
        "student_name": "Ahmed Ali",
        "group_name": "Prep 3 — A",
        "session_date": "2026-12-09",
    }


async def test_delivery_sends_late_fee_reminder(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    parent = await _parent_with_phone(session, org)
    student = await _student_with_parent(session, client, org, tokens, parent)
    fee = Fee(
        organization_id=org.id,
        student_id=student["id"],
        amount=15000,
        currency="EGP",
        due_date=date(2026, 12, 15),
    )
    session.add(fee)
    await session.commit()
    row = await _notify(
        session,
        org,
        parent.id,
        student["id"],
        "fee_due",
        title="رسوم جديدة — 150.00 EGP",
        entity_type="fee",
        entity_id=fee.id,
    )
    await _opt_in(session, org, parent.id)
    fake = FakeProvider()
    await deliver_notification(session, row.id, provider=fake)
    assert len(fake.sent) == 1
    assert fake.sent[0]["template"] == "be_late_fee_reminder"
    assert fake.sent[0]["params"] == {
        "student_name": "Ahmed Ali",
        "amount_egp": "150.00",
        "due_date": "2026-12-15",
    }


async def test_delivery_skips_type_with_no_template(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    parent = await _parent_with_phone(session, org)
    student = await _student_with_parent(session, client, org, tokens, parent)
    row = await _notify(
        session, org, parent.id, student["id"], "exam_created",
        title="امتحان جديد — Quiz 2",
    )
    await _opt_in(session, org, parent.id)
    fake = FakeProvider()
    await deliver_notification(session, row.id, provider=fake)
    assert fake.sent == []
    delivery = await _delivery(session, row.id)
    assert delivery.status == "skipped"


async def test_delivery_records_provider_failure(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    parent = await _parent_with_phone(session, org)
    student = await _student_with_parent(session, client, org, tokens, parent)
    row = await _notify(
        session, org, parent.id, student["id"], "absence",
        title="غياب — 2026-12-09",
        entity_type="group", entity_id=None,
    )
    await _opt_in(session, org, parent.id)

    class FailingProvider:
        name = "failing"

        async def send(self, *, to, template, params):
            raise ProviderError("WhatsApp API refused (HTTP 401)")

    fake = FailingProvider()
    with pytest.raises(ProviderError):
        await deliver_notification(session, row.id, provider=fake)
    delivery = await _delivery(session, row.id)
    assert delivery.status == "failed"
    assert "401" in (delivery.error or "")


async def test_pending_finder_returns_only_undelivered_templated(
    session, client
):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    parent = await _parent_with_phone(session, org)
    student = await _student_with_parent(session, client, org, tokens, parent)
    pending = await _notify(
        session, org, parent.id, student["id"], "absence",
        title="غياب — 2026-12-09",
    )
    no_template = await _notify(
        session, org, parent.id, student["id"], "exam_created",
        title="امتحان جديد — Quiz 2",
    )
    delivered = await _notify(
        session, org, parent.id, student["id"], "fee_due",
        title="رسوم جديدة — 150.00 EGP",
    )
    session.add(
        NotificationDelivery(
            organization_id=org.id,
            notification_id=delivered.id,
            channel="whatsapp",
            status="sent",
            provider_message_id="wamid.OLD",
        )
    )
    await session.commit()
    found = await find_pending_whatsapp_notifications(session)
    found_ids = {n.id for n in found}
    assert pending.id in found_ids
    assert no_template.id not in found_ids
    assert delivered.id not in found_ids
