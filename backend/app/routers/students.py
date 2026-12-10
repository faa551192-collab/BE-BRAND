"""Student endpoints (Phase 6) — API_SPECIFICATION.md §2 (Students) and §3.

Base path /api/v1/students. The organization is selected with a required
`?organization_id=` query parameter; it is a selector, never an
authority — membership in that organization is verified on every call
(SEC-AUTHZ-03) and a non-member gets a generic 403.

Route order matters: /students/import and /students/export are registered
before /students/{student_id}, so "import"/"export" are never parsed as
a student id.
"""

import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, File, Query, Response, UploadFile
from pydantic import BaseModel, ConfigDict
from sqlalchemy.ext.asyncio import AsyncSession

from app import core as core_service
from app.auth import get_current_user, rate_limit_dependency
from app.db import get_session
from app.errors import ApiError
from app.jobs import QueueUnavailable, create_job_row, enqueue_job, staging_dir
from app.models import Student, User
from app.tenancy import require_org_role

router = APIRouter(prefix="/students", tags=["students"])


# --- schemas ---------------------------------------------------------------

class StudentCreateRequest(BaseModel):
    full_name: str
    grade_level: str
    phone: str | None = None
    parent_phone: str | None = None
    notes: str | None = None
    # Phase 17 Step 2: omitted = the org's default branch.
    branch_id: uuid.UUID | None = None
    # Phase 17 Step 3: consent for WhatsApp to parent_phone.
    parent_whatsapp_opted_in: bool = False
    # Phase 18: teacher-assigned student code (unique per org).
    code: str | None = None


class StudentUpdateRequest(BaseModel):
    full_name: str | None = None
    phone: str | None = None
    parent_phone: str | None = None
    grade_level: str | None = None
    notes: str | None = None
    # Phase 17 Step 2: omitted = no change (OWNER/ADMIN only move).
    branch_id: uuid.UUID | None = None
    # Phase 17 Step 3: omitted = no change.
    parent_whatsapp_opted_in: bool | None = None
    # Phase 18: omitted = no change; "" clears the code.
    code: str | None = None


class StudentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    organization_id: uuid.UUID
    branch_id: uuid.UUID
    full_name: str
    phone: str | None
    parent_phone: str | None
    # Phase 17 Step 3: consent for WhatsApp to parent_phone.
    parent_whatsapp_opted_in: bool
    grade_level: str
    notes: str | None
    # Phase 18: teacher-assigned student code (unique per org).
    code: str | None
    created_at: datetime
    updated_at: datetime


class StudentsPage(BaseModel):
    items: list[StudentOut]
    total: int
    page: int
    per_page: int


class ImportResult(BaseModel):
    created: int
    student_ids: list[str]


class LinkGuardianRequest(BaseModel):
    parent_user_id: uuid.UUID


class LinkStudentUserRequest(BaseModel):
    user_id: uuid.UUID


class StudentLinkOut(BaseModel):
    student_id: uuid.UUID
    user_id: uuid.UUID
    user_email: str | None = None
    user_full_name: str | None = None


class GuardianOut(BaseModel):
    student_id: uuid.UUID
    parent_user_id: uuid.UUID
    parent_email: str | None = None
    parent_full_name: str | None = None


class StudentQrOut(BaseModel):
    student_id: uuid.UUID
    full_name: str
    code: str
    payload: str
    qr_svg: str


class TransferRequest(BaseModel):
    to_group_id: uuid.UUID
    from_group_id: uuid.UUID | None = None


class TransferOut(BaseModel):
    student_id: uuid.UUID
    full_name: str
    code: str | None
    from_group_id: uuid.UUID
    to_group_id: uuid.UUID
    ended_at: datetime
    enrolled_at: datetime


def _to_out(student: Student) -> StudentOut:
    return StudentOut.model_validate(student)


# --- endpoints -------------------------------------------------------------

