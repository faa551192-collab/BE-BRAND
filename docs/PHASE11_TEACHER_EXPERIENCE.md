# PHASE 11 — Teacher Experience

**Status: COMPLETE (implementation + tests), 2026-12-08.**
The teacher's daily workspace inside the existing admin dashboard. No new
backend endpoints were needed — the API spec defines no teacher-specific
endpoints beyond the resource endpoints, and the backend already scopes a
teacher to their own groups (`groups.teacher_user_id == caller`, enforced in
Phases 6–8 and pinned again here). What was missing was the experience:
a teacher logging in landed on the admin dashboard (org-wide stats, fees,
arrears they cannot act on) and saw admin navigation (member management)
they cannot use.

## What was built

### Frontend (`admin-dashboard/`)

| File | Change |
| --- | --- |
| `src/pages/TeacherHome.tsx` | **New.** The teacher's daily home: my groups (count + students), today's attendance status per group (recorded / not yet, via `session_date=today`), recent exams, quick "record attendance" deep-links. Empty state for a teacher with no groups yet. Assistant sees the org's groups (no assistant↔group link in the schema) and can record attendance; grade entry stays gated inside the Exams page. |
| `src/App.tsx` | Index route now renders `TeacherHome` for TEACHER/ASSISTANT (`HomeRoute`), the admin `Dashboard` for everyone else. |
| `src/lib/auth.tsx` | New role helpers: `isTeacher` (TEACHER or ASSISTANT) and `canRecordAttendance` (OWNER/ADMIN/TEACHER/ASSISTANT). Existing `canManageStudents` (OWNER/ADMIN/TEACHER) already gates grade entry correctly. |
| `src/components/Layout.tsx` | Organizations nav hidden unless `canManageOrg` (its members list is OWNER/ADMIN-only in the API — a teacher clicking it got 403s); home nav label is "مجموعاتي" for teachers. Finance was already hidden unless OWNER/ADMIN. |
| `src/pages/Attendance.tsx` | Supports `?group_id=` deep-link: the requested group is preselected when it is one of the loaded groups (for a teacher the backend already returns only their own groups). |
| `src/lib/i18n.tsx` | `teacherHome` key (ar "مجموعاتي" / en "My workspace"). |
| `src/__tests__/teacher.test.tsx` | **New.** 7 tests (see below). |
| `src/__tests__/app.test.tsx` | Updated the TEACHER role-gating test: a teacher now lands on the teacher workspace (empty-state text), not the admin dashboard. |

### Backend (`backend/tests/test_teacher_experience.py`)

**New.** 2 tests pinning the exact contract the teacher UI relies on (no new
endpoints — per-endpoint teacher isolation was already covered in Phases 6–8):

1. `test_teacher_day_journey` — one teacher day end to end: own groups list
   (only mine), own students list (not the other teacher's), other teacher's
   group unreadable (403), record today's attendance (201), the exact
   "recorded today?" query (`session_date=today`, total 1), probing the
   other teacher's group attendance refused (403, not an empty list —
   the Phase 7 strict-scope rule), record attendance for the other group
   refused (403), create exam + enter grades for my group (201, 80%),
   grade summary shows my student (average 80.0), create exam / enter
   grades for the other teacher's group refused (403).
2. `test_teacher_with_no_groups_gets_empty_lists` — a brand-new teacher with
   no groups gets 200 + `total: 0` (not 403) for `/groups`, `/students`,
   `/attendance`, `/exams` — the empty-state contract the teacher home
   depends on.

### Design rules followed

- **No invented endpoints.** The spec defines no teacher-dashboard endpoint,
  so TeacherHome composes the existing ones (`/groups`, `/exams`,
  `/attendance?session_date=today`). One cheap check per group for today's
  attendance (`per_page=1`, `total > 0` means recorded).
- **RBAC is backend-enforced.** The UI only hides what the backend already
  forbids (Organizations nav, Finance nav). A teacher's lists are scoped
  server-side; the UI never filters another teacher's data client-side.
- **Real API only.** Every card on the teacher home comes from a backend
  call with loading / error / empty states. No mock data.

