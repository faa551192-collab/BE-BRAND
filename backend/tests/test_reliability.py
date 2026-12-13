"""Reliability tests (Phase B).

Covers: the health endpoint, JSON structured logs (JSON format, one
object per line) with a request_id (a unique ID per request) and no
sensitive data, Sentry (the error-reporting service) being OFF when no
DSN (the Sentry project's address/key) is set and ON with a dummy DSN,
and the real PostgreSQL backup + restore round-trip.
"""

import json
import logging
import os
import shutil
import subprocess
from pathlib import Path

import httpx
import pytest
from sqlalchemy import text

from app.config import settings
from app.logging_config import JsonFormatter
from app.main import app
from tests.helpers import (
    STRONG_PASSWORD,
    client,
    make_org,
    make_user,
    tokens_from_response,
    unique_email,
)

REPO_ROOT = Path(__file__).resolve().parents[2]
SENTINEL = "00000000-0000-0000-0000-000000000000"


# ---------------------------------------------------------------- health


async def test_health_includes_app_version(client):
    """GET /health answers 200 with status, app name and version."""
    response = await client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["app"] == "BE BRAND SaaS"
    assert body["version"] == settings.app_version


async def test_health_db_reports_connected(client):
    """GET /health/db answers 200 when the database is reachable."""
    response = await client.get("/health/db")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "connected"}


# ------------------------------------------------------------- JSON logs


class _ListHandler(logging.Handler):
    """A logging handler that keeps every formatted line in a list."""

    def __init__(self):
        super().__init__()
        self.lines: list[str] = []

    def emit(self, record):
        self.lines.append(self.format(record))


async def _capture_http_logs(client, request):
    """Run one request with a JSON handler on the HTTP logger; return
    the parsed JSON objects logged for it.

    NOTE: the logger is re-enabled here on purpose. Alembic's
    migration commands (test_db.py downgrades/upgrades mid-suite)
    call logging.config.fileConfig, whose default
    disable_existing_loggers=True sets disabled=True on every logger
    created so far — including "bebrand.http" — and it stays disabled
    for the rest of the session. Setting the level alone does NOT
    undo that (a disabled logger drops every record), so the handler
    would capture nothing. The real server is unaffected (its smoke
    check proves the JSON lines are emitted); this is only the test
    process's logger state.
    """
    handler = _ListHandler()
    handler.setFormatter(JsonFormatter())
    logger = logging.getLogger("bebrand.http")
    prev_level = logger.level
    prev_disabled = logger.disabled
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)
    logger.disabled = False
    try:
        response = await request(client)
    finally:
        logger.removeHandler(handler)
        logger.setLevel(prev_level)
        logger.disabled = prev_disabled
    return response, [json.loads(line) for line in handler.lines]


async def test_request_logs_are_json_with_request_id(client):
    """Every request logs one JSON line with a request_id."""
    response, logs = await _capture_http_logs(
        client, lambda c: c.get("/health")
    )
    assert response.status_code == 200
    completed = [log for log in logs if log.get("message") == "request completed"]
    assert len(completed) == 1
    log = completed[0]
    assert log["method"] == "GET"
    assert log["path"] == "/health"
    assert log["status_code"] == 200
    assert isinstance(log["duration_ms"], (int, float))
    assert log["duration_ms"] >= 0
    assert isinstance(log["request_id"], str) and len(log["request_id"]) > 0


async def test_request_id_header_is_echoed_and_honoured(client):
    """The response carries X-Request-ID; a client-supplied ID is
    kept instead of a fresh one."""
    first = await client.get("/health")
    assert first.headers.get("X-Request-ID")
    second = await client.get("/health", headers={"X-Request-ID": "phase-b-test-id"})
    assert second.headers.get("X-Request-ID") == "phase-b-test-id"
    # The echoed ID is the same one the JSON log records for that
    # request (traceability: log line and response agree).
    _, logs = await _capture_http_logs(
        client,
        lambda c: c.get("/health", headers={"X-Request-ID": "phase-b-trace-id"}),
    )
    completed = [log for log in logs if log.get("message") == "request completed"]
    assert completed and completed[0]["request_id"] == "phase-b-trace-id"


