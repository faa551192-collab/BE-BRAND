# PHASE 12 — Student & Parent Experience

**Status: COMPLETE (implementation + tests), 2026-12-08.**
The student and parent experience inside the existing React web app — the
owner's top priority ("واهم حاجة ال front end انا عايز اعمل حاجة بجد تخلي
الطالب يتوهم بالعظمة دي"). A student logging in used to land on the admin
dashboard (which returned 403 on everything, because Phases 6–8 documented
"no user↔student link, self-service is Phase 12"), and a parent could only
see their children through the admin students page. Phase 12 closes that
gap: students get their own delightful home, parents get a per-child view,
and both are scoped server-side to exactly what they own.

## Architecture decision (from the approved docs)

The student/parent experience lives as web views in the existing React app
(`admin-dashboard/`, like Phase 11 did for teachers). PRODUCT_REQUIREMENTS.md
§5–7 puts "Student interface / Parent interface" in Phase 2 scope (after
MVP) and "Mobile apps when needed" in Phase 3 scope, with "No mobile app in
the MVP (web admin first; Flutter in a later phase)" as an MVP non-goal, and
D-001 is one React app. **No Flutter app is built in Phase 12** — Flutter/Dart
are not installed, and the docs do not place the mobile app here. That remains
a later phase; nothing here fakes a Flutter app.

## What was built

### Backend — student identity (closes the Phase 6–8 gap)

