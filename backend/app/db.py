"""Async SQLAlchemy engine + session factory (SQLAlchemy 2.0)."""

from collections.abc import AsyncIterator

from sqlalchemy.ext.asyncio import (
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.config import settings

engine = create_async_engine(settings.database_url, pool_pre_ping=True)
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
