"""Phase 21C — student ideas: revision quizzes, speaking tasks,
leaderboard.

Covers, all through the real API with real Argon2id logins:
- Revision quizzes: teacher-built MCQ with kind='revision' (the
  Phase 19 builder reused, no second builder), Google Forms link
  mode as a revision quiz, kind filter on the exams list, default
  kind 'exam', invalid kind 422, students never see answers.
- AI drafts: create from pasted lesson text, teacher-only (student
  403), generate returns an honest 501 (no LLM provider key is
  configured) and leaves the draft in 'awaiting_generation',
  hand-edit questions in the MCQ editor, publish creates a real
  'revision'/'mcq' exam the student can take and that auto-grades
  into the student file; publish twice 422; delete unpublished.
- Speaking tasks: teacher creates (new task deactivates the old
  one), student sees only the active task, text submission +
  re-submit while unreviewed, teacher review makes it final (422
  on re-submit), student cannot create, students see only their
  own submissions, cross-org 403.
- Leaderboard: points computed ONLY from real records (attendance
  present 2 / homework on time 3 / late 1 / exam round(pct/10) /
  speaking 3) — a student with no activity scores 0; top 3 only
  by default; student sees their own points/rank; hiding the board
  gives students 403 while staff still see it; settings are
  teacher/owner-only; cross-org 403.
"""

import uuid
from datetime import date, timedelta

import pytest
from sqlalchemy import update

from app.models import Homework
from tests.helpers import (
    STRONG_PASSWORD,
    _reset_rate_limiter,  # noqa: F401
    auth_headers,
    client,  # noqa: F401
    login,  # noqa: F401
    make_group_via_api,
    make_member,
    make_student_via_api,
    make_user,
    org_with_roles,
    unique_email,
)

TODAY = date.today()

MCQ_QUESTIONS = [
    {
        "question_text": "She ___ to school every day.",
        "options": ["go", "goes", "going", "gone"],
        "correct_option": 1,
    },
    {
        "question_text": "Choose the correct sentence.",
        "options": [
            "I am study",
            "I studying",
            "I am studying",
            "I studies",
        ],
        "correct_option": 2,
    },
]

FORMS_URL = "https://docs.google.com/forms/d/e/abc123/viewform"

LESSON_TEXT = (
    "Present simple: we use the present simple for habits and "
    "routines. She goes to school every day. I am studying English "
    "now — that is present continuous, not present simple."
)