async def test_logs_never_contain_passwords_or_tokens(client, session):
    """A login request's logs must not contain the password or the
    token the login returns (no sensitive data in logs)."""
    email = unique_email("log-secret")
    user = await make_user(session, email=email)
    await session.commit()
    handler = _ListHandler()
    handler.setFormatter(JsonFormatter())
    logger = logging.getLogger("bebrand.http")
    prev_level = logger.level
    prev_disabled = logger.disabled
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)
    logger.disabled = False  # see _capture_http_logs (Alembic fileConfig)
    try:
        response = await client.post(
            "/api/v1/auth/login",
            json={"email": email, "password": STRONG_PASSWORD},
        )
    finally:
        logger.removeHandler(handler)
        logger.setLevel(prev_level)
        logger.disabled = prev_disabled
    assert response.status_code == 200
    # Phase 17 Step 8 (D-03): the token travels in a httpOnly cookie
    # now, never in the JSON body — read it from Set-Cookie.
    token = tokens_from_response(response)["access_token"]
    blob = "\n".join(handler.lines)
    assert STRONG_PASSWORD not in blob
    assert token not in blob
    assert "Bearer " not in blob
    for line in handler.lines:
        log = json.loads(line)
        assert "password" not in log
        assert "access_token" not in log
        assert "token" not in log


# ---------------------------------------------------------------- Sentry


def test_sentry_off_without_dsn():
    """Without a DSN the error tracker stays OFF and init never
    raises (the app must run normally with no Sentry project)."""
    from app.sentry_config import init_sentry, is_sentry_active

    assert init_sentry(None) is False
    assert init_sentry("") is False
    assert init_sentry("   ") is False
    assert is_sentry_active() is False


def test_sentry_on_with_dummy_dsn():
    """With a (dummy) DSN the tracker turns ON — proving the wiring
    works; a real DSN is still needed for live reporting."""
    import sentry_sdk

    from app.sentry_config import init_sentry, is_sentry_active

    try:
        assert init_sentry("https://public@o0.ingest.sentry.io/123", "test") is True
        assert is_sentry_active() is True
        assert sentry_sdk.get_client().dsn == "https://public@o0.ingest.sentry.io/123"
    finally:
        # Reset so later tests (and the app) run with Sentry OFF.
        sentry_sdk.init(dsn=None)
        assert is_sentry_active() is False


# --------------------------------------------------- backup and restore


def _db_url_for(database: str) -> str:
    """Same connection string as the test DB, but for `database`."""
    from urllib.parse import urlparse, urlunparse

    parts = urlparse(settings.database_url)
    return urlunparse(parts._replace(path=f"/{database}"))


async def _row_counts(url: str, tables: tuple[str, ...]) -> dict[str, int]:
    """Row counts per table with the platform sentinel set, so RLS
    (the row-level protection) lets the owner see every org's rows."""
    from sqlalchemy.ext.asyncio import create_async_engine

    engine = create_async_engine(url)
    try:
        async with engine.connect() as conn:
            await conn.execute(
                text(
                    "SELECT set_config('app.current_org_id', :sentinel, false)"
                ),
                {"sentinel": SENTINEL},
            )
            return {
                table: await conn.scalar(
                    text(f"SELECT count(*) FROM {table}")
                )
                for table in tables
            }
    finally:
        await engine.dispose()


async def test_backup_and_restore_round_trip(session):
    """Real backup + restore: dump the test DB, restore it into
    bebrand_restore_test, and prove the row counts match."""
    if shutil.which("pg_dump") is None or shutil.which("pg_restore") is None:
        pytest.skip("pg_dump/pg_restore not installed")
    if shutil.which("psql") is None or shutil.which("createdb") is None:
        pytest.skip("psql/createdb not installed")

    # Seed one org + one user so the counts are meaningful.
    await make_org(session, name="Backup Test Org")
    await make_user(session, email=unique_email("backup"))
    await session.commit()

    target = "bebrand_restore_test"
    env = {**os.environ, "DATABASE_URL": settings.database_url}
    tmp = Path(os.environ.get("TMPDIR", "/tmp")) / "bebrand-backup-test"
    tmp.mkdir(parents=True, exist_ok=True)
    try:
        # NOTE (Phase C fix for CI #213): the scripts are invoked through
        # `bash` on purpose — files uploaded to GitHub via the API lose
        # the executable bit, so direct execution fails there with
        # PermissionError. `bash script.sh` works with or without +x.
        backup = subprocess.run(
            ["bash", str(REPO_ROOT / "scripts" / "backup.sh"), str(tmp)],
            env=env,
            capture_output=True,
            text=True,
            timeout=180,
        )
        assert backup.returncode == 0, backup.stdout + backup.stderr
        dumps = list(tmp.glob("*.dump"))
        assert len(dumps) == 1, f"expected one dump, got: {dumps}"
        dump = dumps[0]
        # pg_dump's custom format starts with the magic bytes "PGDMP".
        assert dump.read_bytes()[:5] == b"PGDMP"

        # The app user cannot CREATE DATABASE (no CREATEDB), so the
        # target must exist; create it when possible, skip clearly
        # when the operator must create it once as superuser.
        exists = await session.scalar(
            text("SELECT count(*) FROM pg_database WHERE datname = :name"),
            {"name": target},
        )
        if not exists:
            created = subprocess.run(
                ["createdb", target],
                env=env,
                capture_output=True,
                text=True,
                timeout=30,
            )
            if created.returncode != 0:
                pytest.skip(
                    "cannot create bebrand_restore_test (no CREATEDB); "
                    "create it once as superuser: "
                    "sudo -u postgres psql -c "
                    '"CREATE DATABASE bebrand_restore_test OWNER bebrand;"'
                )

        restore = subprocess.run(
            ["bash", str(REPO_ROOT / "scripts" / "restore.sh"), str(dump), target],
            env=env,
            capture_output=True,
            text=True,
            timeout=180,
        )
        assert restore.returncode == 0, restore.stdout + restore.stderr
        assert "restore OK" in restore.stdout

        tables = ("users", "organizations", "students", "groups")
        source = await _row_counts(settings.database_url, tables)
        restored = await _row_counts(_db_url_for(target), tables)
        assert restored == source, f"source={source} restored={restored}"
        assert source["organizations"] >= 1  # the seeded org is there
    finally:
        for dump in tmp.glob("*.dump"):
            dump.unlink(missing_ok=True)


