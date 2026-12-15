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

from fastapi import APIRouter, Depends, File, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict
from sqlalchemy.ext.asyncio import AsyncSession

from app import core as core_service
from app.auth import get_current_user, rate_limit_dependency
from app.db import get_session
from app.errors import ApiError
from app.jobs import QueueUnavailable, create_job_row, enqueue_job, staging_dir
from app.models import User
from app.tenancy import require_org_role

router = APIRouter(prefix="/students", tags=["students"])


# --- phone normalization (Phase 21 Priority 1) -------------------------
# Arabic keyboards type Arabic-Indic digits (٠١٢٣٤٥٦٧٨٩, U+0660–U+0669)
# or Eastern Arabic-Indic / Persian digits (۰۱۲۳۴۵۶۷۸۹, U+06F0–U+06F9).
# The backend has no phone regex (plain `str | None`), so such values
# would be stored verbatim; normalize defensively here so API clients
# (not just the dashboard form) store ASCII digits. No schema change,
# values only — no migration needed.
_ARABIC_INDIC_DIGITS = str.maketrans(
    "٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789"
)


def normalize_phone_digits(value: str | None) -> str | None:
    """Map Arabic-Indic and Eastern Arabic-Indic digits to ASCII 0-9."""
    if value is None:
        return None
    return value.translate(_ARABIC_INDIC_DIGITS)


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
    # First-run journey: enroll into this group in the SAME call
    # (atomic). Without it a new teacher added a student, then hit
    # "must be enrolled" on attendance / an empty homework roster
    # because enrollment was a separate, easy-to-skip step.
    group_id: uuid.UUID | None = None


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
    # Phase 20A: photo + archive state + fee status for the table.
    # photo_url is the relative authenticated endpoint, or None.
    # The fee fields are null for callers who may not see money
    # (teachers / non-fees assistants — Phase 13).
    photo_url: str | None = None
    archived_at: datetime | None = None
    fee_total_piasters: int | None = None
    fee_paid_piasters: int | None = None
    fee_remaining_piasters: int | None = None
    fee_status: str | None = None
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


class BulkStudentsRequest(BaseModel):
    student_ids: list[uuid.UUID]
    action: str  # move_group | archive
    group_id: uuid.UUID | None = None


class BulkSkipped(BaseModel):
    student_id: str
    reason: str


class BulkStudentsOut(BaseModel):
    action: str
    moved: list[str] | None = None
    archived: list[str] | None = None
    skipped: list[BulkSkipped] = []


def _to_out(student) -> StudentOut:
    """Phase 20A: list_students returns dicts (with fee totals);
    single-student endpoints return the ORM row. Both map here."""
    if isinstance(student, dict):
        return StudentOut(**student)
    data = StudentOut.model_validate(student).model_dump()
    # Phase 20A: the ORM row carries the photo + archive state too.
    data["photo_url"] = core_service._photo_url(student)
    data["archived_at"] = student.archived_at
    return StudentOut(**data)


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
        phone=normalize_phone_digits(payload.phone),
        parent_phone=normalize_phone_digits(payload.parent_phone),
        notes=payload.notes,
        branch_id=payload.branch_id,
        parent_whatsapp_opted_in=payload.parent_whatsapp_opted_in,
        code=payload.code,
        group_id=payload.group_id,
    )
    return _to_out(student)


