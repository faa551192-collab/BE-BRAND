"""Link synthetic QA accounts to real relational records (idempotent).

Default is read-only --check. Applying requires
DEMO_LINK_CONFIRM=yes and is intended only for the Demo org:
student -> student record + group enrollment, parent -> guardian
link, teacher -> group.teacher_user_id + weekly schedule.
Phones come from QA_STUDENT_PHONE / QA_PARENT_PHONE /
QA_TEACHER_PHONE (defaults are the Dec-15 synthetic accounts).
No passwords are read or printed.
"""
import argparse
import asyncio
import os
import sys
from datetime import time

PHONES = {
    "STUDENT": os.environ.get("QA_STUDENT_PHONE", "01188880301"),
    "PARENT": os.environ.get("QA_PARENT_PHONE", "01188880302"),
    "TEACHER": os.environ.get("QA_TEACHER_PHONE", "01188880303"),
}


async def _run(apply: bool) -> int:
    from sqlalchemy import select

    from app.db import AsyncSessionLocal
    from app.models import (
        Branch, Group, GroupEnrollment, GroupSchedule, GuardianLink,
        OrganizationMembership, Student, StudentLink, User,
    )
    from app.rls import set_org_context, set_platform_context

    async with AsyncSessionLocal() as session:
        await set_platform_context(session)
        users = {}
        for role, phone in PHONES.items():
            user = (await session.execute(
                select(User).where(User.phone == phone))).scalar_one_or_none()
            if user is None:
                print(f"{role}: account not found")
                return 1
            users[role] = user
        memberships = (await session.execute(select(OrganizationMembership).where(
            OrganizationMembership.user_id.in_([u.id for u in users.values()])))).scalars().all()
        org_ids = {m.organization_id for m in memberships}
        if len(org_ids) != 1:
            print(f"expected one shared org, found {len(org_ids)}")
            return 1
        org_id = org_ids.pop()
        await set_org_context(session, org_id)
        branch = (await session.execute(select(Branch).where(
            Branch.organization_id == org_id, Branch.is_default.is_(True)))).scalar_one_or_none()
        student = (await session.execute(select(Student).where(
            Student.organization_id == org_id, Student.code == "9999"))).scalar_one_or_none()
        group = (await session.execute(select(Group).where(
            Group.organization_id == org_id).order_by(Group.created_at))).scalars().first()
        links = {
            "student_link": (await session.execute(select(StudentLink).where(
                StudentLink.user_id == users["STUDENT"].id))).scalar_one_or_none(),
            "guardian_link": (await session.execute(select(GuardianLink).where(
                GuardianLink.parent_user_id == users["PARENT"].id))).scalar_one_or_none(),
        }
        print(f"org={org_id} branch={'yes' if branch else 'no'} "
              f"student_record={'yes' if student else 'no'} group={'yes' if group else 'no'} "
              f"student_link={'yes' if links['student_link'] else 'no'} "
              f"guardian_link={'yes' if links['guardian_link'] else 'no'} "
              f"teacher_on_group={'yes' if group and group.teacher_user_id == users['TEACHER'].id else 'no'}")
        if not apply:
            print("check only — nothing changed")
            return 0
        if os.environ.get("DEMO_LINK_CONFIRM") != "yes":
            print("refusing: set DEMO_LINK_CONFIRM=yes", file=sys.stderr)
            return 2
        if branch is None:
            branch = Branch(organization_id=org_id, name="الفرع الرئيسي", is_default=True)
            session.add(branch); await session.flush()
        if student is None:
            student = Student(organization_id=org_id, branch_id=branch.id, code="9999",
                              full_name="يوسف أحمد", grade_level="prep3")
            session.add(student); await session.flush()
        if group is None:
            group = Group(organization_id=org_id, branch_id=branch.id,
                          name="مجموعة تجريبية", grade_level="prep3")
            session.add(group); await session.flush()
        group.teacher_user_id = users["TEACHER"].id
        if links["student_link"] is None:
            session.add(StudentLink(organization_id=org_id,
                                    user_id=users["STUDENT"].id, student_id=student.id))
        if links["guardian_link"] is None:
            session.add(GuardianLink(organization_id=org_id,
                                     parent_user_id=users["PARENT"].id, student_id=student.id))
        enrolled = (await session.execute(select(GroupEnrollment).where(
            GroupEnrollment.group_id == group.id, GroupEnrollment.student_id == student.id,
            GroupEnrollment.ended_at.is_(None)))).scalar_one_or_none()
        if enrolled is None:
            session.add(GroupEnrollment(organization_id=org_id,
                                        group_id=group.id, student_id=student.id))
        schedule = (await session.execute(select(GroupSchedule).where(
            GroupSchedule.group_id == group.id))).scalar_one_or_none()
        if schedule is None:
            session.add(GroupSchedule(organization_id=org_id, group_id=group.id, weekday=0,
                                      start_time=time(16, 0), end_time=time(17, 0)))
        await session.commit()
        print("demo accounts linked")
        return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--check", action="store_true")
    group.add_argument("--apply", action="store_true")
    args = parser.parse_args(argv)
    return asyncio.run(_run(apply=args.apply))


if __name__ == "__main__":
    sys.exit(main())
