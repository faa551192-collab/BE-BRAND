# Phase 20A — Daily-operation page improvements

Workstream A of Phase 20 (plan items 6, 9, 10): Students, Groups and
Finance page improvements. Built in `repo-phase20a/` only; nothing
pushed to GitHub. Base: Phase 19 head `78dde795d522`.

## Migration

- **Revision `53ef7a61199f`** — `backend/alembic/versions/53ef7a61199f_phase_20a_daily_ops.py`,
  revises `78dde795d522`. Adds:
  - `students.photo_path` (TEXT, nullable), `students.archived_at`
    (TIMESTAMPTZ, nullable) + index `ix_students_archived_at`
  - `groups.price_piasters` (INTEGER, nullable, CHECK > 0),
    `groups.capacity` (INTEGER, nullable, CHECK > 0)
- Verified on dev DB `bebrand_a`: upgrade → downgrade → upgrade clean,
  head is `53ef7a61199f`.

## What was built

### Students page
- **Fee status column** — paid / remaining per student, one query per
  page (`_student_fee_totals` in `app/core.py`: fees grouped by student
  + payment sums, no N+1). Shown only to roles that may see money
  (OWNER/ADMIN, fees/all assistant); teachers and other assistants get
  nulls; students with no fees show status `none` with zeros.
- **Bulk actions** — select rows → move to another group, archive,
  WhatsApp reminder (one wa.me link per student, prefilled with the
  remaining amount). Move respects group capacity (whole batch refused
  with 409 if the group cannot hold all new enrollments).
- **Full student file on one click** — row click now opens the full
  `StudentFileDialog` (Phase 18); the simple edit dialog opens only
  via the explicit Edit button. The file dialog also gained a
  **linked-parents section** (same `GET /students/{id}/guardians`
  endpoint as the detail dialog) — the file is the whole student in
  one place, so guardians belong there; the section renders outside
  the file-loading gate so it is present as soon as the dialog opens.
- **Student photo** — upload from gallery or camera (`capture=
  "environment"` on the camera input), JPEG/PNG/WebP, max 2 MB,
  magic-byte validated. Stored at
  `backend/storage/student_photos/<org_id>/<student_id>.<ext>` with
  `students.photo_path` as the reference; served via authenticated
  `GET /students/{id}/photo`; replace deletes the old file; delete
  endpoint included. Upload allowed for OWNER/ADMIN, the student's own
  teacher, or the linked student themself.
- **Archive instead of delete** — archived students are hidden from
  the active list (filter Active / Archived / All), from group rosters
  and from group student counts; all data and grades are kept;
  unarchive restores. Delete still exists for managers.

### Groups page
- **Price visible + who paid** — group price (own override or the org
  grade price, 130 EGP Prep 1/2, 150 EGP Prep 3) in the table and in
  the detail dialog; the group summary lists every enrolled student
  with paid / remaining.
- **Capacity** — max students + "full" badge (`12/20`); **hard block
  (409)** when adding beyond capacity. Chosen over warn-and-confirm so
  concurrent adds cannot over-enroll. Shrinking capacity below the
  current enrollment is also refused (409).
- **Real weekly schedule** — full add/edit/remove UI over the existing
  `group_schedules` table (weekday + start/end time); the table shows
  e.g. "Sat 16:00 · Tue 18:00". This also powers "today's sessions in
  order" (Phase 18 teacher hub reads the same rows).
- **Bulk add students** — tick several students in the detail dialog,
  add in one call; the server stops at capacity and reports
  `already_enrolled` / `group_full` / `not_found` per student.
- **Group summary on click** — attendance rate (present+late / total,
  same convention as elsewhere), average grade %, money for THIS group
  only (expected / collected / remaining, per-student paid status).
  Money is OWNER/ADMIN only (Phase 13); teachers see attendance and
  grades with `money: null`.

### Finance page
- **Quick pay** — a "Pay" button next to each unpaid fee (fees tab and
  arrears tab) opens an inline form with the balance prefilled; same
  endpoint and idempotency key as the dialog payment.
- **Payment receipt** — per fee: printable receipt (`ReceiptDialog`,
  `window.print()` + the `.print-sheet` print CSS from Phase 18) and
  "Send via WhatsApp" (wa.me to the parent with the receipt as text).
- **WhatsApp reminder for late payers** — per arrears row, wa.me link
  with a prefilled reminder (student, remaining amount, due date).
- **Waive a fee (discount / free month)** — append-only: a negative
  payment row with `method='waiver'` and a required reason; the fee is
  never edited or deleted. Accounting: a waiver reduces what is
  **owed**, not what was paid (`balance = amount − paid − waived`);
  `total_collected` and monthly income exclude waiver rows (a waiver
  is not money in). `method='waiver'` is deliberately NOT in
  `_FINANCE_METHODS`, so it cannot be created via normal
  `record_payment`.
- **Monthly summary** — new tab with a month picker: income this month
  (net, waivers excluded) + per-group expected / collected /
  remaining, and collected-this-month per group.

## Design decisions (documented choices)
- Capacity is a **hard block**, not warn-and-confirm (see above).
- Waiver reduces **owed**, not paid (see above); fee row untouched.
- WhatsApp reminders/receipts are **manual wa.me links** — WhatsApp
  is NOT built as an automatic notification channel (Phase 13 rule);
  the teacher taps each chat to send.
