"""Retention (owner spec Dec 12): homework month close/archive +
full group deletion cascade.

Semantics under test (app/retention.py):
- A homework month (due_date month, else creation month, Cairo) is
  open -> closed (manual) -> archived (month ended, scheduled job).
  Closed/archived: no submissions, no edits, no new homework into
  the month. Browsable by month inside the group.
- Deleting a group = hard cascade of ALL group-owned data, OWNER
  only, typed exact-name confirmation. Students, fees/payments,
  links and org-wide rows survive. Audit log holds counts only.
"""

import uuid
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal

import pytest
from sqlalchemy import func, select

from app.models import (
    AttendanceRecord,
    AuditLog,
    Exam,
    ExamAnswer,
    ExamAttempt,
    ExamQuestion,
    ExamResult,
    Fee,
    Group,
    GroupEnrollment,
    GroupSchedule,
    Homework,
    HomeworkMonthClosure,
    HomeworkSubmission,
    HomeworkSubmissionFile,
    LearningMaterial,
    LessonWatchSegment,
    Notification,
    Payment,
    PreSessionAlert,
    RevisionQuizDraft,
    RevisionQuizDraftQuestion,
    ScheduledMessage,
    SpeakingSubmission,
    SpeakingTask,
    StoredFile,
    Student,
    StudentInvite,
    SubstituteDelegation,
    VoiceFeedback,
)
from app.retention import close_elapsed_homework_months, current_month_key
from tests.helpers import (
    auth_headers,
    client,  # noqa: F401  (fixture)
    make_group_via_api,
    make_student_via_api,
    org_with_roles,
)

pytestmark = pytest.mark.asyncio