@router.post("", response_model=StudentOut, status_code=201)
async def create_student(
    payload: StudentCreateRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    student = await core_service.create_student(
        session,
        user=user,
        organization_id=organization_id,
        full_name=payload.full_name,
        grade_level=payload.grade_level,
        phone=payload.phone,
        parent_phone=payload.parent_phone,
        notes=payload.notes,
        branch_id=payload.branch_id,
        parent_whatsapp_opted_in=payload.parent_whatsapp_opted_in,
        code=payload.code,
    )
    return _to_out(student)


@router.get("", response_model=StudentsPage)
async def list_students(
    organization_id: uuid.UUID = Query(...),
    q: str | None = Query(None),
    grade_level: str | None = Query(None),
    group_id: uuid.UUID | None = Query(None),
    branch_id: uuid.UUID | None = Query(None),
    page: int = Query(1, ge=1),
    per_page: int = Query(20, ge=1, le=100),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    items, total = await core_service.list_students(
        session,
        user=user,
        organization_id=organization_id,
        q=q,
        grade_level=grade_level,
        group_id=group_id,
        branch_id=branch_id,
        page=page,
        per_page=per_page,
    )
    return StudentsPage(
        items=[_to_out(s) for s in items],
        total=total,
        page=page,
        per_page=per_page,
    )


@router.post("/import", response_model=ImportResult, status_code=201)
async def import_students(
    file: UploadFile = File(...),
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
    _rate: None = Depends(rate_limit_dependency("import_students")),
):
    data = await file.read()
    return await core_service.import_students(
        session,
        user=user,
        organization_id=organization_id,
        filename=file.filename or "",
        data=data,
    )


class ImportJobOut(BaseModel):
    job_id: uuid.UUID
    status: str


@router.post(
    "/import-async", response_model=ImportJobOut, status_code=202
)
async def import_students_async(
    file: UploadFile = File(...),
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
    _rate: None = Depends(rate_limit_dependency("import_students")),
):
    """Phase D: enqueue a student import instead of running it in the
    request. The file is staged under storage/jobs/<job_id>/, a
    ``background_jobs`` row is created (status ``queued``), and the
    worker runs the same import logic. Returns 202 + the job id —
    poll ``GET /api/v1/jobs/{job_id}`` for the outcome. If the queue
    (Redis) is unreachable the request fails with 503 and nothing is
    staged. The synchronous POST /import endpoint is unchanged."""
    # Same guards as the synchronous import, up front: only
    # OWNER/ADMIN may import, and the file must be a small CSV/XLSX.
    await require_org_role(
        session,
        user=user,
        organization_id=organization_id,
        roles=("ORGANIZATION_OWNER", "ADMIN"),
    )
    data = await file.read()
    if len(data) > core_service.MAX_IMPORT_BYTES:
        raise ApiError(
            422, "validation_error", "File is too large (max 5 MB)."
        )
    if not data:
        raise ApiError(422, "validation_error", "The file is empty.")
    filename = (file.filename or "").strip()
    if not filename.lower().endswith((".csv", ".xlsx", ".xls")):
        raise ApiError(
            422,
            "validation_error",
            "Unsupported file type; upload a .csv or .xlsx file.",
        )
    row = await create_job_row(
        session,
        job_name="import_students_job",
        organization_id=organization_id,
        requested_by_user_id=user.id,
        payload={"filename": filename},
    )
    await session.commit()
    directory = staging_dir(row.id)
    directory.mkdir(parents=True, exist_ok=True)
    (directory / filename).write_bytes(data)
    try:
        await enqueue_job(
            "import_students_job",
            row.id,
            organization_id=str(organization_id),
            user_id=str(user.id),
            filename=filename,
        )
    except QueueUnavailable as exc:
        # The queue is down: do not leave a job that can never run.
        await session.delete(row)
        await session.commit()
        (directory / filename).unlink(missing_ok=True)
        raise ApiError(503, "queue_unavailable", str(exc))
    return ImportJobOut(job_id=row.id, status="queued")


@router.get("/export")
async def export_students(
    organization_id: uuid.UUID = Query(...),
    q: str | None = Query(None),
    grade_level: str | None = Query(None),
    group_id: uuid.UUID | None = Query(None),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
    _rate: None = Depends(rate_limit_dependency("export_students")),
):
    csv_text = await core_service.export_students_csv(
        session,
        user=user,
        organization_id=organization_id,
        q=q,
        grade_level=grade_level,
        group_id=group_id,
    )
    return Response(
        content=csv_text,
        media_type="text/csv",
        headers={
            "Content-Disposition": 'attachment; filename="students.csv"'
        },
    )


@router.get("/{student_id}", response_model=StudentOut)
async def get_student(
    student_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    student = await core_service.get_student(
        session, user=user, organization_id=organization_id, student_id=student_id
    )
    return _to_out(student)


@router.patch("/{student_id}", response_model=StudentOut)
async def update_student(
    student_id: uuid.UUID,
    payload: StudentUpdateRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    student = await core_service.update_student(
        session,
        user=user,
        organization_id=organization_id,
        student_id=student_id,
        full_name=payload.full_name,
        phone=payload.phone,
        parent_phone=payload.parent_phone,
        grade_level=payload.grade_level,
        notes=payload.notes,
        branch_id=payload.branch_id,
        parent_whatsapp_opted_in=payload.parent_whatsapp_opted_in,
        code=payload.code,
    )
    return _to_out(student)


@router.delete("/{student_id}")
async def delete_student(
    student_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    await core_service.delete_student(
        session, user=user, organization_id=organization_id, student_id=student_id
    )
    return {"status": "ok"}


# --- QR card + transfer (Phase 19) -----------------------------------------

@router.get("/{student_id}/qr", response_model=StudentQrOut)
async def get_student_qr(
    student_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """The student's QR attendance card: payload + printable SVG.
    A student without a code yet gets a 422 (assign a code first)."""
    qr = await core_service.get_student_qr(
        session,
        user=user,
        organization_id=organization_id,
        student_id=student_id,
    )
    return StudentQrOut(**qr)


@router.post("/{student_id}/transfer", response_model=TransferOut)
async def transfer_student(
    student_id: uuid.UUID,
    payload: TransferRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Move a student to another group in one action. The code, QR
    card and file stay the same; old attendance stays under the old
    group. ``from_group_id`` may be omitted when the student has
    exactly one active enrollment."""
    result = await core_service.transfer_student(
        session,
        user=user,
        organization_id=organization_id,
        student_id=student_id,
        to_group_id=payload.to_group_id,
        from_group_id=payload.from_group_id,
    )
    return TransferOut(**result)


# --- guardian links (RBAC rule 2) ------------------------------------------

@router.post(
    "/{student_id}/guardians", response_model=GuardianOut, status_code=201
)
async def link_guardian(
    student_id: uuid.UUID,
    payload: LinkGuardianRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    link = await core_service.link_guardian(
        session,
        user=user,
        organization_id=organization_id,
        student_id=student_id,
        parent_user_id=payload.parent_user_id,
    )
    return GuardianOut(**link)


@router.get("/{student_id}/guardians", response_model=list[GuardianOut])
async def list_guardians(
    student_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    links = await core_service.list_guardians(
        session, user=user, organization_id=organization_id, student_id=student_id
    )
    return [GuardianOut(**link) for link in links]


@router.delete("/{student_id}/guardians/{parent_user_id}")
async def unlink_guardian(
    student_id: uuid.UUID,
    parent_user_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    await core_service.unlink_guardian(
        session,
        user=user,
        organization_id=organization_id,
        student_id=student_id,
        parent_user_id=parent_user_id,
    )
    return {"status": "ok"}


# --- student link (Phase 12: the login user <-> student record link) -------

@router.post(
    "/{student_id}/student-link", response_model=StudentLinkOut,
    status_code=201,
)
async def link_student_user(
    student_id: uuid.UUID,
    payload: LinkStudentUserRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    link = await core_service.link_student_user(
        session,
        user=user,
        organization_id=organization_id,
        student_id=student_id,
        student_user_id=payload.user_id,
    )
    return StudentLinkOut(**link)


@router.get("/{student_id}/student-link", response_model=StudentLinkOut)
async def get_student_link(
    student_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    link = await core_service.get_student_link(
        session, user=user, organization_id=organization_id, student_id=student_id
    )
    if link is None:
        from app.errors import ApiError

        raise ApiError(404, "not_found", "No student link for this student.")
    return StudentLinkOut(**link)


@router.delete("/{student_id}/student-link/{linked_user_id}")
async def unlink_student_user(
    student_id: uuid.UUID,
    linked_user_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    await core_service.unlink_student_user(
        session,
        user=user,
        organization_id=organization_id,
        student_id=student_id,
        student_user_id=linked_user_id,
    )
    return {"status": "ok"}
