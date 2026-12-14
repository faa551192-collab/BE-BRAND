"""Pre-launch security gate — Worker D: injection / XSS / secrets /
LogOnlyGateway / headers.

Assumptions (Karpathy: stated, not silent):
- A fake payment link must NEVER be issued just because Paymob is
  unconfigured — not even when APP_ENVIRONMENT is unset (the live
  Railway env may not set it). Log-only checkout requires the
  explicit PAYMENTS_ALLOW_LOG_ONLY=true opt-in (staging smoke only).
- LIKE wildcards (% _) in a search box are data, not pattern syntax.
- Production (APP_ENVIRONMENT=production) must refuse to boot with
  the dev JWT placeholder / a short secret / debug=True.
"""

import json
from pathlib import Path

import pytest
from sqlalchemy import select

from app.config import Settings, settings
from app.core import _sanitize_csv_cell
from app.models import PaymentIntent
from app.payment_gateways import GatewayError, LogOnlyGateway
from app.phase23b import _excel_cell
from tests.helpers import (
    _reset_rate_limiter,  # noqa: F401  (autouse fixture)
    auth_headers,
    client,  # noqa: F401  (fixture)
    make_student_via_api,
    org_with_roles,
)

REPO = Path(__file__).resolve().parents[2]


# --- 4. LogOnlyGateway launch trap ---------------------------------------


async def test_log_only_gateway_refuses_without_explicit_opt_in(monkeypatch):
    monkeypatch.setattr(settings, "payments_allow_log_only", False, raising=False)
    with pytest.raises(GatewayError):
        await LogOnlyGateway().create_checkout(
            amount_piasters=15000,
            currency="EGP",
            order_ref="intent-x",
            customer_name="Ahmed Ali",
            customer_email=None,
            customer_phone=None,
        )


async def test_log_only_gateway_allowed_only_with_explicit_opt_in(monkeypatch):
    monkeypatch.setattr(settings, "payments_allow_log_only", True, raising=False)
    result = await LogOnlyGateway().create_checkout(
        amount_piasters=15000,
        currency="EGP",
        order_ref="intent-x",
        customer_name="Ahmed Ali",
        customer_email=None,
        customer_phone=None,
    )
    assert result.payment_url.startswith("https://example.invalid/pay/")


