"""Backend Fix Round 3 P0 proofs (BRAIN_SPEC_02 items 09 + 08).

- Sentry before_send scrubs phone/email/amount/token from exception
  messages, extras, tags and breadcrumbs; release tag resolves.
- Error envelope carries message_key; validation details are
  normalized [{field, code}] with no raw Pydantic shape/input.
- /finance/monthly-summary year/month optional (default current
  UTC), invalid values still 422, non-owner still 403 with
  message_key finance.forbidden.

All PII below is synthetic/fake.
"""

import json
from datetime import UTC, datetime

from app.sentry_config import before_send, resolve_release, scrub_text
from tests.helpers import auth_headers, client, org_with_roles  # noqa: F401

FAKE_PHONE = "01012345678"
FAKE_EMAIL = "parent.fake@example.com"
FAKE_JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturepart"
FAKE_KEY = "sk-fakefakefake1234"


def test_sentry_before_send_scrubs_pii_everywhere():
    event = {
        "exception": {"values": [{"type": "ValueError", "value":
            f"student {FAKE_PHONE} mail {FAKE_EMAIL} paid 15000 piasters "
            f"amount=25000 token {FAKE_JWT} key {FAKE_KEY} total 300 EGP"}]},
        "extra": {"phone": FAKE_PHONE, "note": f"call {FAKE_PHONE}"},
        "tags": {"contact": FAKE_EMAIL},
        "breadcrumbs": {"values": [{"message": f"otp sent to {FAKE_PHONE}"}]},
        "request": {"headers": {"Authorization": f"Bearer {FAKE_JWT}"}},
    }
    scrubbed = before_send(event, {})
    blob = json.dumps(scrubbed)
    for raw in (FAKE_PHONE, FAKE_EMAIL, FAKE_JWT, FAKE_KEY, "15000", "25000"):
        assert raw not in blob, raw
    assert "[REDACTED]" in blob


def test_scrub_text_money_and_intl_phone():
    assert scrub_text("fee 130 EGP for +201012345678") == "fee [REDACTED] for [REDACTED]"


def test_sentry_release_tag_resolution(monkeypatch):
    monkeypatch.delenv("SENTRY_RELEASE", raising=False)
    monkeypatch.delenv("GIT_SHA", raising=False)
    monkeypatch.delenv("RAILWAY_GIT_COMMIT_SHA", raising=False)
    assert resolve_release("0.1.0") == "0.1.0"
    monkeypatch.setenv("GIT_SHA", "abc1234")
    assert resolve_release("0.1.0") == "abc1234"


async def test_validation_envelope_normalized(client, session):
    setup = await org_with_roles(session, client)
    owner = auth_headers(setup["tokens"]["ORGANIZATION_OWNER"])
    r = await client.get("/api/v1/finance/monthly-summary", headers=owner)
    assert r.status_code == 422
    err = r.json()["error"]
    assert err["code"] == "validation_error"
    assert err["message_key"] == "validation.missing_field"
    assert err["details"], err
    for d in err["details"]:
        assert set(d.keys()) == {"field", "code"}, d
    assert "msg" not in json.dumps(err) and "loc" not in json.dumps(err)


async def test_monthly_summary_defaults_current_month(client, session):
    setup = await org_with_roles(session, client)
    org, tokens = setup["org"], setup["tokens"]
    owner = auth_headers(tokens["ORGANIZATION_OWNER"])
    r = await client.get(
        "/api/v1/finance/monthly-summary",
        params={"organization_id": str(org.id)}, headers=owner)
    assert r.status_code == 200, r.text
    now = datetime.now(UTC)
    body = r.json()
    assert body.get("year", now.year) == now.year
    assert body.get("month", now.month) == now.month


async def test_monthly_summary_invalid_month_422(client, session):
    setup = await org_with_roles(session, client)
    org, tokens = setup["org"], setup["tokens"]
    owner = auth_headers(tokens["ORGANIZATION_OWNER"])
    r = await client.get(
        "/api/v1/finance/monthly-summary",
        params={"organization_id": str(org.id), "month": 13}, headers=owner)
    assert r.status_code == 422
    assert r.json()["error"]["message_key"].startswith("validation.")


async def test_monthly_summary_teacher_403_message_key(client, session):
    setup = await org_with_roles(session, client)
    org, tokens = setup["org"], setup["tokens"]
    teacher = auth_headers(tokens["TEACHER"])
    r = await client.get(
        "/api/v1/finance/monthly-summary",
        params={"organization_id": str(org.id)}, headers=teacher)
    assert r.status_code == 403
    assert r.json()["error"]["message_key"] == "finance.forbidden"


async def test_qr_scan_requires_auth(client):
    r = await client.post("/api/v1/attendance/scan", json={
        "group_id": "00000000-0000-0000-0000-000000000001",
        "qr_payload": "BE-BRAND:ATTEND:fake:0001"})
    assert r.status_code == 401
    assert r.json()["error"]["message_key"] == "auth.unauthorized"


def test_general_api_rate_limit_caps_qr_scan_path(monkeypatch):
    """QR scan is an authenticated staff endpoint under the general
    API limiter (no QR-specific limiter exists by design); prove the
    limiter itself caps at the configured per-minute budget."""
    import uuid as _uuid

    from app import security
    from app.config import settings

    monkeypatch.setattr(settings, "api_rate_limit_per_minute", 3)
    ip = f"203.0.113.{_uuid.uuid4().int % 250 + 1}"
    results = [security.check_api_rate_limit(ip) for _ in range(4)]
    assert results[:3] == [None, None, None]
    assert isinstance(results[3], int) and results[3] >= 1
