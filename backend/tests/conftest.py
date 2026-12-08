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
from alembic import command
from alembic.config import Config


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
_test_url = os.environ.get("TEST_DATABASE_URL")
if _test_url:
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
    from app.db import AsyncSessionLocal

    async with AsyncSessionLocal() as s:
        yield s