@router.get("", response_model=StudentsPage)
async def list_students(
    organization_id: uuid.UUID = Query(...),
    q: str | None = Query(None),
    grade_level: str | None = Query(None),
    group_id: uuid.UUID | None = Query(None),
    branch_id: uuid.UUID | None = Query(None),
    # Mono identity: paid/partial/unpaid/none/late (late = an overdue
    # fee with a balance; the «متأخرين» chip).
    fee_status: str | None = Query(None),
    # Phase 20A: archived students are hidden unless asked for.
    include_archived: bool = Query(False),
    archived_only: bool = Query(False),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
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
        fee_status=fee_status,
        include_archived=include_archived,
        archived_only=archived_only,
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
    data = await file.read(core_service.MAX_IMPORT_BYTES + 1)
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
    data = await file.read(core_service.MAX_IMPORT_BYTES + 1)
    if len(data) > core_service.MAX_IMPORT_BYTES:
        raise ApiError(
            422, "validation_error", "File is too large (max 5 MB)."
        )
    if not data:
        raise ApiError(422, "validation_error", "The file is empty.")
    # Security gate C: bare filename only — "../x.csv" must never
    # write/unlink outside the job staging directory.
    from pathlib import Path as _Path

    filename = _Path((file.filename or "").strip()).name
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
    except QueueUnavailable:
        # The queue is down: do not leave a job that can never run.
        await session.delete(row)
        await session.commit()
        (directory / filename).unlink(missing_ok=True)
        raise ApiError(503, "queue_unavailable", "The background queue is unavailable. Try again later.")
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
        phone=normalize_phone_digits(payload.phone),
        parent_phone=normalize_phone_digits(payload.parent_phone),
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


# --- Phase 20A: bulk actions, archive, photos ----------------------------

@router.post("/bulk", response_model=BulkStudentsOut)
async def bulk_students(
    payload: BulkStudentsRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """One action over many students: move_group (needs group_id)
    or archive. Partial success is normal — see the skipped list."""
    result = await core_service.bulk_students(
        session,
        user=user,
        organization_id=organization_id,
        student_ids=payload.student_ids,
        action=payload.action,
        group_id=payload.group_id,
    )
    return BulkStudentsOut(**result)


@router.post("/{student_id}/archive", response_model=StudentOut)
async def archive_student(
    student_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Archive instead of delete: hidden from the active list, all
    data kept, unarchive restores. OWNER/ADMIN only."""
    student = await core_service.archive_student(
        session, user=user, organization_id=organization_id, student_id=student_id
    )
    return _to_out(student)


@router.post("/{student_id}/unarchive", response_model=StudentOut)
async def unarchive_student(
    student_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Restore an archived student to the active list. OWNER/ADMIN only."""
    student = await core_service.unarchive_student(
        session, user=user, organization_id=organization_id, student_id=student_id
    )
    return _to_out(student)


@router.post("/{student_id}/photo", response_model=StudentOut, status_code=201)
async def upload_student_photo(
    student_id: uuid.UUID,
    file: UploadFile = File(...),
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Upload a student's photo from the phone gallery or camera
    (JPEG/PNG/WebP, max 2 MB). OWNER/ADMIN, the student's own
    teacher, or the linked student themself. Bytes live in
    Postgres and survive redeploys."""
    data = await file.read(2 * 1024 * 1024 + 1)
    student = await core_service.upload_student_photo(
        session,
        user=user,
        organization_id=organization_id,
        student_id=student_id,
        filename=file.filename or "",
        mime_type=file.content_type or "",
        data=data,
    )
    return _to_out(student)


@router.get("/{student_id}/photo")
async def get_student_photo(
    student_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Serve a student's photo (authenticated; same read scope as
    the student record). A missing file is a 404."""
    _student, data, mime = await core_service.get_student_photo(
        session, user=user, organization_id=organization_id, student_id=student_id
    )
    return Response(
        content=data, media_type=mime,
        headers={"X-Content-Type-Options": "nosniff",
                 "Cache-Control": "private, no-store"},
    )


@router.delete("/{student_id}/photo", response_model=StudentOut)
async def delete_student_photo(
    student_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Remove a student's photo. Same writers as the upload."""
    student = await core_service.delete_student_photo(
        session, user=user, organization_id=organization_id, student_id=student_id
    )
    return _to_out(student)


# --- QR card + transfer (Phase 19) -----------------------------------------

@router.get("/{student_id}/qr", response_model=StudentQrOut)
async def get_student_qr(
    student_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """The student's QR attendance card: payload + printable SVG.
    Step 5: a legacy codeless student is backfilled an auto code
    on this request instead of a dead-end 422."""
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
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    links = await core_service.list_guardians(
        session, user=user, organization_id=organization_id, student_id=student_id
    )
    start = (page - 1) * per_page
    return [GuardianOut(**link) for link in links[start:start + per_page]]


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
