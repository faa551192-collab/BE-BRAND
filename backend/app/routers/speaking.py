"""Speaking tasks (Phase 21C).

Base path /api/v1/speaking-tasks. The organization is selected with
a required `?organization_id=` query parameter; it is a selector,
never an authority — membership in that organization is verified on
every call and a non-member gets a generic 403.

- POST /speaking-tasks: create a task (title, instructions, optional
  time limit) for one group. OWNER/ADMIN, the group's own teacher,
  or an assistant. Creating a task deactivates the previous active
  task in the same group — the teacher changes the task each time by
  creating a new one, and students always see exactly one current
  task per group.
- GET /speaking-tasks: staff see all in scope; students and parents
  see only ACTIVE tasks of their own groups.
- GET /speaking-tasks/{id}: one task.
- POST /speaking-tasks/{id}/submissions: a student submits (or
  re-submits while unreviewed) their TEXT response. STUDENT only.
  Voice recording is PARKED by the owner — submissions are text,
  not audio.
- GET /speaking-tasks/{id}/submissions: staff see every submission;
  PARENT only linked children; STUDENT only their own row.
- PATCH /speaking-tasks/{id}/submissions/{student_id}: the teacher
  reviews one submission (feedback + reviewed status). OWNER/ADMIN
  or the group's own teacher; a reviewed submission is final.
"""

import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict
from sqlalchemy.ext.asyncio import AsyncSession

from app import core as core_service
from app.auth import get_current_user
from app.db import get_session
from app.models import User

router = APIRouter(prefix="/speaking-tasks", tags=["speaking-tasks"])


# --- schemas ---------------------------------------------------------------

class SpeakingTaskCreateRequest(BaseModel):
    group_id: uuid.UUID
    title: str
    instructions: str | None = None
    time_limit_minutes: int | None = None


class SpeakingTaskOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    organization_id: uuid.UUID
    group_id: uuid.UUID
    group_name: str | None
    title: str
    instructions: str | None
    time_limit_minutes: int | None
    is_active: bool
    created_by: uuid.UUID
    created_at: datetime
    updated_at: datetime


class SpeakingTaskPage(BaseModel):
    items: list[SpeakingTaskOut]
    total: int
    page: int
    per_page: int


class SpeakingSubmitRequest(BaseModel):
    content: str


class SpeakingReviewRequest(BaseModel):
    feedback: str | None = None


class SpeakingSubmissionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    organization_id: uuid.UUID
    speaking_task_id: uuid.UUID
    task_title: str | None
    student_id: uuid.UUID
    student_name: str | None
    content: str
    status: str
    feedback: str | None
    reviewed_by: uuid.UUID | None
    reviewed_at: datetime | None
    created_at: datetime
    updated_at: datetime


class SpeakingSubmissionPage(BaseModel):
    items: list[SpeakingSubmissionOut]
    total: int
    page: int
    per_page: int


# --- endpoints -------------------------------------------------------------

@router.post("", response_model=SpeakingTaskOut, status_code=201)
async def create_task(
    payload: SpeakingTaskCreateRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    row = await core_service.create_speaking_task(
        session,
        user=user,
        organization_id=organization_id,
        group_id=payload.group_id,
        title=payload.title,
        instructions=payload.instructions,
        time_limit_minutes=payload.time_limit_minutes,
    )
    return SpeakingTaskOut(**row)


@router.get("", response_model=SpeakingTaskPage)
async def list_tasks(
    organization_id: uuid.UUID = Query(...),
    group_id: uuid.UUID | None = Query(None),
    active_only: bool = Query(False),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    items, total = await core_service.list_speaking_tasks(
        session,
        user=user,
        organization_id=organization_id,
        group_id=group_id,
        active_only=active_only,
        page=page,
        per_page=per_page,
    )
    return SpeakingTaskPage(
        items=[SpeakingTaskOut(**item) for item in items],
        total=total,
        page=page,
        per_page=per_page,
    )


@router.get("/{task_id}", response_model=SpeakingTaskOut)
async def get_task(
    task_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    row = await core_service.get_speaking_task(
        session,
        user=user,
        organization_id=organization_id,
        task_id=task_id,
    )
    return SpeakingTaskOut(**row)


@router.post(
    "/{task_id}/submissions",
    response_model=SpeakingSubmissionOut,
    status_code=201,
)
async def submit_task(
    task_id: uuid.UUID,
    payload: SpeakingSubmitRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    row = await core_service.submit_speaking(
        session,
        user=user,
        organization_id=organization_id,
        task_id=task_id,
        content=payload.content,
    )
    return SpeakingSubmissionOut(**row)


@router.get("/{task_id}/submissions", response_model=SpeakingSubmissionPage)
async def list_submissions(
    task_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    items, total = await core_service.list_speaking_submissions(
        session,
        user=user,
        organization_id=organization_id,
        task_id=task_id,
        page=page,
        per_page=per_page,
    )
    return SpeakingSubmissionPage(
        items=[SpeakingSubmissionOut(**item) for item in items],
        total=total,
        page=page,
        per_page=per_page,
    )


@router.patch(
    "/{task_id}/submissions/{student_id}",
    response_model=SpeakingSubmissionOut,
)
async def review_submission(
    task_id: uuid.UUID,
    student_id: uuid.UUID,
    payload: SpeakingReviewRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    row = await core_service.review_speaking_submission(
        session,
        user=user,
        organization_id=organization_id,
        task_id=task_id,
        student_id=student_id,
        feedback=payload.feedback,
    )
    return SpeakingSubmissionOut(**row)