## Environment incident (9th VM replacement)

PostgreSQL was gone again at the start of Phase 11 (`pg_isready` not
found — no `psql`, no packages). This time the cause was found, not just
worked around: `apt-get update` was stalled at 0 bytes in 60 s because the
second Ubuntu mirror in `/etc/apt/sources.list.d/ubuntu.sources`,
`mirror.cogentco.com`, is dead (curl: 000 after 10 s), while
`azure.archive.ubuntu.com` answers in <1 s. The dead mirror was removed
from the sources file (`sudo sed -i ... ubuntu.sources`), after which
`apt-get update` finished in 11 s and `postgresql` installed normally.
**Durable fix:** the dead mirror is gone from the sources; future
reinstalls should not stall on it. (If apt ever stalls again, check the
mirrors with a timed curl before waiting.)

```bash
sudo apt-get install -y postgresql   # 16+257build1.1
sudo pg_ctlcluster 16 main start     # policy-rc.d blocks auto-start; manual start
pg_isready                            # /var/run/postgresql:5432 - accepting connections
```

Role + databases recreated from `backend/.env` (values never printed),
`citext` enabled in both, migration `de01f7c135e7` re-applied:

```bash
cd backend && alembic upgrade head    # -> de01f7c135e7
python -m pytest -q                   # 151 passed (see below)
```

## Commands and real results

```bash
node --version   # v24.22.1
npm --version    # 10.9.4
cd admin-dashboard
npx tsc -b --noEmit   # clean (0 errors)
npx vitest run        # Test Files 2 passed (2); Tests 15 passed (15)
npm run build         # tsc -b && vite build; vite v6.4.6 building for production...
                      # ✓ 1596 modules transformed; ✓ built in 2.95s
                      # dist/index.html 0.76 kB; dist/assets/index-DKfiTfJu.js 255.67 kB (gzip 72.69 kB)
```

### Problems found and fixed (not hidden)

1. **Apt mirror dead.** `mirror.cogentco.com` stalled `apt-get update` at
   0 bytes/60 s. Removed from `ubuntu.sources`; update then finished in
   11 s. (See the environment incident above.)
2. **Three frontend test-selector failures (not app bugs):** the teacher
   home has both an h1 and an h2 titled "مجموعاتي" — the heading queries
   now pin `level: 1`. The deep-link test pushed `/attendance?group_id=g2`
   before login, but Login navigates to `/` on success, so the route was
   lost — the test now follows the real flow (teacher home →
   "تسجيل الحضور" link → preselected group).
3. **Backend test fixture import:** the new test file imported `from
   helpers import ...` — the suite uses `from tests.helpers import ...`
   and the `client` / `_reset_rate_limiter` fixtures must be imported
   into the module to register. Fixed the import.
4. **Wrong test expectation (not an app bug):** querying another
   teacher's group attendance returns **403**, not 200 with an empty
   list — the Phase 7 strict-scope rule (a `group_id` filter the caller
   does not own is refused). The test now asserts 403.

## Frontend tests (Vitest + React Testing Library, jsdom)

`src/__tests__/teacher.test.tsx` — backend mocked at the fetch level with
real API shapes; the real backend is exercised by the smoke check below.
**7/7 pass** (plus the 8 existing Phase 10 tests, 15/15 total):

1. Teacher home renders my groups, today's attendance status (one recorded,
   one pending), recent exams, and stats (2 groups, 20 students, 1/2 recorded).
2. Teacher home shows the empty state when the teacher has no groups yet.
3. An assistant lands on the same workspace (org groups, attendance recording).
4. An owner lands on the admin dashboard, not the teacher workspace.
5. Organizations and Finance nav items are hidden for a TEACHER; the teacher
   pages stay.
6. Organizations and Finance nav items show for an ORGANIZATION_OWNER.
7. Attendance deep-link: following the teacher home's "تسجيل الحضور" link
   preselects the group (`?group_id=g2`) and lists its students.

## Backend tests (pytest on real PostgreSQL)

