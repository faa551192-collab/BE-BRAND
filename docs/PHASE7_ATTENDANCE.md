# PHASE7_ATTENDANCE.md — Phase 7: Attendance

**Status: COMPLETE (2026-12-08). Tests: 118 passed, 0 failed (109 Phase
3–6 + 9 new Phase 7). No Alembic migration needed (attendance_records
table existed from Phase 3).**

## 1) What was implemented

### Service layer — attendance section in `backend/app/core.py`
Built on the Phase 5 tenancy layer (`load_org_row`, `scoped_select`,
`require_org_member`) and the Phase 6 helpers (`_resolve_role`,
`_teacher_group_ids`, `_teacher_student_ids`, `_parent_student_ids`,
`_group_access` patterns).

- **Record a session** (`record_attendance`, POST `/attendance`):
  one session for a whole group in one transaction. Statuses are
  `present` / `absent` / `late` — exactly what
  `docs/DATABASE_SCHEMA.md` specifies for `attendance_records`
  (there is no `excused` status in the schema). Every student must be
  enrolled (non-deleted) in the group; one bad row rejects the whole
  session (422, nothing written). `session_date` must not be in the
  future (422). Re-marking a student already recorded for the session
  updates the row instead of duplicating it (UNIQUE
  group_id/student_id/session_date), so the endpoint is idempotent per
  session. Existing rows for the session are locked
  (`SELECT ... FOR UPDATE`) before changing them (API spec §3 rule 5).
  One audit row per call (`attendance.recorded`, details
  group_id/session_date/created/updated counts).
- **List** (`list_attendance`, GET `/attendance`): filters `group_id`,
  `student_id`, `session_date`, `date_from`/`date_to`, paginated
  (default 20, max 100), newest session first. Each row carries
  `student_name` and `group_name` (batch-loaded, one query each).
- **Get one** (`get_attendance`, GET `/attendance/{id}`).
- **Correct one** (`update_attendance`, PATCH `/attendance/{id}`):
  row locked before the change; audit row `attendance.updated`.
- **Summary** (`attendance_summary`, GET `/attendance/summary`):
  per-student present / absent / late / total / rate, where
  rate = (present + late) / total, rounded to 2 decimals, null when
  nothing is recorded yet. Students with no records still appear
  (total 0) — a student who never attended must be visible. Scoped
  to a group, a student, or the caller's whole scope; date range
  filters apply.

### Role scoping (RBAC_MATRIX.md + API_SPECIFICATION.md §2 Attendance)
- Record: OWNER/ADMIN, the group's own teacher, or an assistant
  (org-scoped, Phase 6 scope clarification — no assistant↔group link
  exists). A teacher of another group gets 403.
- List/get/summary: OWNER/ADMIN all; TEACHER only their own groups;
  ASSISTANT org-wide read; PARENT only linked children (via
  `guardian_links`); STUDENT has no read scope — the schema has no
  user↔student link, so STUDENT-role users get 403 (same documented
  limitation as Phase 6; student self-service is Phase 12).
- PATCH: OWNER/ADMIN or the group's own teacher only — assistants may
  record a session but may not correct single rows (API spec §2).
- A pinned `group_id`/`student_id` filter is checked against the
  caller's scope first (403 when outside it); with no filter pinned,
  the query itself restricts to the caller's scope.

### Endpoints — `backend/app/routers/attendance.py`
- POST `/api/v1/attendance` (201), GET `/api/v1/attendance`,
  GET `/api/v1/attendance/summary`, GET `/api/v1/attendance/{id}`,
  PATCH `/api/v1/attendance/{id}`. `/summary` is registered before
  `/{id}` so the literal segment is never parsed as a record id.

## 2) What was tested

`pytest -q` on real PostgreSQL (bebrand_test): full suite Phases 3–7.
New tests in `backend/tests/test_attendance.py` (9 tests):

- Record roles: owner/admin/own-teacher/assistant 201; parent/student
  403; anonymous 401; teacher of another group 403.
- Validation: bad status / not-enrolled student / duplicate student /
  empty records / future date all 422; missing group 404; a rejected
  session writes nothing (list still empty).
- Re-mark: same session re-recorded with different statuses updates
  the same record ids, no duplicates (list total unchanged).
- List: owner all; teacher own groups; assistant org-wide; parent
  with no link sees none, after linking sees only that child's rows;
  STUDENT 403; filters by date / date range / student; pagination;
  bad date range 422.
- Get: owner/own-teacher/assistant 200; parent without link 403, with
  link 200; missing 404.
- PATCH: owner and own teacher 200; assistant 403 (spec); parent 403;
  bad status 422; missing 404.
- Summary: group summary counts and rates (present 2 + late 1 = rate
  1.0; absent 1 + present 1 = rate 0.5); student with no records shows
  total 0 and rate null; single-student summary; date-range filter;
  teacher own-group summary; parent only children.
- Isolation proofs: org B owner read/list/patch/summary/record
  attempts against org A attendance all 403, and org A's rows are
  byte-for-byte unchanged afterwards (snapshot comparison).

Uvicorn smoke test on real HTTP: health 200, health/db 200, anonymous
`/api/v1/attendance` 401; login 200 (seeded SUPER_ADMIN), create org
201, login as org owner 200, create student 201, create group 201,
enroll 201, record attendance 201, list 200 (total 1), summary 200
(rate 1.0). Two environment notes, both fixed in the smoke script and
documented here, not hidden: (1) httpx `AsyncClient` with the default
`trust_env=True` crashes on this VM because `NO_PROXY` contains
bracketed IPv6 entries (`[::1]`) that this httpx version mis-parses as
a port — the smoke script passes `trust_env=False` (localhost needs no
proxy); the pytest suite is unaffected (ASGI transport). (2) The dev
DB already has users, so the bootstrap register path is closed (401,
by design) — the smoke run seeds a SUPER_ADMIN directly in the dev DB
and logs in over HTTP. Dev-DB residue: the smoke test left one org
("Smoke Center 7") + users/student/group/attendance in the dev DB
`bebrand`; it cannot be deleted without deleting append-only audit
rows, so it stays as clearly-labeled dev scratch data (same as the
Phase 5/6 smoke residue).

## 3) Test result

**118 passed, 0 failed** (160.62s, real PostgreSQL). Full command:
`cd backend && venv/bin/python -m pytest -q` → `118 passed`.
Dev DB `bebrand` kept all 18 tables after the run (conftest fix holds).

## 4) Bugs found and fixed during this phase (not hidden)

1. **Scoping bug found by reading my own code before running tests:**
   the first version of `_attendance_read_scope` returned 403 for a
   teacher (or parent) listing attendance with no filter pinned,
   instead of letting the list query restrict to their scope. Fixed:
   the check is strict only when a group/student is pinned; with
   nothing pinned the query applies the restriction.
2. **No test failures in the new suite** — all 9 new tests passed on
   the first run (26.14s).

## 5) Files changed

- Modified: `backend/app/core.py` (attendance service section +
  `AttendanceRecord` import + `date` import),
  `backend/app/main.py` (attendance router registered),
  `PROJECT_STATUS.md`.
- New: `backend/app/routers/attendance.py`,
  `backend/tests/test_attendance.py`, `docs/PHASE7_ATTENDANCE.md`.
- No migration: no model changed; head stays `de01f7c135e7`.

## 6) Next step

Phase 8 (Exams & Grades: exams, bulk grade entry, results) builds on
attendance's group/session patterns and the same tenancy layer.
