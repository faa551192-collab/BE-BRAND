"""Exams & grades endpoints (Phase 8) — API_SPECIFICATION.md §2 (Exams &
grades) and RBAC_MATRIX.md.

Base path /api/v1/exams. The organization is selected with a required
`?organization_id=` query parameter; it is a selector, never an
authority — membership in that organization is verified on every call
(SEC-AUTHZ-03) and a non-member gets a generic 403.

- POST /exams: create an exam (group exam, or org-wide when group_id
  is null). OWNER/ADMIN or the group's own teacher.
- GET /exams: owner-scope read, filterable by group_id.
- GET /exams/summary: per-student grade summary (per-exam marks and
  percentage plus overall totals and average percentage).
- GET /exams/{id}: one exam.
- POST /exams/{id}/results: bulk grade entry, one transaction — one bad
  row rejects the whole submission; re-entry updates instead of
  duplicating. OWNER/ADMIN or the group's own teacher (assistants may
  NOT enter grades).
- GET /exams/{id}/results: owner-scope read of one exam's results.
- PATCH /exams/{id}/results/{student_id}: correct one result.
  OWNER/ADMIN or the group's own teacher.
- GET /students/{id}/results: one student's results across all exams
  (registered on a second router with the /students prefix).

`/summary` is registered before `/{exam_id}` so the literal segment is
never parsed as an exam id. Marks are NUMERIC(8,2) — money is integer
piasters, marks keep NUMERIC per the merged Phase 2 decision.

Note: the API spec defines no PATCH/DELETE for the exam itself (and the
RBAC matrix has no update/delete exam rows), so none is added — an
exam's mutable content is its grades, corrected through the results
endpoints.
"""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict, Field, PlainSerializer
from sqlalchemy.ext.asyncio import AsyncSession

from app import core as core_service
from app.auth import get_current_user
from app.db import get_session
from app.models import User

# Marks are NUMERIC(8,2) in the database. In JSON they are returned as
# numbers (float), not strings: a 2-decimal value round-trips exactly
# through float's shortest repr (8.5 -> 8.5, 9.00 -> 9.0).
DecimalNumber = Annotated[
    Decimal,
    PlainSerializer(lambda v: float(v), return_type=float, when_used="json"),
]

router = APIRouter(prefix="/exams", tags=["exams"])
student_router = APIRouter(prefix="/students", tags=["exams"])


# --- schemas ---------------------------------------------------------------

class QuestionCreateRequest(BaseModel):
    question_text: str
    options: list[str]
    correct_option: int


class ExamCreateRequest(BaseModel):
    group_id: uuid.UUID | None = None
    title: str
    total_marks: Decimal = Field(gt=0, max_digits=8, decimal_places=2)
    exam_date: date | None = None
    # Phase 19: 'manual' (default), 'forms' (Google Forms link),
    # 'mcq' (built-in MCQ builder with questions).
    mode: str = "manual"
    forms_url: str | None = None
    questions: list[QuestionCreateRequest] | None = None
    # Phase 21C: 'exam' (regular, default) or 'revision' (a revision
    # quiz — same builder, same take + auto-grade flow).
    kind: str = "exam"
    time_limit_minutes: int | None = None
    # Phase 3.5 Batch B lifecycle; default published = old behavior.
    status: str = "published"


class ExamStatusRequest(BaseModel):
    status: str
    exam_date: date | None = None


class ExamOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    organization_id: uuid.UUID
    group_id: uuid.UUID | None
    group_name: str | None
    title: str
    total_marks: DecimalNumber
    exam_date: date | None
    # Phase 19: two modes alongside manual grade entry.
    mode: str = "manual"
    forms_url: str | None = None
    question_count: int = 0
    # Phase 21C: 'exam' (regular) or 'revision' (revision quiz).
    kind: str = "exam"
    status: Literal["draft", "published", "scheduled"] = "published"
    available: bool = True
    time_limit_minutes: int | None = None
    created_at: datetime
    updated_at: datetime


class QuestionOut(BaseModel):
    id: uuid.UUID
    exam_id: uuid.UUID
    position: int
    question_text: str
    options: list[str]
    # The correct answer: present on the teacher view, None on the
    # student take view (students must never see it).
    correct_option: int | None = None


class QuestionsPage(BaseModel):
    exam_id: uuid.UUID
    title: str
    questions: list[QuestionOut]


class ReplaceQuestionsRequest(BaseModel):
    questions: list[QuestionCreateRequest]


class TakeQuestionOut(BaseModel):
    """One question on the student take view — no ``correct_option``
    field at all, so the answer can never leak through a null."""

    id: uuid.UUID
    exam_id: uuid.UUID
    position: int
    question_text: str
    options: list[str]


class TakeOut(BaseModel):
    exam_id: uuid.UUID
    title: str
    total_marks: DecimalNumber
    group_id: uuid.UUID | None
    group_name: str | None
    questions: list[TakeQuestionOut]
    submitted: bool
    previous_answers: dict[str, int]
    marks: DecimalNumber | None
    percentage: float | None
    time_limit_minutes: int | None = None
    deadline_at: datetime | None = None
    attempt_status: str = "not_started"
    submitted_at: datetime | None = None


