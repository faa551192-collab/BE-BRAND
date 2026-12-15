"""Global search endpoint (mono identity, Dec 15) — GET /api/v1/search.

Students + groups in one call for the home search bar.
organization_id is a selector; membership + per-role scoping are
enforced in app/discovery.py (same scope as the students/groups
list endpoints). Fee status only, never amounts or group prices.
"""

import uuid

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app import discovery as discovery_service
from app.auth import get_current_user
from app.db import get_session
from app.models import User

router = APIRouter(prefix="/search", tags=["search"])


class SearchStudentOut(BaseModel):
    id: uuid.UUID
    full_name: str
    grade_level: str
    code: str | None
    photo_url: str | None
    fee_status: str


class SearchGroupScheduleOut(BaseModel):
    weekday: int
    start_time: str
    end_time: str | None


class SearchGroupOut(BaseModel):
    id: uuid.UUID
    name: str
    grade_level: str
    student_count: int
    schedules: list[SearchGroupScheduleOut]


class SearchOut(BaseModel):
    q: str
    students: list[SearchStudentOut]
    groups: list[SearchGroupOut]


@router.get("", response_model=SearchOut)
async def global_search(
    organization_id: uuid.UUID = Query(...),
    q: str | None = Query(None, max_length=100),
    limit: int = Query(10, ge=1, le=25),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Search students (name or code, Arabic-variant-insensitive)
    and groups (name) together. ``limit`` caps each list. An empty
    ``q`` returns empty lists."""
    result = await discovery_service.global_search(
        session,
        user=user,
        organization_id=organization_id,
        q=q,
        limit=limit,
    )
    return SearchOut(**result)
