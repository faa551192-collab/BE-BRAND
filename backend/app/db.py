"""Async SQLAlchemy engine + session factory (SQLAlchemy 2.0)."""

import json
from collections.abc import AsyncIterator

from sqlalchemy.ext.asyncio import (
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.config import settings

# Pool sizing (Fix Round 3, BRAIN_SPEC_02 item 04): the audit load
# probe (50 concurrent, in-process) hit the SQLAlchemy default
# ceiling (pool_size=5 + max_overflow=10 = 15 connections) at
# p95 1280ms. 10 + 20 = 30 connections doubles headroom for a
# single API replica while staying far under PostgreSQL's default
# max_connections=100 even with the worker alongside. pool_timeout
# 10s fails fast instead of queueing 30s; pool_recycle 30min drops
# connections a proxy/Railway may have silently closed.
# statement_timeout 30s (session-level via asyncpg server_settings)
# caps a runaway query instead of holding a pooled connection.
engine = create_async_engine(
    settings.database_url,
    # Arabic JSONB values (e.g. audit details with an Arabic org name)
    # must travel as raw UTF-8, not \uXXXX escapes: PostgreSQL rejects
    # unicode escapes it cannot translate to the server encoding
    # ("unsupported Unicode escape sequence", found Dec 16 break-system
    # seeding: creating an org with an Arabic name returned 500).
    json_serializer=lambda obj: json.dumps(obj, ensure_ascii=False),
    pool_pre_ping=True,
    pool_size=10,
    max_overflow=20,
    pool_timeout=10,
    pool_recycle=1800,
    connect_args={"server_settings": {"statement_timeout": "30000"}},
)
AsyncSessionLocal = async_sessionmaker(
    engine, class_=AsyncSession, expire_on_commit=False
)


async def get_session() -> AsyncIterator[AsyncSession]:
    # Phase 15 (RLS): the RLS context (app.current_org_id /
    # app.current_user_id) is a SESSION-LEVEL setting on one database
    # connection, so two rules apply:
    #
    # 1. One connection per request. An AsyncSession releases its
    #    pooled connection on every commit and may check out a
    #    DIFFERENT one for the next transaction — which would lose
    #    the context mid-request. Binding the session to a single
    #    connection for the whole request prevents that.
    #
    # 2. The context must be cleared in a COMMITTED transaction.
    #    `set_config(..., false)` inside a transaction is reverted
    #    when that transaction rolls back — and `session.close()`
    #    rolls back any open transaction. So the finally first rolls
    #    back any unfinished work, then clears the context, then
    #    COMMITS the clear, so the connection returns to the pool
    #    with an empty context. Without the commit, a pooled
    #    connection keeps the previous request's organization
    #    (verified by tests/test_rls.py::test_pool_hygiene_after_
    #    session_close). Best-effort: a failed reset must never
    #    break the response.
    async with engine.connect() as conn:
        # AsyncSessionLocal (not plain AsyncSession): the sessionmaker
        # carries expire_on_commit=False — a plain AsyncSession would
        # expire ORM attributes on every commit and break attribute
        # access after a mid-request commit (MissingGreenlet).
        session = AsyncSessionLocal(bind=conn)
        try:
            yield session
        finally:
            try:
                await session.rollback()
            except Exception:
                pass
            try:
                from app.rls import clear_rls_context

                await clear_rls_context(session)
                await session.commit()
            except Exception:
                pass
            await session.close()
