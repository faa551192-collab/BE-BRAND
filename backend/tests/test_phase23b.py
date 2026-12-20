"""Phase 23B — §23 items 5-10 (Worker B).

Contacts import preview/dedupe/import, scheduled messages (in-app +
wa.me, never auto-WhatsApp), cheating flags (flag, never punish),
model-answer deadline enforcement, org Excel export RBAC/scoping,
pre-session alert idempotency, tenant isolation on new endpoints.
"""

import io
import uuid
from datetime import UTC, date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

import openpyxl
import pytest
from sqlalchemy import select, update

from app.models import (
    AttendanceRecord,
    ExamAttempt,
    GroupSchedule,
    Homework,
    LearningMaterial,
    Notification,
    Student,
)
from app.phase23b import (
    send_pre_session_alerts,
    surface_due_scheduled_messages,
)
from tests.helpers import (
    _reset_rate_limiter,  # noqa: F401
    auth_headers,
    client,  # noqa: F401
    login,
    make_branch,
    make_group_via_api,
    make_member,
    make_student_via_api,
    make_user,
    org_with_roles,
    unique_email,
)

CAIRO = ZoneInfo("Africa/Cairo")


async def _setup(client, session):
    setup = await org_with_roles(session, client)
    org = setup["org"]
    await make_branch(session, org=org)
    group = await make_group_via_api(
        client,
        setup["tokens"],
        org.id,
        teacher_user_id=str(setup["users"]["TEACHER"].id),
    )
    s1 = await make_student_via_api(
        client, setup["tokens"], org.id, code="1101"
    )
    r = await client.post(
        f"/api/v1/groups/{group['id']}/enrollments?organization_id={org.id}",
        json={"student_id": s1["id"]},
        headers=auth_headers(setup["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    r = await client.post(
        f"/api/v1/students/{s1['id']}/student-link?organization_id={org.id}",
        json={"user_id": str(setup["users"]["STUDENT"].id)},
        headers=auth_headers(setup["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    return {**setup, "group": group, "s1": s1}


def _owner(setup):
    return auth_headers(setup["tokens"]["ORGANIZATION_OWNER"])


# --- §23.5 contacts ----------------------------------------------------------


@pytest.mark.asyncio
async def test_contacts_preview_dedupe_and_import(session, client):
    ctx = await _setup(client, session)
    org = ctx["org"]
    rows = [
        # ready (Arabic-Indic digits normalize)
        {"full_name": "Mona Adel", "phone": "٠١٠٩٩٩٩٨٨٨٨"},
        # duplicate of existing s1 phone 01011111111
        {"full_name": "Copy Cat", "phone": "+20 101 111 1111"},
        # duplicate code of s1
        {"full_name": "Code Copy", "phone": "01077777777", "code": "1101"},
        # duplicate within batch
        {"full_name": "Mona Again", "phone": "01099998888"},
        # invalid: no name / bad grade
        {"full_name": "", "phone": "01055555555"},
        {"full_name": "Bad Grade", "grade_level": "prep9"},
    ]
    r = await client.post(
        f"/api/v1/students/contacts/preview?organization_id={org.id}",
        json={"rows": rows, "default_grade_level": "prep2"},
        headers=_owner(ctx),
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["counts"] == {"ready": 1, "duplicate": 3, "invalid": 2}
    assert body["rows"][0]["phone"] == "01099998888"
    assert body["rows"][0]["grade_level"] == "prep2"
    # Preview creates nothing.
    count = len(
        (
            await session.execute(
                select(Student).where(Student.organization_id == org.id)
            )
        ).scalars().all()
    )
    assert count == 1

    r = await client.post(
        f"/api/v1/students/contacts/import?organization_id={org.id}",
        json={
            "rows": rows,
            "default_grade_level": "prep2",
            "group_id": ctx["group"]["id"],
        },
        headers=_owner(ctx),
    )
    assert r.status_code == 201, r.text
    assert r.json()["created"] == 1
    imported = (
        await session.execute(
            select(Student).where(
                Student.organization_id == org.id,
                Student.full_name == "Mona Adel",
            )
        )
    ).scalar_one()
    assert imported.phone == "01099998888"
    assert imported.grade_level == "prep2"

    # Re-importing the same list creates nothing new (server dedupe).
    r = await client.post(
        f"/api/v1/students/contacts/import?organization_id={org.id}",
        json={"rows": rows, "default_grade_level": "prep2"},
        headers=_owner(ctx),
    )
    assert r.json()["created"] == 0

    # Student role cannot import; org B owner cannot touch org A.
    r = await client.post(
        f"/api/v1/students/contacts/preview?organization_id={org.id}",
        json={"rows": rows, "default_grade_level": "prep1"},
        headers=auth_headers(ctx["tokens"]["STUDENT"]),
    )
    assert r.status_code == 403
    r = await client.post(
        f"/api/v1/students/contacts/import?organization_id={org.id}",
        json={"rows": rows, "default_grade_level": "prep1"},
        headers=auth_headers(ctx["tokens_b"]),
    )
    assert r.status_code == 403


# --- §23.6 scheduled messages -------------------------------------------------


@pytest.mark.asyncio
async def test_scheduled_message_lifecycle(session, client):
    ctx = await _setup(client, session)
    org = ctx["org"]
    send_at = datetime.now(UTC) + timedelta(hours=2)
    r = await client.post(
        f"/api/v1/scheduled-messages?organization_id={org.id}",
        json={
            "title": "تذكير",
            "body": "الحصة بكرة الساعة 4",
            "send_at": send_at.isoformat(),
            "student_id": ctx["s1"]["id"],
        },
        headers=_owner(ctx),
    )
    assert r.status_code == 201, r.text
    msg = r.json()
    assert msg["status"] == "scheduled"
    # wa.me link ready for the parent phone (manual send).
    assert msg["wa_link"].startswith("https://wa.me/201022222222?text=")

    # Past send_at rejected; student cannot schedule; org B isolated.
    r = await client.post(
        f"/api/v1/scheduled-messages?organization_id={org.id}",
        json={
            "title": "x",
            "body": "y",
            "send_at": (datetime.now(UTC) - timedelta(hours=1)).isoformat(),
        },
        headers=_owner(ctx),
    )
    assert r.status_code == 422
    r = await client.get(
        f"/api/v1/scheduled-messages?organization_id={org.id}",
        headers=auth_headers(ctx["tokens_b"]),
    )
    assert r.status_code == 403

    # Not due yet -> nothing surfaces.
    assert await surface_due_scheduled_messages(session) == 0
    # Due -> surfaces once, notifies teacher + student, idempotent.
    later = send_at + timedelta(minutes=1)
    assert await surface_due_scheduled_messages(session, now=later) == 1
    assert await surface_due_scheduled_messages(session, now=later) == 0
    notes = (
        await session.execute(
            select(Notification).where(
                Notification.organization_id == org.id,
                Notification.entity_id == uuid.UUID(msg["id"]),
            )
        )
    ).scalars().all()
    types = {n.type for n in notes}
    assert "scheduled_message_due" in types
    assert "scheduled_message" in types
    due_note = next(n for n in notes if n.type == "scheduled_message_due")
    assert "wa.me" in due_note.body

    r = await client.get(
        f"/api/v1/scheduled-messages?organization_id={org.id}",
        headers=_owner(ctx),
    )
    assert r.json()[0]["status"] == "due"
    # Teacher taps wa.me and marks sent manually.
    r = await client.post(
        f"/api/v1/scheduled-messages/{msg['id']}/mark-sent"
        f"?organization_id={org.id}",
        headers=_owner(ctx),
    )
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "sent"
    assert r.json()["sent_at"] is not None


# --- §23.8 model answer --------------------------------------------------------


@pytest.mark.asyncio
async def test_model_answer_deadline_enforcement(session, client):
    ctx = await _setup(client, session)
    org = ctx["org"]
    due = (date.today() + timedelta(days=2)).isoformat()
    r = await client.post(
        f"/api/v1/homework?organization_id={org.id}",
        json={
            "group_id": ctx["group"]["id"],
            "title": "HW1",
            "due_date": due,
            "total_marks": 10,
            "model_answer": "The answer is goes.",
        },
        headers=_owner(ctx),
    )
    assert r.status_code == 201, r.text
    hw = r.json()
    # Staff see it immediately.
    assert hw["model_answer"] == "The answer is goes."

    student_headers = auth_headers(ctx["tokens"]["STUDENT"])
    r = await client.get(
        f"/api/v1/homework/{hw['id']}?organization_id={org.id}",
        headers=student_headers,
    )
    assert r.status_code == 200, r.text
    # Before deadline: text absent server-side, only the flag.
    assert r.json()["model_answer"] is None
    assert r.json()["has_model_answer"] is True
    assert r.json()["model_answer_available"] is False
    r = await client.get(
        f"/api/v1/homework?organization_id={org.id}", headers=student_headers
    )
    assert r.json()["items"][0]["model_answer"] is None

    # Deadline passes (move due_date into the past in DB).
    await session.execute(
        update(Homework)
        .where(Homework.id == uuid.UUID(hw["id"]))
        .values(due_date=date.today() - timedelta(days=1))
    )
    await session.commit()
    r = await client.get(
        f"/api/v1/homework/{hw['id']}?organization_id={org.id}",
        headers=student_headers,
    )
    assert r.json()["model_answer"] == "The answer is goes."
    assert r.json()["model_answer_available"] is True

    # Explicit visible_at in the future wins over a passed due date.
    future = (datetime.now(UTC) + timedelta(days=1)).isoformat()
    r = await client.patch(
        f"/api/v1/homework/{hw['id']}?organization_id={org.id}",
        json={"model_answer_visible_at": future},
        headers=_owner(ctx),
    )
    assert r.status_code == 200, r.text
    r = await client.get(
        f"/api/v1/homework/{hw['id']}?organization_id={org.id}",
        headers=student_headers,
    )
    assert r.json()["model_answer"] is None


# --- §23.7 cheating flags -------------------------------------------------------


async def _mcq_exam(client, ctx, n=6):
    questions = [
        {
            "question_text": f"Q{i}",
            "options": ["a", "b", "c"],
            "correct_option": 0,
        }
        for i in range(n)
    ]
    r = await client.post(
        f"/api/v1/exams?organization_id={ctx['org'].id}",
        json={
            "group_id": ctx["group"]["id"],
            "title": "Quiz",
            "total_marks": 10,
            "mode": "mcq",
            "questions": questions,
        },
        headers=_owner(ctx),
    )
    assert r.status_code == 201, r.text
    exam = r.json()
    r = await client.get(
        f"/api/v1/exams/{exam['id']}/questions?organization_id={ctx['org'].id}",
        headers=_owner(ctx),
    )
    qids = [q["id"] for q in r.json()["questions"]]
    return exam, qids


async def _add_student_user(client, session, ctx, name, phone):
    student = await make_student_via_api(
        client, ctx["tokens"], ctx["org"].id, full_name=name, phone=phone
    )
    r = await client.post(
        f"/api/v1/groups/{ctx['group']['id']}/enrollments"
        f"?organization_id={ctx['org'].id}",
        json={"student_id": student["id"]},
        headers=_owner(ctx),
    )
    assert r.status_code == 201, r.text
    user = await make_user(session, email=unique_email("stu"))
    await make_member(session, org=ctx["org"], user=user, role="STUDENT")
    r = await client.post(
        f"/api/v1/students/{student['id']}/student-link"
        f"?organization_id={ctx['org'].id}",
        json={"user_id": str(user.id)},
        headers=_owner(ctx),
    )
    assert r.status_code == 201, r.text
    tokens = await login(client, user.email)
    return student, tokens


@pytest.mark.asyncio
async def test_cheating_flags_flag_not_punish(session, client):
    ctx = await _setup(client, session)
    org = ctx["org"]
    exam, qids = await _mcq_exam(client, ctx)
    s2, tokens2 = await _add_student_user(
        client, session, ctx, "Sara Two", "01033333333"
    )
    answers = [
        {"question_id": q, "selected_option": 1} for q in qids
    ]
    # Student 1: take (stamps start) then submit fast, same device.
    student_headers = auth_headers(ctx["tokens"]["STUDENT"])
    r = await client.get(
        f"/api/v1/exams/{exam['id']}/take?organization_id={org.id}",
        headers=student_headers,
    )
    assert r.status_code == 200, r.text
    r = await client.post(
        f"/api/v1/exams/{exam['id']}/submit?organization_id={org.id}",
        json={"answers": answers, "device_fingerprint": "device-xyz"},
        headers=student_headers,
    )
    assert r.status_code == 200, r.text
    marks1 = r.json()["marks"]
    # Student 2: identical answers, same device, no take-view.
    r = await client.post(
        f"/api/v1/exams/{exam['id']}/submit?organization_id={org.id}",
        json={"answers": answers, "device_fingerprint": "device-xyz"},
        headers=auth_headers(tokens2),
    )
    assert r.status_code == 200, r.text

    r = await client.get(
        f"/api/v1/exams/{exam['id']}/cheating-flags?organization_id={org.id}",
        headers=_owner(ctx),
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["action"] == "flag_only_never_auto_punish"
    by_student = {f["student_id"]: f for f in body["flagged"]}
    assert ctx["s1"]["id"] in by_student
    assert s2["id"] in by_student
    types1 = {f["type"] for f in by_student[ctx["s1"]["id"]]["flags"]}
    types2 = {f["type"] for f in by_student[s2["id"]]["flags"]}
    assert "identical_answers" in types1 and "same_device" in types1
    assert "fast_answers" in types1  # seconds, threshold 18s
    assert "identical_answers" in types2 and "same_device" in types2
    # No take-view -> no duration -> never fast-flagged (honest).
    assert "fast_answers" not in types2

    # Marks unchanged by flagging (flag only, never auto-zero).
    r = await client.get(
        f"/api/v1/exams/{exam['id']}/results?organization_id={org.id}",
        headers=_owner(ctx),
    )
    marks = {row["student_id"]: row["marks"] for row in r.json()["items"]}
    assert marks[ctx["s1"]["id"]] == marks1

    # Raw fingerprint never stored; students/org B cannot read flags.
    attempt = (
        await session.execute(
            select(ExamAttempt).where(
                ExamAttempt.student_id == uuid.UUID(ctx["s1"]["id"])
            )
        )
    ).scalar_one()
    assert attempt.device_hash and "device-xyz" not in attempt.device_hash
    assert attempt.duration_seconds is not None
    r = await client.get(
        f"/api/v1/exams/{exam['id']}/cheating-flags?organization_id={org.id}",
        headers=student_headers,
    )
    assert r.status_code == 403
    r = await client.get(
        f"/api/v1/exams/{exam['id']}/cheating-flags?organization_id={org.id}",
        headers=auth_headers(ctx["tokens_b"]),
    )
    assert r.status_code == 403


# --- §23.9 org export ------------------------------------------------------------


@pytest.mark.asyncio
async def test_org_export_rbac_and_scoping(session, client):
    ctx = await _setup(client, session)
    org = ctx["org"]
    # A student + fee in org B must never appear in org A's export.
    await make_branch(session, org=ctx["org_b"])
    r = await client.post(
        f"/api/v1/students?organization_id={ctx['org_b'].id}",
        json={"full_name": "Org B Secret", "grade_level": "prep1"},
        headers=auth_headers(ctx["tokens_b"]),
    )
    assert r.status_code == 201, r.text

    r = await client.get(
        f"/api/v1/org-export.xlsx?organization_id={org.id}",
        headers=_owner(ctx),
    )
    assert r.status_code == 200, r.text
    assert "spreadsheetml" in r.headers["content-type"]
    wb = openpyxl.load_workbook(io.BytesIO(r.content))
    assert wb.sheetnames == [
        "Students", "Groups", "Attendance", "Grades", "Fees", "Payments",
    ]
    names = [row[2] for row in wb["Students"].iter_rows(min_row=2, values_only=True)]
    assert "Ahmed Ali" in names
    assert "Org B Secret" not in names

    # Teacher/student/org-B owner are refused.
    for headers in (
        auth_headers(ctx["tokens"]["TEACHER"]),
        auth_headers(ctx["tokens"]["STUDENT"]),
        auth_headers(ctx["tokens_b"]),
    ):
        r = await client.get(
            f"/api/v1/org-export.xlsx?organization_id={org.id}", headers=headers
        )
        assert r.status_code == 403


# --- §23.10 pre-session alerts -----------------------------------------------------


@pytest.mark.asyncio
async def test_pre_session_alert_idempotent(session, client):
    ctx = await _setup(client, session)
    org = ctx["org"]
    group_id = uuid.UUID(ctx["group"]["id"])
    # Session today (Cairo) starting in 20 minutes.
    cairo_now = datetime.now(CAIRO)
    starts = cairo_now + timedelta(minutes=20)
    session_date = starts.date()
    js_weekday = (session_date.weekday() + 1) % 7
    session.add(
        GroupSchedule(
            organization_id=org.id,
            group_id=group_id,
            weekday=js_weekday,
            start_time=time(starts.hour, starts.minute),
        )
    )
    session.add(
        LearningMaterial(
            organization_id=org.id,
            group_id=group_id,
            title="Unit 3 worksheet",
            source_type="youtube",
            source_url="https://youtube.com/watch?v=x",
            created_by=ctx["users"]["TEACHER"].id,
        )
    )
    # Absence-prone: s1 absent 2 of 3 recent sessions.
    for i, status in enumerate(["absent", "absent", "present"]):
        session.add(
            AttendanceRecord(
                organization_id=org.id,
                group_id=group_id,
                student_id=uuid.UUID(ctx["s1"]["id"]),
                session_date=date.today() - timedelta(days=i + 1),
                status=status,
                recorded_by=ctx["users"]["TEACHER"].id,
            )
        )
    await session.commit()

    # Scope to this org: the worker job scans all orgs, so an
    # unscoped count picks up other tests' schedules that happen
    # to be due at wall-clock run time (CI #605: assert 10 == 0).
    now = starts.astimezone(UTC) - timedelta(minutes=20)
    assert await send_pre_session_alerts(session, now=now, organization_id=org.id) == 1
    # Second run: no duplicate (idempotent).
    assert await send_pre_session_alerts(session, now=now, organization_id=org.id) == 0
    notes = (
        await session.execute(
            select(Notification).where(
                Notification.organization_id == org.id,
                Notification.type == "pre_session_alert",
            )
        )
    ).scalars().all()
    assert len(notes) == 1
    assert notes[0].user_id == ctx["users"]["TEACHER"].id
    assert "Unit 3 worksheet" in notes[0].body
    assert "Ahmed Ali" in notes[0].body

    # Far from any session: nothing.
    far = now - timedelta(hours=6)
    assert await send_pre_session_alerts(session, now=far, organization_id=org.id) == 0
