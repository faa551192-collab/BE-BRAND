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
from datetime import UTC, date, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Header, Query, Response
from pydantic import BaseModel, ConfigDict, Field, StrictInt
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
    amount: StrictInt | None = Field(default=None, gt=0)
    currency: str | None = None
    due_date: date | None = None
    description: str | None = None


class FeeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    organization_id: uuid.UUID
    student_id: uuid.UUID
    student_name: str | None
    # Dec 12 payment privacy: None for supervision (status-only).
    amount: int | None
    currency: str
    due_date: date | None
    description: str | None
    status: str
    paid: int | None
    # Phase 20A: what was forgiven (waiver rows, not money in).
    waived: int | None = 0
    balance: int | None
    created_at: datetime
    updated_at: datetime


class FeePage(BaseModel):
    items: list[FeeOut]
    total: int
    page: int
    per_page: int


class FeeUpdateRequest(BaseModel):
    amount: StrictInt | None = Field(default=None, gt=0)
    due_date: date | None = None
    description: str | None = None


class PaymentCreateRequest(BaseModel):
    amount: StrictInt
    method: str
    currency: str | None = None
    reversal_of: uuid.UUID | None = None


class WaiveFeeRequest(BaseModel):
    # Omitted = waive the whole remaining balance.
    amount: StrictInt | None = None
    reason: str


class PaymentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    organization_id: uuid.UUID
    fee_id: uuid.UUID
    student_id: uuid.UUID
    student_name: str | None
    amount: int | None  # None for supervision (Dec 12)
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
    # Phase 20A: for the one-tap WhatsApp reminder.
    parent_phone: str | None = None
    parent_whatsapp_opted_in: bool = False
    amount: int | None
    paid: int | None
    # Phase 20A: what was forgiven on this fee.
    waived: int | None = 0
    balance: int | None
    due_date: date | None
    days_overdue: int | None
    status: str


class ArrearsOut(BaseModel):
    items: list[ArrearsRow]
    total: int
    total_outstanding: int | None  # None for supervision
    page: int
    per_page: int


class CollectionHistoryOut(BaseModel):
    items: list[PaymentOut]
    total: int
    total_collected: int | None  # None for supervision
    page: int
    per_page: int


# --- Phase 20A: receipt + monthly summary schemas --------------------------

class FeeReceiptOut(BaseModel):
    organization_name: str | None
    organization_phone: str | None
    student_id: uuid.UUID
    student_name: str | None
    parent_phone: str | None
    parent_whatsapp_opted_in: bool
    fee: FeeOut
    payments: list[PaymentOut]
    issued_at: datetime


class MonthlySummaryGroup(BaseModel):
    group_id: uuid.UUID
    group_name: str
    collected_this_month_piasters: int
    expected_piasters: int
    collected_piasters: int
    remaining_piasters: int


class MonthlySummaryOut(BaseModel):
    year: int
    month: int
    income_piasters: int
    total_expected_piasters: int
    total_collected_piasters: int
    total_remaining_piasters: int
    per_group: list[MonthlySummaryGroup]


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


@router.patch("/{fee_id}", response_model=FeeOut)
async def update_fee(
    fee_id: uuid.UUID,
    payload: FeeUpdateRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Phase 3.5 Batch C: edit an invoice (amount/due/description).
    Payment rows are append-only and never edited; the amount can
    never drop below the settled sum (422 in core)."""
    fee = await core_service.update_fee(
        session, user=user, organization_id=organization_id,
        fee_id=fee_id,
        fields=payload.model_dump(include=payload.model_fields_set),
    )
    return FeeOut(**fee)


class BulkFeeRequest(BaseModel):
    group_id: uuid.UUID | None = None
    due_date: date | None = None
    description: str


@router.post("/bulk", status_code=201)
async def bulk_create_fees(
    payload: BulkFeeRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return await core_service.bulk_create_fees(
        session, user=user, organization_id=organization_id,
        group_id=payload.group_id, due_date=payload.due_date,
        description=payload.description,
    )


@router.get("", response_model=FeePage)
async def list_fees(
    organization_id: uuid.UUID = Query(...),
    student_id: uuid.UUID | None = Query(None),
    status: str | None = Query(None),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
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
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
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


# --- Phase 20A: waive + receipt --------------------------------------------

@router.post("/{fee_id}/waive", response_model=PaymentOut, status_code=201)
async def waive_fee(
    fee_id: uuid.UUID,
    payload: WaiveFeeRequest,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Discount / waive a fee (e.g. a free month). Append-only: the
    waiver is a negative payment row (method='waiver') — the fee is
    never edited or deleted. Omit amount to waive the whole
    remaining balance; reason is required and kept in the audit log."""
    row = await core_service.waive_fee(
        session,
        user=user,
        organization_id=organization_id,
        fee_id=fee_id,
        amount=payload.amount,
        reason=payload.reason,
    )
    return PaymentOut(**row)


@router.get("/{fee_id}/receipt", response_model=FeeReceiptOut)
async def fee_receipt(
    fee_id: uuid.UUID,
    organization_id: uuid.UUID = Query(...),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """The data for a payment receipt (printable in the UI, or sent
    to the parent on WhatsApp as text)."""
    receipt = await core_service.fee_receipt(
        session, user=user, organization_id=organization_id, fee_id=fee_id
    )
    return FeeReceiptOut(**receipt)


# --- org-level finance reports ----------------------------------------------

@finance_router.get("/arrears", response_model=ArrearsOut)
async def arrears(
    organization_id: uuid.UUID = Query(...),
    sort: str = Query("due", pattern="^(due|amount)$"),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    items, total, total_outstanding = await core_service.arrears(
        session,
        user=user,
        organization_id=organization_id,
        sort=sort,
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
    group_id: uuid.UUID | None = Query(None),
    method: str | None = Query(None),
    status: str | None = Query(None),
    date_from: date | None = Query(None),
    date_to: date | None = Query(None),
    page: int = Query(1, ge=1, le=10000),
    per_page: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    items, total, total_collected = await core_service.collection_history(
        session,
        user=user,
        organization_id=organization_id,
        student_id=student_id,
        group_id=group_id,
        method=method,
        status=status,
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


# --- Phase 20A: monthly summary --------------------------------------------

@finance_router.get("/monthly-summary", response_model=MonthlySummaryOut)
async def monthly_summary(
    organization_id: uuid.UUID = Query(...),
    year: int | None = Query(default=None, ge=2000, le=2100),
    month: int | None = Query(default=None, ge=1, le=12),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Income this month (net payments received in the month) +
    per-group money. Owner only. year/month are optional and
    default to the current UTC year/month (Fix Round 3 item 08);
    invalid values still 422."""
    now = datetime.now(UTC)
    summary = await core_service.monthly_summary(
        session,
        user=user,
        organization_id=organization_id,
        year=year if year is not None else now.year,
        month=month if month is not None else now.month,
    )
    return MonthlySummaryOut(**summary)
