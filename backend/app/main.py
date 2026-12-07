"""FastAPI application — Phase 3 foundation.

Only a health endpoint exists here. Auth, organizations, students, groups,
finance, etc. are built in Phases 4+ on top of this foundation.
"""

from fastapi import FastAPI
from sqlalchemy import text

from app.config import settings
from app.db import engine

app = FastAPI(title=settings.app_name, debug=settings.debug)


@app.get("/health")
async def health() -> dict:
    return {"status": "ok", "app": settings.app_name}


@app.get("/health/db")
async def health_db() -> dict:
    async with engine.connect() as conn:
        await conn.execute(text("SELECT 1"))
    return {"status": "ok", "database": "connected"}
