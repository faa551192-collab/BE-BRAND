"""Homework endpoints (Phase 17 Step 7, D-06) — API_SPECIFICATION.md
§2 (Homework) and RBAC_MATRIX.md.

Base path /api/v1/homework. The organization is selected with a
required `?organization_id=` query parameter; it is a selector, never
an authority — membership in that organization is verified on every
call (SEC-AUTHZ-03) and a non-member gets a generic 403.

- POST /homework: create a homework for one group. OWNER/ADMIN, the
  group's own teacher, or an assistant (spec: TEACHER/ASSISTANT own
  groups; no assistant↔group link exists, so assistants create
  org-wide — the Phase 6 scope clarification, as with attendance).
- GET /homework: owner-scope read, filterable by group_id.
- GET /homework/{id}: one homework.
- PATCH /homework/{id}: update title/description/due_date/
  total_marks. OWNER/ADMIN or the group's own teacher. (Added in this
  step — the spec defines no update; without it a typo in a homework
  could only be fixed by deleting and recreating it.)
- DELETE /homework/{id}: delete with its submissions, one
  transaction. OWNER/ADMIN or the group's own teacher. (Added in
  this step, same reason as PATCH.)
- POST /homework/{id}/submissions: a student submits (or re-submits
  while ungraded) their own answer. STUDENT only.
- GET /homework/{id}/submissions: owner-scope read of the
  submissions. (Added in this step — the spec defines grading but no
  way to read what was submitted.)
- PATCH /homework/{id}/submissions/{student_id}: grade one
  submission (grade + optional feedback). OWNER/ADMIN or the group's
  own teacher; the submission must already exist (404, not an
  upsert — the exam-result pattern).

A homework always belongs to exactly one group (group_id NOT NULL),
and the group carries branch_id (Phase 17 Step 2) — so the group
scope check IS the branch check: a teacher of branch A's group
cannot create, grade or delete homework for branch B's group.
"""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, Depends, File, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict, Field, PlainSerializer
from sqlalchemy.ext.asyncio import AsyncSession

from app import core as core_service
from app.auth import get_current_user
from app.db import get_session
from app.models import User

# Marks are NUMERIC(8,2) in the database. In JSON they are returned as
# numbers (float), not strings — the same DecimalNumber as exams.py.
DecimalNumber = Annotated[
    Decimal,
    PlainSerializer(lambda v: float(v), return_type=float, when_used="json"),
]

router = APIRouter(prefix="/homework", tags=["homework"])


# --- schemas ---------------------------------------------------------------

class HomeworkCreateRequest(BaseModel):
    group_id: uuid.UUID
    title: str
    description: str | None = None
    due_date: date | None = None
    # First-run journey: marking is pass/fail (owner spec Dec 12),
    # so forcing a new teacher to invent a marks total before their
    # first homework is pure friction. Default 10; explicit values
    # (including invalid ones -> 422) behave exactly as before.
    total_marks: Decimal = Field(
        default=Decimal("10"), gt=0, max_digits=8, decimal_places=2
    )
    # Phase 23B (§23.8): model answer, revealed to students only
    # after the deadline (server-side, see core._homework_out).
    model_answer: str | None = None
    model_answer_visible_at: datetime | None = None


class HomeworkUpdateRequest(BaseModel):
    title: str | None = None
    description: str | None = None
    due_date: date | None = None
    # Phase 23B (§23.8)
    model_answer: str | None = None
    model_answer_visible_at: datetime | None = None
    total_marks: Decimal | None = Field(
        default=None, gt=0, max_digits=8, decimal_places=2
    )


class HomeworkOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    organization_id: uuid.UUID
    group_id: uuid.UUID
    group_name: str | None
    title: str
    description: str | None
    due_date: date | None
    total_marks: DecimalNumber
    # Phase 23B (§23.8): model_answer is None until the deadline
    # for students/parents (enforced server-side).
    model_answer: str | None = None
    has_model_answer: bool = False
    model_answer_available: bool = False
    model_answer_visible_at: datetime | None = None
    created_by: uuid.UUID
    created_at: datetime
    updated_at: datetime
    # Retention (Dec 12): the homework's month + honest state.
    month: str | None = None
    month_state: str = "open"


