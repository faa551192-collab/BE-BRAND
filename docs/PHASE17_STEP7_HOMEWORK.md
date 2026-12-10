# PHASE17_STEP7_HOMEWORK.md — Phase 17 Step 7: homework router/API (D-06) + lesson-upload UI

**Status:** COMPLETE, 2026-12-09 (local only, NOT pushed — continuous-work protocol).
**Defect closed:** D-06 (homework has no router — open since the Phase 15 audit; the Phase 12 doc listed it as "needs a phase").

## What was missing

- The tables `homework` / `homework_submissions` existed since the Phase 3 foundation, and the API spec defined `POST /homework` and `PATCH /homework/{id}/submissions/{student_id}`, but there was no `backend/app/routers/homework.py`, no registration in `main.py`, and no UI.
- The spec's submit/grade flow needed fields the models never had: a submission had only a `status` (pending/submitted/graded) — no answer text, no grade, no feedback, no grader. And a homework had no total marks to grade against.
- The audit's second gap: `POST /learning-materials/upload` existed but no page called it — teachers had no way to upload a lesson video from the dashboard.

## What was built

### Backend — homework router (`backend/app/routers/homework.py`, registered in `backend/app/main.py`)

Base path `/api/v1/homework`; the organization is a required `?organization_id=` selector (never an authority), exactly like attendance/exams.

| Method | Path | Who |
|---|---|---|
| POST | `/homework` | OWNER/ADMIN, the group's own teacher, ASSISTANT (spec: TEACHER/ASSISTANT own groups; no assistant↔group link exists, so assistants create org-wide — the Phase 6 scope clarification, as with attendance) |
| GET | `/homework?group_id=` | owner-scope read (below) |
| GET | `/homework/{id}` | owner-scope read, strict group |
| PATCH | `/homework/{id}` | OWNER/ADMIN, the group's own teacher — **added in this step** (the spec defines no update; without it a typo could only be fixed by delete + recreate) |
| DELETE | `/homework/{id}` | OWNER/ADMIN, the group's own teacher — deletes the homework **and its submissions in one transaction** (the schema has no ON DELETE CASCADE) — **added in this step** |
| POST | `/homework/{id}/submissions` | STUDENT only — own linked record, enrolled in the group; re-submit replaces the answer while ungraded; a graded submission is final (422) |
| GET | `/homework/{id}/submissions` | owner-scope read — **added in this step** (the spec defines grading but no way to read what was submitted) |
| PATCH | `/homework/{id}/submissions/{student_id}` | OWNER/ADMIN, the group's own teacher; the submission must already exist (404, not an upsert — the exam-result pattern); grade + optional feedback |

### RBAC matrix (as implemented)

| Caller | Create | List / get | Update / delete | Submit | List submissions | Grade |
|---|---|---|---|---|---|---|
| OWNER / ADMIN | any group | all | any group | — (403) | all | any group |
| TEACHER | own groups only | own groups only | own groups only | — (403) | own groups only | own groups only |
| ASSISTANT | any group | all (org-wide) | — (403) | — (403) | all | — (403) |
| STUDENT | — (403) | own enrolled groups only | — (403) | own record only, enrolled in the group | own row only | — (403) |
| PARENT | — (403) | groups with a linked child only | — (403) | — (403) | linked children only | — (403) |
| Other org | 403 everywhere | 403 | 403 | 403 | 403 | 403 |
| Anonymous | 401 | 401 | 401 | 401 | 401 | 401 |

Rules that are backend-enforced (never UI-only): teacher of group A cannot create/grade homework for group B; a student can only submit their own record; a parent is read-only on their own children's rows; cross-org is always a generic 403. A suspended/cancelled subscription blocks every write (`require_writes_allowed`, Phase 14) — reads still work.

### Branch scoping — verified, no extra logic

A homework belongs to exactly one group (`group_id` NOT NULL), and the group carries `branch_id` (Phase 17 Step 2). The group-scope check **is** the branch check: a teacher of a branch-A group cannot touch a branch-B group's homework because they cannot touch that group. Proven by test: teacher 1 (branch "Manty") creating homework for group B (branch "Shubra", teacher 2's group) gets 403, while teacher 2 gets 201.

### Validation (follows the exam patterns)

