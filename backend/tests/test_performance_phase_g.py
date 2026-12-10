"""Phase G — performance tests: SQL pagination (no more loading whole
tables into memory) and the new indexes.

Runs on the real test database. "Pagination" here means the database
returns only the requested page (SQL OFFSET/LIMIT + COUNT), not the
whole table sliced in Python.
"""
import uuid

from sqlalchemy import text

from app.core import attendance_summary, grades_summary
from app.models import Group, GroupEnrollment, Student
from tests.helpers import (
    auth_headers,
    client,  # noqa: F401  (fixture)
    make_branch,
    org_with_roles,
)


async def test_list_students_per_page_capped_at_100(client, session):
    """per_page above 100 is rejected (422) and per_page=100 returns at
    most 100 rows — a client cannot ask for the whole table in one
    request; the cap is enforced by validation on every list endpoint."""
    data = await org_with_roles(session, client)
    org_id = data["org"].id
    headers = auth_headers(data["tokens"]["ORGANIZATION_OWNER"])
    too_big = await client.get(
        f"/api/v1/students?organization_id={org_id}&per_page=200",
        headers=headers,
    )
    assert too_big.status_code == 422
    ok = await client.get(
        f"/api/v1/students?organization_id={org_id}&per_page=100",
        headers=headers,
    )
    assert ok.status_code == 200
    body = ok.json()
    assert body["per_page"] == 100
    assert len(body["items"]) <= 100


async def test_attendance_summary_paginates_in_sql(client, session):
    """attendance_summary page 1 and page 2 return different students
    and the total matches the group size — the paging now happens in
    SQL (COUNT + OFFSET/LIMIT), not by loading every student."""
    data = await org_with_roles(session, client)
    org = data["org"]
    owner = data["users"]["ORGANIZATION_OWNER"]
    teacher = data["users"]["TEACHER"]
    # Phase 17 Step 2: groups/students carry a NOT NULL branch_id.
    branch = await make_branch(session, org=org)
    group = Group(
        id=uuid.uuid4(),
        organization_id=org.id,
        branch_id=branch.id,
        name="G-Pagination",
        grade_level="prep1",
        teacher_user_id=teacher.id,
    )
    session.add(group)
    students = []
    for i in range(5):
        s = Student(
            id=uuid.uuid4(),
            organization_id=org.id,
            branch_id=branch.id,
            full_name=f"Page Student {i}",
            grade_level="prep1",
        )
        session.add(s)
        students.append(s)
    # Flush the students first: the enrollment's composite FK
    # (student_id, organization_id) needs the student row to exist.
    await session.flush()
    for s in students:
        session.add(
            GroupEnrollment(
                id=uuid.uuid4(),
                organization_id=org.id,
                group_id=group.id,
                student_id=s.id,
            )
        )
    await session.commit()
    page1, total1 = await attendance_summary(
        session, user=owner, organization_id=org.id, group_id=group.id,
        page=1, per_page=2,
    )
    page2, total2 = await attendance_summary(
        session, user=owner, organization_id=org.id, group_id=group.id,
        page=2, per_page=2,
    )
    assert total1 == 5 and total2 == 5
    assert len(page1) == 2 and len(page2) == 2
    assert {row["student_id"] for row in page1}.isdisjoint(
        {row["student_id"] for row in page2}
    )


async def test_grades_summary_paginates_in_sql(client, session):
    """Same pagination guarantee for grades_summary."""
    data = await org_with_roles(session, client)
    org = data["org"]
    owner = data["users"]["ORGANIZATION_OWNER"]
    teacher = data["users"]["TEACHER"]
    # Phase 17 Step 2: groups/students carry a NOT NULL branch_id.
    branch = await make_branch(session, org=org)
    group = Group(
        id=uuid.uuid4(),
        organization_id=org.id,
        branch_id=branch.id,
        name="G-Grades-Page",
        grade_level="prep2",
        teacher_user_id=teacher.id,
    )
    session.add(group)
    students = []
    for i in range(4):
        s = Student(
            id=uuid.uuid4(),
            organization_id=org.id,
            branch_id=branch.id,
            full_name=f"Grade Page Student {i}",
            grade_level="prep2",
        )
        session.add(s)
        students.append(s)
    # Flush the students first: the enrollment's composite FK
    # (student_id, organization_id) needs the student row to exist.
    await session.flush()
    for s in students:
        session.add(
            GroupEnrollment(
                id=uuid.uuid4(),
                organization_id=org.id,
                group_id=group.id,
                student_id=s.id,
            )
        )
    await session.commit()
    page1, total1 = await grades_summary(
        session, user=owner, organization_id=org.id, group_id=group.id,
        page=1, per_page=3,
    )
    page2, total2 = await grades_summary(
        session, user=owner, organization_id=org.id, group_id=group.id,
        page=2, per_page=3,
    )
    assert total1 == 4 and total2 == 4
    assert len(page1) == 3 and len(page2) == 1
    assert {row["student_id"] for row in page1}.isdisjoint(
        {row["student_id"] for row in page2}
    )


async def test_phase_g_indexes_exist(session):
    """The four Phase G indexes (and the pg_trgm extension they need)
    exist on the real database."""
    rows = (
        await session.execute(
            text(
                "SELECT indexname FROM pg_indexes "
                "WHERE indexname IN ("
                "'ix_students_org_created', "
                "'ix_students_full_name_trgm', "
                "'ix_payments_org_received', "
                "'ix_fees_org_due_created')"
            )
        )
    ).scalars().all()
    assert sorted(rows) == [
        "ix_fees_org_due_created",
        "ix_payments_org_received",
        "ix_students_full_name_trgm",
        "ix_students_org_created",
    ]
    ext = (
        await session.execute(
            text("SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm'")
        )
    ).all()
    assert ext, "pg_trgm extension is missing"
