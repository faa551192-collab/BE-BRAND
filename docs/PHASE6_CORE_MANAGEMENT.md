# PHASE6_CORE_MANAGEMENT.md — Phase 6: Core Management

**Status: COMPLETE (2026-12-08). Tests: 109 passed, 0 failed (80 Phase 3+4+5 + 29 new Phase 6). No Alembic migration needed (students / groups / group_enrollments / guardian_links tables existed from Phase 3).**

## 1) What was implemented

### Service layer — `backend/app/core.py`
Students, groups, enrollments, guardian links, Excel/CSV import and CSV
export, all built on the Phase 5 tenancy layer (`load_org_row`,
`scoped_select`, `require_org_member`).

- **Students**: create / list (search `q`, filter `grade_level` /
  `group_id`, paginate `?page=&per_page=`, default 20, max 100) / get /
  update / soft delete (`deleted_at`; a deleted student is 404 for reads
  and disappears from lists and rosters; enrollments stay as history).
  `grade_level` is validated to `prep1` / `prep2` / `prep3` (422
  otherwise); `full_name` must be non-empty.
- **Groups**: create / list / get (with live `student_count`) / update /
  soft delete. Delete is blocked with 409 while students are enrolled —
  remove the enrollments first (API spec §2). A teacher creates only
  their own groups (`teacher_user_id` is forced to the caller); OWNER /
  ADMIN may assign any TEACHER member of the org (422 when the user is
  not a TEACHER member, 404 when missing) or leave the group unassigned.
- **Enrollments**: add (201, duplicate 409), roster (GET, enrolled
  non-deleted students with `enrolled_at`), remove (404 when missing).
  The composite FKs (D-006) make a cross-org enrollment impossible at
  the database level; the service also loads both rows with
  `load_org_row` in the selected org first (403 otherwise).
- **Guardian links** (RBAC rule 2): link / unlink / list. OWNER / ADMIN
  only; the parent must be a member of the org (422 otherwise);
  duplicate link 409. This is the endpoint that makes the matrix's
  "parent sees only their children" rule operational.
- **Import** (`POST /students/import`, OWNER / ADMIN only): multipart
  `.csv` (UTF-8, BOM-tolerant) or `.xlsx` (openpyxl, first sheet).
  Columns `full_name` (required), `grade_level` (required, prep1–3),
  `phone`, `parent_phone`, `notes`. **Atomic**: every row is validated
  before anything is created — one bad row rejects the whole file with
  per-row errors (`{"error": {"code": "validation_error", "details":
  [{"row", "field", "message"}]}}`, 422) and nothing is imported.
  Limits: max 500 rows, max 5 MB.
- **Export** (`GET /students/export`): CSV download
  (`Content-Disposition: attachment`) with the same role scoping and
  filters as the list endpoint. Columns: `full_name,phone,parent_phone,
  grade_level,notes`.
- Every mutation writes an audit row (`student.created/updated/deleted/
  imported`, `group.created/updated/deleted`, `enrollment.added/removed`,
  `guardian.linked/unlinked`).

### Endpoints
- `backend/app/routers/students.py` — `/api/v1/students`: POST (201),
  GET (list), POST `/import` (201), GET `/export`, GET `/{id}`, PATCH
  `/{id}`, DELETE `/{id}` (soft), POST/GET/DELETE `/{id}/guardians`.
  `/import` and `/export` are registered before `/{id}` so the literal
  segments are never parsed as a student id.
- `backend/app/routers/groups.py` — `/api/v1/groups`: POST (201), GET
  (list), GET `/{id}`, PATCH `/{id}`, DELETE `/{id}` (soft),
  GET/POST/DELETE `/{id}/enrollments`.

### How the organization is selected
The Phase 6 endpoints are top-level (`/students`, `/groups`), so the
caller selects the organization with a required `?organization_id=`
query parameter. That parameter is a **selector, never an authority**:
every call verifies the caller's membership in that organization (or
an active SUPER_ADMIN support grant, RBAC rule 5) and answers a generic
403 otherwise. Single-resource endpoints resolve the row with
`load_org_row` in the selected organization.

### Role scoping (RBAC_MATRIX.md) — and two documented clarifications
- **Students**: OWNER/ADMIN everything; TEACHER create (org-scoped) and
  read/update only students in their own groups; ASSISTANT read
  org-wide, no writes; PARENT reads only linked children; STUDENT role
  gets 403 on student endpoints.
- **Groups**: OWNER/ADMIN everything; TEACHER create/update own groups
  only, no delete; ASSISTANT read-only org-wide; PARENT/STUDENT 403.
- **Enrollments**: OWNER/ADMIN, the group's own teacher, or an
  assistant.
- **Import**: OWNER/ADMIN only. **Export**: OWNER/ADMIN, TEACHER
  (own scope), ASSISTANT; PARENT only their children.
- **Clarification 1 — ASSISTANT scope.** The matrix grants assistants
  student reads, enrollment management and (Phase 7) attendance for
  "own groups", but the schema has no assistant↔group link, so "own
  groups" cannot be evaluated for assistants. Phase 6 treats
  assistants as org-scoped for student/group reads and enrollment
  changes (they may not create/update/delete students or groups, and
  may not import/export). If a link is added later, scoping tightens.
- **Clarification 2 — STUDENT role.** The schema has no user↔student
  link, so "own record" cannot be resolved; STUDENT-role users get 403
  on student endpoints in Phase 6. Student self-service is Phase 12.

