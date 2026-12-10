# Phase 19 — QR attendance, student transfer, exams two modes

**Status:** COMPLETE (local only, NOT pushed — continuous-work protocol;
nothing goes to GitHub until the owner says "ابعت").
**Date:** 2026-12-10. **Source of truth:** `POST_PUSH_PLAN.md` §2 (QR),
§7 (transfer), §4 (exams two modes).
**Migration:** `78dde795d522` (revises Phase 18 `44e1351db687`).

Three features the owner asked for, built in order, backend-first with
tests, then frontend:

1. **QR attendance** — the app generates a QR code per student; the
   teacher prints it on a card; the teacher/assistant scans it with the
   phone camera and attendance is recorded instantly. Code search stays.
2. **Student transfer** — one easy action ("نقل لمجموعة تانية" from the
   student file — pick the new group, done). The code is tied to the
   STUDENT, not the group: code, QR card and file stay the same.
3. **Exams two modes** — (a) Google Forms link mode, (b) built-in MCQ
   builder, auto-graded. ALL exams MCQ only, no essay questions. Both
   modes' results land in each student's file/record. Manual grade
   entry (Phase 8) still works unchanged.

## What was built

### Database — migration `78dde795d522`

- `group_enrollments.ended_at` TIMESTAMPTZ NULL — a transfer ENDS the
  old enrollment instead of deleting it, so old attendance stays
  recorded under the old group and the student counts in the new group
  only from the transfer date.
- The `(group_id, student_id)` unique constraint became a PARTIAL
  unique index `uq_group_enrollments_group_student_active` ...
  `WHERE ended_at IS NULL` — a student can be re-enrolled in a group
  they left. The downgrade re-adds the old constraint and first
  deletes superseded ended rows (keeping the active row, else the
  most recently ended one) — and it sets the platform sentinel RLS
  context first (Phase 17 Step 1 pattern): without it, FORCE RLS
  hides every row from the migration connection, the DELETE is a
  no-op, and the constraint build still sees the duplicates. This
  exact failure was caught by the round-trip test and fixed here.
- `exams.mode` TEXT NOT NULL DEFAULT `'manual'` + CHECK IN
  (`'manual'`, `'forms'`, `'mcq'`); `exams.forms_url` TEXT NULL.
- New tables `exam_questions` (exam_id, position, question_text,
  options JSONB, correct_option; unique (exam_id, position)) and
  `exam_answers` (exam_id, student_id, question_id, selected_option,
  is_correct; unique (exam_id, student_id, question_id)) — both with
  composite FKs including `organization_id`, RLS tenant policy +
  FORCE (Phase 15 pattern), and both added to
  `tests/test_rls.py` `TENANT_TABLES`.

### Backend — `app/core.py` + `app/teacher.py` + routers

**QR attendance** (`app/core.py`, `app/routers/students.py`,
`app/routers/attendance.py`):
- QR payload `BE-BRAND:ATTEND:<org-uuid>:<code>` (bare code also
  accepted). The QR image is a server-side SVG via `segno` 1.6.6
  (pure Python, no native dep, no frontend bundle cost; white
  background for print).
- `GET /students/{id}/qr` → `{student_id, full_name, code, payload,
  qr_svg}` — same read scope as the student record, so a student
  reads only their own card; 422 if the student has no code yet.
- `POST /attendance/scan` `{group_id, qr_payload, session_date?}` →
  201 `{record, student_id, full_name, code, already_recorded}`.
  The scan marks the student PRESENT through the existing
  `record_attendance` (so absence-notification rules stay
  consistent); scanning an already-present student returns the
  existing row with `already_recorded: true`. Unknown or
  foreign-org code → 404 (never a leak); not enrolled → 422.
  Same write scope as recording attendance (OWNER/ADMIN, the
  group's own teacher, or an attendance-job assistant — a
  grades-job assistant gets 403).
- `ended_at IS NULL` filters added in 13 places across `core.py`
  and `teacher.py` so every "currently enrolled" query ignores
  ended enrollments; `remove_enrollment` keeps its hard delete.

