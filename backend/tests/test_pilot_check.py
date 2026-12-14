"""Pilot go/no-go checker: pure env evaluation, no DB, no secrets out."""
import importlib.util
import pathlib

_PATH = pathlib.Path(__file__).resolve().parents[2] / "scripts" / "pilot_check.py"
_spec = importlib.util.spec_from_file_location("pilot_check", _PATH)
pilot_check = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(pilot_check)

GOOD = {
    "APP_ENVIRONMENT": "production",
    "JWT_SECRET_KEY": "x" * 48,
    "DATABASE_URL": "postgresql://u:p@host/db",
    "SENTRY_DSN": "https://k@o.ingest.sentry.io/1",
    "REDIS_URL": "rediss://host:6379",
    "RATE_LIMIT_BACKEND": "redis",
    "BACKUP_AGE_RECIPIENT": "age1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq",
    "CORS_ALLOW_ORIGINS": "https://be-brand-production.up.railway.app",
    "TRUST_PROXY_HEADERS": "true",
    "PLATFORM_VODAFONE_CASH_NUMBER": "01000000000",
    "PLATFORM_INSTAPAY_HANDLE": "someone@instapay",
    "WHATSAPP_ADDON_PRICE_PIASTERS": "19900",
    "SENTRY_ENVIRONMENT": "production",
}


def test_good_env_is_go():
    rows = pilot_check.evaluate(GOOD)
    assert all(r["ok"] for r in rows), [r for r in rows if not r["ok"]]


def test_empty_env_is_no_go_with_blockers():
    rows = pilot_check.evaluate({})
    blockers = [r for r in rows if not r["ok"] and r["level"] == "blocker"]
    assert len(blockers) >= 5


def test_dev_jwt_and_wildcard_cors_are_blockers():
    env = {**GOOD, "JWT_SECRET_KEY": pilot_check.DEV_JWT,
           "CORS_ALLOW_ORIGINS": "*"}
    bad = {r["name"] for r in pilot_check.evaluate(env) if not r["ok"]}
    assert any("JWT" in n for n in bad)
    assert any("CORS" in n for n in bad)


def test_health_body_must_report_sentry_and_production():
    rows = pilot_check.evaluate(
        GOOD, {"environment": "development",
               "integrations": {"sentry": False}})
    bad = [r for r in rows if not r["ok"] and r["level"] == "blocker"]
    assert len(bad) == 2
    rows = pilot_check.evaluate(
        GOOD, {"environment": "production",
               "integrations": {"sentry": True}})
    assert all(r["ok"] for r in rows)


def test_no_secret_value_in_output_rows():
    rows = pilot_check.evaluate(GOOD)
    blob = repr(rows)
    assert GOOD["JWT_SECRET_KEY"] not in blob
    assert GOOD["SENTRY_DSN"] not in blob
    assert "u:p@host" not in blob