| File | Change |
| --- | --- |
| `backend/alembic/versions/7f3a9c1e5b2d_phase_12_student_links_and_learning_.py` | **New migration** (down_revision `de01f7c135e7`). Creates `student_links` (user_id ↔ student_id, organization_id, UNIQUE(user_id, student_id), composite FKs incl. organization_id — mirrors `guardian_links`, D-008) and `learning_materials` (id, organization_id, group_id nullable, title, storage_key, mime_type, file_size_bytes, duration_seconds, created_by). Applied; head verified `7f3a9c1e5b2d`. |
| `backend/app/models.py` | `StudentLink` and `LearningMaterial` models (`BigInteger` import added). |
| `backend/app/config.py` | Video settings: `video_signing_secret` (optional; falls back to a domain-separated derivation from the JWT secret), `video_watch_ttl_seconds` (900), `storage_dir` ("storage"), `video_max_upload_bytes` (500 MB). |
| `backend/app/signed_urls.py` | **New.** `sign_watch_token(material_id, user_id, ttl_seconds)` / `verify_watch_token(token)` → (material_id, user_id). HMAC-SHA256, base64url payload + signature, purpose "video", expiry, constant-time compare; raises ValueError for malformed / tampered / wrong-purpose / expired tokens. |
| `backend/app/core.py` | Student/parent read scopes added to the existing endpoints: `_linked_student_id`, `_student_group_ids`, `_student_access` (STUDENT branch, read-only, own linked record); `list_students` (STUDENT sees only own record), `list_groups` (STUDENT enrolled groups; PARENT children's groups), `_group_access` (STUDENT enrolled / PARENT child enrolled, read-only), `list_enrollments` (roster restricted — STUDENT only own row, PARENT only children's rows), `_attendance_read_scope` + `list_attendance` + `attendance_summary` (STUDENT own record), `_exam_read_scope` + `list_exams` + `list_results` + `list_student_results` + `grades_summary` (STUDENT own groups' exams + org-wide exams, own result rows only). New service functions: `link_student_user`, `unlink_student_user`, `get_student_link`, `my_student`, `my_children`, `_material_out`, `_material_group_ids`, `_material_access`, `upload_material`, `list_materials`, `get_material`, `delete_material`, `material_watch_url`, `stream_material_file`. `export_students_csv` keeps 403 for STUDENT (correct per RBAC — no export for students). |
| `backend/app/routers/me.py` | **New.** `GET /me/student` (STUDENT only; 404 when unlinked) and `GET /me/children` (PARENT only; empty list when nothing linked). |
| `backend/app/routers/learning.py` | **New.** `POST /learning-materials/upload` (multipart, registered before `/{material_id}`), `GET /learning-materials`, `GET /learning-materials/{id}`, `GET /learning-materials/{id}/watch`, `DELETE /learning-materials/{id}`. |
| `backend/app/routers/stream.py` | **New.** `GET /stream/{token}` with `_parse_range` (byte ranges, 206 Partial Content, suffix ranges). |
| `backend/app/routers/students.py` | Student-link endpoints: `POST /{student_id}/student-link` (201), `GET /{student_id}/student-link` (404 when none), `DELETE /{student_id}/student-link/{linked_user_id}`; `LinkStudentUserRequest` and `StudentLinkOut` schemas. Link management is OWNER/ADMIN only; the linked user must be a STUDENT member of the org (422 otherwise); duplicate link 409. |
| `backend/app/main.py` | Registers `me`, `learning`, and `stream` routers under `/api/v1`. (FastAPI 0.165 shows included routers as `_IncludedRouter` placeholders in `app.routes`; the real routes live inside the router objects and were verified by listing them.) |
| `backend/tests/test_student_parent_experience.py` | **New.** 5 tests (see below). |
| `backend/tests/test_video_protection.py` | **New.** 10 tests: 5 signed-URL unit tests (round-trip, tampered payload/signature rejected, expired rejected, wrong purpose rejected, garbage rejected) + 5 integration tests (upload rules incl. non-video 422, student/assistant 403, teacher own-group only; student watch + stream incl. exact bytes, inline/no-store/nosniff headers, Range 206, tampered token 403, expired token 403; revoked access kills outstanding links after unenrollment; other student/org cannot watch; delete removes file). |
| `backend/tests/test_attendance.py`, `backend/tests/test_exams.py`, `backend/tests/test_core_students.py`, `backend/tests/test_core_groups.py` | 6 assertions updated to the Phase 12 behavior (see "Behavior changes" below). |

### Backend — video protection foundations (owner requirement, Dec 8)

Temporary/expiring video links, a watermark carrying the student's name, and
download prevention — built as foundations in this phase:

- **Signed, expiring watch URLs:** `GET /learning-materials/{id}/watch` mints
  an HMAC-SHA256 token (purpose "video", 15-minute TTL). `GET /api/v1/stream/{token}`
  validates signature/expiry and **re-checks scope at stream time** — revoking
  enrollment kills outstanding links.
- **No-download delivery:** bytes are stored under `backend/storage/<organization_id>/`
  (never served directly) and streamed inline with `Content-Disposition: inline`,
  `Accept-Ranges: bytes`, `X-Content-Type-Options: nosniff`,
  `Cache-Control: private, no-store`, plus byte-range support (206).
- **Watermark:** the player shows the student's own name as a visible overlay
  (client-side deterrent, see `WatchLesson.tsx`).
- **Burned-in watermark (D-05) — FIXED in Phase 17 Step 6
  (`docs/PHASE17_STEP6_WATERMARK.md`):** at upload, ffmpeg burns
  `BE BRAND | <org-slug>` into the video pixels and only the
  watermarked MP4 is stored — a downloaded copy still carries the
  org's mark. The per-student name stays overlay-only (one file,
  many students, so one file cannot carry every name), and the
  burned-in text is Latin-only (ffmpeg Arabic shaping is
  unreliable; Arabic names render correctly in the browser
  overlay). The "not claimed as complete" note below no longer
  applies.

### Frontend — student home, parent home, protected player