async def test_checkout_unconfigured_gateway_is_503_no_fake_link_no_intent(
    session, client, monkeypatch
):
    # Paymob unconfigured + no explicit log-only opt-in: honest 503.
    for attr in (
        "paymob_api_key",
        "paymob_integration_id",
        "paymob_iframe_id",
        "paymob_hmac_secret",
    ):
        monkeypatch.setattr(settings, attr, None)
    monkeypatch.setattr(settings, "payments_allow_log_only", False, raising=False)
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    student = await make_student_via_api(client, tokens, org.id)
    fee_resp = await client.post(
        f"/api/v1/fees?organization_id={org.id}",
        json={"student_id": student["id"], "amount": 15000, "currency": "EGP"},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert fee_resp.status_code == 201, fee_resp.text
    fee = fee_resp.json()
    response = await client.post(
        f"/api/v1/fees/{fee['id']}/checkout-online?organization_id={org.id}",
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.status_code == 503, response.text
    assert "example.invalid" not in response.text
    assert "payment_url" not in response.text
    intents = (
        await session.execute(
            select(PaymentIntent).where(PaymentIntent.organization_id == org.id)
        )
    ).scalars().all()
    assert intents == []


# --- 1. SQL injection / LIKE wildcards in search --------------------------


async def test_student_search_sql_payloads_match_nothing(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    await make_student_via_api(client, tokens, org.id, full_name="Ahmed Ali")
    for payload in ("' OR '1'='1", "'; DROP TABLE students; --", "' UNION SELECT 1 --"):
        response = await client.get(
            "/api/v1/students",
            params={"organization_id": str(org.id), "q": payload},
            headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
        )
        assert response.status_code == 200, response.text
        assert response.json()["total"] == 0, payload
    # Table intact, normal + Arabic-variant search still work.
    response = await client.get(
        "/api/v1/students",
        params={"organization_id": str(org.id), "q": "Ahmed"},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.json()["total"] == 1


async def test_student_search_like_wildcards_are_literal(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    await make_student_via_api(client, tokens, org.id, full_name="100% Real")
    await make_student_via_api(client, tokens, org.id, full_name="Plain Name")
    for q, expected in (("%", 1), ("_", 0), ("100%", 1)):
        response = await client.get(
            "/api/v1/students",
            params={"organization_id": str(org.id), "q": q},
            headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
        )
        assert response.status_code == 200, response.text
        assert response.json()["total"] == expected, q


# --- 2. Stored XSS / formula injection ------------------------------------


async def test_stored_xss_name_round_trips_as_json_data(session, client):
    ctx = await org_with_roles(session, client)
    org, tokens = ctx["org"], ctx["tokens"]
    payload = "<script>alert(1)</script>"
    student = await make_student_via_api(
        client, tokens, org.id, full_name=payload
    )
    response = await client.get(
        f"/api/v1/students?organization_id={org.id}",
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert response.headers["content-type"].startswith("application/json")
    names = [s["full_name"] for s in response.json()["items"]]
    assert payload in names  # data, escaped by React at render time
    # The only dangerouslySetInnerHTML sink is the QR SVG: it must not
    # embed the (attacker-controlled) student name.
    qr = await client.get(
        f"/api/v1/students/{student['id']}/qr?organization_id={org.id}",
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert qr.status_code == 200, qr.text
    assert "<script" not in qr.json()["qr_svg"]
    assert "alert" not in qr.json()["qr_svg"]


@pytest.mark.parametrize(
    "cell", ["=2+5", "+2+5", "-2+5", "@SUM(A1)", "  =cmd", "\t=cmd", "\r=cmd"]
)
def test_csv_and_excel_formula_cells_neutralized(cell):
    assert _sanitize_csv_cell(cell).startswith("'")
    assert _excel_cell(cell).startswith("'")


# --- 3. Secrets / config / error leakage ----------------------------------


def test_production_refuses_dev_jwt_secret():
    with pytest.raises(Exception):
        Settings(
            _env_file=None,
            app_environment="production",
            jwt_secret_key="dev-only-insecure-secret-change-me-in-production",
        )


def test_production_refuses_short_jwt_secret_and_debug():
    with pytest.raises(Exception):
        Settings(
            _env_file=None,
            app_environment="production",
            jwt_secret_key="short",
        )
    with pytest.raises(Exception):
        Settings(
            _env_file=None,
            app_environment="production",
            jwt_secret_key="x" * 48,
            debug=True,
        )


def test_hosted_db_refuses_dev_jwt_even_without_production_env():
    # QA Dec 13: forgetting APP_ENVIRONMENT=production on a hosted
    # deploy must not boot on the public dev placeholder.
    with pytest.raises(Exception):
        Settings(
            _env_file=None,
            database_url="postgresql+asyncpg://u:p@db.example.com:5432/x",
            jwt_secret_key="dev-only-insecure-secret-change-me-in-production",
        )
    # Local dev database + placeholder stays allowed (laptop only).
    s = Settings(
        _env_file=None,
        jwt_secret_key="dev-only-insecure-secret-change-me-in-production",
    )
    assert s.app_environment == "development"


def test_production_accepts_strong_jwt_secret():
    s = Settings(
        _env_file=None,
        app_environment="production",
        jwt_secret_key="x" * 48,
    )
    assert s.app_environment == "production"


async def test_error_responses_leak_no_stack_sql_or_paths(client):
    for path in ("/api/v1/nope", "/api/v1/students?organization_id=not-a-uuid"):
        response = await client.get(path)
        assert response.status_code in (401, 404, 422), response.text
        for leak in ("Traceback", "SELECT ", "/home/", "sqlalchemy", "File \""):
            assert leak not in response.text


# --- 5. Security headers ---------------------------------------------------


async def test_api_responses_carry_security_headers(client):
    for path in ("/health", "/api/v1/nope"):
        response = await client.get(path)
        assert response.headers["x-content-type-options"] == "nosniff"
        assert response.headers["x-frame-options"] == "DENY"
        assert response.headers["referrer-policy"] == "no-referrer"
        assert "default-src 'none'" in response.headers["content-security-policy"]
        assert "frame-ancestors 'none'" in response.headers["content-security-policy"]
        assert "geolocation=()" in response.headers["permissions-policy"]


async def test_hsts_behind_railway_proxy(client):
    # Live finding (worker E): behind Railway's proxy the app sees
    # http, so scheme-only HSTS never fired. X-Forwarded-Proto: https
    # (set by the proxy) must trigger it.
    response = await client.get(
        "/health", headers={"x-forwarded-proto": "https"}
    )
    assert response.headers["strict-transport-security"].startswith(
        "max-age=31536000"
    )


def test_frontend_serve_config_carries_security_headers():
    # Railway serves the SPA with `npx serve -s dist`; serve reads
    # serve.json from the served dir, so it ships via public/ -> dist/.
    serve_json = REPO / "admin-dashboard" / "public" / "serve.json"
    assert serve_json.exists(), "admin-dashboard/public/serve.json missing"
    text = serve_json.read_text(encoding="utf-8")
    for header in (
        "Content-Security-Policy",
        "X-Content-Type-Options",
        "X-Frame-Options",
        "Referrer-Policy",
        "frame-ancestors",
        "Strict-Transport-Security",
        "Permissions-Policy",
    ):
        assert header in text
    json.loads(text)  # valid JSON
    vercel = json.loads(
        (REPO / "admin-dashboard" / "vercel.json").read_text(encoding="utf-8")
    )
    assert "headers" in vercel


def test_production_refuses_messaging_log_only_and_insecure_cookie():
    with pytest.raises(Exception):
        Settings(
            _env_file=None,
            app_environment="production",
            jwt_secret_key="x" * 48,
            messaging_allow_log_only=True,
        )
    with pytest.raises(Exception):
        Settings(
            _env_file=None,
            app_environment="production",
            jwt_secret_key="x" * 48,
            cookie_secure=False,
        )


def test_unknown_app_environment_refused():
    with pytest.raises(Exception):
        Settings(_env_file=None, app_environment="prod")
