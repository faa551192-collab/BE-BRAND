"""Test setup for BE BRAND SaaS backend.

- Forces DATABASE_URL to the test database (bebrand_test) BEFORE any app
  module is imported, so the engine in app.db points at the test DB.
- .env is loaded manually (python-dotenv is not a dependency).
- Session fixture: drops everything, then applies the REAL Alembic migration
  (upgrade head) — tests run against the migrated schema, not create_all.
- Teardown: drops all tables.
"""

import asyncio
import os

import pytest
from alembic.config import Config

from alembic import command


def _load_env_file(path: str = ".env") -> None:
    if not os.path.exists(path):
        return
    for line in open(path, encoding="utf-8"):
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip())


# .env (local dev) or real env vars (CI) provide TEST_DATABASE_URL.
# This MUST run before app.config is imported: Settings reads the
# environment at instantiation, so overriding DATABASE_URL afterwards
# would leave the app pointed at the dev database — and the teardown
# below would then drop the dev DB's tables. (That is exactly what
# happened before this fix: tests ran on `bebrand` and wiped it.)
_load_env_file()
# Owner decision Dec 13, 2026: video upload is flag-disabled by
# default in production (VIDEO_UPLOAD_ENABLED). The test suite
# exercises the legacy upload path (watermark/stream/watch), so the
# TEST environment explicitly enables it here, before app.config is
# imported. Flag-off behavior is covered by
# tests/test_video_upload_flag.py, which monkeypatches the setting.
os.environ["VIDEO_UPLOAD_ENABLED"] = "true"
# Owner decision Dec 13, 2026: payments are ONLY Vodafone Cash +
# InstaPay; card/Paymob checkout is flag-disabled by default in
# production (CARD_PAYMENTS_ENABLED=false). The legacy Paymob
# suites exercise the dormant checkout/webhook path, so the TEST
# environment explicitly enables it here. Flag-off behavior
# (503 card_payments_disabled) is covered by
# tests/test_vodafone_instapay.py, which monkeypatches it off.
os.environ["CARD_PAYMENTS_ENABLED"] = "true"
_test_url = os.environ.get("TEST_DATABASE_URL")
if not _test_url:
    raise RuntimeError(
        "TEST_DATABASE_URL is required: the test suite drops and "
        "recreates every table, so it must never run against a "
        "development or production DATABASE_URL."
    )
from urllib.parse import urlparse as _urlparse

_test_db_name = (_urlparse(_test_url).path or "").lstrip("/").lower()
if "test" not in _test_db_name:
    raise RuntimeError(
        "TEST_DATABASE_URL must point at a database whose name "
        "contains 'test' (the suite drops all tables)."
    )
os.environ["DATABASE_URL"] = _test_url

from app.config import settings  # noqa: E402


def _alembic_config() -> Config:
    cfg = Config("alembic.ini")
    cfg.set_main_option("sqlalchemy.url", settings.database_url)
    return cfg


async def _table_names() -> set[str]:
    from sqlalchemy import text

    from app.db import engine

    async with engine.connect() as conn:
        rows = await conn.execute(
            text(
                "SELECT tablename FROM pg_tables "
                "WHERE schemaname = 'public' AND tablename NOT LIKE 'pg_%'"
            )
        )
        return {row[0] for row in rows}


@pytest.fixture(scope="session", autouse=True)
def _migrated_test_db():
    """Apply the real migration on a clean test DB, drop everything after."""
    # Phase B reliability: start from a CLEAN database. A previous run
    # killed mid-way (e.g. by a VM replacement) skips the teardown
    # below and leaves rows behind — including a SUPER_ADMIN, which
    # makes test_bootstrap_first_super_admin fail for the wrong reason
    # (that is exactly what happened in the first Phase B baseline
    # run: 1 failed, 225 passed, on pristine Phase 15 code). Dropping
    # first makes every run independent of leftover state.
    from sqlalchemy import text
    from sqlalchemy.ext.asyncio import create_async_engine

    from app.models import Base

    async def _drop_all():
        eng = create_async_engine(settings.database_url)
        async with eng.begin() as conn:
            await conn.run_sync(Base.metadata.drop_all)
            await conn.execute(text("DROP TABLE IF EXISTS alembic_version"))
        await eng.dispose()

    asyncio.run(_drop_all())
    command.upgrade(_alembic_config(), "head")
    yield
    # Teardown with a FRESH engine: the module engine's pool is bound to the
    # session event loop, which is closed by now.
    from sqlalchemy import text
    from sqlalchemy.ext.asyncio import create_async_engine

    from app.models import Base

    async def _drop():
        eng = create_async_engine(settings.database_url)
        async with eng.begin() as conn:
            await conn.run_sync(Base.metadata.drop_all)
            await conn.execute(text("DROP TABLE IF EXISTS alembic_version"))
        await eng.dispose()

    asyncio.run(_drop())


