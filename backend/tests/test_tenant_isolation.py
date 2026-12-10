"""Tenant-isolation tests (Phase 3 foundation — the Phase 5 release
blocker starts here, at the query + constraint level).

- A query scoped to org A returns no org B rows.
- A cross-organization reference is rejected by the composite foreign key
  (organization_id is part of the FK), not just by application code.
"""

import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.models import Branch, Group, GroupEnrollment, Organization, Student


async def _make_org(session, name: str, slug: str) -> Organization:
    org = Organization(name=name, slug=slug)
    session.add(org)
    await session.flush()
    return org


async def _make_branch(session, org: Organization) -> Branch:
    """Phase 17 Step 2: students/groups carry a NOT NULL branch_id."""
    branch = Branch(organization_id=org.id, name="Main branch", is_default=True)
    session.add(branch)
    await session.flush()
    return branch


async def test_org_scoped_query_returns_no_other_org_rows(session):
    org_a = await _make_org(session, "Org A", "org-a-isolation")
    org_b = await _make_org(session, "Org B", "org-b-isolation")
    branch_a = await _make_branch(session, org_a)
    branch_b = await _make_branch(session, org_b)
    session.add_all(
        [
            Student(
                organization_id=org_a.id,
                branch_id=branch_a.id,
                full_name="Student A",
                grade_level="prep1",
            ),
            Student(
                organization_id=org_b.id,
                branch_id=branch_b.id,
                full_name="Student B",
                grade_level="prep1",
            ),
        ]
    )
    await session.commit()

    rows = (
        await session.execute(
            select(Student).where(Student.organization_id == org_a.id)
        )
    ).scalars().all()

    assert len(rows) == 1
    assert rows[0].full_name == "Student A"
    assert all(r.organization_id == org_a.id for r in rows)


async def test_cross_org_enrollment_rejected_by_composite_fk(session):
    org_a = await _make_org(session, "Org A2", "org-a2-isolation")
    org_b = await _make_org(session, "Org B2", "org-b2-isolation")
    branch_a = await _make_branch(session, org_a)
    branch_b = await _make_branch(session, org_b)
    group_a = Group(
        organization_id=org_a.id,
        branch_id=branch_a.id,
        name="Group A",
        grade_level="prep1",
    )
    student_b = Student(
        organization_id=org_b.id,
        branch_id=branch_b.id,
        full_name="Student B2",
        grade_level="prep1",
    )
    session.add_all([group_a, student_b])
    await session.flush()

    # Group belongs to org A, student belongs to org B: the composite FK
    # (student_id, organization_id) -> students(id, organization_id) must
    # reject this, because no student row has (student_b.id, org_a.id).
    session.add(
        GroupEnrollment(
            organization_id=org_a.id,
            group_id=group_a.id,
            student_id=student_b.id,
        )
    )
    with pytest.raises(IntegrityError):
        await session.flush()
    await session.rollback()
