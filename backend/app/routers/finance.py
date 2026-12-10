"""Finance endpoints (Phase 9) — API_SPECIFICATION.md §2 (Finance) and
RBAC_MATRIX.md rule 4.

Base paths /api/v1/fees and /api/v1/finance. The organization is
selected with a required `?organization_id=` query parameter (a
selector, never an authority — membership is verified on every call).

- POST /fees: record a fee for a student. OWNER/ADMIN only.
- GET /fees?student_id=&status=: list fees with derived status.
  OWNER/ADMIN only.
- GET /fees/{id}: one fee with derived status, paid and balance.
  OWNER/ADMIN only.
- POST /fees/{id}/payments: record a payment (append-only).
  An `Idempotency-Key` header replays the original payment instead
  of charging twice. A negative amount must reverse an existing
  payment of the same fee (`reversal_of`). OWNER/ADMIN only.
- GET /fees/{id}/payments: collection history for one fee.
  OWNER/ADMIN only.
- GET /finance/arrears: fees with an outstanding balance.
  OWNER/ADMIN only.
- GET /finance/collection-history: all payments in the org.
  OWNER/ADMIN only.

Money is integer piasters (15000 = 150.00 EGP); the API never
accepts or returns floats for money. Fee status is derived from
the sum of payments (unpaid / partial / paid) — there is no
PATCH/DELETE for fees or payments (API spec §3 rule 6); a wrong
payment is corrected with a reversal row. Finance WRITES are
OWNER/ADMIN only; finance READS are OWNER/ADMIN, plus STUDENT (own
fees only) and PARENT (linked children's fees only) since Phase 13
(owner-approved change to RBAC rule 4) — teachers and assistants
still see no financial data at all.
"""

import uuid
from datetime import date, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Header, Query, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app import core as core_service
from app.auth import get_current_user
from app.db import get_session
from app.models import User

router = APIRouter(prefix="/fees", tags=["finance"])
finance_router = APIRouter(prefix="/finance", tags=["finance"])


# --- schemas ---------------------------------------------------------------

class FeeCreateRequest(BaseModel):
    student_id: uuid.UUID
    # Phase 17 Step 1b: optional. When omitted, the amount is
    # derived from the student's grade price in their org (org
    # override, else platform default 130/150 EGP). An explicit
    # amount still overrides the derivation for one student.
    amount: int | None = Field(default=None, gt=0)
    currency: str | None = None
    due_date: date | None = None
    description: str | None = None


class FeeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    organization_id: uuid.UUID
    student_id: uuid.UUID
    student_name: str | None
    amount: int
    currency: str
    due_date: date | None
    description: str | None
    status: str
    paid: int
    balance: int
    created_at: datetime
    updated_at: datetime


class FeePage(BaseModel):
    items: list[FeeOut]
    total: int
    page: int
    per_page: int


class PaymentCreateRequest(BaseModel):
    amount: int
    method: str
    currency: str | None = None
    reversal_of: uuid.UUID | None = None


class PaymentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    organization_id: uuid.UUID
    fee_id: uuid.UUID
    student_id: uuid.UUID
    student_name: str | None
    amount: int
    currency: str
    method: str
    received_by: uuid.UUID
    received_at: datetime
    idempotency_key: str | None
    reversal_of: uuid.UUID | None
    created_at: datetime
    updated_at: datetime


class PaymentPage(BaseModel):
    items: list[PaymentOut]
    total: int
    page: int
    per_page: int


class ArrearsRow(BaseModel):
    fee_id: uuid.UUID
    student_id: uuid.UUID
    student_name: str | None
    amount: int
    paid: int
    balance: int
    due_date: date | None
    days_overdue: int | None
    status: str


class ArrearsOut(BaseModel):
    items: list[ArrearsRow]
    total: int
    total_outstanding: int
    page: int
    per_page: int


class CollectionHistoryOut(BaseModel):
    items: list[PaymentOut]
    total: int
    total_collected: int
    page: int
    per_page: int


# --- fee endpoints ----------------------------------------------------------