- Title: non-empty (`_validate_name`). Description: at most 5000 chars; an explicit `null` on PATCH clears it (the router passes only the keys the client sent — `exclude_unset` — and the service distinguishes "absent" from "null" with an `_UNSET` sentinel).
- `total_marks`: NUMERIC(8,2), > 0, at most 2 decimals (`_validate_total_marks`, same as exams).
- `due_date`: today or later (422 otherwise) — a homework that is already overdue at creation is a data-entry mistake. (Exams carry no such rule; homework does, because the due date drives the submit window.)
- Submission `content`: non-empty, at most 10000 chars.
- Grade: 0 ≤ grade ≤ `total_marks`, at most 2 decimals (`_validate_marks`, same as exams); negative or above-total is 422. Feedback: at most 10000 chars.
- Rows are locked (`SELECT ... FOR UPDATE`) before a submit upsert or a grade change (spec §3 rule 5); writes run in one transaction.

### Audit + notifications

Audit events (append-only, `app/audit.py`): `homework.created`, `homework.updated`, `homework.deleted` (with `submissions_deleted` count), `homework.submitted`, `homework.graded`. Creation notifies every enrolled student + their parents (`homework_created`); grading notifies that student + parents (`homework_graded`) — both new notification types in `_NOTIFICATION_TYPES`, same mechanism as `exam_created` / `grade_posted`.

### Migration `5577225bfc3a` (down_revision `528c7529d71c`)

New Alembic migration, applied + downgrade/upgrade round-trip tested on the real dev DB (dev DB now at head `5577225bfc3a`):

- `homework.total_marks` NUMERIC(8,2) NOT NULL, server default 10 (pre-existing rows get a value), CHECK (`total_marks > 0`).
- `homework_submissions.content` TEXT NULL; `grade` NUMERIC(8,2) NULL with CHECK (`grade >= 0`); `feedback` TEXT NULL; `graded_by` UUID NULL (FK `users.id`); `graded_at` TIMESTAMPTZ NULL.
- **Row-Level Security (RLS, Phase 15, defense in depth): the homework tables were the only tenant tables WITHOUT an RLS policy** — the Phase 15 migration's list never included them. This migration adds the same tenant-isolation policy (`organization_id = app_org_id()`, or the platform sentinel) with FORCE RLS on both tables, and `tests/test_rls.py`'s `TENANT_TABLES` gains both tables so the coverage is verified, not assumed.

Real bug found + fixed during the work: deleting a homework with submissions hit an FK violation — the models declare no ORM `relationship()` between the two tables, so SQLAlchemy's unit of work cannot order the two DELETEs itself. `delete_homework` now flushes the submission deletes before deleting the homework (comment in the code).

Pre-existing drift, NOT caused by this step: `alembic check` reports index drift on `background_jobs`, `fees`, `learning_materials`, `notifications`, `notification_deliveries`, `notification_preferences`, `payment_intents`, `payments`, `student_links`, `students` — none of them homework-related, none touched by this migration.

## Frontend

