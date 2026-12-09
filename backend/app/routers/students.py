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
from app.models import Student, User

router = APIRouter(prefix="/students", tags=["students"])


# --- schemas ---------------------------------------------------------------

class StudentCreateRequest(BaseModel):
    full_name: str
    grade_level: str
    phone: str | None = None
    parent_phone: str | None = None
    notes: str | None = None


class StudentUpdateRequest(BaseModel):
    full_name: str | None = None
    phone: str | None = None
    parent_phone: str | None = None
    grade_level: str | None = None
    notes: str | None = None


class StudentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    organization_id: uuid.UUID
    full_name: str
    phone: str | None
    parent_phone: str | None
    grade_level: str
    notes: str | None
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
    )
    return _to_out(student)


@router.get("", response_model=StudentsPage)
async def list_students(
    organization_id: uuid.UUID = Query(...),
    q: str | None = Query(None),
    grade_level: str | None = Query(None),
    group_id: uuid.UUID | None = Query(None),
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