**Student transfer** (`app/core.py`, `app/routers/students.py`):
- `POST /students/{id}/transfer` `{to_group_id, from_group_id?}` →
  200 `{student_id, full_name, code, from_group_id, to_group_id,
  ended_at, enrolled_at}`. `from_group_id` may be omitted with
  exactly one active enrollment; required (422) with several; 422
  if target == source; 409 if already actively enrolled in the
  target; 404 if no active enrollment in the named source group.
  Scope is the SOURCE group (a teacher may move their own students
  out, may not pull from another teacher's group). Audit event
  `student.transferred`. All history (attendance, grades,
  fees/balance) moves with the student because it is recorded per
  student, not per enrollment; old attendance stays under the old
  group; the student counts in the new group from the transfer
  date; re-enrollment in a left group works (partial unique index).

**Exams two modes** (`app/core.py`, `app/routers/exams.py`,
`app/teacher.py`):
- `create_exam` now takes `mode` / `forms_url` / `questions`.
  Validation: `forms` requires a valid Google Forms URL (host
  allowlist: `docs.google.com` with path `/forms/…`, `forms.gle`,
  `forms.google.com`; http/https) and no questions; `mcq` requires
  1–100 questions (text 1–1000 chars, 2–6 distinct options of
  1–500 chars, valid `correct_option`) and no URL; `manual`
  rejects both; unknown mode → 422. `ExamOut` now carries `mode`,
  `forms_url`, `question_count`.
- `GET /exams/{id}/questions` — teacher view WITH correct answers
  (write scope, same as grading). `PUT /exams/{id}/questions` —
  replace all questions; locked with 422 once any answer or
  result exists.
- `GET /exams/{id}/take` — student view WITHOUT correct answers
  (the router uses a separate `TakeQuestionOut` model with no
  `correct_option` field at all, so a null can never leak the
  answer); student must be linked + enrolled (or the exam is
  org-wide); returns previous answers + marks if submitted.
- `POST /exams/{id}/submit` — STUDENT role only; every question
  must be answered (422 with missing count); auto-graded
  `correct/total * total_marks` (2 decimals, ROUND_HALF_UP);
  re-submit replaces previous answers and recomputes; the result
  upserts `exam_results` and notifies student + parents (same
  `grade_posted` pattern as bulk entry). Equal weight per question.
- Forms-mode grades live in Google Forms and do NOT auto-enter
  the app — the existing bulk grade entry
  (`POST /exams/{id}/results`) IS the Forms import/manual-recording
  path; the UI says so plainly.
- `duplicate_exam` copies `mode` + `forms_url` and, for mcq exams,
  all questions (ordered, no results).

### Frontend — `admin-dashboard` (built by a subagent, verified locally)

- **Attendance page**: "Scan QR" / manual toggle; camera scanner
  (`QrScanner.tsx`) lazy-loads `html5-qrcode` 2.3.9 via dynamic
  `import()` — a separate chunk loaded only when the teacher taps
  "Start camera" (raw 375,832 bytes / gzip 110,705 — ~108 KiB
  gzip, NOT in the first-load bundle). Each scan calls
  `POST /attendance/scan`, shows name + code + present /
  already-recorded, keeps scanning; a 2.5s same-payload de-dupe
  stops one card in frame from recording twice. Camera denial /
  no camera shows a clear message with a one-tap fallback to the
  existing code search. Manual marking unchanged.
- **QR cards**: per-student QR-card button on every roster row
  (`QrCardDialog.tsx` — backend SVG + name + code + group, Print
  button; print CSS prints only the card, black on white); "Print
  all QR cards" per group (`QrCardsPrintDialog.tsx` — one card per
  page, students without a code listed as skipped).
- **Student file dialog**: "نقل لمجموعة تانية" — lists the org's
  other groups, a from-group picker only when the student has >1
  enrollment, the code shown prominently with the "code stays the
  same" note, one tap to transfer, file reloads.
- **Exams page**: create form with mode selector (manual / Google
  Forms / built-in MCQ). Forms mode: URL field (Google Forms
  validation) + hint that grades come from Google Forms and are
  entered manually afterwards. MCQ mode: `McqEditor.tsx`
  (add/remove questions, 2–6 options, correct-answer radio, same
  validation as the backend). Exam list shows a mode badge (+
  question count). Exam dialog: "Open on Google Forms" link +
  grades hint for forms exams; teacher view/edit of MCQ questions
  with answers, with the 422 lock surfaced as "questions locked"
  once submissions exist. Duplicate works unchanged.
- **Student side** (`StudentHome.tsx`): "My exams" section — MCQ →
  "Take exam" flow (`ExamTakeDialog.tsx`, all questions required,
  previous answers prefilled, instant result with
  marks/percentage/correct count, re-submit replaces); Forms →
  "Open exam on Google Forms" button; manual → badge only. The
  section degrades to empty on failure so the home never breaks.
- **i18n**: 74 new keys in `src/lib/i18n.tsx`, full ar/en parity
  (verified by a Vitest probe rendering in both languages, RTL
  default + LTR). No hardcoded new Arabic in components. No
  retheme; existing design system/components reused.

## Verification (all local, in the copy)

- Backend: `tests/test_phase19.py` — **32/32 pass** (QR card +
  scan, transfer, exams two modes, org isolation, assistant-job
  gating). Full suite: **450 passed, 8 skipped, 0 failed**
  (Phase 18 baseline 418 + 32 new Phase 19 tests).
- The full-suite run before the migration fix showed 449 passed +
  1 failed (`test_migration_downgrade_upgrade_round_trip` — the
  RLS-hidden-duplicates downgrade bug above); fixed and re-run
  green.