class AnswerSubmitRequest(BaseModel):
    question_id: uuid.UUID
    selected_option: int


class SubmitRequest(BaseModel):
    answers: list[AnswerSubmitRequest]
    # Phase 23B (§23.7): opaque client device id; stored only as a
    # SHA-256 hash, used solely for same-device cheating FLAGS.
    device_fingerprint: str | None = None


class SubmitOut(BaseModel):
    exam_id: uuid.UUID
    student_id: uuid.UUID
    marks: DecimalNumber
    total_marks: DecimalNumber
    percentage: float | None
    correct_count: int
    total_questions: int


class ExamPage(BaseModel):
    items: list[ExamOut]
    total: int
    page: int
    per_page: int


class GradeItemRequest(BaseModel):
    student_id: uuid.UUID
    marks: Decimal = Field(ge=0, max_digits=8, decimal_places=2)


class BulkResultsRequest(BaseModel):
    results: list[GradeItemRequest]


class ResultUpdateRequest(BaseModel):
    marks: Decimal = Field(ge=0, max_digits=8, decimal_places=2)


class ExamResultOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    organization_id: uuid.UUID
    exam_id: uuid.UUID
    student_id: uuid.UUID
    student_name: str | None
    marks: DecimalNumber
    total_marks: DecimalNumber
    percentage: float | None
    exam_date: date | None
    created_at: datetime
    updated_at: datetime


class ExamResultPage(BaseModel):
    items: list[ExamResultOut]
    total: int
    page: int
    per_page: int


class StudentResultOut(BaseModel):
    id: uuid.UUID
    organization_id: uuid.UUID
    exam_id: uuid.UUID
    exam_title: str
    student_id: uuid.UUID
    student_name: str | None
    marks: DecimalNumber
    total_marks: DecimalNumber
    percentage: float | None
    exam_date: date | None
    created_at: datetime
    updated_at: datetime


class StudentResultPage(BaseModel):
    items: list[StudentResultOut]
    total: int
    page: int
    per_page: int


class GradeSummaryExamRow(BaseModel):
    exam_id: uuid.UUID
    title: str
    exam_date: date | None
    total_marks: DecimalNumber
    marks: DecimalNumber
    percentage: float | None


class GradeSummaryRow(BaseModel):
    student_id: uuid.UUID
    full_name: str
    grade_level: str
    exams_taken: int
    total_marks: DecimalNumber
    total_obtained: DecimalNumber
    average_percentage: float | None
    exams: list[GradeSummaryExamRow]


class GradeSummaryPage(BaseModel):
    items: list[GradeSummaryRow]
    total: int
    page: int
    per_page: int


# --- exam endpoints ---------------------------------------------------------

