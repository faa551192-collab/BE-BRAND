"""Health endpoint tests (Phase 3 foundation).

Uses httpx AsyncClient with ASGI transport so the requests run on the same
event loop as the rest of the suite (the module-level async engine's pool is
bound to that loop — TestClient's separate portal loop would break it).
"""

import httpx
import pytest

from app.main import app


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
    assert set(body["integrations"]) == {"sentry", "web_push", "ai_generation"}


async def test_health_db_returns_connected(client):
    response = await client.get("/health/db")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "connected"}
