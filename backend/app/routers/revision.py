"""Revision-quiz AI drafts (Phase 21C) — API for the teacher's
revision-quiz studio.

Base path /api/v1/revision-quizzes. The organization is selected
with a required `?organization_id=` query parameter; it is a
selector, never an authority — membership in that organization is
verified on every call and a non-member gets a generic 403.

- POST /revision-quizzes: create a draft from pasted lesson text.
  OWNER/ADMIN, the group's own teacher, or a grades-job assistant.
- GET /revision-quizzes: teacher-only list of drafts.
- GET /revision-quizzes/{id}: one draft WITH its questions.
- POST /revision-quizzes/{id}/generate: ask the AI to generate
  questions from the lesson text. HONEST LIMIT: no LLM provider
  key is configured, so this returns a clear 501
  (ai_generation_unavailable) and the draft waits in
  'awaiting_generation' — it NEVER returns faked questions.
- PUT /revision-quizzes/{id}/questions: the teacher reviews/edits
  the draft questions in the MCQ editor (same validation as the
  Phase 19 builder). Locked once published.
- POST /revision-quizzes/{id}/publish: publish the draft as a real
  'revision'/'mcq' exam — takeable in-app, auto-graded, results in
  the student file. Explicit teacher action only; nothing is ever
  auto-published.
- DELETE /revision-quizzes/{id}: delete an unpublished draft.

Drafts are TEACHER-ONLY: students and parents get a 403 on every
endpoint here — drafts hold lesson text and draft answers that must
never reach a student view. Students see the PUBLISHED quiz through
the normal exams flow (kind='revision').
"""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict, Field, PlainSerializer
from sqlalchemy.ext.asyncio import AsyncSession

from app import core as core_service
from app.auth import get_current_user
from app.db import get_session
from app.models import User
from app.routers.exams import (
    ExamOut,
    QuestionCreateRequest,
)

DecimalNumber = Annotated[
    Decimal,
    PlainSerializer(lambda v: float(v), return_type=float, when_used="json"),
]

router = APIRouter(prefix="/revision-quizzes", tags=["revision-quizzes"])


# --- schemas ---------------------------------------------------------------

class DraftCreateRequest(BaseModel):
    group_id: uuid.UUID | None = None
    title: str
    lesson_text: str
    total_marks: Decimal = Field(default=Decimal("10"), gt=0, max_digits=8, decimal_places=2)


class DraftQuestionOut(BaseModel):
    id: uuid.UUID
    draft_id: uuid.UUID
    position: int
    question_text: str
    options: list[str]
    # Teacher-only view: the correct answer IS included — the
    # teacher is reviewing/editing it. Students never see drafts.
    correct_option: int


class DraftOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    organization_id: uuid.UUID
    group_id: uuid.UUID | None
    group_name: str | None
    title: str
    lesson_text: str
    status: str
    total_marks: DecimalNumber
    published_exam_id: uuid.UUID | None
    question_count: int = 0
    created_by: uuid.UUID
    created_at: datetime
    updated_at: datetime


class DraftDetailOut(DraftOut):
    questions: list[DraftQuestionOut] = []


class DraftPage(BaseModel):
    items: list[DraftOut]
    total: int
    page: int
    per_page: int


class ReplaceDraftQuestionsRequest(BaseModel):
    questions: list[QuestionCreateRequest]


# --- endpoints -------------------------------------------------------------

@router.post("", response_model=DraftOut, status_code=201)
async def create_draft(
    payload: DraftCreateRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    draft = await core_service.create_revision_draft(
        session,
        user=user,
        organization_id=organization_id,
        group_id=payload.group_id,
        title=payload.title,
        lesson_text=payload.lesson_text,
        total_marks=payload.total_marks,
    )
    return DraftOut(**draft)


@router.get("", response_model=DraftPage)
async def list_drafts(
    organization_id: uuid.UUID = Query(...),
    group_id: uuid.UUID | None = Query(None),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    items, total = await core_service.list_revision_drafts(
        session,
        user=user,
        organization_id=organization_id,
        group_id=group_id,
        page=page,
        per_page=per_page,
    )
    return DraftPage(
        items=[DraftOut(**item) for item in items],
        total=total,
        page=page,
        per_page=per_page,
    )


@router.get("/{draft_id}", response_model=DraftDetailOut)
async def get_draft(
    draft_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    draft = await core_service.get_revision_draft(
        session,
        user=user,
        organization_id=organization_id,
        draft_id=draft_id,
    )
    questions = draft.pop("questions")
    return DraftDetailOut(
        **draft,
        questions=[DraftQuestionOut(**q) for q in questions],
    )


@router.post("/{draft_id}/generate", response_model=DraftOut)
async def generate_draft(
    draft_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Ask the AI to generate questions from the draft's lesson
    text. Without an LLM provider key this returns 501
    (ai_generation_unavailable) — an honest unavailable state, not
    faked questions. The draft is left in 'awaiting_generation' so
    the teacher can write the questions by hand and publish."""
    draft = await core_service.generate_revision_draft(
        session,
        user=user,
        organization_id=organization_id,
        draft_id=draft_id,
    )
    return DraftOut(**draft)


@router.put("/{draft_id}/questions", response_model=DraftDetailOut)
async def replace_draft_questions(
    draft_id: uuid.UUID,
    payload: ReplaceDraftQuestionsRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    draft = await core_service.replace_draft_questions(
        session,
        user=user,
        organization_id=organization_id,
        draft_id=draft_id,
        questions=[q.model_dump() for q in payload.questions],
    )
    questions = draft.pop("questions")
    return DraftDetailOut(
        **draft,
        questions=[DraftQuestionOut(**q) for q in questions],
    )


@router.post("/{draft_id}/publish", response_model=ExamOut, status_code=201)
async def publish_draft(
    draft_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Publish the draft as a real revision quiz (a 'revision'/'mcq'
    exam). Explicit teacher action only — nothing auto-publishes."""
    exam = await core_service.publish_revision_draft(
        session,
        user=user,
        organization_id=organization_id,
        draft_id=draft_id,
    )
    return ExamOut(**exam)


class DraftUpdateRequest(BaseModel):
    group_id: uuid.UUID | None = None
    title: str | None = None
    lesson_text: str | None = None
    total_marks: Decimal | None = Field(
        default=None, gt=0, max_digits=8, decimal_places=2
    )


@router.patch("/{draft_id}", response_model=DraftOut)
async def update_draft(
    draft_id: uuid.UUID,
    payload: DraftUpdateRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Phase 3.5 Batch C: edit a revision draft before publishing."""
    draft = await core_service.update_revision_draft(
        session, user=user, organization_id=organization_id,
        draft_id=draft_id,
        fields=payload.model_dump(include=payload.model_fields_set),
    )
    return DraftOut(**draft)


@router.delete("/{draft_id}")
async def delete_draft(
    draft_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    await core_service.delete_revision_draft(
        session,
        user=user,
        organization_id=organization_id,
        draft_id=draft_id,
    )
    return {"status": "ok"}