- Frontend: `npx tsc --noEmit` clean, 0 errors; `npm run build`
  passes; Vitest **129/129 pass** (111 pre-existing + 18 new in
  `src/__tests__/phase19.test.tsx`: MCQ validation, Forms-URL
  check, scan de-dupe, submit-body builder, i18n parity ar+en,
  McqEditor interaction, QrScanner with injected fake camera incl.
  no-camera fallback, ExamTakeDialog all-answered guard + instant
  result + previous-answers prefill, transfer dialog one-tap flow).
- Build size: `index` 742.62 kB (gzip 225.06) vs 725.94 kB before
  (StudentHome is eager, so ExamTakeDialog lands there); Attendance
  chunk 56.92 kB (gzip 16.82) vs 48.96 kB; Exams 16.67 kB (gzip
  4.59) vs 10.26 kB; PWA precache 1468.05 KiB vs 1066.88 KiB
  (the lazy scanner chunk is precached — see open items).
- Migration applied to the copy's dev DB (`alembic upgrade head`
  → `78dde795d522`); downgrade/upgrade round trip passes with
  real transfer data present.

## Honest limits / open items

- Forms-mode grades never auto-enter the app: the teacher (or
  assistant) enters them from Google Forms through bulk grade
  entry. No CSV import was built.
- MCQ grading is equal weight per question; no per-question marks,
  no negative marking, no time limit (exam-mode timer is a queued
  app-wide feature, not Phase 19).
- YouTube/Drive lesson sources and watch tracking are NOT Phase 19
  (queued separately).
- PWA precache: the lazy scanner chunk gets precached by
  `vite-plugin-pwa` (glob `**/*.js`), so it downloads at
  service-worker install despite the lazy import. Exclude the chunk
  from precache in `vite.config.ts` if that matters.
- Not verified against a live backend: all API calls follow the
  router signatures, but no live end-to-end run was done — needs a
  real session + camera on Android Chrome. The student `/exams`
  list call is wrapped in try/catch so it degrades gracefully if
  the backend scopes it differently for students.
- The frontend install ran while `node_modules` in the copy is a
  symlink to the original repo's `node_modules`, so `html5-qrcode`
  also landed in the shared `node_modules` dir. The original
  repo's `package.json` / `package-lock.json` were NOT touched.
- The pre-change baseline run (started before any Phase 19 code)
  showed 416 passed / 2 failed / 1 error — those were artifacts
  of editing code and `test_rls.py` while it ran (the RLS test
  listed the new tables before the migration existed; the
  round-trip test saw a changed migration chain). The true
  pre-change baseline is the documented Phase 18 result
  (418 passed / 8 skipped / 0 failed).

## Files created / modified (relative to the copy root)

**Backend — created:**
- `backend/alembic/versions/78dde795d522_phase_19_qr_transfer_exams_two_modes.py`
- `backend/tests/test_phase19.py`

**Backend — modified:**
- `backend/app/models.py` (ended_at, Exam.mode/forms_url,
  ExamQuestion, ExamAnswer)
- `backend/app/core.py` (QR, transfer, exams two modes,
  ended_at IS NULL filters)
- `backend/app/teacher.py` (duplicate copies mode/forms_url/
  questions)
- `backend/app/routers/students.py` (GET …/qr, POST …/transfer)
- `backend/app/routers/attendance.py` (POST /attendance/scan)
- `backend/app/routers/exams.py` (mode/forms_url/questions in
  create + out; questions/take/submit endpoints;
  TakeQuestionOut)
- `backend/requirements.txt` (segno==1.6.6)
- `backend/tests/test_rls.py` (exam_questions, exam_answers in
  TENANT_TABLES)

**Frontend — created:**
- `admin-dashboard/src/lib/phase19.ts`
- `admin-dashboard/src/components/QrScanner.tsx`
- `admin-dashboard/src/components/QrCardDialog.tsx`
- `admin-dashboard/src/components/QrCardsPrintDialog.tsx`
- `admin-dashboard/src/components/McqEditor.tsx`
- `admin-dashboard/src/components/ExamTakeDialog.tsx`
- `admin-dashboard/src/__tests__/phase19.test.tsx`

**Frontend — modified:**
- `admin-dashboard/package.json`, `admin-dashboard/package-lock.json`
  (html5-qrcode ^2.3.9)
- `admin-dashboard/src/lib/types.ts` (Exam: mode/forms_url/
  question_count)
- `admin-dashboard/src/lib/i18n.tsx` (74 new keys, ar+en)
- `admin-dashboard/src/index.css` (print page-break per QR card)
- `admin-dashboard/src/pages/Attendance.tsx`
- `admin-dashboard/src/pages/Groups.tsx`
- `admin-dashboard/src/pages/Exams.tsx`
- `admin-dashboard/src/pages/StudentHome.tsx`
- `admin-dashboard/src/components/StudentFileDialog.tsx`

**Docs:**
- `docs/PHASE19_QR_TRANSFER_EXAMS.md` (this file)