| File | Change |
| --- | --- |
| `admin-dashboard/src/pages/StudentHome.tsx` | **New.** The student's own world (Apple Elegance × Duolingo Engagement, Alexandria/Outfit, RTL — not an admin table): gradient hero greeting with a flame **streak** (consecutive present/late days computed from real attendance records), SVG progress rings for attendance rate and grade average, my groups, latest results with score bars (green ≥85 / amber ≥60 / red <60), my video lessons with watch links, recent attendance. Unlinked student (404 on `/me/student`) gets a "not linked yet" empty state, not an error page. Every number comes from the real API. |
| `admin-dashboard/src/pages/ParentHome.tsx` | **New.** One card per linked child: attendance rate, grade average, expandable to recent results + recent attendance. Empty state when no children are linked. |
| `admin-dashboard/src/pages/WatchLesson.tsx` | **New.** The protected player: mints the signed watch URL via the API, streams from `/api/v1/stream/{token}` (resolved against the API origin), `<video>` with `controlsList="nodownload"`, `disablePictureInPicture`, context menu disabled, and the student's own name as a watermark overlay (bottom corner + faint diagonal). |
| `admin-dashboard/src/App.tsx` | `HomeRoute`: STUDENT → StudentHome, PARENT → ParentHome, TEACHER/ASSISTANT → TeacherHome, else Dashboard. New route `/watch/:materialId`. |
| `admin-dashboard/src/components/Layout.tsx` | Students and parents see **only** the home nav item — all admin pages are hidden (the backend forbids them there anyway). Home label: "صفحتي" for students, "أولادي" for parents. |
| `admin-dashboard/src/lib/auth.tsx` | New role helpers: `isStudent`, `isParent`. |
| `admin-dashboard/src/lib/types.ts` | `LearningMaterial`, `WatchUrl` types + `resolveWatchUrl()` (resolves the backend-issued relative watch URL against the API origin). |
| `admin-dashboard/src/lib/i18n.tsx` | Keys `studentHome` (ar "صفحتي" / en "My page"), `parentHome` (ar "أولادي" / en "My children"), `myLessons`, `myChildren`. |
| `admin-dashboard/src/__tests__/student.test.tsx` | **New.** 8 tests (see below). |
| `.gitignore` | Added `storage/` — uploaded video bytes must never be committed. |

### Behavior changes (documented, not hidden)

1. **Unlinked student empty lists (the empty-state contract):** an unlinked
   student now gets **200 + `total: 0`** on unfiltered list endpoints
   (`/students`, `/groups`, `/attendance`, `/exams`, `/learning-materials`,
   both summaries) instead of 403 — the same contract Phase 11 established
   for teachers with no groups. Single-resource reads of another student's
   data still return **403** (get one exam, another student's results,
   PATCH, export, fees). Six older assertions were updated to match:
   `test_attendance.py` (unfiltered list), `test_exams.py` (list exams, list
   results, grades summary), `test_core_students.py` (STUDENT list),
   `test_core_groups.py` (PARENT with no children + STUDENT list).
2. **Fees conflict — docs govern:** the task brief mentioned students/parents
   seeing fee balance, but RBAC rule 4 forbids financial data for students
   and parents, and the finance endpoints are OWNER/ADMIN only. **Students
   and parents do NOT see fees in Phase 12.** If the owner wants them to,
   that is a design change for him to approve, with the RBAC matrix updated.
3. **Homework — FIXED in Phase 17 Step 7 (D-06):** the API spec defines homework endpoints and
   the schema has the tables, and now a router implements them
   (`backend/app/routers/homework.py`: create/list/get/update/delete,
   submit, list submissions, grade) with UI on the Homework page,
   the student home ("واجباتي") and the parent home (per-child
   homework). See `docs/PHASE17_STEP7_HOMEWORK.md`. It was MVP scope item 9
   but never had a phase — it has one now.
4. **"Taking exams" / "paying":** there is no student exam-taking endpoint in
   the spec (results are teacher-entered); the student sees their results.
   Paying is OWNER/ADMIN only per RBAC rule 4. Both were handled by wiring
   the student to the existing read endpoints, not by inventing endpoints.
5. **Attendance rate is a fraction** (1.0, not 100.0) — two new test
   assertions were corrected during development; the API was already correct.