class HomeworkMonthOut(BaseModel):
    group_id: uuid.UUID
    month: str
    state: str
    homework_count: int = 0
    closed_at: datetime | None = None
    archived_at: datetime | None = None


class HomeworkMonthCloseRequest(BaseModel):
    group_id: uuid.UUID
    month: str


class HomeworkPage(BaseModel):
    items: list[HomeworkOut]
    total: int
    page: int
    per_page: int


class SubmissionCreateRequest(BaseModel):
    content: str


class SubmissionGradeRequest(BaseModel):
    grade: Decimal = Field(ge=0, max_digits=8, decimal_places=2)
    feedback: str | None = None


class SubmissionFileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    mime_type: str
    original_name: str | None
    size_bytes: int
    created_at: datetime


class SubmissionMarkRequest(BaseModel):
    # Exactly two states (owner spec Dec 12).
    mark: str = Field(pattern="^(pass|fail)$")
    feedback: str | None = None


class RosterStudentOut(BaseModel):
    student_id: uuid.UUID
    student_name: str
    student_code: str | None
    parent_phone: str | None
    # submitted_pending / pass / fail / missing (derived server-side)
    state: str
    submission: "SubmissionOut | None"


class RosterCountsOut(BaseModel):
    submitted_pending: int
    pass_: int = Field(alias="pass")
    fail: int
    missing: int
    total: int

    model_config = ConfigDict(populate_by_name=True)


class RosterOut(BaseModel):
    homework_id: uuid.UUID
    group_id: uuid.UUID
    group_name: str | None
    counts: RosterCountsOut
    students: list[RosterStudentOut]


class NotifyParentOut(BaseModel):
    student_id: uuid.UUID
    state: str
    message: str
    in_app_recipients: int
    whatsapp_url: str | None
    # False = no recorded WhatsApp consent for parent_phone, so
    # whatsapp_url is withheld (opt-in enforcement).
    whatsapp_opted_in: bool = False
    parent_phone_present: bool


class SubmissionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    organization_id: uuid.UUID
    homework_id: uuid.UUID
    student_id: uuid.UUID
    student_name: str | None
    status: str
    content: str | None
    grade: DecimalNumber | None
    feedback: str | None
    graded_by: uuid.UUID | None
    graded_at: datetime | None
    # Gap wave: two-state mark + derived state + all files.
    mark: str | None = None
    marked_by: uuid.UUID | None = None
    marked_at: datetime | None = None
    state: str = "missing"
    files: list[SubmissionFileOut] = []
    # Phase 20C: file submission (photo/PDF). The storage key is
    # never exposed; file_available + the download endpoint serve it.
    file_available: bool = False
    file_mime_type: str | None = None
    file_original_name: str | None = None
    file_size_bytes: int | None = None
    created_at: datetime
    updated_at: datetime


class SubmissionPage(BaseModel):
    items: list[SubmissionOut]
    total: int
    page: int
    per_page: int


# --- endpoints -------------------------------------------------------------

