# PHASE8_EXAMS_GRADES.md — Phase 8: Exams & Grades

**Status: COMPLETE (2026-12-08). Tests: 130 passed, 0 failed (118 Phase
3–7 + 12 new Phase 8). No Alembic migration needed (exams and
exam_results tables existed from Phase 3, head stays `de01f7c135e7`).**

## 1) What was implemented

### Service layer — exams section in `backend/app/core.py`
Built on the Phase 5 tenancy layer (`load_org_row`, `scoped_select`,
`require_org_member`) and the Phase 6–7 helpers (`_resolve_role`,
`_teacher_group_ids`, `_teacher_student_ids`, `_parent_student_ids`,
`_enrolled_student_ids`, `_parent_group_ids`).

- **Create exam** (`create_exam`, POST `/exams`): title (non-empty),
  `total_marks` NUMERIC(8,2) > 0 with at most 2 decimals and at most
  999999.99, optional `exam_date`, optional `group_id` (NULL =
  organization-wide exam). OWNER/ADMIN or the group's own teacher; an
  org-wide exam may only be created by OWNER/ADMIN (a teacher's "own
  groups" scope cannot cover an exam that belongs to no group).
  Audit row `exams.created`.
- **List exams** (`list_exams`, GET `/exams`): filter by `group_id`,
  paginated (default 20, max 100), newest exam date first.
- **Get one exam** (`get_exam`, GET `/exams/{id}`).
- **Bulk grade entry** (`record_results`, POST `/exams/{id}/results`):
  a whole exam's results in one transaction. Marks are NUMERIC(8,2),
  0 <= marks <= exam.total_marks (the schema has CHECK marks >= 0;
  the upper bound is enforced by the app, per
  `docs/DATABASE_SCHEMA.md`). Every student must be enrolled
  (non-deleted) in the exam's group — or, for an org-wide exam, a
  non-deleted student of the organization. One bad row rejects the
  whole submission (422, nothing written). Re-entering results for the
  same exam+student updates the row instead of duplicating it (UNIQUE
  exam_id/student_id), so bulk entry is idempotent per exam. Existing
  rows are locked (`SELECT ... FOR UPDATE`) before changing them (API
  spec §3 rule 5). One audit row per call
  (`exams.results_recorded`, details created/updated counts).
- **Correct one result** (`update_result`, PATCH
  `/exams/{id}/results/{student_id}`): row locked before the change;
  the result must already exist (bulk entry creates it) — a missing
  result is 404, not an upsert. Audit row `exams.result_updated`.
- **List one exam's results** (`list_results`, GET
  `/exams/{id}/results`): paginated; each row carries `student_name`,
  `total_marks`, and `percentage` (marks/total*100, 2 decimals).
- **One student's results** (`list_student_results`, GET
  `/students/{id}/results`): the student's results across all exams in
  the org, with exam title/date/total/percentage.
- **Grade summary** (`grades_summary`, GET `/exams/summary`):
  per-student rows with a per-exam breakdown (exam, title, date,
  total, marks, percentage) plus overall `exams_taken`,
  `total_marks`, `total_obtained`, and `average_percentage` (total
  obtained / total marks * 100, rounded to 2 decimals, null when the
  student has no results yet). Students with no results still appear
  (exams_taken 0) — a student who never sat an exam must be visible.
  When a group is pinned, results are restricted to that group's exams
  plus org-wide exams, so one teacher's group report never leaks
  another group's grades.

### Role scoping (RBAC_MATRIX.md + API_SPECIFICATION.md §2 Exams & grades)
- Create exams / enter / edit grades: OWNER/ADMIN, the exam group's
  own teacher. **ASSISTANT may NOT enter or correct grades** — the
  matrix row "Enter / edit grades" has no assistant tick (different
  from attendance, where assistants may record a session).
- Read exams/grades: OWNER/ADMIN all; TEACHER their own groups' exams
  plus org-wide exams, and for an org-wide exam's results only the
  students enrolled in their groups; ASSISTANT org-wide read (Phase 6
  scope clarification — no assistant↔group link exists); PARENT only
  linked children (exams of groups containing a child, plus org-wide
  exams); STUDENT has no read scope — the schema has no user↔student
  link, so STUDENT-role users get 403 (same documented limitation as
  Phases 6–7; student self-service is Phase 12).
- The parent's pinned-group check follows the attendance pattern: on
  list endpoints the query itself restricts to the parent's children
  (a parent with no child in the group sees an empty list, not a 403);
  on the single-resource read (`get_exam`, `strict_group=True`) the
  group must contain a linked child. This was a real bug found by the
  tests (see §4).

### Endpoints — `backend/app/routers/exams.py`
- POST `/api/v1/exams` (201), GET `/api/v1/exams`,
  GET `/api/v1/exams/summary`, GET `/api/v1/exams/{id}`,
  POST `/api/v1/exams/{id}/results` (201),
  GET `/api/v1/exams/{id}/results`,
  PATCH `/api/v1/exams/{id}/results/{student_id}`,
  GET `/api/v1/students/{id}/results` (second router in the same file,
  prefix `/students`). `/summary` is registered before `/{exam_id}` so
  the literal segment is never parsed as an exam id.
- Marks serialize as JSON numbers, not strings: the response models use
  `Annotated[Decimal, PlainSerializer(float, when_used="json")]`
  (`DecimalNumber`). Input validation stays strict Pydantic Decimal
  (`gt=0` / `ge=0`, `max_digits=8`, `decimal_places=2`), so `10.555`
  is a 422 before it reaches the service.

### Deliberate omissions (documented, not silent)
- **No PATCH/DELETE for the exam itself.** The API spec defines only
  create + read for exams, and the RBAC matrix has no update/delete
  exam rows — so none was invented. An exam's mutable content is its
  grades, corrected through the results endpoints.