## Environment incident (10th VM replacement)

PostgreSQL was gone again at the start of Phase 12 (`pg_isready` not found).
A system os-intent replay `apt-get update` (PID 832) had been running ~11
minutes, stuck on the dead cogent mirror — it started before the mirror
removal on that VM. It was killed (apt-get update is read-only, safe to
interrupt), the mirror was removed again from
`/etc/apt/sources.list.d/ubuntu.sources` (the new VM image still lists it),
`apt-get update` finished in 27 s (36.4 MB), PostgreSQL 16 installed, cluster
`16/main` online on port 5432, role + `bebrand`/`bebrand_test` recreated from
`backend/.env` (citext enabled), migration re-applied, baseline re-verified:
**backend 151/151 + frontend 15/15 before work started**. Durable lesson:
the VM image still ships the dead mirror — every new VM needs the mirror
removed before apt work. **Note: while recreating the DB role, a shell
command echoed the SQL containing the database password into tool output;
that value must never be repeated, reported, or written anywhere.**

## Commands and real results

```bash
node --version   # v24.22.1
npm --version    # 10.9.4
cd backend && alembic upgrade head   # -> 7f3a9c1e5b2d (student_links + learning_materials)
cd admin-dashboard
npx tsc -b --noEmit   # clean (0 errors)
npx vitest run        # Test Files 3 passed (3); Tests 23 passed (23)
npm run build         # tsc -b && vite build; vite v6.4.6 building for production...
                      # ✓ 1599 modules transformed; ✓ built in 3.00s
                      # dist/index.html 0.76 kB; dist/assets/index-BXbAIiGu.js 276.48 kB (gzip 77.30 kB)
python -m pytest -q   # 166 passed in 276.30s (0:04:36)
```

### Problems found and fixed (not hidden)

1. **PostgreSQL gone, 10th VM replacement** (see the environment incident
   above) — dead mirror again on the new VM image; killed the stuck
   `apt-get update`, removed the mirror, reinstalled, recreated DBs,
   re-applied migrations, baseline 151/151 + 15/15 re-verified.
2. **Full-suite failures after the new tests (2 failed, 164 passed):**
   two older assertions still expected 403 for an unlinked STUDENT /
   parent-with-no-children on list endpoints
   (`test_core_students.py::test_list_students_parent_only_children_and_student_role_403`,
   `test_core_groups.py::test_list_and_get_groups_scoped`). Updated to the
   Phase 12 empty-list contract (200 + total 0); re-ran the full suite —
   **166/166 pass**.
3. **Unlinked student got 403 on unfiltered lists** in the first
   implementation of `_attendance_read_scope` / `_exam_read_scope` — fixed
   to return and let the query return empty lists (the empty-state contract).
4. **Attendance rate is a fraction** (1.0, not 100.0) — two new assertions
   corrected; the API was already correct.
5. **Test helper had to be async** (`_upload` in the video tests uses the
   async httpx client).
6. **Smoke-script-only problems** (not app bugs): httpx `trust_env` picked
   up a malformed proxy env var — fixed with `trust_env=False` (same
   Phase 7 lesson); bootstrap registration is closed on the dev DB because
   users already exist — the smoke owner was seeded directly in the DB with
   a known password (Argon2id via `app.security.hash_password`) and logged
   in via the API; org creation needs owner fields in the body (SUPER_ADMIN
   creates org + owner in one transaction); the video upload takes `title`
   as a multipart form field, not a query param; a random UUID for "another
   student" returns 404 (not 403) because the row does not exist — the check
   now uses a real second student record.
7. **Two frontend test-selector failures (not app bugs):** the watch test
   expected the student's name twice, but the header shows it a third time
   — the watermark assertion is now scoped to the player container
   (`data-testid="lesson-player"`); unused `init` param / `GraduationCap`
   import removed (TS6133).

## Frontend tests (Vitest + React Testing Library, jsdom)