### Error envelope
`ApiError` gained an optional `details` payload (Phase 6), included in
the envelope only when present — used for the per-row import errors.
Existing call sites are unchanged (the parameter defaults to None).

## 2) What was tested

`pytest -q` on real PostgreSQL (bebrand_test), **109 passed, 0 failed**
(80 Phase 3+4+5 + 29 new: 13 in `test_core_students.py`, 9 in
`test_core_groups.py`, 7 in `test_core_import_export.py`).
- Students: create by owner/admin/teacher (201; a teacher cannot read
  their own created student back until it is enrolled in one of their
  groups), forbidden roles 403, bad grade / empty name 422, anonymous
  401, cross-org create 403 (and nothing leaked), SUPER_ADMIN without
  support 403; list with q / grade / pagination, teacher own-group
  scope, parent only children, STUDENT role 403, cross-org list leaks
  nothing; get/update/delete incl. soft delete (get 404 after, list
  excludes, second delete 404), teacher update outside own groups 403;
  guardians (link 201, duplicate 409, non-member 422, teacher 403,
  parent read 200, unlink revokes access, unlink again 404).
- Groups: create by owner/admin/teacher, teacher-for-another-teacher
  403, non-TEACHER as teacher 422, missing teacher 404, forbidden
  roles 403; list/get scoping (owner all, teacher own only, assistant
  read-only, parent/student 403), live `student_count`; update
  (owner/admin any, teacher own only, teacher reassign 403); delete
  blocked 409 while enrolled, then 200 after unenrolling; soft delete
  404s afterwards.
- Enrollments: add 201, duplicate 409, roster order/content, teacher
  own-group only, assistant may enroll, parent 403, cross-org
  student/group 403, remove 200 / missing 404, roster excludes
  soft-deleted students.
- Import: CSV success (201, created 2, fields verified), atomic
  rejection (422 with per-row errors `{row: 3, 4}`, zero rows created),
  missing columns / unknown type / empty file 422, forbidden roles and
  cross-org 403; XLSX success and atomic rejection.
- Export: CSV shape (header + rows, `text/csv`, attachment), grade
  filter, teacher own-scope only, cross-org 403, empty org exports
  header only.
- Isolation proofs: org A owner read/update/delete of org B students
  and groups all 403, and org B's rows are byte-for-byte unchanged
  afterwards (snapshot comparison).

Uvicorn smoke test on real HTTP: health 200, health/db 200, anonymous
`/api/v1/students` and `/api/v1/groups` 401; bootstrap register 201,
login 200, create org 201, create student 201, create group 201,
enroll 201, group `student_count` 1, export 200 with the CSV header.

## 3) Test result

**109 passed, 0 failed** (132.8s, real PostgreSQL). Full command:
`cd backend && venv/bin/python -m pytest -q` → `109 passed`.
Dev DB `bebrand` kept all 18 tables after the run (conftest fix holds).

## 4) Bugs found and fixed during this phase (not hidden)

1. **No test failures in the new suite** — all 29 new tests passed on
   the first run.
2. **Environment:** the VM was replaced a 4th time — PostgreSQL was
   stopped (packages and data directory intact, cluster `16/main`
   down) and the `bebrand` / `bebrand_test` databases and the `bebrand`
   role were gone. The cluster was restarted with `pg_ctlcluster`,
   the role and both databases were recreated from `backend/.env`
   (citext), and migration `de01f7c135e7` was re-applied (18 tables).
   Baseline re-verified before Phase 6 work: 80/80 pass.
3. **Smoke-test script bug (mine, not the app):** the first smoke
   check called `/students` without the `/api/v1` prefix and got 404;
   re-checked with the correct path — anonymous access is 401 as
   designed. (Also: `pkill -f uvicorn` matched my own shell command
   line and killed the exec; killed by PID on the re-check instead.)

## 5) Files changed

- New: `backend/app/core.py`, `backend/app/routers/students.py`,
  `backend/app/routers/groups.py`, `backend/tests/test_core_students.py`,
  `backend/tests/test_core_groups.py`,
  `backend/tests/test_core_import_export.py`,
  `docs/PHASE6_CORE_MANAGEMENT.md`.
- Modified: `backend/app/errors.py` (optional `details` on ApiError),
  `backend/app/main.py` (details in the error envelope + both routers
  registered), `backend/requirements.txt` (openpyxl 3.1.5,
  python-multipart 0.0.34, et-xmlfile 2.0.0), `backend/tests/helpers.py`
  (`org_with_roles`, `make_student_via_api`, `make_group_via_api`),
  `PROJECT_STATUS.md`.
- No migration: no model changed; head stays `de01f7c135e7`.
- Dev-DB residue: the smoke test left one org ("Smoke Center 6",
  slug `smoke-center-6`) + users/students/groups in the dev DB
  `bebrand`; it cannot be deleted without deleting append-only audit
  rows, so it stays as clearly-labeled dev scratch data (same as the
  Phase 5 "Smoke Center" residue).

## 6) Next step

Phase 7 (Attendance: session records for groups, present/absent/late,
owner-scope reads) builds on the groups and enrollments from this
phase — attendance rows reference (group_id, student_id) with the same
composite-FK isolation, and the ASSISTANT scope clarification from §1
applies directly (assistants record attendance in their org).