- **New page `admin-dashboard/src/pages/Homework.tsx`** (`/homework`, lazy route): one page, three faces — the backend enforces every rule, the page only hides what a role cannot do. Staff (owner/admin/teacher; assistant for creation only): create form (title, description, due date, total marks, group), list with group filter, submissions dialog (submitted answers, who has not submitted yet, grade + feedback per student). Student: their groups' homework, answer box, submit / re-submit while ungraded, grade + feedback once graded. Parent: read-only status + grades. Delete asks for confirmation first.
- **New page `admin-dashboard/src/pages/Lessons.tsx`** (`/lessons`, lazy route): the lesson-upload UI — upload form (title, group, video file → `FormData` POST `/learning-materials/upload`; the button shows the transcode/watermark processing state), list with watch link (`/watch/:id`) and delete. Upload form shown to owner/admin/teacher only (the backend allows OWNER/ADMIN or the group's own teacher; assistants get 403 there). The submit button is disabled until a file is picked — that is the guard, so the file input carries no `required` attribute (jsdom treats a programmatically-set file input as failing `required` validation, which blocked the test's submit; in a real browser the picker sets validity correctly).
- **Nav:** sidebar items "الواجبات" / "الدروس" (hidden for students/parents — their homework lives on their home pages), mobile bottom nav gains "الواجبات"; `homework` / `lessons` i18n keys (ar/en).
- **TeacherHome:** two link cards — "الواجبات" → `/homework`, "الدروس" → `/lessons`.
- **StudentHome:** "واجباتي" section — homework list with my submission status, answer box, submit/re-submit, grade + feedback. The homework fetch runs OUTSIDE the main `Promise.all` in its own try/catch on purpose: a homework failure degrades to an empty section, never to an error page for the whole home (this exact failure broke 7 existing student tests before the fix — the old mocks 404'd `/homework` and the whole `Promise.all` rejected).
- **ParentHome:** "واجبات" block inside each expanded child card — that child's submission status + grade per homework, loaded lazily on expand (the backend scopes submissions to linked children).
- Shared `Textarea` component added to `src/components/ui.tsx` (same styling as `Input`).
- RTL default + LTR toggle: the new pages use only logical properties (`text-start`, `ms-auto`, `ps/pe` via existing components) — the suite's logical-spacing guard scans all source including the new pages and passes; the direction-toggle test passes.

## Tests (real numbers, real PostgreSQL / Vitest)

- **Backend: 396 passed, 1 skipped, 0 failed** — full suite (`repo/backend: venv/bin/python -m pytest -q`, 838.87 s). Baseline after Step 6 was 388 passed / 1 skipped; +8 new in `backend/tests/test_homework.py`: create roles + validation, wrong-teacher branch 403, list/get scoping (all roles), update/delete, submit→grade journey, submit/grade RBAC, cross-org isolation, audit events. The 1 skip is the pre-existing Redis live test.
- **Frontend: 86 passed, 0 failed** — full suite (`admin-dashboard: npm test`, 12 files). +4 new in `src/__tests__/homework.test.tsx`: teacher list/create/grade, student submit, lessons list/upload/delete, teacher-home links + sidebar items. `npx tsc -b --noEmit` clean; `npm run build` passes (pre-existing >500 kB chunk warning only).

Test notes (both are test artifacts, not product bugs — documented so nobody "fixes" them later):
1. The new pages are lazy-loaded, so a test that navigates by `pushState` + `popstate` must wait for the page's `<h1>` before asserting — waiting for a homework title is not enough, because StudentHome renders the same titles in its own section and the test types into the still-mounted old page.
2. jsdom's interactive validation treats a programmatically-set `required` file input as empty — hence no `required` on the upload's file input (see above).

## Files changed

- `backend/app/models.py` — `Homework.total_marks`; `HomeworkSubmission.content/grade/feedback/graded_by/graded_at`.
- `backend/alembic/versions/5577225bfc3a_phase_17_step_7_homework_fields_and_rls.py` — new migration (fields + RLS policies).
- `backend/app/core.py` — homework service (`create/list/get/update/delete_homework`, `submit_homework`, `list_submissions`, `grade_submission`, scope helpers, validation, `_UNSET` sentinel), notification types `homework_created` / `homework_graded`.
- `backend/app/routers/homework.py` — new router (8 endpoints).
- `backend/app/main.py` — router registration.
- `backend/tests/test_homework.py` — 8 new tests.
- `backend/tests/test_rls.py` — `TENANT_TABLES` gains `homework`, `homework_submissions`.
- `admin-dashboard/src/lib/types.ts` — `Homework`, `HomeworkSubmission`, `HomeworkSubmissionStatus`.
- `admin-dashboard/src/lib/i18n.tsx` — `homework`, `lessons` keys.
- `admin-dashboard/src/components/ui.tsx` — `Textarea`.
- `admin-dashboard/src/pages/Homework.tsx` — new page.
- `admin-dashboard/src/pages/Lessons.tsx` — new page.
- `admin-dashboard/src/App.tsx` — lazy routes `/homework`, `/lessons`.
- `admin-dashboard/src/components/Layout.tsx` — sidebar + bottom-nav items.
- `admin-dashboard/src/pages/TeacherHome.tsx` — homework + lessons link cards.
- `admin-dashboard/src/pages/StudentHome.tsx` — "واجباتي" section.
- `admin-dashboard/src/pages/ParentHome.tsx` — per-child homework block.
- `admin-dashboard/src/__tests__/homework.test.tsx` — 4 new tests.
- `docs/API_SPECIFICATION.md` — Homework table updated (see below).
- `docs/PHASE12_STUDENT_PARENT_EXPERIENCE.md` — D-06 marked fixed.
- `PROJECT_STATUS.md` — Step 7 row.

NOT pushed (continuous-work protocol). NOT deployed to Railway; the live demo data is untouched.