async def _enroll(client, tokens, org_id, group_id, student_id):
    r = await client.post(
        f"/api/v1/groups/{group_id}/enrollments?organization_id={org_id}",
        json={"student_id": str(student_id)},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    return r.json()


async def _link_student(client, tokens, org_id, student_id, user_id):
    r = await client.post(
        f"/api/v1/students/{student_id}/student-link?organization_id={org_id}",
        json={"user_id": str(user_id)},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    return r.json()


async def _setup(client, session):
    """Org with all roles; teacher-owned group A; s1/s2/s3 enrolled
    in A; the STUDENT user linked to s1."""
    setup = await org_with_roles(session, client)
    org = setup["org"]
    teacher = setup["users"]["TEACHER"]
    group_a = await make_group_via_api(
        client,
        setup["tokens"],
        org.id,
        teacher_user_id=str(teacher.id),
        name="Prep 1 — Group A",
    )
    s1 = await make_student_via_api(
        client, setup["tokens"], org.id, full_name="Ahmed Hassan", code="1101"
    )
    s2 = await make_student_via_api(
        client,
        setup["tokens"],
        org.id,
        full_name="Sara Mohamed",
        grade_level="prep1",
        code="1102",
    )
    s3 = await make_student_via_api(
        client,
        setup["tokens"],
        org.id,
        full_name="Omar Khaled",
        grade_level="prep1",
        code="1103",
    )
    for s in (s1, s2, s3):
        await _enroll(client, setup["tokens"], org.id, group_a["id"], s["id"])
    await _link_student(
        client,
        setup["tokens"],
        org.id,
        s1["id"],
        setup["users"]["STUDENT"].id,
    )
    return {
        "setup": setup,
        "org": org,
        "group_a": group_a,
        "s1": s1,
        "s2": s2,
        "s3": s3,
    }


async def _make_student_user(client, session, ctx, student_id):
    """A second STUDENT-role user linked to the given student."""
    user = await make_user(session, email=unique_email("student-b"))
    await make_member(
        session, org=ctx["org"], user=user, role="STUDENT"
    )
    await _link_student(
        client, ctx["setup"]["tokens"], ctx["org"].id, student_id, user.id
    )
    tokens = await login(client, user.email)
    return user, tokens


def _exams_url(org_id):
    return f"/api/v1/exams?organization_id={org_id}"


def _drafts_url(org_id):
    return f"/api/v1/revision-quizzes?organization_id={org_id}"


def _speaking_url(org_id):
    return f"/api/v1/speaking-tasks?organization_id={org_id}"


def _board_url(org_id):
    return f"/api/v1/leaderboard?organization_id={org_id}"


# --- revision quizzes: kind on the existing exam flow ----------------------

async def test_revision_quiz_teacher_built_mcq_reuses_exam_flow(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    r = await client.post(
        _exams_url(org.id),
        json={
            "group_id": ctx["group_a"]["id"],
            "title": "Revision: present simple",
            "total_marks": 10,
            "exam_date": TODAY.isoformat(),
            "mode": "mcq",
            "questions": MCQ_QUESTIONS,
            "kind": "revision",
        },
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    exam = r.json()
    assert exam["kind"] == "revision"
    assert exam["mode"] == "mcq"
    assert exam["question_count"] == 2
    # The student takes it in-app through the existing take flow —
    # and never sees the answers.
    r = await client.get(
        f"/api/v1/exams/{exam['id']}/take?organization_id={org.id}",
        headers=auth_headers(tokens["STUDENT"]),
    )
    assert r.status_code == 200, r.text
    for q in r.json()["questions"]:
        assert "correct_option" not in q
    # The teacher-only questions endpoint stays forbidden to students.
    r = await client.get(
        f"/api/v1/exams/{exam['id']}/questions?organization_id={org.id}",
        headers=auth_headers(tokens["STUDENT"]),
    )
    assert r.status_code == 403, r.text


async def test_revision_quiz_forms_mode_and_kind_filter(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    owner = auth_headers(tokens["ORGANIZATION_OWNER"])
    r = await client.post(
        _exams_url(org.id),
        json={
            "group_id": ctx["group_a"]["id"],
            "title": "Revision: forms quiz",
            "total_marks": 10,
            "mode": "forms",
            "forms_url": FORMS_URL,
            "kind": "revision",
        },
        headers=owner,
    )
    assert r.status_code == 201, r.text
    assert r.json()["forms_url"] == FORMS_URL
    # A regular exam without kind defaults to 'exam'.
    r = await client.post(
        _exams_url(org.id),
        json={
            "group_id": ctx["group_a"]["id"],
            "title": "Monthly exam",
            "total_marks": 20,
            "mode": "manual",
        },
        headers=owner,
    )
    assert r.status_code == 201, r.text
    assert r.json()["kind"] == "exam"
    # kind filter: revision only, exam only, invalid 422.
    r = await client.get(
        _exams_url(org.id) + "&kind=revision", headers=owner
    )
    assert r.status_code == 200, r.text
    assert [e["title"] for e in r.json()["items"]] == [
        "Revision: forms quiz"
    ]
    r = await client.get(
        _exams_url(org.id) + "&kind=exam", headers=owner
    )
    assert [e["title"] for e in r.json()["items"]] == ["Monthly exam"]
    r = await client.get(
        _exams_url(org.id) + "&kind=surprise", headers=owner
    )
    assert r.status_code == 422, r.text
    # The student sees the Forms revision quiz with its link.
    r = await client.get(
        _exams_url(org.id) + "&kind=revision",
        headers=auth_headers(tokens["STUDENT"]),
    )
    assert r.status_code == 200, r.text
    assert r.json()["items"][0]["forms_url"] == FORMS_URL


# --- AI drafts: honest 501, hand-edit, publish ------------------------------

async def test_ai_draft_full_pipeline_without_llm_key(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    owner = auth_headers(tokens["ORGANIZATION_OWNER"])
    student = auth_headers(tokens["STUDENT"])
    # Teacher pastes lesson text → draft, status 'draft'.
    r = await client.post(
        _drafts_url(org.id),
        json={
            "group_id": ctx["group_a"]["id"],
            "title": "Revision: present simple",
            "lesson_text": LESSON_TEXT,
            "total_marks": 10,
        },
        headers=owner,
    )
    assert r.status_code == 201, r.text
    draft = r.json()
    assert draft["status"] == "draft"
    assert draft["lesson_text"] == LESSON_TEXT
    assert draft["question_count"] == 0
    # Drafts are teacher-only: a student gets 403 (list + single).
    r = await client.get(_drafts_url(org.id), headers=student)
    assert r.status_code == 403, r.text
    r = await client.get(
        f"/api/v1/revision-quizzes/{draft['id']}?organization_id={org.id}",
        headers=student,
    )
    assert r.status_code == 403, r.text
    # Generate: NO LLM provider key is configured, so this is an
    # honest 501 — never faked questions.
    r = await client.post(
        f"/api/v1/revision-quizzes/{draft['id']}/generate"
        f"?organization_id={org.id}",
        headers=owner,
    )
    assert r.status_code == 501, r.text
    assert r.json()["error"]["code"] == "ai_generation_unavailable"
    assert "LLM provider key" in r.json()["error"]["message"]
    # The draft now waits in 'awaiting_generation'.
    r = await client.get(
        f"/api/v1/revision-quizzes/{draft['id']}?organization_id={org.id}",
        headers=owner,
    )
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "awaiting_generation"
    # Publish with no questions is rejected — the teacher must
    # write/edit questions first.
    r = await client.post(
        f"/api/v1/revision-quizzes/{draft['id']}/publish"
        f"?organization_id={org.id}",
        headers=owner,
    )
    assert r.status_code == 422, r.text
    # The teacher writes the questions by hand in the MCQ editor.
    r = await client.put(
        f"/api/v1/revision-quizzes/{draft['id']}/questions"
        f"?organization_id={org.id}",
        json={"questions": MCQ_QUESTIONS},
        headers=owner,
    )
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "ready"
    assert len(r.json()["questions"]) == 2
    assert r.json()["questions"][0]["correct_option"] == 1
    # Publish: a real 'revision'/'mcq' exam, takeable in-app.
    r = await client.post(
        f"/api/v1/revision-quizzes/{draft['id']}/publish"
        f"?organization_id={org.id}",
        headers=owner,
    )
    assert r.status_code == 201, r.text
    exam = r.json()
    assert exam["kind"] == "revision"
    assert exam["mode"] == "mcq"
    assert exam["question_count"] == 2
    # The draft points at its exam and is locked now.
    r = await client.get(
        f"/api/v1/revision-quizzes/{draft['id']}?organization_id={org.id}",
        headers=owner,
    )
    assert r.json()["status"] == "published"
    assert r.json()["published_exam_id"] == exam["id"]
    r = await client.post(
        f"/api/v1/revision-quizzes/{draft['id']}/publish"
        f"?organization_id={org.id}",
        headers=owner,
    )
    assert r.status_code == 422, r.text
    # The student takes the published quiz and it auto-grades into
    # the student file (1 of 2 correct → 5/10).
    r = await client.get(
        f"/api/v1/exams/{exam['id']}/take?organization_id={org.id}",
        headers=student,
    )
    assert r.status_code == 200, r.text
    questions = r.json()["questions"]
    assert all("correct_option" not in q for q in questions)
    r = await client.post(
        f"/api/v1/exams/{exam['id']}/submit?organization_id={org.id}",
        json={
            "answers": [
                {"question_id": questions[0]["id"], "selected_option": 1},
                {"question_id": questions[1]["id"], "selected_option": 0},
            ]
        },
        headers=student,
    )
    assert r.status_code == 200, r.text
    assert r.json()["correct_count"] == 1
    assert float(r.json()["marks"]) == 5.0
    r = await client.get(
        f"/api/v1/students/{ctx['s1']['id']}/results?organization_id={org.id}",
        headers=owner,
    )
    assert r.status_code == 200, r.text
    assert r.json()["items"][0]["exam_id"] == exam["id"]
    assert float(r.json()["items"][0]["marks"]) == 5.0


async def test_draft_delete_and_cross_org(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    owner = auth_headers(tokens["ORGANIZATION_OWNER"])
    r = await client.post(
        _drafts_url(org.id),
        json={
            "group_id": ctx["group_a"]["id"],
            "title": "Throwaway draft",
            "lesson_text": LESSON_TEXT,
        },
        headers=owner,
    )
    assert r.status_code == 201, r.text
    draft_id = r.json()["id"]
    # Cross-org owner cannot see it (generic 403).
    r = await client.get(
        f"/api/v1/revision-quizzes/{draft_id}?organization_id={org.id}",
        headers=auth_headers(ctx["setup"]["tokens_b"]),
    )
    assert r.status_code == 403, r.text
    # Delete the unpublished draft; it is gone afterwards.
    r = await client.delete(
        f"/api/v1/revision-quizzes/{draft_id}?organization_id={org.id}",
        headers=owner,
    )
    assert r.status_code == 200, r.text
    r = await client.get(
        f"/api/v1/revision-quizzes/{draft_id}?organization_id={org.id}",
        headers=owner,
    )
    assert r.status_code == 404, r.text


# --- speaking tasks ----------------------------------------------------------

async def _make_task(client, tokens, org_id, group_id, title="Speak: my day"):
    r = await client.post(
        _speaking_url(org_id),
        json={
            "group_id": group_id,
            "title": title,
            "instructions": "Talk about your day in 5 sentences.",
            "time_limit_minutes": 2,
        },
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 201, r.text
    return r.json()


async def test_speaking_task_create_submit_review(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    teacher = auth_headers(tokens["TEACHER"])
    student = auth_headers(tokens["STUDENT"])
    task = await _make_task(
        client, tokens, org.id, ctx["group_a"]["id"]
    )
    assert task["is_active"] is True
    assert task["time_limit_minutes"] == 2
    # A new task deactivates the previous one in the same group.
    task2 = await _make_task(
        client, tokens, org.id, ctx["group_a"]["id"], title="Speak: my family"
    )
    r = await client.get(_speaking_url(org.id), headers=teacher)
    assert r.status_code == 200, r.text
    by_id = {t["id"]: t for t in r.json()["items"]}
    assert by_id[task["id"]]["is_active"] is False
    assert by_id[task2["id"]]["is_active"] is True
    # The student sees only the active (current) task.
    r = await client.get(
        _speaking_url(org.id) + "&active_only=true", headers=student
    )
    assert r.status_code == 200, r.text
    assert [t["id"] for t in r.json()["items"]] == [task2["id"]]
    # Students cannot create tasks.
    r = await client.post(
        _speaking_url(org.id),
        json={"group_id": ctx["group_a"]["id"], "title": "Nope"},
        headers=student,
    )
    assert r.status_code == 403, r.text
    # Text submission (voice recording is parked — text only).
    r = await client.post(
        f"/api/v1/speaking-tasks/{task2['id']}/submissions"
        f"?organization_id={org.id}",
        json={"content": "My family is big. We live in Shubra."},
        headers=student,
    )
    assert r.status_code == 201, r.text
    assert r.json()["status"] == "submitted"
    assert r.json()["student_name"] == "Ahmed Hassan"
    # Re-submit while unreviewed replaces the answer.
    r = await client.post(
        f"/api/v1/speaking-tasks/{task2['id']}/submissions"
        f"?organization_id={org.id}",
        json={"content": "My family is big. We live in Shubra El Kheima."},
        headers=student,
    )
    assert r.status_code == 201, r.text
    assert "El Kheima" in r.json()["content"]
    # The teacher reviews it with feedback.
    r = await client.patch(
        f"/api/v1/speaking-tasks/{task2['id']}/submissions/{ctx['s1']['id']}"
        f"?organization_id={org.id}",
        json={"feedback": "Good sentences — watch the past tense."},
        headers=teacher,
    )
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "reviewed"
    assert "past tense" in r.json()["feedback"]
    # A reviewed submission is final.
    r = await client.post(
        f"/api/v1/speaking-tasks/{task2['id']}/submissions"
        f"?organization_id={org.id}",
        json={"content": "Trying again."},
        headers=student,
    )
    assert r.status_code == 422, r.text


async def test_speaking_submissions_scoped_and_cross_org(client, session):
    ctx = await _setup(client, session)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    task = await _make_task(
        client, tokens, org.id, ctx["group_a"]["id"]
    )
    # s1 (linked STUDENT user) submits.
    r = await client.post(
        f"/api/v1/speaking-tasks/{task['id']}/submissions"
        f"?organization_id={org.id}",
        json={"content": "Hello, I am Ahmed."},
        headers=auth_headers(tokens["STUDENT"]),
    )
    assert r.status_code == 201, r.text
    # s2's own linked user sees only their own row (none yet) — s1's
    # answer never leaks to another student.
    _, tokens_b = await _make_student_user(
        client, session, ctx, ctx["s2"]["id"]
    )
    r = await client.get(
        f"/api/v1/speaking-tasks/{task['id']}/submissions"
        f"?organization_id={org.id}",
        headers=auth_headers(tokens_b),
    )
    assert r.status_code == 200, r.text
    assert r.json()["items"] == []
    # The teacher sees s1's submission.
    r = await client.get(
        f"/api/v1/speaking-tasks/{task['id']}/submissions"
        f"?organization_id={org.id}",
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 200, r.text
    assert len(r.json()["items"]) == 1
    assert r.json()["items"][0]["student_name"] == "Ahmed Hassan"
    # Cross-org owner gets a generic 403.
    r = await client.get(
        f"/api/v1/speaking-tasks/{task['id']}?organization_id={org.id}",
        headers=auth_headers(ctx["setup"]["tokens_b"]),
    )
    assert r.status_code == 403, r.text


# --- leaderboard: computed from real records only ---------------------------

async def _seed_leaderboard_activity(client, session, ctx):
    """s1: present + homework on time + 50% revision quiz + speaking
    = 2 + 3 + 5 + 3 = 13. s2: absent + homework late = 0 + 1 = 1.
    s3: nothing = 0."""
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    owner = auth_headers(tokens["ORGANIZATION_OWNER"])
    group_id = ctx["group_a"]["id"]
    # Attendance today: s1 present, s2/s3 absent.
    r = await client.post(
        f"/api/v1/attendance?organization_id={org.id}",
        json={
            "group_id": group_id,
            "session_date": TODAY.isoformat(),
            "records": [
                {"student_id": ctx["s1"]["id"], "status": "present"},
                {"student_id": ctx["s2"]["id"], "status": "absent"},
                {"student_id": ctx["s3"]["id"], "status": "absent"},
            ],
        },
        headers=owner,
    )
    assert r.status_code == 201, r.text
    # Homework due today: s1 submits on time.
    r = await client.post(
        f"/api/v1/homework?organization_id={org.id}",
        json={
            "group_id": group_id,
            "title": "Revision homework",
            "due_date": TODAY.isoformat(),
            "total_marks": 10,
        },
        headers=owner,
    )
    assert r.status_code == 201, r.text
    hw_id = r.json()["id"]
    r = await client.post(
        f"/api/v1/homework/{hw_id}/submissions?organization_id={org.id}",
        json={"content": "Done on time."},
        headers=auth_headers(tokens["STUDENT"]),
    )
    assert r.status_code == 201, r.text
    # A SECOND homework for s2's late submission: created due today,
    # then the due date moves to yesterday (direct DB tweak — the API
    # forbids creating an already-overdue homework), then s2 submits
    # late. s1's homework keeps due today, so s1 stays on time.
    r = await client.post(
        f"/api/v1/homework?organization_id={org.id}",
        json={
            "group_id": group_id,
            "title": "Second homework",
            "due_date": TODAY.isoformat(),
            "total_marks": 10,
        },
        headers=owner,
    )
    assert r.status_code == 201, r.text
    hw2_id = r.json()["id"]
    await session.execute(
        update(Homework)
        .where(Homework.id == uuid.UUID(hw2_id))
        .values(due_date=TODAY - timedelta(days=1))
    )
    await session.commit()
    _, tokens_b = await _make_student_user(
        client, session, ctx, ctx["s2"]["id"]
    )
    r = await client.post(
        f"/api/v1/homework/{hw2_id}/submissions?organization_id={org.id}",
        json={"content": "Done late."},
        headers=auth_headers(tokens_b),
    )
    assert r.status_code == 201, r.text
    # Revision MCQ quiz: s1 scores 1/2 → 50% → 5 points.
    r = await client.post(
        _exams_url(org.id),
        json={
            "group_id": group_id,
            "title": "Revision: present simple",
            "total_marks": 10,
            "mode": "mcq",
            "questions": MCQ_QUESTIONS,
            "kind": "revision",
        },
        headers=owner,
    )
    assert r.status_code == 201, r.text
    exam = r.json()
    r = await client.get(
        f"/api/v1/exams/{exam['id']}/take?organization_id={org.id}",
        headers=auth_headers(tokens["STUDENT"]),
    )
    questions = r.json()["questions"]
    r = await client.post(
        f"/api/v1/exams/{exam['id']}/submit?organization_id={org.id}",
        json={
            "answers": [
                {"question_id": questions[0]["id"], "selected_option": 1},
                {"question_id": questions[1]["id"], "selected_option": 0},
            ]
        },
        headers=auth_headers(tokens["STUDENT"]),
    )
    assert r.status_code == 200, r.text
    # Speaking: s1 submits a text response.
    task = await _make_task(client, tokens, org.id, group_id)
    r = await client.post(
        f"/api/v1/speaking-tasks/{task['id']}/submissions"
        f"?organization_id={org.id}",
        json={"content": "My day was good."},
        headers=auth_headers(tokens["STUDENT"]),
    )
    assert r.status_code == 201, r.text


async def test_leaderboard_points_derive_from_real_records(client, session):
    ctx = await _setup(client, session)
    await _seed_leaderboard_activity(client, session, ctx)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    r = await client.get(
        _board_url(org.id), headers=auth_headers(tokens["TEACHER"])
    )
    assert r.status_code == 200, r.text
    board = r.json()
    assert board["visible"] is True
    assert board["top_only"] is True
    assert board["days"] == 7
    entries = board["entries"]
    assert len(entries) == 3
    # s1: 2 (present) + 3 (homework on time) + 5 (50% quiz) + 3
    # (speaking) = 13. s2: 0 (absent) + 1 (homework late) = 1.
    # s3: no activity = 0.
    assert entries[0]["full_name"] == "Ahmed Hassan"
    assert entries[0]["rank"] == 1
    assert entries[0]["points"] == 13
    assert entries[0]["attendance_points"] == 2
    assert entries[0]["homework_points"] == 3
    assert entries[0]["exam_points"] == 5
    assert entries[0]["speaking_points"] == 3
    assert entries[1]["full_name"] == "Sara Mohamed"
    assert entries[1]["points"] == 1
    assert entries[1]["homework_points"] == 1
    assert entries[2]["full_name"] == "Omar Khaled"
    assert entries[2]["points"] == 0
    # The student sees the same top 3 plus their own rank/points.
    r = await client.get(
        _board_url(org.id), headers=auth_headers(tokens["STUDENT"])
    )
    assert r.status_code == 200, r.text
    assert r.json()["me"] == {
        "student_id": ctx["s1"]["id"],
        "points": 13,
        "rank": 1,
    }


async def test_leaderboard_group_filter_and_window(client, session):
    ctx = await _setup(client, session)
    await _seed_leaderboard_activity(client, session, ctx)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    # Group-scoped board: same three students, same points.
    r = await client.get(
        _board_url(org.id) + f"&group_id={ctx['group_a']['id']}",
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 200, r.text
    assert r.json()["entries"][0]["points"] == 13
    # A 1-day window still covers today's activity.
    r = await client.get(
        _board_url(org.id) + "&days=1",
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 200, r.text
    assert r.json()["entries"][0]["points"] == 13
    # Invalid window is a 422.
    r = await client.get(
        _board_url(org.id) + "&days=0",
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 422, r.text


async def test_leaderboard_visibility_settings(client, session):
    ctx = await _setup(client, session)
    await _seed_leaderboard_activity(client, session, ctx)
    org, tokens = ctx["org"], ctx["setup"]["tokens"]
    # Students cannot change the settings.
    r = await client.patch(
        f"/api/v1/leaderboard/settings?organization_id={org.id}",
        json={"leaderboard_visible": False},
        headers=auth_headers(tokens["STUDENT"]),
    )
    assert r.status_code == 403, r.text
    # The teacher turns top-3-only OFF: students now see up to 10.
    r = await client.patch(
        f"/api/v1/leaderboard/settings?organization_id={org.id}",
        json={"leaderboard_top_only": False},
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 200, r.text
    assert r.json()["leaderboard_top_only"] is False
    r = await client.get(
        _board_url(org.id), headers=auth_headers(tokens["STUDENT"])
    )
    assert r.status_code == 200, r.text
    assert r.json()["top_only"] is False
    # The teacher hides the board: students get 403, staff still
    # see it (visible=false) so they can manage it.
    r = await client.patch(
        f"/api/v1/leaderboard/settings?organization_id={org.id}",
        json={"leaderboard_visible": False},
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 200, r.text
    assert r.json()["leaderboard_visible"] is False
    r = await client.get(
        _board_url(org.id), headers=auth_headers(tokens["STUDENT"])
    )
    assert r.status_code == 403, r.text
    r = await client.get(
        _board_url(org.id), headers=auth_headers(tokens["TEACHER"])
    )
    assert r.status_code == 200, r.text
    assert r.json()["visible"] is False
    # Cross-org owner gets a generic 403.
    r = await client.get(
        _board_url(org.id),
        headers=auth_headers(ctx["setup"]["tokens_b"]),
    )
    assert r.status_code == 403, r.text
