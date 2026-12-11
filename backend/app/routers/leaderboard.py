"""Leaderboard (Phase 21C) — "بطل الأسبوع" / top students.

Base path /api/v1/leaderboard. The organization is selected with a
required `?organization_id=` query parameter; it is a selector,
never an authority — membership in that organization is verified on
every call and a non-member gets a generic 403.

- GET /leaderboard: the computed board for the last ``days`` days
  (default 7 — hero of the week). Points come ONLY from real
  records — attendance (present 2 / late 1), homework submitted on
  time (3) or late (1), exam/quiz results (round(percentage/10)),
  speaking submissions (3). NO stored points, NO manual awards:
  the board is computed from the source records on every read.
  Students see only the top 3 (or top 10 when the teacher turns
  the top-3-only toggle off) plus their own points/rank — never a
  full ranking. When the teacher hides the board, students and
  parents get a 403; staff still see it (visible=false).
- GET /leaderboard/settings: the org's visibility settings (any
  member may read them).
- PATCH /leaderboard/settings: the teacher controls the board —
  show/hide, top-3 only on/off. OWNER/ADMIN or any teacher.
"""

import uuid

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app import core as core_service
from app.auth import get_current_user
from app.db import get_session
from app.models import User

router = APIRouter(prefix="/leaderboard", tags=["leaderboard"])


# --- schemas ---------------------------------------------------------------

class LeaderboardEntryOut(BaseModel):
    rank: int
    student_id: uuid.UUID
    full_name: str
    points: int
    attendance_points: int
    homework_points: int
    exam_points: int
    speaking_points: int


class LeaderboardMeOut(BaseModel):
    student_id: uuid.UUID
    points: int
    rank: int | None


class LeaderboardOut(BaseModel):
    organization_id: uuid.UUID
    group_id: uuid.UUID | None
    group_name: str | None
    days: int
    visible: bool
    top_only: bool
    entries: list[LeaderboardEntryOut]
    me: LeaderboardMeOut | None


class LeaderboardSettingsOut(BaseModel):
    organization_id: uuid.UUID
    leaderboard_visible: bool
    leaderboard_top_only: bool


class LeaderboardSettingsUpdate(BaseModel):
    leaderboard_visible: bool | None = None
    leaderboard_top_only: bool | None = None


# --- endpoints -------------------------------------------------------------

@router.get("", response_model=LeaderboardOut)
async def get_leaderboard(
    organization_id: uuid.UUID = Query(...),
    group_id: uuid.UUID | None = Query(None),
    days: int = Query(7, ge=1, le=90),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    board = await core_service.get_leaderboard(
        session,
        user=user,
        organization_id=organization_id,
        group_id=group_id,
        days=days,
    )
    return LeaderboardOut(**board)


@router.get("/settings", response_model=LeaderboardSettingsOut)
async def get_settings(
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    settings = await core_service.get_leaderboard_settings(
        session,
        user=user,
        organization_id=organization_id,
    )
    return LeaderboardSettingsOut(**settings)


@router.patch("/settings", response_model=LeaderboardSettingsOut)
async def update_settings(
    payload: LeaderboardSettingsUpdate,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    settings = await core_service.update_leaderboard_settings(
        session,
        user=user,
        organization_id=organization_id,
        leaderboard_visible=payload.leaderboard_visible,
        leaderboard_top_only=payload.leaderboard_top_only,
    )
    return LeaderboardSettingsOut(**settings)