@router.post("", response_model=ExamOut, status_code=201)
async def create_exam(
    payload: ExamCreateRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    exam = await core_service.create_exam(
        session,
        user=user,
        organization_id=organization_id,
        group_id=payload.group_id,
        title=payload.title,
        total_marks=payload.total_marks,
        exam_date=payload.exam_date,
        mode=payload.mode,
        forms_url=payload.forms_url,
        questions=(
            [q.model_dump() for q in payload.questions]
            if payload.questions is not None
            else None
        ),
        kind=payload.kind,
        time_limit_minutes=payload.time_limit_minutes,
        status=payload.status,
    )
    return ExamOut(**exam)


class ExamUpdateRequest(BaseModel):
    title: str | None = None
    total_marks: Decimal | None = Field(
        default=None, gt=0, max_digits=8, decimal_places=2
    )
    group_id: uuid.UUID | None = None
    exam_date: date | None = None
    mode: str | None = None
    forms_url: str | None = None
    time_limit_minutes: int | None = None


@router.patch("/{exam_id}", response_model=ExamOut)
async def update_exam(
    exam_id: uuid.UUID,
    payload: ExamUpdateRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Phase 3.5 Batch C: edit exam fields. Only fields present in
    the request change (model_fields_set), so exam_date/group can
    be cleared explicitly without touching the rest."""
    exam = await core_service.update_exam(
        session, user=user, organization_id=organization_id,
        exam_id=exam_id,
        fields=payload.model_dump(include=payload.model_fields_set),
    )
    return ExamOut(**exam)


@router.patch("/{exam_id}/status", response_model=ExamOut)
async def set_exam_status(
    exam_id: uuid.UUID,
    payload: ExamStatusRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Lifecycle transition: draft / published / scheduled."""
    exam = await core_service.set_exam_status(
        session, user=user, organization_id=organization_id,
        exam_id=exam_id, status=payload.status,
        exam_date=payload.exam_date,
    )
    return ExamOut(**exam)


@router.get("", response_model=ExamPage)
async def list_exams(
    organization_id: uuid.UUID = Query(...),
    group_id: uuid.UUID | None = Query(None),
    kind: str | None = Query(None),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    items, total = await core_service.list_exams(
        session,
        user=user,
        organization_id=organization_id,
        group_id=group_id,
        kind=kind,
        page=page,
        per_page=per_page,
    )
    return ExamPage(
        items=[ExamOut(**item) for item in items],
        total=total,
        page=page,
        per_page=per_page,
    )


@router.get("/summary", response_model=GradeSummaryPage)
async def grades_summary(
    organization_id: uuid.UUID = Query(...),
    group_id: uuid.UUID | None = Query(None),
    student_id: uuid.UUID | None = Query(None),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    items, total = await core_service.grades_summary(
        session,
        user=user,
        organization_id=organization_id,
        group_id=group_id,
        student_id=student_id,
        page=page,
        per_page=per_page,
    )
    return GradeSummaryPage(
        items=[GradeSummaryRow(**item) for item in items],
        total=total,
        page=page,
        per_page=per_page,
    )


@router.get("/{exam_id}", response_model=ExamOut)
async def get_exam(
    exam_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    exam = await core_service.get_exam(
        session,
        user=user,
        organization_id=organization_id,
        exam_id=exam_id,
    )
    return ExamOut(**exam)


# --- built-in MCQ exams (Phase 19) -----------------------------------------

@router.get("/{exam_id}/questions", response_model=QuestionsPage)
async def get_exam_questions(
    exam_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Teacher view of a built-in MCQ exam's questions WITH the
    correct answers, for review. Students must never call this —
    they take the exam through GET /{exam_id}/take."""
    page = await core_service.get_exam_questions(
        session,
        user=user,
        organization_id=organization_id,
        exam_id=exam_id,
    )
    return QuestionsPage(**page)


@router.put("/{exam_id}/questions", response_model=QuestionsPage)
async def replace_exam_questions(
    exam_id: uuid.UUID,
    payload: ReplaceQuestionsRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Replace all questions of a built-in MCQ exam. Locked once any
    student has submitted an answer or any result exists."""
    page = await core_service.replace_exam_questions(
        session,
        user=user,
        organization_id=organization_id,
        exam_id=exam_id,
        questions=[q.model_dump() for q in payload.questions],
    )
    return QuestionsPage(**page)


@router.get("/{exam_id}/take", response_model=TakeOut)
async def get_exam_take(
    exam_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Student view of a built-in MCQ exam: questions WITHOUT the
    correct answers, plus their own submission state."""
    take = await core_service.get_exam_take(
        session,
        user=user,
        organization_id=organization_id,
        exam_id=exam_id,
    )
    return TakeOut(**take)


@router.post("/{exam_id}/submit", response_model=SubmitOut)
async def submit_exam(
    exam_id: uuid.UUID,
    payload: SubmitRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """A student submits their answers to a built-in MCQ exam. The
    exam is auto-graded immediately and the marks land in the
    student's file. Every question must be answered."""
    result = await core_service.submit_exam(
        session,
        user=user,
        organization_id=organization_id,
        exam_id=exam_id,
        answers=[a.model_dump() for a in payload.answers],
        device_fingerprint=payload.device_fingerprint,
    )
    return SubmitOut(**result)


@router.post(
    "/{exam_id}/results", response_model=list[ExamResultOut], status_code=201
)
async def record_results(
    exam_id: uuid.UUID,
    payload: BulkResultsRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    rows = await core_service.record_results(
        session,
        user=user,
        organization_id=organization_id,
        exam_id=exam_id,
        results=[
            {"student_id": item.student_id, "marks": item.marks}
            for item in payload.results
        ],
    )
    return [ExamResultOut(**row) for row in rows]


@router.get("/{exam_id}/results", response_model=ExamResultPage)
async def list_results(
    exam_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    items, total = await core_service.list_results(
        session,
        user=user,
        organization_id=organization_id,
        exam_id=exam_id,
        page=page,
        per_page=per_page,
    )
    return ExamResultPage(
        items=[ExamResultOut(**item) for item in items],
        total=total,
        page=page,
        per_page=per_page,
    )


@router.patch(
    "/{exam_id}/results/{student_id}", response_model=ExamResultOut
)
async def update_result(
    exam_id: uuid.UUID,
    student_id: uuid.UUID,
    payload: ResultUpdateRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    row = await core_service.update_result(
        session,
        user=user,
        organization_id=organization_id,
        exam_id=exam_id,
        student_id=student_id,
        marks=payload.marks,
    )
    return ExamResultOut(**row)


# --- one student's results (under /students) -------------------------------

@student_router.get(
    "/{student_id}/results", response_model=StudentResultPage
)
async def list_student_results(
    student_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    items, total = await core_service.list_student_results(
        session,
        user=user,
        organization_id=organization_id,
        student_id=student_id,
        page=page,
        per_page=per_page,
    )
    return StudentResultPage(
        items=[StudentResultOut(**item) for item in items],
        total=total,
        page=page,
        per_page=per_page,
    )