- Reminder/receipt message templates live in `src/lib/i18n.tsx`
  (`waReminder*` / `waReceipt*` keys) and are passed into the pure
  helpers as `t` — the hardcoded-Arabic guard forbids Arabic literals
  anywhere else in `src`.

## Honest limits
- **Student photos live on ephemeral container disk** and vanish on
  redeploy — same as existing video uploads. Real file storage
  (object storage) is still an open platform item; until then, photos
  are a convenience, not durable records.
- The org name in WhatsApp messages is the literal "Be Brand" — the
  dashboard auth context carries no org display name, so there is no
  per-org sender name yet (white-label will supply it).
- YouTube/Drive lesson sources and homework photo/PDF are NOT in this
  workstream (workstreams B/C); neither is the Swiss Daylight retheme.

## Files created / modified (relative to copy root)
Created:
- `backend/alembic/versions/53ef7a61199f_phase_20a_daily_ops.py`
- `backend/tests/test_phase20a.py` (21 tests)
- `admin-dashboard/src/lib/phase20a.ts`
- `admin-dashboard/src/components/ReceiptDialog.tsx`
- `admin-dashboard/src/__tests__/phase20a.test.ts` (13 tests)
- `docs/PHASE20A_DAILY_OPS.md` (this file)

Modified:
- `backend/app/models.py` — `Student.photo_path`, `Student.archived_at`,
  `Group.price_piasters`, `Group.capacity`
- `backend/app/core.py` — fee totals, archive/unarchive, bulk students,
  photo upload/serve/delete, group price/capacity, bulk enrollments,
  group summary, waive/receipt/monthly summary, waiver-aware fee math
- `backend/app/teacher.py` — waiver-aware hub balances
- `backend/app/routers/students.py` — new fields, bulk/archive/
  unarchive/photo endpoints, `include_archived` / `archived_only`
- `backend/app/routers/groups.py` — price/capacity fields, bulk
  enrollments, group summary endpoint
- `backend/app/routers/finance.py` — waive, receipt, monthly summary,
  arrears parent contact, `waived` fields
- `admin-dashboard/src/lib/types.ts`, `src/lib/i18n.tsx` (ar+en keys,
  parity checked: no missing string keys), `src/lib/queries.ts`,
  `src/lib/api.ts` (`qs` now accepts booleans)
- `admin-dashboard/src/pages/Students.tsx` — fee column, bulk bar,
  archive filter, photo upload, row-click → full file
- `admin-dashboard/src/pages/Groups.tsx` — price/capacity/schedule
  columns + editors, summary section, bulk add
- `admin-dashboard/src/pages/Finance.tsx` — quick pay, receipt,
  waive, arrears WhatsApp, monthly summary tab
- `admin-dashboard/src/components/StudentFileDialog.tsx` — photo in
  header, linked-parents section

## Tests (all run and seen passing, except where noted)
- Backend `tests/test_phase20a.py`: **21 passed** on `bebrand_test_a`
  (incl. the new `archived_only` test), 327s. Targeted suites
  `test_phase20a.py` + `test_finance.py` + `test_money.py`: 42 passed
  (earlier run). `test_core_students.py` + `test_core_groups.py`:
  22 passed (earlier run).
- **Full backend suite: 477 passed, 1 failed, 1 skipped** (41m51s, on
  `bebrand_test_a`). The one failure,
  `test_reliability.py::test_backup_and_restore_round_trip`, is NOT a
  regression from this workstream: the restore target DB
  `bebrand_restore_test` was stale leftover state (35 tables, 0 orgs)
  from an earlier run, while the current schema has 34 tables — the
  restore verified against a non-empty target, so counts could not
  match. Nothing in this workstream touches backup/restore scripts or
  adds a table. The stale DB was dropped and recreated empty (as
  postgres superuser) and the single test was re-run to confirm:
  **1 passed in 19.48s** — the failure was stale target-DB state,
  not a regression.
- Frontend `src/__tests__/phase20a.test.ts`: **13 passed**.
- `npx tsc --noEmit`: clean. `npm run build`: passes.
- Full frontend Vitest: **flaky under full-suite parallelism on this
  1.5-CPU VM** — two runs gave 8 failed / 134 passed and 9 failed /
  133 passed, with different failing files each time (all timeouts
  under parallel load). Three failures were real regressions from
  this workstream and are FIXED: the hardcoded-Arabic guard (Arabic
  literals moved into i18n) and two student-detail tests (row click
  now opens the full file dialog, which lacked the linked-parents
  section — added). After the fixes, every previously failing file
  passes when run alone: app.test.tsx 8/8, look-motion-h4.test.tsx
  7/7, homework.test.tsx 4/4, notifications-reports.test.tsx 9/9,
  teacher-h3.test.tsx 12/12, speed-h1.test.tsx 4/4,
  step9-localization.test.tsx + phase20a.test.ts 18/18 (62 tests
  total across those files). A final full parallel run was not
  re-attempted — it flakes on this VM even for untouched files, and
  each file passes in isolation.
