"""Sentry envelope test — Wave 2A (BRAIN_SPEC_03).

The unit tests in test_fix_round3_p0.py scrub a hand-built event dict.
This test proves the REAL path: app.sentry_config.init_sentry wiring
(before_send, restrictive data_collection, traces off, release
resolution) through the actual sentry_sdk envelope serialization,
captured by a mock transport.

No production DSN, no network: the DSN host is example.invalid and
the capturing transport replaces HttpTransport, so nothing can leave
the process. All PII below is synthetic/fake.

What this does NOT prove (documented in the Wave 2A evidence): that
production Sentry ingests/accepts the envelope, alert rules, or the
real DSN's validity — those need a live send with the real DSN.
"""

import json
import re

import sentry_sdk
from sentry_sdk.transport import Transport

from app.sentry_config import before_send, init_sentry, is_sentry_active

FAKE_PHONE = "01012345678"
FAKE_EMAIL = "parent.fake@example.com"
FAKE_JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturepart"


class _CapturingTransport(Transport):
    def __init__(self):
        super().__init__()
        self.envelopes = []

    def capture_envelope(self, envelope):
        self.envelopes.append(envelope)


def _boom():
    phone_local = FAKE_PHONE  # noqa: F841 — stack-frame local on purpose
    # Distinctive sentinel amounts: short round numbers (15000/25000)
    # can appear by chance as substrings of the envelope's volatile
    # fields (event_id/trace_id hex, microsecond timestamps) and
    # false-positive the leak assertion below (CI run 50643726006:
    # "25000" matched outside the scrubbed exception text, which
    # read amount=[REDACTED]). Sentinels keep the assertion at full
    # strength while making a chance match practically impossible.
    raise ValueError(
        f"student {FAKE_PHONE} mail {FAKE_EMAIL} paid 987651 piasters "
        f"amount=987652 token {FAKE_JWT} total 987653 EGP"
    )


def test_sentry_envelope_scrubbed_with_release_tag(monkeypatch):
    monkeypatch.setenv("SENTRY_RELEASE", "wave2a-test-release")
    transport = _CapturingTransport()
    recorded = {}
    real_init = sentry_sdk.init

    def init_with_mock_transport(**kwargs):
        recorded.update(kwargs)
        kwargs["transport"] = transport
        return real_init(**kwargs)

    monkeypatch.setattr(sentry_sdk, "init", init_with_mock_transport)
    try:
        assert init_sentry(
            "https://publickey@example.invalid/1", "test", "0.0.0"
        ) is True
    finally:
        monkeypatch.setattr(sentry_sdk, "init", real_init)

    # init_sentry wiring, exactly as production calls it.
    assert "example.invalid" in recorded["dsn"]
    assert recorded["before_send"] is before_send
    assert recorded["traces_sample_rate"] == 0.0
    assert recorded["release"] == "wave2a-test-release"
    # sentry-sdk 3.x: send_default_pii is gone (it raised TypeError and
    # silently disabled Sentry); collection must be restricted.
    assert "send_default_pii" not in recorded
    dc = recorded["data_collection"]
    assert dc["user_info"] is False
    assert dc["http_bodies"] == []
    assert dc["cookies"] == {"mode": "off"}
    assert dc["stack_frame_variables"] is False
    assert is_sentry_active() is True

    try:
        with sentry_sdk.new_scope() as scope:
            scope.set_tag("contact", FAKE_EMAIL)
            scope.set_extra("phone", FAKE_PHONE)
            scope.set_extra("note", f"call {FAKE_PHONE} about 987654 EGP")
            scope.add_breadcrumb(
                message=f"otp sent to {FAKE_PHONE}", category="test"
            )
            try:
                _boom()
            except ValueError:
                sentry_sdk.capture_exception()
        sentry_sdk.flush(timeout=5)
    finally:
        # Leave no active client behind for later tests.
        sentry_sdk.get_global_scope().set_client(None)

    assert len(transport.envelopes) == 1
    blob = transport.envelopes[0].serialize().decode("utf-8", "replace")
    lines = blob.splitlines()
    item_header = json.loads(lines[1])
    payload = json.loads("\n".join(lines[2:]))
    assert item_header["type"] == "event"
    assert payload["release"] == "wave2a-test-release"
    assert payload["environment"] == "test"
    # Exclude volatile envelope fields (ids + timestamps) from the
    # substring scan: they carry no user content, and their hex /
    # microsecond digits can contain a sentinel by chance. Every
    # content-bearing field stays in the scan at full strength.
    scan = re.sub(
        r'"(?:event_id|trace_id|sent_at|timestamp)":"[^"]*"',
        '""',
        blob,
    )
    for raw in (
        FAKE_PHONE,
        FAKE_EMAIL,
        FAKE_JWT,
        "987651",
        "987652",
        "987653 EGP",
        "987654 EGP",
    ):
        assert raw not in scan, f"PII leaked into envelope: {raw}"
    assert "[REDACTED]" in blob
    assert is_sentry_active() is False


def test_sentry_off_without_dsn_and_bad_dsn_not_active():
    assert init_sentry(None) is False
    assert init_sentry("") is False
    assert init_sentry("not-a-dsn") is False
    assert is_sentry_active() is False