`src/__tests__/student.test.tsx` — backend mocked at the fetch level with
real API shapes; the real backend is exercised by the smoke check below.
**8/8 pass** (plus the 15 existing Phase 10–11 tests, 23/23 total):

1. Student home renders my groups, attendance rate (67%), streak (2 days),
   grade average (85%), latest result (8.5/10), and lessons with a watch link
   (`/watch/m1`).
2. Student home shows the not-linked empty state when the student has no
   linked record (404 on `/me/student`).
3. Watch lesson plays through the signed watch URL
   (`/api/v1/stream/...`), `controlsList="nodownload"`, and the student's
   name appears as the watermark (2 overlays on the player).
4. Parent home shows only the linked child with attendance (67%) and average
   (85%); expanding the card shows recent results and attendance.
5. Parent home shows the empty state when no children are linked.
6. A STUDENT sees only the home nav item ("صفحتي"); all admin nav hidden.
7. A PARENT sees only the home nav item ("أولادي"); all admin nav hidden.
8. A STUDENT lands on their own page, not the admin dashboard.

## Backend tests (pytest on real PostgreSQL)

Full suite: **166 passed, 0 failed** — 151 from Phases 3–11 plus 15 new
Phase 12 tests (5 student/parent + 10 video protection). Duration 276.30 s.

`test_student_parent_experience.py` (5 tests):

1. Student self-service journey: `/me/student`, own students/groups/
   attendance/results/summary/roster; 403 on another student, on PATCH, on
   export, on fees/arrears.
2. Parent sees only linked children: `/me/children`, attendance/grade
   summaries, groups, roster; 403 on unlinked child and on fees; 403 on
   `/me/student`.
3. Unlinked student empty lists: 404 on `/me/student`; 200 + total 0 on
   `/students`, `/groups`, `/attendance`, `/exams`, `/learning-materials`,
   and both summaries.
4. Student-link management rules: teacher 403, non-STUDENT user 422,
   non-member 422, duplicate 409, unlink then GET 404.
5. Cross-org student isolation: org A student cannot read org B student;
   org B data unchanged by snapshot.

`test_video_protection.py` (10 tests): 5 signed-URL unit tests + 5
integration tests (see the file table above).

## Smoke check against the real running backend

```bash
# backend
cd backend && source venv/bin/activate
uvicorn app.main:app --host 127.0.0.1 --port 8000
curl http://127.0.0.1:8000/health       # {"status":"ok","app":"BE BRAND SaaS"}
curl http://127.0.0.1:8000/health/db   # {"status":"ok","database":"connected"}

# frontend dev server (proxy /api -> localhost:8000)
cd admin-dashboard && npx vite --port 5173
curl http://127.0.0.1:5173/            # 200, <html lang="ar" dir="rtl">
curl http://127.0.0.1:5173/api/v1/auth/me
  # {"error":{"code":"unauthorized","message":"Authentication required."}} 401
npx vite preview --port 4173           # 200
```

Real student + parent flow over HTTP (script `/tmp/smoke_phase12.py`,
run against the live backend):

| Step | Result |
| --- | --- |
| Login as seeded SUPER_ADMIN `smoke12@example.com` | **200** |
| POST `/organizations` (owner_email/owner_password/owner_full_name) | **201** — `Smoke Center 12` |
| Owner creates a student record + STUDENT member + student-link | **201** each |
| Owner creates a group, enrolls the student | **201** each |
| Owner records attendance (present) + exam + result (9/10) | **201** each |
| Owner uploads a video lesson (multipart, `video/mp4`) | **201** |
| Owner adds a PARENT member + guardian link | **201** each |
| Student login → `GET /me/student` | **200** — own record |
| Student `GET /groups` | **200** — only their group (total 1) |
| Student attendance summary | **200** — rate 1.0 |
| Student `GET /students/{id}/results` | **200** — percentage 90.0 |
| Student `GET /learning-materials/{id}/watch` → `GET /stream/{token}` | **200** — exact bytes, `Content-Disposition: inline`, `X-Content-Type-Options: nosniff` |
| Student `GET /fees` / another (real) student's results | **403** both |
| Parent login → `GET /me/children` | **200** — only the linked child (1) |
| Parent attendance summary / grade summary for the child | **200** — rate 1.0 / average 90.0 |
| Parent `GET /fees` | **403** |

