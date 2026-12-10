"""Money tests (Phase 3 foundation — D-007).

- fees.amount / payments.amount are INTEGER columns (piasters), not NUMERIC.
- A fractional amount is rejected by the database.
- A payment + its reversal row sum to zero (append-only correction).
"""

import pytest
from sqlalchemy import func, select, text
from sqlalchemy.exc import DBAPIError

from app.models import Branch, Fee, Organization, Payment, Student, User


async def _money_column_type(session, table: str) -> str:
    row = await session.execute(
        text(
            "SELECT data_type FROM information_schema.columns "
            "WHERE table_name = :table AND column_name = 'amount'"
        ),
        {"table": table},
    )
    return row.scalar_one()


async def _make_fee_setup(session, slug: str):
    org = Organization(name=f"Org {slug}", slug=slug)
    session.add(org)
    await session.flush()
    user = User(
        email=f"owner-{slug}@example.com",
        full_name="Owner",
        password_hash="argon2id-placeholder-not-a-real-hash",
    )
    session.add(user)
    await session.flush()
    # Phase 17 Step 2: students carry a NOT NULL branch_id.
    branch = Branch(organization_id=org.id, name="Main branch", is_default=True)
    session.add(branch)
    await session.flush()
    student = Student(
        organization_id=org.id,
        branch_id=branch.id,
        full_name="Student",
        grade_level="prep1",
    )
    session.add(student)
    await session.flush()
    fee = Fee(
        organization_id=org.id,
        student_id=student.id,
        amount=15000,  # 150.00 EGP in piasters
        currency="EGP",
    )
    session.add(fee)
    await session.flush()
    return org, user, student, fee


async def test_money_columns_are_integer(session):
    assert await _money_column_type(session, "fees") == "integer"
    assert await _money_column_type(session, "payments") == "integer"


async def test_fractional_amount_rejected_by_database(session):
    # Raw SQL on purpose: the ORM's Integer type coerces 150.5 -> 150
    # client-side, so only a direct statement proves the COLUMN rejects it.
    org, _, student, _ = await _make_fee_setup(session, "money-frac")
    # Capture plain UUIDs NOW: session.rollback() below expires all ORM
    # attributes, and touching org.id / student.id afterwards would
    # trigger a sync lazy load outside the greenlet (MissingGreenlet).
    org_id = org.id
    student_id = student.id
    await session.commit()  # commit the setup, so the rollback below only
    # discards the rejected statement, not the setup fee.
    with pytest.raises(DBAPIError):
        await session.execute(
            text(
                "INSERT INTO fees (organization_id, student_id, amount, currency) "
                "VALUES (:org, :stu, :amt, 'EGP')"
            ),
            {"org": org_id, "stu": student_id, "amt": 150.5},
        )
    await session.rollback()
    # Scope the count to this test's own organization: conftest does not
    # truncate tables between tests, so other tests' fees may exist in
    # the same test database (Phase 9's finance tests run first
    # alphabetically). The point is that the fractional row was
    # rejected, not that the table is globally empty.
    count = (
        await session.execute(
            select(func.count())
            .select_from(Fee)
            .where(Fee.organization_id == org_id)
        )
    ).scalar_one()
    assert count == 1  # only the setup fee; the fractional row was rejected


async def test_payment_and_reversal_sum_to_zero(session):
    org, user, student, fee = await _make_fee_setup(session, "money-rev")
    payment = Payment(
        organization_id=org.id,
        fee_id=fee.id,
        student_id=student.id,
        amount=15000,
        currency="EGP",
        method="cash",
        received_by=user.id,
        idempotency_key="pay-money-rev-1",
    )
    session.add(payment)
    await session.flush()
    # Append-only correction: a NEW row, negative amount, reversal_of set.
    reversal = Payment(
        organization_id=org.id,
        fee_id=fee.id,
        student_id=student.id,
        amount=-15000,
        currency="EGP",
        method="cash",
        received_by=user.id,
        idempotency_key="pay-money-rev-2",
        reversal_of=payment.id,
    )
    session.add(reversal)
    await session.commit()

    total = (
        await session.execute(
            select(func.coalesce(func.sum(Payment.amount), 0)).where(
                Payment.fee_id == fee.id
            )
        )
    ).scalar_one()
    assert total == 0
