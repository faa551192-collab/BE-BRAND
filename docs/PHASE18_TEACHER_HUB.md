# Phase 18 — Teacher Hub (teacher-page upgrade)

**Status:** COMPLETE (local only, NOT pushed — continuous-work protocol;
nothing goes to GitHub until the owner says "ابعت").
**Date:** 2026-12-10. **Source of truth:** `POST_PUSH_PLAN.md` §1 (14 items)
+ §2 codes/QR, §3 assistants, §5 student file, §9.3 group schedules.
**Contract:** `PHASE18_CONTRACT.md`.

The teacher page is now a real daily workspace instead of four stats and
links: one hub call drives the business overview, today's sessions,
alerts, follow-up, pending homework, week summary, assistants, student
codes, notes, invite links, duplicates, and the print sheet.

## What was built

### Database — migration `44e1351db687` (revises `5577225bfc3a`)
- `students.code` TEXT NULL + partial unique index
  `(organization_id, code) WHERE code IS NOT NULL` — the teacher assigns
  any code (e.g. 1–100 or 1100–1200); no forced sequence.
- `organization_memberships.assistant_job` TEXT NULL + CHECK IN
  (`attendance`, `grades`, `fees`, `all`) — one job per assistant
  account, or `all`.
- New tables `student_notes`, `student_invites`, `group_schedules`
  (weekday 0=Sunday..6=Saturday, JS `getDay()`; `start_time`/`end_time`
  TIME; unique `(group_id, weekday, start_time)`), each with an RLS
  tenant policy + FORCE. The 3 tables were added to
  `tests/test_rls.py` `TENANT_TABLES`.

### Backend — `app/teacher.py` (new service) + `app/routers/teacher.py`
- `GET /teacher/hub` — one payload: `business` (expected/collected/
  remaining piasters, paid/unpaid counts, per-group rollup, top unpaid),
  `today_sessions` (scheduled groups for today's weekday, ordered by
  start time) + `unscheduled_groups`, `alerts` (late payers, ≥3 absences
  in 30 days), `needs_follow_up` (3+ consecutive absences OR late
  payment), `pending_homework` (count + items), `week_summary`
  (Saturday–Friday: sessions, attendance rate, money collected),
  `assistants` (OWNER/ADMIN only). OWNER/ADMIN full; TEACHER sees only
  their own groups' money; ASSISTANT sees no money at all; STUDENT/
  PARENT get 403.
- `GET /teacher/students/{id}/file` — the full student file in one
  click: student + code, groups, attendance summary + recent 30,
  exam results, fees/payments, homework submissions, notes.
- Notes: POST/GET `/teacher/students/{id}/notes`, PATCH/DELETE
  `/teacher/notes/{id}` — OWNER/ADMIN or the student's own teacher;
  assistants never write notes.
- Invites: POST `/teacher/invites` `{group_id, student_id?}` →
  `{id, token, url: /invite/{token}}`; GET `/teacher/invites`;
  POST `/teacher/invites/{id}/revoke`. Public (no auth, token IS the
  authorization): GET `/invites/{token}` (org/group/grade only) and
  POST `/invites/{token}/redeem` (creates the student if the invite is
  group-level, or enrolls the existing student; one-shot — a replayed
  token is 410; unknown token 404; used/revoked/expired 410).
  Public lookups run under the platform sentinel first, then the
  invite's own org context — otherwise RLS (fail closed) hides the row
  from an anonymous request.
- `POST /teacher/groups/{id}/duplicate` — same grade/teacher/branch/
  schedules, NO enrollments. `POST /teacher/exams/{id}/duplicate` —
  same marks, no results. `GET /teacher/groups/{id}/print-sheet` —
  students with codes, last 8 session dates, attendance map, exams
  with marks.

### Backend — changes to existing code (`app/core.py`, `app/organizations.py`, routers)
- Students: `code` on create/update (`""` clears; 1–20 chars, no
  spaces; 409 on per-org conflict); list/search `q` matches name OR
  code; `code` in student out + CSV export.
- Groups: create/update accept `schedules` (replaced on update;
  validated: weekday 0–6, valid times, end > start); group out
  includes `schedules`.
- Assistant jobs: `register_user` / `add_member` accept `assistant_job`
  (422 unless role is ASSISTANT and the job is valid); `/auth/me`
  memberships carry `assistant_job`; new
  `PATCH /organizations/{id}/members/{user_id}/job` (OWNER/ADMIN).
  Enforcement: attendance recording needs job attendance/all (a
  pre-Phase-18 assistant with NULL job keeps attendance-only access);
  exam-grade entry needs grades/all; fee recording needs fees/all.
  Finance reads: a fees/all assistant reads org-wide (Phase 13 rule
  otherwise unchanged — teachers still have no Finance-page access).

### Two bugs found by the build itself, fixed in Phase 18
1. **Student file 403 for TEACHER** (found by the frontend build):
   `get_student_file` called `list_fees`, whose `_finance_read_scope`
   403s teachers — the whole file failed. Fixed with
   `_student_file_fees`: the fee section follows the caller's student
   scope (teacher reads their own student's fees — already verified by
   `_student_access` — through the same paid-sum query `list_fees`
   uses; other assistants see no money). The org-wide Finance-page
   rule is untouched. Covered by
   `test_student_file_teacher_own_student_with_fees`.