@router.post("", response_model=HomeworkOut, status_code=201)
async def create_homework(
    payload: HomeworkCreateRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    row = await core_service.create_homework(
        session,
        user=user,
        organization_id=organization_id,
        group_id=payload.group_id,
        title=payload.title,
        description=payload.description,
        due_date=payload.due_date,
        total_marks=payload.total_marks,
        model_answer=payload.model_answer,
        model_answer_visible_at=payload.model_answer_visible_at,
    )
    return HomeworkOut(**row)


@router.get("", response_model=HomeworkPage)
async def list_homework(
    organization_id: uuid.UUID = Query(...),
    group_id: uuid.UUID | None = Query(None),
    month: str | None = Query(None),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    items, total = await core_service.list_homework(
        session,
        user=user,
        organization_id=organization_id,
        group_id=group_id,
        page=page,
        per_page=per_page,
        month=month,
    )
    return HomeworkPage(
        items=[HomeworkOut(**item) for item in items],
        total=total,
        page=page,
        per_page=per_page,
    )


@router.get("/months", response_model=list[HomeworkMonthOut])
async def list_homework_months(
    organization_id: uuid.UUID = Query(...),
    group_id: uuid.UUID = Query(...),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Retention (Dec 12): browse a group's homework by month —
    every month with homework, newest first, open/closed/archived."""
    from app import retention
    from app.models import Group
    from app.tenancy import load_org_row

    group = await load_org_row(session, Group, group_id, organization_id)
    if group.deleted_at is not None:
        from app.errors import ApiError

        raise ApiError(404, "not_found", "Group not found.")
    await core_service._homework_read_scope(
        session,
        user=user,
        organization_id=organization_id,
        group=group,
        strict_group=True,
    )
    rows = await retention.list_homework_months(
        session, organization_id=organization_id, group_id=group_id,
        page=page, per_page=per_page,
    )
    return [HomeworkMonthOut(**row) for row in rows]


@router.post("/months/close", response_model=HomeworkMonthOut)
async def close_homework_month(
    payload: HomeworkMonthCloseRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Retention (Dec 12): manual close of one group+month
    (OWNER/ADMIN or the group's teacher)."""
    from app import retention

    row = await retention.close_homework_month(
        session,
        user=user,
        organization_id=organization_id,
        group_id=payload.group_id,
        month_key=payload.month,
    )
    return HomeworkMonthOut(**row)


@router.get("/{homework_id}", response_model=HomeworkOut)
async def get_homework(
    homework_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    row = await core_service.get_homework(
        session,
        user=user,
        organization_id=organization_id,
        homework_id=homework_id,
    )
    return HomeworkOut(**row)


@router.patch("/{homework_id}", response_model=HomeworkOut)
async def update_homework(
    homework_id: uuid.UUID,
    payload: HomeworkUpdateRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    # Only the keys the client actually sent are applied (exclude_unset
    # keeps "absent" distinct from an explicit null, which clears the
    # field — see core.update_homework's _UNSET sentinel).
    row = await core_service.update_homework(
        session,
        user=user,
        organization_id=organization_id,
        homework_id=homework_id,
        **payload.model_dump(exclude_unset=True),
    )
    return HomeworkOut(**row)


@router.delete("/{homework_id}")
async def delete_homework(
    homework_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    await core_service.delete_homework(
        session,
        user=user,
        organization_id=organization_id,
        homework_id=homework_id,
    )
    return {"status": "ok"}


@router.post(
    "/{homework_id}/submissions",
    response_model=SubmissionOut,
    status_code=201,
)
async def submit_homework(
    homework_id: uuid.UUID,
    payload: SubmissionCreateRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    row = await core_service.submit_homework(
        session,
        user=user,
        organization_id=organization_id,
        homework_id=homework_id,
        content=payload.content,
    )
    return SubmissionOut(**row)


@router.post(
    "/{homework_id}/submissions/file",
    response_model=SubmissionOut,
    status_code=201,
)
async def submit_homework_file(
    homework_id: uuid.UUID,
    file: UploadFile = File(...),
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Phase 20C: submit a homework FILE (photo of handwritten
    homework or PDF). Same rules as the text submit — STUDENT only,
    graded submissions are final. The file ADDS to the submission;
    a text answer already submitted is kept."""
    from app.config import settings as _settings

    data = await file.read(_settings.homework_max_upload_bytes + 1)
    row = await core_service.submit_homework_file(
        session,
        user=user,
        organization_id=organization_id,
        homework_id=homework_id,
        filename=file.filename or "homework",
        mime_type=file.content_type or "application/octet-stream",
        data=data,
    )
    return SubmissionOut(**row)


@router.get("/{homework_id}/submissions", response_model=SubmissionPage)
async def list_submissions(
    homework_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    items, total = await core_service.list_submissions(
        session,
        user=user,
        organization_id=organization_id,
        homework_id=homework_id,
        page=page,
        per_page=per_page,
    )
    return SubmissionPage(
        items=[SubmissionOut(**item) for item in items],
        total=total,
        page=page,
        per_page=per_page,
    )


@router.get("/{homework_id}/submissions/{student_id}/file")
async def download_submission_file(
    homework_id: uuid.UUID,
    student_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Phase 20C: download one submission's uploaded file (inline,
    so the teacher opens the image/PDF in the browser and grades
    it). Auth-checked on every call; the file is never served from
    a public path. Bytes live in Postgres and survive redeploys."""
    row, data = await core_service.get_submission_file(
        session,
        user=user,
        organization_id=organization_id,
        homework_id=homework_id,
        student_id=student_id,
    )
    return Response(
        content=data,
        media_type=row.file_mime_type or "application/octet-stream",
        headers={
            "Content-Disposition": (
                f'inline; filename="{row.file_original_name or "homework"}"'
            ),
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.patch(
    "/{homework_id}/submissions/{student_id}",
    response_model=SubmissionOut,
)
async def grade_submission(
    homework_id: uuid.UUID,
    student_id: uuid.UUID,
    payload: SubmissionGradeRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    row = await core_service.grade_submission(
        session,
        user=user,
        organization_id=organization_id,
        homework_id=homework_id,
        student_id=student_id,
        grade=payload.grade,
        feedback=payload.feedback,
    )
    return SubmissionOut(**row)


# --- gap wave endpoints (owner spec Dec 12) --------------------------------


@router.get("/{homework_id}/roster", response_model=RosterOut)
async def homework_roster(
    homework_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Teacher file-system view: whole group, student -> files,
    derived states + glance counts. Staff only."""
    row = await core_service.homework_roster(
        session,
        user=user,
        organization_id=organization_id,
        homework_id=homework_id,
    )
    return RosterOut(**row)


@router.patch(
    "/{homework_id}/submissions/{student_id}/mark",
    response_model=SubmissionOut,
)
async def mark_submission(
    homework_id: uuid.UUID,
    student_id: uuid.UUID,
    payload: SubmissionMarkRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Mark one student pass (ناجح ويعدي) or fail (فاشل) — the only
    two states. Works for a non-submitter too (fail = not solved)."""
    row = await core_service.mark_submission(
        session,
        user=user,
        organization_id=organization_id,
        homework_id=homework_id,
        student_id=student_id,
        mark=payload.mark,
        feedback=payload.feedback,
    )
    return SubmissionOut(**row)


@router.post(
    "/{homework_id}/submissions/{student_id}/notify-parent",
    response_model=NotifyParentOut,
)
async def notify_parent(
    homework_id: uuid.UUID,
    student_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """One-tap «بلّغ ولي الأمر» (fail/missing only): in-app parent
    notification + wa.me link with homework name and result."""
    row = await core_service.notify_parent_homework(
        session,
        user=user,
        organization_id=organization_id,
        homework_id=homework_id,
        student_id=student_id,
    )
    return NotifyParentOut(**row)


@router.get("/{homework_id}/submissions/{student_id}/files/{file_id}")
async def download_submission_file_by_id(
    homework_id: uuid.UUID,
    student_id: uuid.UUID,
    file_id: uuid.UUID,
    download: bool = Query(False),
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """One submitted photo/PDF: inline by default (teacher views it
    in the page), ?download=true saves it. Auth-checked per call."""
    row, data = await core_service.get_submission_file_by_id(
        session,
        user=user,
        organization_id=organization_id,
        homework_id=homework_id,
        student_id=student_id,
        file_id=file_id,
    )
    disposition = "attachment" if download else "inline"
    return Response(
        content=data,
        media_type=row.mime_type,
        headers={
            "Content-Disposition": (
                f'{disposition}; filename="{row.original_name or "homework"}"'
            ),
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.delete(
    "/{homework_id}/submissions/files/{file_id}",
    response_model=SubmissionOut,
)
async def delete_submission_file(
    homework_id: uuid.UUID,
    file_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Student removes one of their own files before marking."""
    row = await core_service.delete_submission_file(
        session,
        user=user,
        organization_id=organization_id,
        homework_id=homework_id,
        file_id=file_id,
    )
    return SubmissionOut(**row)