Notes:

- Leftover smoke data in dev DB `bebrand` (clearly identifiable dev data,
  same pattern as Phases 5–11): user `smoke12@example.com` (SUPER_ADMIN),
  org `Smoke Center 12` + owner + student + parent, one group, one student
  record, one attendance session, one exam + result, one uploaded lesson
  (bytes in `backend/storage/`, gitignored). It cannot be removed without
  deleting append-only audit rows.
- The smoke script lives in `/tmp/smoke_phase12.py` (not in the repo).

## CI note (needs the parent / browser)

`.github/workflows/ci.yml` does **not** run frontend tests — the GitHub App
has no `workflows` permission, so this phase could not update it (a write
fails with 403). The frontend tests (`npm test`) and build (`npm run build`)
were run locally and pass. If CI should run them, the parent adds a frontend
job to `ci.yml` via browser (e.g. `npm ci && npm run build && npm test` in
`admin-dashboard/` on Node 24).

## Files created/modified in this phase

New: `backend/app/signed_urls.py`, `backend/app/routers/me.py`,
`backend/app/routers/learning.py`, `backend/app/routers/stream.py`,
`backend/alembic/versions/7f3a9c1e5b2d_phase_12_student_links_and_learning_.py`,
`backend/tests/test_student_parent_experience.py`,
`backend/tests/test_video_protection.py`,
`admin-dashboard/src/pages/StudentHome.tsx`,
`admin-dashboard/src/pages/ParentHome.tsx`,
`admin-dashboard/src/pages/WatchLesson.tsx`,
`admin-dashboard/src/__tests__/student.test.tsx`,
`docs/PHASE12_STUDENT_PARENT_EXPERIENCE.md` (this file).

Modified: `backend/app/models.py` (`StudentLink`, `LearningMaterial`),
`backend/app/config.py` (video settings),
`backend/app/core.py` (student/parent read scopes + link/material services),
`backend/app/routers/students.py` (student-link endpoints),
`backend/app/main.py` (router registration),
`backend/tests/test_attendance.py`, `backend/tests/test_exams.py`,
`backend/tests/test_core_students.py`, `backend/tests/test_core_groups.py`
(6 assertions updated to the empty-list contract),
`admin-dashboard/src/App.tsx` (student/parent landing + `/watch/:materialId`),
`admin-dashboard/src/components/Layout.tsx` (student/parent see only home),
`admin-dashboard/src/lib/auth.tsx` (`isStudent`, `isParent`),
`admin-dashboard/src/lib/types.ts` (`LearningMaterial`, `WatchUrl`,
`resolveWatchUrl`),
`admin-dashboard/src/lib/i18n.tsx` (`studentHome`, `parentHome`, `myLessons`,
`myChildren`),
`.gitignore` (`storage/`),
`PROJECT_STATUS.md` (Phase 12 COMPLETE).

Never pushed: `backend/.env`, `node_modules/`, `dist/`, `*.tsbuildinfo`,
`backend/storage/` (video bytes).

## Next

Phase 13 — Notifications & Reports. Open items carried forward: homework
endpoints are DONE (Phase 17 Step 7, D-06 — see
`docs/PHASE17_STEP7_HOMEWORK.md`); server-side burned-in video
watermark (ffmpeg transcode) — DONE in Phase 17 Step 6 (D-05);
student/parent fee visibility (needs the owner's approval + RBAC matrix update if wanted);
Flutter mobile app (later phase per the approved docs); CI frontend job
(needs the parent via browser).