- **No `excused` status or extra exam fields.** The schema defines
  exactly title/total_marks/exam_date/group_id; nothing was added.

## 2) What was tested

`pytest -q` on real PostgreSQL (bebrand_test): full suite Phases 3–8.
New tests in `backend/tests/test_exams.py` (12 tests):

- Create roles: owner/admin/own-teacher 201; assistant/parent/student
  403; teacher of another group 403; org-wide exam owner 201, teacher
  403; anonymous 401.
- Create validation: empty title / total_marks 0 / negative / >2
  decimals / non-numeric all 422; missing group 404.
- List/get: owner all; teacher own groups + org-wide; assistant
  org-wide; parent with no link sees only the org-wide exam, after
  linking sees both; STUDENT 403; pagination; get scoping incl.
  parent 403 on a group exam without a link, 200 after linking.
- Bulk results roles: owner/admin/own-teacher 201 (percentages 80.0 /
  60.0 computed); assistant/parent/student 403; teacher of another
  group 403; anonymous 401.
- Bulk results validation: marks > total / negative / >2 decimals /
  not-enrolled student / duplicate student / empty results all 422;
  missing exam 404; a rejected submission writes nothing (list total 0).
- Re-entry: same exam re-recorded with different marks updates the
  same result ids, no duplicates (list total unchanged).
- List results: owner all; teacher group exam all, org-wide exam only
  their own students (a student enrolled in no group is excluded);
  assistant org-wide; parent with no link sees none, after linking
  only that child's result; STUDENT 403; pagination.
- Student results: owner sees both exams with titles and percentages
  (8/10 → 80.0, 15/20 → 75.0); teacher reads a student in their
  group, 403 for a student in none of their groups; parent 403
  without a link, 200 after linking; STUDENT 403; missing student 404.
- PATCH one result: owner and own teacher 200 (percentages recomputed:
  9/10 → 90.0, 7.5/10 → 75.0); assistant 403 (spec); parent 403;
  marks > total / >2 decimals 422; missing result 404; missing exam 404.
- Summary: group summary counts and averages (s1 8/10 + 15/20 →
  23/30 = 76.67%; s2 6/10 + 10/20 → 53.33%); student with no results
  shows exams_taken 0 and average null; single-student summary; a
  result in another group's exam does NOT leak into this group's
  summary (exams_taken stays 2); teacher own-group summary; parent
  only children; STUDENT 403.
- Isolation proofs: org B owner read/list/patch/record/summary/student-
  results/create attempts against org A exams and results all 403, and
  org A's exam list and results list are byte-for-byte unchanged
  afterwards (snapshot comparison).

Uvicorn smoke test on real HTTP: health 200, health/db 200, login as
seeded SUPER_ADMIN 200, create org 201, login as org owner 200, create
student 201, create group 201, enroll 201, create exam 201, record
results 201, list results 200 (total 1), student results 200
(percentage 85.0 for 8.5/10), grades summary 200 (average 85.0),
PATCH result 200, anonymous 401. SMOKE: PASS.

## 3) Test result

**130 passed, 0 failed** (195.25s, real PostgreSQL). Full command:
`cd backend && venv/bin/python -m pytest -q` → `130 passed` (118 Phase
3–7 + 12 new Phase 8). Dev DB `bebrand` kept all 18 tables after the
run (conftest fix holds); migration head unchanged `de01f7c135e7`.

## 4) Bugs found and fixed during this phase (not hidden)

1. **PostgreSQL was gone when the tests first ran (5th VM replacement).**
   No `psql`, no cluster. Reinstalled PostgreSQL 16 via apt (the first
   `apt-get update` was blocked by a hung system `apt-get update` PID
   812, 0 CPU for 6+ minutes — killed it; the retry took ~5 minutes
   because the mirror is slow, ~22 kB/s — and a second run took another
   ~5 minutes; the update did complete). Started the cluster with
   `pg_ctlcluster` (service auto-start is blocked by policy-rc.d, as
   before), recreated the `bebrand` role + `bebrand`/`bebrand_test`
   databases from `backend/.env` (credentials never printed) with the
   `citext` extension, re-applied migration `de01f7c135e7`, re-ran the
   baseline: 118/118 before starting Phase 8 work.
2. **Decimals serialized as JSON strings** (`"9.00"`, `"30.00"`):
   Pydantic/FastAPI returned NUMERIC(8,2) values as strings, so 7
   tests failed on `assert '9.00' == 9`. Fixed in the router, not the
   tests: response models use `DecimalNumber` (PlainSerializer to
   float in JSON mode). A 2-decimal value round-trips exactly through
   float's shortest repr.
3. **Parent list scope was too strict (test-found bug):** the first
   version of `_exam_read_scope` returned 403 for a parent listing
   results of a group exam when they had no linked child there,
   instead of an empty list. Fixed to follow the attendance pattern:
   on list endpoints the query restricts to the parent's children
   (empty list, not 403); single-resource reads use `strict_group=True`.

## 5) Files changed

- Modified: `backend/app/core.py` (exams service section: validators,
  `_exam_write_scope`, `_exam_read_scope`, create/list/get exam, bulk
  results, single-result correction, result lists, grade summary;
  `Exam`/`ExamResult`/`Decimal` imports; docstring),
  `backend/app/main.py` (exams routers registered),
  `PROJECT_STATUS.md`.
- New: `backend/app/routers/exams.py`,
  `backend/tests/test_exams.py`, `docs/PHASE8_EXAMS_GRADES.md`.
- No migration: no model changed; head stays `de01f7c135e7`.

## 6) Next step

Phase 9 (Finance: fees, append-only payments with reversals, arrears)
builds on the same tenancy layer and the Phase 8 exam/result patterns.