Full suite: **151 passed, 0 failed** — 149 from Phases 3–9 plus the 2 new
Phase 11 tests above. (Duration 251.94s, 0:04:11.)

## Smoke check against the real running backend

```bash
# backend
cd backend && source venv/bin/activate
uvicorn app.main:app --host 127.0.0.1 --port 8000
curl http://127.0.0.1:8000/health       # {"status":"ok","app":"BE BRAND SaaS"}
curl http://127.0.0.1:8000/health/db   # {"status":"ok","database":"connected"}

# frontend dev server (proxy /api -> localhost:8000)
cd admin-dashboard && npx vite --host 127.0.0.1 --port 5173
curl http://127.0.0.1:5173/            # 200, <html lang="ar" dir="rtl">
curl http://127.0.0.1:5173/api/v1/auth/me
  # {"error":{"code":"unauthorized","message":"Authentication required."}} 401
```

Real teacher flow (curl, against the live backend):

| Step | Result |
| --- | --- |
| POST `/auth/register` (bootstrap, `is_super_admin: true`) | **201** — user `smoke11@example.com` |
| POST `/organizations` (owner_email/owner_password/owner_full_name) | **201** — `Smoke Center 11` |
| Add a TEACHER member + a second TEACHER member (owner, via members API) | **201** each |
| POST `/auth/login` as teacher 1 | **200** — membership `TEACHER` |
| Teacher 1 creates a group (no `teacher_user_id`) | **201** — `teacher_user_id` forced to teacher 1 |
| Teacher 1 `GET /groups` | **200** — only their own group |
| Teacher 1 records today's attendance for their group | **201** |
| Teacher 1 `GET /attendance?group_id=…&session_date=<today>` | **200** — `total: 1` (recorded) |
| Teacher 1 `GET /groups/<teacher 2's group>` | **403** |
| Teacher 1 creates an exam + enters grades for their group | **201** / **201** |
| `vite preview` serves the production build | **200** |
| Teacher login lands on the teacher workspace (not the admin dashboard) | proven by frontend tests 4–5 in `teacher.test.tsx` (7/7 pass) — no live-browser check was done in this phase |

Notes:

- Leftover smoke data in dev DB `bebrand` (clearly identifiable dev data,
  same pattern as Phases 5–10): user `smoke11@example.com` (SUPER_ADMIN),
  org `Smoke Center 11` + owner + two teachers, one group, one student,
  one attendance session, one exam. It cannot be removed without deleting
  append-only audit rows.

## CI note (needs the parent / browser)

`.github/workflows/ci.yml` does **not** run frontend tests — the GitHub App
has no `workflows` permission, so this phase could not update it (a write
fails with 403). The frontend tests (`npm test`) and build (`npm run build`)
were run locally and pass. If CI should run them, the parent adds a frontend
job to `ci.yml` via browser (e.g. `npm ci && npm run build && npm test` in
`admin-dashboard/` on Node 24).

## Files created/modified in this phase

New: `admin-dashboard/src/pages/TeacherHome.tsx`,
`admin-dashboard/src/__tests__/teacher.test.tsx`,
`backend/tests/test_teacher_experience.py`,
`docs/PHASE11_TEACHER_EXPERIENCE.md` (this file).

Modified: `admin-dashboard/src/App.tsx` (role-based landing),
`admin-dashboard/src/lib/auth.tsx` (`isTeacher`, `canRecordAttendance`),
`admin-dashboard/src/components/Layout.tsx` (hide Organizations unless
`canManageOrg`; "مجموعاتي" home label for teachers),
`admin-dashboard/src/pages/Attendance.tsx` (`?group_id=` deep-link),
`admin-dashboard/src/lib/i18n.tsx` (`teacherHome` key),
`admin-dashboard/src/__tests__/app.test.tsx` (TEACHER test now expects the
teacher workspace),
`PROJECT_STATUS.md` (Phase 11 COMPLETE).

Never pushed: `backend/.env`, `node_modules/`, `dist/`, `*.tsbuildinfo`.

## Next

Phase 12 — Student & Parent Experience.