# ------------------------------------------- monitoring hardening (Dec 13)


async def test_health_reports_environment(client):
    """/health names the environment that answered, so an env var set
    on the wrong service is visible at a glance."""
    response = await client.get("/health")
    assert response.status_code == 200
    assert response.json()["environment"] == settings.app_environment


async def test_health_db_degraded_when_database_unreachable(client, monkeypatch):
    """Readiness fails HONESTLY: 503 degraded, no internals leaked,
    when the database cannot be reached (was: unhandled 500)."""
    import app.main as main_module

    class _BrokenEngine:
        def connect(self):
            raise ConnectionError(
                "postgresql://bebrand:secretpw@db.internal:5432/bebrand"
            )

    monkeypatch.setattr(main_module, "engine", _BrokenEngine())
    response = await client.get("/health/db")
    assert response.status_code == 503
    assert response.json() == {"status": "degraded", "database": "unreachable"}
    assert "secretpw" not in response.text
    assert "db.internal" not in response.text


def test_sentry_bad_dsn_fails_loudly_without_leaking_dsn(caplog):
    """A malformed DSN must not silently disable error tracking:
    init returns False, logs a warning, and the DSN value itself
    never appears in the log."""
    from app.sentry_config import init_sentry, is_sentry_active

    bad_dsn = "not-a-dsn-secretvalue"
    # Alembic fileConfig disables existing loggers mid-suite (see
    # _capture_http_logs note) — re-enable ours before capturing.
    logging.getLogger("bebrand.sentry").disabled = False
    with caplog.at_level(logging.WARNING, logger="bebrand.sentry"):
        assert init_sentry(bad_dsn) is False
    assert is_sentry_active() is False
    assert "FAILED" in caplog.text
    assert bad_dsn not in caplog.text


async def test_backup_retention_prunes_only_old_own_dumps(session, tmp_path):
    """BACKUP_KEEP_DAYS prunes the script's own old dumps after a
    verified backup; other files and fresh dumps survive."""
    if shutil.which("pg_dump") is None:
        pytest.skip("pg_dump not installed")
    import time

    old_dump = tmp_path / "bebrand-20200101-000000.dump"
    old_dump.write_bytes(b"old")
    other_file = tmp_path / "keep-me.txt"
    other_file.write_text("not a dump")
    long_ago = time.time() - 30 * 24 * 3600
    os.utime(old_dump, (long_ago, long_ago))
    os.utime(other_file, (long_ago, long_ago))

    env = {
        **os.environ,
        "DATABASE_URL": settings.database_url,
        "BACKUP_KEEP_DAYS": "14",
    }
    backup = subprocess.run(
        ["bash", str(REPO_ROOT / "scripts" / "backup.sh"), str(tmp_path)],
        env=env,
        capture_output=True,
        text=True,
        timeout=180,
    )
    assert backup.returncode == 0, backup.stdout + backup.stderr
    assert "retention: pruned 1" in backup.stdout
    assert not old_dump.exists()
    assert other_file.exists()
    fresh = [p for p in tmp_path.glob("bebrand-*.dump")]
    assert len(fresh) == 1  # today's verified dump