@router.post("", response_model=FeeOut, status_code=201)
async def create_fee(
    payload: FeeCreateRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    fee = await core_service.create_fee(
        session,
        user=user,
        organization_id=organization_id,
        student_id=payload.student_id,
        amount=payload.amount,
        currency=payload.currency,
        due_date=payload.due_date,
        description=payload.description,
    )
    return FeeOut(**fee)


@router.get("", response_model=FeePage)
async def list_fees(
    organization_id: uuid.UUID = Query(...),
    student_id: uuid.UUID | None = Query(None),
    status: str | None = Query(None),
    page: int = Query(1, ge=1),
    per_page: int = Query(20, ge=1, le=100),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    items, total = await core_service.list_fees(
        session,
        user=user,
        organization_id=organization_id,
        student_id=student_id,
        status=status,
        page=page,
        per_page=per_page,
    )
    return FeePage(
        items=[FeeOut(**item) for item in items],
        total=total,
        page=page,
        per_page=per_page,
    )


@router.get("/{fee_id}", response_model=FeeOut)
async def get_fee(
    fee_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    fee = await core_service.get_fee(
        session,
        user=user,
        organization_id=organization_id,
        fee_id=fee_id,
    )
    return FeeOut(**fee)


# --- payment endpoints ------------------------------------------------------

@router.post(
    "/{fee_id}/payments", response_model=PaymentOut, status_code=201
)
async def record_payment(
    fee_id: uuid.UUID,
    payload: PaymentCreateRequest,
    response: Response,
    organization_id: uuid.UUID = Query(...),
    idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    row, created = await core_service.record_payment(
        session,
        user=user,
        organization_id=organization_id,
        fee_id=fee_id,
        amount=payload.amount,
        method=payload.method,
        currency=payload.currency,
        idempotency_key=idempotency_key,
        reversal_of=payload.reversal_of,
    )
    if not created:
        # Idempotent replay: the original payment is returned, nothing
        # was written, so this is not a creation.
        response.status_code = 200
    return PaymentOut(**row)


@router.get("/{fee_id}/payments", response_model=PaymentPage)
async def list_payments(
    fee_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    page: int = Query(1, ge=1),
    per_page: int = Query(20, ge=1, le=100),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    items, total = await core_service.list_payments(
        session,
        user=user,
        organization_id=organization_id,
        fee_id=fee_id,
        page=page,
        per_page=per_page,
    )
    return PaymentPage(
        items=[PaymentOut(**item) for item in items],
        total=total,
        page=page,
        per_page=per_page,
    )


# --- org-level finance reports ----------------------------------------------

@finance_router.get("/arrears", response_model=ArrearsOut)
async def arrears(
    organization_id: uuid.UUID = Query(...),
    page: int = Query(1, ge=1),
    per_page: int = Query(20, ge=1, le=100),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    items, total, total_outstanding = await core_service.arrears(
        session,
        user=user,
        organization_id=organization_id,
        page=page,
        per_page=per_page,
    )
    return ArrearsOut(
        items=[ArrearsRow(**item) for item in items],
        total=total,
        total_outstanding=total_outstanding,
        page=page,
        per_page=per_page,
    )


@finance_router.get(
    "/collection-history", response_model=CollectionHistoryOut
)
async def collection_history(
    organization_id: uuid.UUID = Query(...),
    student_id: uuid.UUID | None = Query(None),
    method: str | None = Query(None),
    date_from: date | None = Query(None),
    date_to: date | None = Query(None),
    page: int = Query(1, ge=1),
    per_page: int = Query(20, ge=1, le=100),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    items, total, total_collected = await core_service.collection_history(
        session,
        user=user,
        organization_id=organization_id,
        student_id=student_id,
        method=method,
        date_from=date_from,
        date_to=date_to,
        page=page,
        per_page=per_page,
    )
    return CollectionHistoryOut(
        items=[PaymentOut(**item) for item in items],
        total=total,
        total_collected=total_collected,
        page=page,
        per_page=per_page,
    )
