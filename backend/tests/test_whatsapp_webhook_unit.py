"""Pure-unit tests: Meta WhatsApp webhook + activation guards.

No DB fixtures on purpose — these run even where Postgres is absent
(the DB-backed suites in test_whatsapp_per_org.py etc. cover the
session paths). Covers: signature/handshake fail-closed, event
parsing, monotonic delivery transitions, template submission text
in config_view, and the expired-token honest state.
"""

import hashlib
import hmac
import json
import uuid
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest

from app import whatsapp_webhook as wh
from app.config import settings
from app.whatsapp_config import config_view


@pytest.fixture(autouse=True)
def _meta_secrets(monkeypatch):
    monkeypatch.setattr(settings, "meta_app_secret", "test-app-secret")
    monkeypatch.setattr(
        settings, "meta_webhook_verify_token", "verify-me-123"
    )


def _sign(body: bytes) -> str:
    digest = hmac.new(
        b"test-app-secret", body, hashlib.sha256
    ).hexdigest()
    return f"sha256={digest}"


def test_signature_verifies_and_fails_closed():
    body = b'{"entry":[]}'
    assert wh.verify_signature(body, _sign(body))
    assert not wh.verify_signature(body, _sign(b"other"))
    assert not wh.verify_signature(body, None)
    assert not wh.verify_signature(body, "sha256=deadbeef")


def test_handshake_echoes_only_on_exact_token():
    assert wh.verify_handshake(
        "subscribe", "verify-me-123", "42"
    ) == "42"
    assert wh.verify_handshake("subscribe", "wrong", "42") is None
    assert wh.verify_handshake("unsubscribe", "verify-me-123", "42") is None


def test_parse_status_and_template_events():
    payload = {
        "entry": [{
            "id": "1234567890",
            "changes": [
                {"field": "messages", "value": {"statuses": [
                    {"id": "wamid.1", "status": "delivered"},
                    {"id": "wamid.2", "status": "read"},
                    {"id": "wamid.3", "status": "failed",
                     "errors": [{"title": "Re-engagement message"}]},
                    {"id": "wamid.4", "status": "bogus"},
                ]}},
                {"field": "message_template_status_update", "value": {
                    "event": "APPROVED",
                    "message_template_name": "be_absence_alert",
                }},
            ],
        }]
    }
    events = wh.parse_events(payload)
    assert events == [
        {"kind": "status", "wamid": "wamid.1",
         "status": "delivered", "error": None},
        {"kind": "status", "wamid": "wamid.2",
         "status": "delivered", "error": None},
        {"kind": "status", "wamid": "wamid.3", "status": "failed",
         "error": "Re-engagement message"},
        {"kind": "template_status", "waba_id": "1234567890",
         "name": "be_absence_alert", "status": "approved"},
    ]
    assert wh.parse_events({}) == []
    assert wh.parse_events(json.loads('{"entry": "x"}')) == []


def test_delivery_transitions_are_monotonic():
    assert wh.next_delivery_status("sent", "delivered") == "delivered"
    assert wh.next_delivery_status("delivered", "sent") == "delivered"
    assert wh.next_delivery_status("delivered", "failed") == "delivered"
    assert wh.next_delivery_status("sent", "failed") == "failed"
    assert wh.next_delivery_status("skipped", "delivered") == "skipped"


def _row(**overrides):
    base = dict(
        status="connected", connection_method="embedded_signup",
        phone_number_id="111", waba_id="222",
        display_number="+201000000000",
        access_token_encrypted="ciphertext",
        token_expires_at=None, connected_at=None,
        last_verified_at=None, last_error=None,
        templates_status={}, templates_checked_at=None,
    )
    base.update(overrides)
    return SimpleNamespace(**base)


def test_config_view_carries_template_submission_text_no_token():
    view = config_view(uuid.uuid4(), _row())
    assert "ciphertext" not in json.dumps(view)
    assert view["token_expired"] is False
    absence = next(
        t for t in view["templates"] if t["name"] == "be_absence_alert"
    )
    assert "{{1}}" in absence["body"]
    assert absence["examples"]
    assert absence["status"] == "unknown"


def test_config_view_flags_expired_token():
    view = config_view(
        uuid.uuid4(),
        _row(token_expires_at=datetime.now(UTC) - timedelta(hours=1)),
    )
    assert view["token_expired"] is True
    view = config_view(
        uuid.uuid4(),
        _row(token_expires_at=datetime.now(UTC) + timedelta(days=30)),
    )
    assert view["token_expired"] is False
