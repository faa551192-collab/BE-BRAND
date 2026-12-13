"""Health endpoint tests (Phase 3 foundation).

Uses httpx AsyncClient with ASGI transport so the requests run on the same
event loop as the rest of the suite (the module-level async engine's pool is
bound to that loop — TestClient's separate portal loop would break it).
"""

import asyncio

import httpx
import pytest

import app.main as main_module
from app.alerting import maybe_send_alert, reset_alert_cooldowns
from app.main import app
from app.sentry_config import init_sentry, is_sentry_active


@pytest.fixture
async def client():
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


async def test_health_returns_ok(client):
    response = await client.get("/health")
    assert response.status_code == 200
    # Phase B added the app version so an operator can see which
    # build is answering (version comes from settings.app_version).
    body = response.json()
    assert body["status"] == "ok"
    assert body["app"] == "BE BRAND SaaS"
    assert body["version"] == "0.1.0"
    # Gap-audit: integration wiring booleans (no key material).
    assert set(body["integrations"]) == {
        "sentry", "web_push", "ai_generation", "alert_webhook",
    }
    assert all(
        isinstance(v, bool) for v in body["integrations"].values()
    )
    # The boolean is the real process state, not a hardcoded claim.
    assert body["integrations"]["sentry"] is is_sentry_active()


async def test_health_db_returns_connected(client):
    response = await client.get("/health/db")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "connected"}


def test_sentry_off_without_dsn():
    # No DSN (or blank) = OFF, honestly, and never raises.
    assert init_sentry(None) is False
    assert init_sentry("") is False
    assert init_sentry("   ") is False


class _FailingEngine:
    def connect(self):
        raise ConnectionError("boom with secret-looking detail")


class _HangingConnection:
    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def execute(self, _stmt):
        await asyncio.sleep(60)


class _HangingEngine:
    def connect(self):
        return _HangingConnection()


async def test_health_db_degraded_503_no_internals(client, monkeypatch):
    monkeypatch.setattr(main_module, "engine", _FailingEngine())
    response = await client.get("/health/db")
    assert response.status_code == 503
    assert response.json() == {
        "status": "degraded", "database": "unreachable",
    }
    assert "secret" not in response.text


async def test_health_db_hung_database_times_out_503(client, monkeypatch):
    monkeypatch.setattr(main_module, "engine", _HangingEngine())
    monkeypatch.setattr(main_module, "HEALTH_DB_TIMEOUT_SECONDS", 0.05)
    response = await asyncio.wait_for(client.get("/health/db"), 5)
    assert response.status_code == 503
    assert response.json()["status"] == "degraded"


async def test_alert_webhook_off_and_cooldown():
    reset_alert_cooldowns()
    sent = []

    def handler(request):
        sent.append(request)
        return httpx.Response(200)

    transport = httpx.MockTransport(handler)
    # Unconfigured = OFF, nothing sent.
    assert await maybe_send_alert(
        None, event="e", detail="d", transport=transport
    ) is False
    assert await maybe_send_alert(
        "  ", event="e", detail="d", transport=transport
    ) is False
    # First alert sends; a repeat inside the cooldown is suppressed.
    url = "https://hooks.example.test/secret-token"
    assert await maybe_send_alert(
        url, event="e", detail="d", now=1000.0, transport=transport
    ) is True
    assert await maybe_send_alert(
        url, event="e", detail="d", now=1001.0, transport=transport
    ) is False
    assert len(sent) == 1
    # After the cooldown it may fire again.
    assert await maybe_send_alert(
        url, event="e", detail="d", now=1000.0 + 16 * 60,
        transport=transport,
    ) is True
    assert len(sent) == 2
    reset_alert_cooldowns()