@pytest.fixture
async def session():
    from app.db import AsyncSessionLocal, engine
    from app.rls import clear_rls_context, set_platform_context
    from app.security import (
        reset_api_rate_limits,
        reset_operation_rate_limits,
    )

    # Phase 15 (RLS + rate limiting): every test starts from a clean
    # slate — no RLS context leaking from a previous test's pooled
    # connection, and empty rate-limit buckets. The fixture session
    # is bound to ONE connection for the whole test (see get_session:
    # an unbound session may switch pooled connections on commit and
    # lose the RLS context), and it runs under the PLATFORM sentinel
    # so the seeding helpers (which insert orgs/memberships/tenant
    # rows directly) keep working; HTTP requests use their own
    # sessions (get_session clears the context on close), and RLS
    # tests set their own context explicitly before asserting.
    # Teardown mirrors get_session: roll back unfinished work, clear
    # the context, COMMIT the clear (an uncommitted clear is reverted
    # by the close's rollback), then close.
    reset_operation_rate_limits()
    reset_api_rate_limits()
    async with engine.connect() as conn:
        s = AsyncSessionLocal(bind=conn)
        await set_platform_context(s)
        yield s
        try:
            await s.rollback()
        except Exception:
            pass
        await clear_rls_context(s)
        await s.commit()
        await s.close()
    reset_operation_rate_limits()
    reset_api_rate_limits()


# --- Phase B fix for CI run #197: non-superuser RLS test role --------
# The problem: in CI the DB user (POSTGRES_USER in the postgres:16
# image) IS a superuser, and a PostgreSQL superuser bypasses RLS even
# when FORCE ROW LEVEL SECURITY is on — so the RLS visibility tests
# passed locally (222/226 in CI, 4 RLS tests failed) because direct
# SQL saw every org's rows. Locally `bebrand` is NOT a superuser
# (rolsuper=f, rolbypassrls=f), so the same tests passed there.
# The RLS visibility tests therefore run their assertions through a
# dedicated NON-superuser role, so they prove RLS applies to an
# ordinary user exactly like the production app user.
#
# Creating a role needs CREATEROLE: in CI the connecting user is a
# superuser, so this fixture creates the role itself. Locally
# `bebrand` has no CREATEROLE, so the role is created once out-of-band
# by a superuser (one-liner, cluster-wide, survives DB drops):
#   sudo -u postgres psql -d bebrand_test -c "DO $$ BEGIN IF NOT EXISTS
#   (SELECT FROM pg_roles WHERE rolname='bebrand_rls_test') THEN CREATE
#   ROLE bebrand_rls_test LOGIN PASSWORD 'rls-test-only' NOSUPERUSER
#   NOCREATEDB NOCREATEROLE NOBYPASSRLS; END IF; END $$;"
# The password is a fixed TEST-ONLY credential for the ephemeral test
# database (same pattern as the CI-only `bebrand-ci` password already
# in .github/workflows/ci.yml) — never a production secret.
# If the role cannot be created and does not exist, the fixture
# returns None and the RLS tests SKIP with a clear message instead of
# passing vacuously or failing for the wrong reason.

RLS_TEST_ROLE = "bebrand_rls_test"
RLS_TEST_PASSWORD = "rls-test-only"


def _rls_test_url() -> str:
    """Connection URL for the non-superuser RLS test role, derived
    from the test database URL (same host/port/database, different
    credentials)."""
    from urllib.parse import quote, urlparse, urlunparse

    url = urlparse(settings.database_url)
    host = url.hostname or "localhost"
    port = f":{url.port}" if url.port else ""
    netloc = f"{RLS_TEST_ROLE}:{quote(RLS_TEST_PASSWORD, safe='')}@{host}{port}"
    return urlunparse((url.scheme, netloc, url.path, "", "", ""))


@pytest.fixture(scope="session")
def _rls_test_role_url(_migrated_test_db):
    """Ensure the non-superuser RLS test role exists and can SELECT
    tenant rows. Returns its connection URL, or None when the role
    cannot be created (operator must create it as superuser — see
    the comment above). Grants run every session: the connecting
    user owns the tables, so it can grant in both environments."""
    from sqlalchemy import text

    async def _setup():
        from sqlalchemy.ext.asyncio import create_async_engine

        eng = create_async_engine(settings.database_url)
        try:
            async with eng.begin() as conn:
                exists = await conn.scalar(
                    text("SELECT 1 FROM pg_roles WHERE rolname = :r"),
                    {"r": RLS_TEST_ROLE},
                )
                if not exists:
                    try:
                        # CREATE ROLE takes no bound parameters
                        # (utility statement), so the fixed test-only
                        # password is inlined; the role name is a
                        # constant, not user input.
                        await conn.execute(
                            text(
                                "CREATE ROLE bebrand_rls_test LOGIN "
                                "PASSWORD 'rls-test-only' NOSUPERUSER "
                                "NOCREATEDB NOCREATEROLE NOBYPASSRLS"
                            )
                        )
                    except Exception:
                        return None
                await conn.execute(
                    text("GRANT USAGE ON SCHEMA public TO bebrand_rls_test")
                )
                await conn.execute(
                    text(
                        "GRANT SELECT ON ALL TABLES IN SCHEMA public "
                        "TO bebrand_rls_test"
                    )
                )
                await conn.execute(
                    text(
                        "ALTER DEFAULT PRIVILEGES IN SCHEMA public "
                        "GRANT SELECT ON TABLES TO bebrand_rls_test"
                    )
                )
                return _rls_test_url()
        finally:
            await eng.dispose()

    return asyncio.run(_setup())