async def _enroll(client, tokens, org_id, group_id, student_id):
    r = await client.post(
        f"/api/v1/groups/{group_id}/enrollments?organization_id={org_id}",
        json={"student_id": student_id},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text


async def _count(session, model, **where):
    stmt = select(func.count()).select_from(model)
    for key, value in where.items():
        stmt = stmt.where(getattr(model, key) == value)
    return (await session.execute(stmt)).scalar_one()


async def test_group_delete_cascade_completeness_and_survival(
    client, session
):
    setup = await org_with_roles(session, client)
    org, tokens, users = setup["org"], setup["tokens"], setup["users"]
    owner = tokens["ORGANIZATION_OWNER"]
    group = await make_group_via_api(client, tokens, org.id, name="Doomed")
    other = await make_group_via_api(client, tokens, org.id, name="Safe")
    student = await make_student_via_api(client, tokens, org.id)
    sid, gid = uuid.UUID(student["id"]), uuid.UUID(group["id"])
    await _enroll(client, tokens, org.id, group["id"], student["id"])
    await _enroll(client, tokens, org.id, other["id"], student["id"])
    owner_id = users["ORGANIZATION_OWNER"].id
    now = datetime.now(timezone.utc)

    # Seed one of everything group-owned (+ student-owned survivors).
    hw = Homework(
        organization_id=org.id, group_id=gid, title="HW",
        due_date=date.today(), total_marks=Decimal(10),
        created_by=owner_id,
    )
    exam = Exam(
        organization_id=org.id, group_id=gid, title="Exam",
        total_marks=Decimal(20),
    )
    org_exam = Exam(
        organization_id=org.id, group_id=None, title="Org exam",
        total_marks=Decimal(20),
    )
    material = LearningMaterial(
        organization_id=org.id, group_id=gid, title="Lesson",
        source_type="youtube", source_url="https://youtu.be/x",
        created_by=owner_id,
    )
    speaking = SpeakingTask(
        organization_id=org.id, group_id=gid, title="Speak",
        created_by=owner_id,
    )
    draft = RevisionQuizDraft(
        organization_id=org.id, group_id=gid, title="Draft",
        lesson_text="text", created_by=owner_id,
    )
    fee = Fee(
        organization_id=org.id, student_id=sid, amount=15000,
        description="December",
    )
    session.add_all([hw, exam, org_exam, material, speaking, draft, fee])
    await session.flush()
    sub = HomeworkSubmission(
        organization_id=org.id, homework_id=hw.id, student_id=sid,
        status="submitted", content="answer",
        file_storage_key=f"{org.id}/hwfile.jpg",
        file_mime_type="image/jpeg", file_original_name="hw.jpg",
        file_size_bytes=3,
    )
    speak_sub = SpeakingSubmission(
        organization_id=org.id, speaking_task_id=speaking.id,
        student_id=sid, content="hello",
    )
    question = ExamQuestion(
        organization_id=org.id, exam_id=exam.id, position=0,
        question_text="q?", options=["a", "b"], correct_option=0,
    )
    session.add_all([sub, speak_sub, question])
    await session.flush()
    session.add_all([
        AttendanceRecord(
            organization_id=org.id, group_id=gid, student_id=sid,
            session_date=date.today(), status="present",
            recorded_by=owner_id,
        ),
        GroupSchedule(
            organization_id=org.id, group_id=gid, weekday=6,
            start_time=time(16, 0),
        ),
        StudentInvite(
            organization_id=org.id, group_id=gid, student_id=sid,
            token=f"tok-{uuid.uuid4().hex}", created_by=owner_id,
        ),
        ExamResult(
            organization_id=org.id, exam_id=exam.id, student_id=sid,
            marks=Decimal(18),
        ),
        ExamResult(
            organization_id=org.id, exam_id=org_exam.id, student_id=sid,
            marks=Decimal(15),
        ),
        ExamAnswer(
            organization_id=org.id, exam_id=exam.id, student_id=sid,
            question_id=question.id, selected_option=0, is_correct=True,
        ),
        ExamAttempt(
            organization_id=org.id, exam_id=exam.id, student_id=sid,
            started_at=now, submitted_at=now, duration_seconds=60,
        ),
        RevisionQuizDraftQuestion(
            organization_id=org.id, draft_id=draft.id, position=0,
            question_text="q?", options=["a", "b"], correct_option=1,
        ),
        LessonWatchSegment(
            organization_id=org.id, material_id=material.id,
            student_id=sid, segment_start_seconds=0,
            segment_end_seconds=30, playback_rate=1.0,
        ),
        VoiceFeedback(
            organization_id=org.id, homework_submission_id=sub.id,
            student_id=sid, created_by=owner_id,
            mime_type="audio/ogg", size_bytes=3, audio=b"abc",
        ),
        StoredFile(
            organization_id=org.id, kind="homework",
            storage_key=f"{org.id}/hwfile.jpg",
            mime_type="image/jpeg", size_bytes=3, data=b"abc",
        ),
        HomeworkSubmissionFile(
            organization_id=org.id, submission_id=sub.id,
            storage_key=f"{org.id}/hwfile2.jpg",
            mime_type="image/jpeg", original_name="hw2.jpg",
            size_bytes=3,
        ),
        StoredFile(
            organization_id=org.id, kind="homework",
            storage_key=f"{org.id}/hwfile2.jpg",
            mime_type="image/jpeg", size_bytes=3, data=b"abc",
        ),
        ScheduledMessage(
            organization_id=org.id, created_by=owner_id, group_id=gid,
            title="t", body="b", send_at=now + timedelta(days=1),
        ),
        PreSessionAlert(
            organization_id=org.id, group_id=gid,
            session_date=date.today(), start_time=time(16, 0),
            recipient_user_id=owner_id,
        ),
        SubstituteDelegation(
            organization_id=org.id, group_id=gid,
            substitute_user_id=users["TEACHER"].id,
            granted_by=owner_id, starts_at=now,
            ends_at=now + timedelta(days=1),
        ),
        HomeworkMonthClosure(
            organization_id=org.id, group_id=gid,
            month_key="2026-11", closed_at=now, archived_at=now,
        ),
        Notification(
            organization_id=org.id, user_id=users["STUDENT"].id,
            type="homework_created", title="t", body="b",
            entity_type="homework", entity_id=hw.id,
        ),
        Payment(
            organization_id=org.id, fee_id=fee.id, student_id=sid,
            amount=15000, method="cash", received_by=owner_id,
        ),
    ])
    await session.commit()

    r = await client.request(
        "DELETE",
        f"/api/v1/groups/{gid}?organization_id={org.id}",
        json={"confirm_name": "Doomed"},
        headers=auth_headers(owner),
    )
    assert r.status_code == 200, r.text
    counts = r.json()["deleted_counts"]
    for key in (
        "group_enrollments", "group_schedules", "attendance_records",
        "student_invites", "homework", "homework_submissions",
        "exams", "exam_questions", "exam_answers", "exam_results",
        "exam_attempts", "revision_quiz_drafts",
        "revision_quiz_draft_questions", "speaking_tasks",
        "speaking_submissions", "learning_materials",
        "lesson_watch_segments", "voice_feedback", "stored_files",
        "scheduled_messages", "pre_session_alerts",
        "substitute_delegations", "homework_month_closures",
        "notifications", "homework_submission_files",
    ):
        assert counts.get(key, 0) >= 1, (key, counts)

    hw_id, fee_id, org_exam_id = hw.id, fee.id, org_exam.id
    assert await _count(session, Group, id=gid) == 0
    for model, where in [
        (GroupEnrollment, {"group_id": gid}),
        (AttendanceRecord, {"group_id": gid}),
        (Homework, {"group_id": gid}),
        (Exam, {"group_id": gid}),
        (LearningMaterial, {"group_id": gid}),
        (SpeakingTask, {"group_id": gid}),
        (HomeworkSubmission, {"homework_id": hw_id}),
        (StoredFile, {"storage_key": f"{org.id}/hwfile.jpg"}),
    ]:
        assert await _count(session, model, **where) == 0, model
    # Survivors: student, other group + enrollment, fee + payment,
    # org-wide exam + its result.
    assert await _count(session, Student, id=sid) == 1
    assert await _count(session, Group, id=uuid.UUID(other["id"])) == 1
    assert await _count(
        session, GroupEnrollment, group_id=uuid.UUID(other["id"])
    ) == 1
    assert await _count(session, Fee, id=fee_id) == 1
    assert await _count(session, Payment, fee_id=fee_id) == 1
    assert await _count(session, Exam, id=org_exam_id) == 1
    assert await _count(session, ExamResult, exam_id=org_exam_id) == 1
    # Audit: counts only, no group name / content.
    audit = (
        await session.execute(
            select(AuditLog).where(
                AuditLog.action == "group.deleted_cascade",
                AuditLog.target_id == gid,
            )
        )
    ).scalar_one()
    assert audit.details["deleted_counts"]["homework"] == 1
    assert "Doomed" not in str(audit.details)


async def test_group_delete_cross_org_and_non_owner_blocked(
    client, session
):
    setup = await org_with_roles(session, client)
    org, tokens = setup["org"], setup["tokens"]
    group = await make_group_via_api(client, tokens, org.id, name="Mine")
    url = f"/api/v1/groups/{group['id']}"
    # Other org's owner, both org selectors.
    for org_id in (org.id, setup["org_b"].id):
        r = await client.request(
            "DELETE", f"{url}?organization_id={org_id}",
            json={"confirm_name": "Mine"},
            headers=auth_headers(setup["tokens_b"]),
        )
        assert r.status_code == 403, r.text
    # Non-owner roles in the right org.
    for role in ("ADMIN", "TEACHER", "ASSISTANT", "STUDENT", "PARENT"):
        r = await client.request(
            "DELETE", f"{url}?organization_id={org.id}",
            json={"confirm_name": "Mine"},
            headers=auth_headers(tokens[role]),
        )
        assert r.status_code == 403, (role, r.text)
    assert await _count(session, Group, id=uuid.UUID(group["id"])) == 1


async def _homework_world(client, session):
    setup = await org_with_roles(session, client)
    org, tokens, users = setup["org"], setup["tokens"], setup["users"]
    group = await make_group_via_api(
        client, tokens, org.id, name="HW Group",
        teacher_user_id=str(users["TEACHER"].id),
    )
    student = await make_student_via_api(client, tokens, org.id)
    await _enroll(client, tokens, org.id, group["id"], student["id"])
    r = await client.post(
        f"/api/v1/students/{student['id']}/student-link"
        f"?organization_id={org.id}",
        json={"user_id": str(users["STUDENT"].id)},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code in (200, 201), r.text
    return setup, group, student


async def test_closed_month_rejects_submission_edit_and_create(
    client, session
):
    setup, group, student = await _homework_world(client, session)
    org, tokens = setup["org"], setup["tokens"]
    owner = auth_headers(tokens["ORGANIZATION_OWNER"])
    month = current_month_key()
    r = await client.post(
        f"/api/v1/homework?organization_id={org.id}",
        json={
            "group_id": group["id"], "title": "This month",
            "due_date": date.today().isoformat(), "total_marks": 10,
        },
        headers=owner,
    )
    assert r.status_code == 201, r.text
    hw = r.json()
    assert hw["month"] == month and hw["month_state"] == "open"

    # Manual close of the running month -> closed, not archived.
    r = await client.post(
        f"/api/v1/homework/months/close?organization_id={org.id}",
        json={"group_id": group["id"], "month": month},
        headers=owner,
    )
    assert r.status_code == 200, r.text
    assert r.json()["state"] == "closed"
    assert r.json()["archived_at"] is None

    # Submission rejected.
    r = await client.post(
        f"/api/v1/homework/{hw['id']}/submissions"
        f"?organization_id={org.id}",
        json={"content": "late answer"},
        headers=auth_headers(tokens["STUDENT"]),
    )
    assert r.status_code == 409, r.text
    # Edit rejected.
    r = await client.patch(
        f"/api/v1/homework/{hw['id']}?organization_id={org.id}",
        json={"title": "Edited"},
        headers=owner,
    )
    assert r.status_code == 409, r.text
    # New homework into the closed month rejected.
    r = await client.post(
        f"/api/v1/homework?organization_id={org.id}",
        json={
            "group_id": group["id"], "title": "Sneaky",
            "due_date": date.today().isoformat(), "total_marks": 10,
        },
        headers=owner,
    )
    assert r.status_code == 409, r.text
    # State is honest on read + browse-by-month.
    r = await client.get(
        f"/api/v1/homework/{hw['id']}?organization_id={org.id}",
        headers=owner,
    )
    assert r.json()["month_state"] == "closed"
    r = await client.get(
        f"/api/v1/homework/months?organization_id={org.id}"
        f"&group_id={group['id']}",
        headers=owner,
    )
    assert r.status_code == 200, r.text
    assert r.json()[0]["month"] == month
    assert r.json()[0]["state"] == "closed"
    assert r.json()[0]["homework_count"] == 1
    r = await client.get(
        f"/api/v1/homework?organization_id={org.id}"
        f"&group_id={group['id']}&month={month}",
        headers=owner,
    )
    assert r.json()["total"] == 1
    r = await client.get(
        f"/api/v1/homework?organization_id={org.id}"
        f"&group_id={group['id']}&month=2020-01",
        headers=owner,
    )
    assert r.json()["total"] == 0


async def test_month_end_job_archives_and_closes_elapsed(client, session):
    setup, group, student = await _homework_world(client, session)
    org, tokens, users = setup["org"], setup["tokens"], setup["users"]
    owner = auth_headers(tokens["ORGANIZATION_OWNER"])
    gid = uuid.UUID(group["id"])
    past = date.today().replace(day=1) - timedelta(days=1)
    past_month = f"{past.year:04d}-{past.month:02d}"
    # Homework from last month (seeded; API forbids past due dates)
    # + this month's, manually closed.
    session.add(
        Homework(
            organization_id=org.id, group_id=gid, title="Last month",
            due_date=past, total_marks=Decimal(10),
            created_by=users["ORGANIZATION_OWNER"].id,
        )
    )
    await session.commit()
    month = current_month_key()
    r = await client.post(
        f"/api/v1/homework/months/close?organization_id={org.id}",
        json={"group_id": group["id"], "month": month},
        headers=owner,
    )
    assert r.json()["state"] == "closed"

    # Job as of next month: archives the manual close and
    # closes+archives last month. Idempotent on re-run.
    future = datetime.now(timezone.utc) + timedelta(days=40)
    changed = await close_elapsed_homework_months(session, now=future)
    assert changed >= 2  # + elapsed months from earlier tests
    assert await close_elapsed_homework_months(session, now=future) == 0
    rows = (
        await session.execute(
            select(HomeworkMonthClosure).where(
                HomeworkMonthClosure.group_id == gid
            )
        )
    ).scalars().all()
    by_month = {c.month_key: c for c in rows}
    assert by_month[past_month].archived_at is not None
    assert by_month[past_month].closed_by is None  # the job
    assert by_month[month].archived_at is not None

    # Browse shows both months archived, newest first.
    r = await client.get(
        f"/api/v1/homework/months?organization_id={org.id}"
        f"&group_id={group['id']}",
        headers=owner,
    )
    states = {row["month"]: row["state"] for row in r.json()}
    assert states[past_month] == "archived"
    assert states[month] == "archived"


async def test_close_month_permissions_and_cross_org(client, session):
    setup, group, student = await _homework_world(client, session)
    org, tokens = setup["org"], setup["tokens"]
    month = current_month_key()
    # Student/parent/assistant cannot close; other org cannot either.
    for role in ("STUDENT", "PARENT", "ASSISTANT"):
        r = await client.post(
            f"/api/v1/homework/months/close?organization_id={org.id}",
            json={"group_id": group["id"], "month": month},
            headers=auth_headers(tokens[role]),
        )
        assert r.status_code == 403, (role, r.text)
    r = await client.post(
        f"/api/v1/homework/months/close"
        f"?organization_id={setup['org_b'].id}",
        json={"group_id": group["id"], "month": month},
        headers=auth_headers(setup["tokens_b"]),
    )
    assert r.status_code == 403, r.text
    # The group's own teacher can.
    r = await client.post(
        f"/api/v1/homework/months/close?organization_id={org.id}",
        json={"group_id": group["id"], "month": month},
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 200, r.text
    # Bad month format -> 422.
    r = await client.post(
        f"/api/v1/homework/months/close?organization_id={org.id}",
        json={"group_id": group["id"], "month": "Dec 2026"},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 422, r.text