2. **Teacher Hub unreachable for owners** (found by the frontend
   build): `isTeacher` is only TEACHER/ASSISTANT, so an
   ORGANIZATION_OWNER (Mostafa — the teacher himself) lands on the
   Dashboard and had no route to the hub at all. Fixed: new route
   `/teacher` → TeacherHome, plus a sidebar + mobile-bottom-nav item
   (owner/admin only; teachers already land on it at `/`).

### Frontend — TeacherHome rewrite
- `src/pages/TeacherHome.tsx` rewritten around one `GET /teacher/hub`:
  business overview (EGP, per-group table, top unpaid — clickable to
  the student file), today's sessions in time order with recorded
  badges + record-attendance links + print buttons, unscheduled
  groups, alerts, needs-follow-up, pending homework, week summary,
  assistants section (list with job badges, create form with job
  selector, change-job control), quick add-student dialog (incl.
  code), My groups (duplicate + print), Latest exams (duplicate).
  Assistants see no money sections (`business: null` → hidden, not
  zeros). Old stats, homework/lessons cards, empty state, and
  `?group_id=` deep links kept.
- New: `src/lib/whatsapp.ts` (Egyptian phone normalizer →
  `wa.me/20…`, `whatsappUrl`/`whatsappShareUrl`),
  `src/lib/teacherHub.ts` (hub/file/notes/invites/print-sheet types +
  API wrappers), `src/components/StudentFileDialog.tsx` (full file +
  notes CRUD + per-student invite with copy/WhatsApp share + parent
  WhatsApp button), `src/components/PrintSheetDialog.tsx` (printable
  table + `window.print()`; `@media print` rules in `index.css`).
- `src/pages/Attendance.tsx`: roster search box wired to
  `GET /students?q=&group_id=` (debounced 300 ms; server matches name
  **or** code) + code badges on roster rows. `Students.tsx`: code
  field in create/edit form + code column. `Groups.tsx` / `Exams.tsx`:
  duplicate + print buttons in the detail dialogs.
- `src/lib/i18n.tsx`: ~80 new keys, ar+en parity (586 ar / 590 en;
  the 4 extra en hits are i18next config keys, not strings).
- `src/lib/auth.tsx` exposes `assistantJob`; TeacherHome hides the
  record-attendance button for grades/fees assistants.
- No new dependencies. Existing design tokens kept (the brief's Swiss
  Daylight cream `#F5F2EB` / red accent is NOT what the token file
  has — it is still indigo accent / `#f8fafc`; retheming is a separate
  decision, not smuggled into this phase).

## Verification (real evidence, local only)
- **Backend:** `tests/test_teacher_hub.py` **16/16 pass** (codes,
  search/conflict/isolation, schedules + today ordering, hub business
  math, alerts + follow-up rules, week summary, pending homework,
  notes CRUD + scoping, invites create/redeem/revoke/expire, duplicate
  group/exam, print sheet, student file incl. the teacher-403 fix,
  assistant-job gating incl. legacy NULL-job behavior, org-B
  isolation). `tests/test_auth.py` 21/21 (1 assertion updated for the
  new `assistant_job` field on `/auth/me` — intended API addition).
  Full backend suite re-run after the fix: **418 passed, 8 skipped,
  0 failed** in 1045s (baseline 401 + 16 new Phase 18 tests + the
  fixed `/auth/me` test).
  Migration applied to the real dev DB; Alembic head `44e1351db687`;
  RLS round-trip test passes.
- **Frontend:** `npx tsc --noEmit` clean; `npm run build` passes;
  Vitest **111/111 pass** (17 files), incl. new wa.me normalizer (8),
  hub rendering with mocked payload (business math, session order,
  alerts, follow-up, pending homework, week summary, incl. an
  LTR/English run asserting `dir=ltr` and `EGP 1,450`), assistant
  view hides all money, assistants create + change-job. Two earlier
  full-suite runs showed 1–2 failures in `homework.test.tsx` while the
  backend suite ran in parallel on the same 1.5-CPU VM; the file
  passes 4/4 alone and a clean re-run after the backend suite
  finished is **111/111** — the known transient CPU-pressure flake,
  not a product failure. Playwright not run (not needed here).
- **Not verified live:** no backend was running during the frontend
  build, so frontend verification is mocked-fetch Vitest + build/
  typecheck only; `window.print` was not exercised in a real browser.
  The public invite-registration page (what `/invite/{token}` renders)
  was not in scope and was not built — the backend preview + redeem
  endpoints exist; the page itself is a later step.

## Open / deliberately not done
- QR attendance (plan §2), student transfer between groups (§5),
  exams two modes, students/groups/finance/homework/lesson/report
  improvements, student ideas, student card, parent full history,
  dashboard additions, admin redesign, Super Admin command center,
  white label, app-wide features, problem-solving features, Flutter —
  all still queued in `POST_PUSH_PLAN.md`, in order.
- Invite URL is relative (`/invite/{token}`); the frontend resolves
  it against `window.location.origin` for copy/WhatsApp.
- `needs_follow_up.detail` strings come from the backend in Arabic
  (data, not UI strings) — they render as-is in LTR mode.
- Design retheme to Swiss Daylight tokens: not done here (see above).
