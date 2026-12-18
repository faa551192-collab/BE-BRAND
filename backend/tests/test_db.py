"""Database connection + migration tests (Phase 3 foundation).

These run against the REAL PostgreSQL test database (bebrand_test),
migrated with the real Alembic migration — not SQLite, not mocks.
"""

import asyncio

from sqlalchemy import text

from alembic import command
from tests.conftest import _alembic_config, _table_names

EXPECTED_TABLES = {
    "organizations",
    "users",
    "organization_memberships",
    "students",
    "guardian_links",
    "groups",
    "group_enrollments",
    "attendance_records",
    "exams",
    "exam_results",
    "homework",
    "homework_submissions",
    "fees",
    "payments",
    "audit_logs",
    "refresh_tokens",
    "password_resets",
}


async def test_db_connection():
    from app.db import engine

    async with engine.connect() as conn:
        result = await conn.execute(text("SELECT 1"))
        assert result.scalar_one() == 1


async def test_all_tables_exist_after_migration():
    tables = await _table_names()
    assert tables >= EXPECTED_TABLES, (
        f"missing tables: {EXPECTED_TABLES - tables}"
    )


async def test_migration_downgrade_and_upgrade():
    """Alembic applies cleanly down (base) and back up (head).

    Runs the alembic commands in a worker thread: env.py calls
    asyncio.run() internally, which cannot run inside the session loop.
    """
    await asyncio.to_thread(command.downgrade, _alembic_config(), "base")
    tables_after_down = await _table_names()
    assert not (EXPECTED_TABLES & tables_after_down), (
        f"tables still present after downgrade: {EXPECTED_TABLES & tables_after_down}"
    )
    await asyncio.to_thread(command.upgrade, _alembic_config(), "head")
    tables_after_up = await _table_names()
    assert tables_after_up >= EXPECTED_TABLES, (
        f"missing tables after re-upgrade: {EXPECTED_TABLES - tables_after_up}"
    )
