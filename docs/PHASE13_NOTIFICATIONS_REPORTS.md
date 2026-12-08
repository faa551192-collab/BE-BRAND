# PHASE 13 — Notifications & Reports

**Status: COMPLETE (implementation + tests), 2026-12-08.**
In-app notifications driven by real domain events (a grade is posted, a
student is absent, an exam is set, a fee is due, a payment lands) plus
student/group reports and the audit log — and, folded into this phase by
owner approval on Dec 8, 2026, **finance visibility for students and
parents**: a student can now see what they paid and what remains (own
fees, balance, payment history), and a parent can see the same for
their linked children. Teachers and assistants still see no finance,
and all finance writes stay OWNER/ADMIN only.

## Architecture decision (from the approved docs)

The API spec defines `GET /reports/students/{id}`,
`GET /reports/groups/{id}` and `GET /audit-logs` but no notification
endpoints, and `DATABASE_SCHEMA.md` says "Notifications (Phase 13)"
with no table defined yet — so Phase 13 designs both: a `notifications`
table and four notification endpoints (`GET /notifications`,
`GET /notifications/unread-count`, `PATCH /notifications/{id}/read`,
`POST /notifications/read-all`). The RBAC matrix "View reports" row
(OWNER/ADMIN ✓, TEACHER/ASSISTANT own groups, STUDENT own, PARENT own
children) governs the reports; the notification endpoints are
recipient-scoped by construction (the backend only ever returns the
caller's own rows).

**WhatsApp notifications are NOT built in this phase.** WhatsApp
(01155795190) is the owner's booking channel, but the docs do not
specify WhatsApp as a notification channel — no provider, no
credentials, no template is defined. Phase 13 is in-app notifications
only; WhatsApp delivery is a future consideration, noted here and not
faked.

## What was built

### Backend — notifications

| File | Change |
| --- | --- |
| `backend/alembic/versions/9c4d2e6f8a1b_phase_13_notifications_table.py` | **New migration** (revision `9c4d2e6f8a1b`, down_revision `7f3a9c1e5b2d`). Creates `notifications` (id, organization_id, user_id recipient, type, title, body, entity_type, entity_id, is_read, read_at, created_at, updated_at; UNIQUE(id, organization_id); indexes on (organization_id, user_id, created_at) and (user_id, is_read)). Applied; `alembic current` = `9c4d2e6f8a1b (head)`. |
| `backend/app/models.py` | `Notification` model (after AuditLog). Types: `grade_posted`, `exam_created`, `absence`, `fee_due`, `payment_received`, `payment_reversed`. |
| `backend/app/core.py` | Notification triggers hooked inside the domain transaction (after flush + audit, before commit; only on change, so re-marking the same absence or re-entering the same marks sends nothing): `record_attendance` — only students who BECAME absent (new absent row, or status changed to absent); `record_results` — only NEW results or CHANGED marks; `create_exam` — all enrolled students of the group (or all org students for an org-wide exam); `create_fee` — the student + parents (`fee_due`); `record_payment` — `payment_received` (positive) or `payment_reversed` (negative). Bodies are Arabic and name the student, the exam, the marks, and amounts formatted as `150.00 ج.م` via `_format_egp`. New service functions: `_notify_student_and_parents` (resolves the student login via `student_links` + parents via `guardian_links`, deduplicated, server-side only), `list_notifications`, `unread_notifications_count`, `mark_notification_read` (another user's row = 404, never a leak), `mark_all_notifications_read`. |
| `backend/app/routers/notifications.py` | **New.** `GET /notifications` (`unread_only`, pagination), `GET /notifications/unread-count`, `PATCH /notifications/{id}/read`, `POST /notifications/read-all` (returns `marked_read`). |
| `backend/app/main.py` | Registers the `notifications` and `reports` routers under `/api/v1`. |

### Backend — reports & audit

| File | Change |
| --- | --- |
| `backend/app/core.py` | New service functions: `student_report` (student + groups + attendance summary + grade summary + recent attendance + a finance section only for callers who may see that student's money), `group_report` (group + roster with per-student rate/average + exams + finance totals OWNER/ADMIN only; STUDENT/PARENT see only own/linked roster rows), `list_audit_logs` (OWNER/ADMIN; SUPER_ADMIN via an active support grant). Platform-wide audit (all orgs for SUPER_ADMIN) is explicitly NOT implemented — it needs a separate platform endpoint. |
| `backend/app/routers/reports.py` | **New.** `GET /reports/students/{id}`, `GET /reports/groups/{id}`, `GET /audit-logs` (with `action` filter). |

### Backend — finance visibility (owner-approved rule 4 change, Dec 8, 2026)

The owner was asked what fees students/parents would see and answered:
"لا افتحهم عشان يقدر يشوف ويعرف هو دفع ايه ولسه ليه" — open it so they
can see what they paid and what remains. This changes RBAC rule 4;
the matrix and the API spec were updated in this phase (see below).

| File | Change |
| --- | --- |
| `backend/app/core.py` | New `_finance_read_scope` (OWNER/ADMIN → unrestricted; STUDENT → {own linked id} or empty set; PARENT → {children ids}; TEACHER/ASSISTANT → 403). The five read functions (`list_fees`, `get_fee`, `list_payments`, `arrears`, `collection_history`) use it: an explicit `student_id` outside the caller's scope is 403, and an unlinked student gets empty lists (200 + total 0) — never another student's money. Writes (`create_fee`, `record_payment`) keep the strict `_finance_scope` (OWNER/ADMIN only). Module docstring + `backend/app/routers/finance.py` docstring updated to the new rule. |
| `docs/RBAC_MATRIX.md` | "Read financial data" row: STUDENT "✓ own only", PARENT "✓ own children only". Hard rule 4 rewritten: writes stay OWNER/ADMIN; reads are open to the person the money belongs to; teachers/assistants still see no finance. |
| `docs/API_SPECIFICATION.md` | Finance table "Who" column updated for all four read endpoints; new "Notifications & reports (Phase 13)" table documents the seven new endpoints; the old "Reports & audit" table is superseded by it. |

### Frontend — bell, pages, and own-fees views

| File | Change |
| --- | --- |
| `admin-dashboard/src/lib/types.ts` | New types: `NotificationItem`, `StudentReport` (+ `StudentReportFinance`), `GroupReport` (+ `GroupRosterRow`), `AuditLogEntry`. |
| `admin-dashboard/src/lib/i18n.tsx` | New keys (ar + en): `notifications`, `reports`, `unread`, `markAllRead`, `markRead`, `noNotifications`, `viewAll`, `auditLog`, `myFees`, `totalBalance`, `totalPaid`, `totalFees`, `paymentHistory`, `feeStatus`, `dueDate`, `noFees`, `noPayments`, `studentReport`, `groupReport`, `pickStudent`, `pickGroup`, `roster`, `examsCount`. |
| `admin-dashboard/src/components/Layout.tsx` | `NotificationBell`: unread-count badge (polls every 60 s; a failed count just hides the badge — the bell is non-critical), dropdown with the latest 10 notifications, click-to-mark-read, mark-all-read, "view all" link to `/notifications`. `Reports` added to the nav; students/parents see home + Reports only (Finance stays hidden for them). |
| `admin-dashboard/src/pages/Notifications.tsx` | **New.** Own notifications, newest first, unread-only filter, pagination, mark-one-read on click, mark-all-read. |
| `admin-dashboard/src/pages/Reports.tsx` | **New.** Student report (picker from `/students` for staff, own record for students, children for parents), group report (staff only), audit-log tab (OWNER/ADMIN only, with action filter). The finance section renders only when the backend includes it. |
| `admin-dashboard/src/pages/StudentHome.tsx` | "My fees" card: own fees (amount, paid, balance, due date) + payment history, via `GET /fees?student_id=me` and `GET /finance/collection-history?student_id=me`. |
| `admin-dashboard/src/pages/ParentHome.tsx` | Per-child balance badge on each child card + a fees section in the expanded view. |
| `admin-dashboard/src/App.tsx` | Routes `/notifications` and `/reports` (all roles; the backend scopes each). |

### Behavior changes (documented, not hidden)

- **Finance reads are no longer OWNER/ADMIN-only.** STUDENT reads only
  their own fees/balance/payment history; PARENT reads only linked
  children's; TEACHER/ASSISTANT still get 403 on every finance
  endpoint; writes stay OWNER/ADMIN only. Three older tests asserted
  the old rule and were updated to the new owner-approved rule (see
  "Problems found and fixed").
- **StudentHome 404 handling fixed as part of this phase:** the old
  catch treated ANY 404 from the page's fetches as "not linked yet".
  The `/me/student` check now runs on its own first, so a 404 from
  groups/fees/lessons is a real error, not an unlinked account.
- **Notifications are server-created only.** There is no endpoint to
  create a notification by hand; they come from the domain events
  listed above. A notification for a user in another organization is
  never visible (recipient + org scoping, proved in tests).
- **Audit log is org-scoped.** SUPER_ADMIN sees it only through an
  active support grant for that org; there is no platform-wide audit
  view yet.

## Environment

PostgreSQL was up this phase (no VM replacement). `pg_isready` OK on
first check; apt sources show only `azure.archive.ubuntu.com` (the dead
`mirror.cogentco.com` mirror is already gone in this image).
Baselines re-verified before work: backend **166/166** (280.09s),
frontend **23/23** Vitest.

## Commands and real results

```bash
# backend
cd backend && source venv/bin/activate
python -m pytest -q
# 178 passed in 312.48s (0:05:12)

# frontend
cd admin-dashboard
npx tsc -b --noEmit        # clean
npx vitest run             # 32 passed (4 files)
npm run build              # 298.63 kB JS, gzip 81.81 kB
```

## Problems found and fixed (not hidden)

1. **Full-suite failures from the rule 4 change (3 tests).** After the
   finance-visibility change, `test_payment_roles_forbidden`,
   `test_student_self_service_journey` and
   `test_parent_sees_only_linked_children` failed because they asserted
   the OLD rule (student/parent 403 on finance). Updated to the new
   owner-approved rule: writes still 403 for all four roles;
   TEACHER/ASSISTANT reads still 403; unlinked STUDENT/PARENT get
   empty lists (200 + total 0). One wrong expectation in my own update:
   I first asserted a single-fee read for an unlinked caller is 404,
   but the implementation returns 403 for any fee outside the caller's
   scope (the fee exists in the org; the caller just cannot see it) —
   fixed the test, not the code. Full suite green after: **178/178**.
2. **Frontend typecheck error.** `qs()` accepts only
   `string | number | null | undefined`; `unread_only` was passed as a
   boolean. Fixed by passing `1`/`null`.
3. **StudentHome 404 misclassification (real bug, fixed).** See
   "Behavior changes" above.
4. **Frontend test expectation errors (tests, not the app).**
   `formatEgp` drops trailing zeros (`50 ج.م`, not `50.00 ج.م`); fee
   rows say "مدفوع/متبقي", not "المدفوع/المتبقي عليّ"; the dashboard
   also has "عرض الكل" links, so the bell test now picks the link with
   `href="/notifications"`; the unread-chip count is 3 (filter button
   + 2 chips), not 2. All fixed in the tests; the app was not changed
   to fit them.
5. **Smoke-script expectation errors (script, not the app).** The
   `exam_created` body names the exam and the group, not the student
   (correct); `POST /notifications/read-all` returns `marked_read`,
   not `updated`; a teacher's group report is 403 unless the teacher
   is that group's teacher (correct scope — the script now assigns the
   teacher to the group). All fixed in the script.

## Frontend tests (Vitest + React Testing Library, jsdom)

New file `src/__tests__/notifications-reports.test.tsx` — **9 tests**:

- Bell: unread-count badge shows, dropdown opens with the latest
  notifications, "view all" navigates to the notifications page.
- Notifications page: lists items, marks all as read (POST
  `/notifications/read-all` called, unread chips disappear), marks one
  as read on click (PATCH `/notifications/{id}/read` called).
- Reports page (owner): student report with its finance section
  (balance `50 ج.م`), group report with roster + finance totals, audit
  log tab listing `fees.created`.
- Finance visibility (rule 4): student home shows own fees + payment
  history (and Reports in the nav, never Finance); parent home shows
  each child's balance badge + fees on expand; a student sees their
  own report on the Reports page.

Existing `src/__tests__/student.test.tsx` updated: its fetch mock now
answers `/fees`, `/finance/collection-history` and `/notifications`
(the pages call them now), and the nav tests assert students/parents
see home + Reports. Full frontend suite: **32/32** (23 Phase 10–12 + 9
new).

## Backend tests (pytest on real PostgreSQL)

New file `backend/tests/test_notifications_reports.py` — **12 tests**,
all passing on the first run (34.07s):

- Grade/absence/fee/payment/exam-created notifications reach the
  student + parent only (no teacher, no other student, no other org).
- No re-notify on the same marks or a re-marked absence.
- Read flow: mark one read, read-all, cross-user read = 404,
  anonymous 401.
- Cross-org isolation for notifications and reports (org B 403, org A
  data unchanged).
- Student report sections + finance scope; group report roster,
  finance totals, and scoping; audit logs owner-only + action filter.
- Finance visibility: student own only, parent children only,
  teacher/assistant 403, writes 403, cross-org 403, org A data
  unchanged; unlinked student sees empty finance lists.

Full backend suite: **178/178** (166 Phase 3–12 + 12 new).

## Smoke check against the real running backend

```bash
# backend
cd backend && source venv/bin/activate
uvicorn app.main:app --host 127.0.0.1 --port 8000
curl http://127.0.0.1:8000/health       # {"status":"ok","app":"BE BRAND SaaS"}
curl http://127.0.0.1:8000/health/db   # {"status":"ok","database":"connected"}

# frontend dev server (proxy /api -> localhost:8000)
cd admin-dashboard && npx vite --port 5173
curl http://localhost:5173/            # 200, <html lang="ar" dir="rtl">
curl http://localhost:5173/api/v1/auth/me
  # {"error":{"code":"unauthorized","message":"Authentication required."}} 401
npx vite preview --port 4173           # 200
```

Real notification + report + finance flow over HTTP (script
`/tmp/smoke_phase13.py`, run against the live backend):

| Step | Result |
| --- | --- |
| Login as seeded SUPER_ADMIN `smoke12@example.com` | **200** |
| POST `/organizations` (owner_email/owner_password/owner_full_name) | **201** — `Smoke Center 13` |
| Owner creates a student record + STUDENT member + student-link, group + enrollment, second student, PARENT member + guardian link, TEACHER member | **201** each |
| Owner creates a fee (15000) + payment (10000) + absent session + exam + result (9/10) | **201** each |
| Student login → `GET /notifications/unread-count` | **200** — exactly **5** |
| Student `GET /notifications` | **200** — types `absence`, `exam_created`, `fee_due`, `grade_posted`, `payment_received` |
| Student PATCH one notification read → unread-count | **200** → **4** |
| Student POST `/notifications/read-all` → unread-count | **200** `marked_read` 4 → **0** |
| Re-mark same absence + same marks → `GET /notifications` | **200** — still total **5** (no duplicates) |
| Student `GET /fees` / `GET /fees/{id}` / `GET /finance/collection-history` | **200** — own fee, balance **5000**, payment 10000 |
| Student `GET /fees?student_id=<other>` / POST payment | **403** both |
| Student `GET /reports/students/{id}` | **200** — attendance total 1/absent 1, average 90.0, finance outstanding 5000 |
| Student `GET /reports/students/<other>` / `GET /audit-logs` | **403** both |
| Parent login → unread-count / `GET /fees` / child report | **200** — 5 notifications, own child's fee only, finance paid 10000 |
| Teacher login → `GET /fees` | **403** |
| Teacher `GET /notifications/unread-count` / `GET /reports/groups/{id}` | **200** — 0 notifications, report with `finance: null` |
| Owner `GET /reports/students/{id}` / `GET /reports/groups/{id}` | **200** — finance totals 15000 / roster 1 / outstanding 5000 |
| Owner `GET /audit-logs` / `?action=fees.created` | **200** — total ≥ 5, includes `fees.created` + `payments.recorded`; filtered total 1 |
| Anonymous `GET /notifications` | **401** |

Notes:

- Leftover smoke data in dev DB `bebrand` (clearly identifiable dev
  data, same pattern as Phases 5–12): user `smoke12@example.com`
  (SUPER_ADMIN), org `Smoke Center 13` + owner + student + parent +
  teacher, one group, two student records, one fee + one payment, one
  absent session, one exam + result, five notifications per recipient.
  It cannot be removed without deleting append-only audit rows.
- The first smoke run failed on script expectations only (see
  "Problems found and fixed" §5); the app behavior was correct in
  every case.

## CI note (needs the parent / browser)

`.github/workflows/ci.yml` does not run frontend tests and could not be
updated by this phase (GitHub App has no workflows permission) — the
parent adds the frontend job via browser if wanted. The backend CI job
runs the full pytest suite including the 12 new Phase 13 tests.

## Files created/modified in this phase

**New (backend):**
- `backend/alembic/versions/9c4d2e6f8a1b_phase_13_notifications_table.py`
- `backend/app/routers/notifications.py`
- `backend/app/routers/reports.py`
- `backend/tests/test_notifications_reports.py`

**Modified (backend):**
- `backend/app/models.py` (Notification model)
- `backend/app/core.py` (finance read scope, notification triggers,
  notification/report/audit service functions)
- `backend/app/main.py` (registers notifications + reports routers)
- `backend/app/routers/finance.py` (docstring: new rule 4)
- `backend/tests/test_finance.py` (rule 4 update)
- `backend/tests/test_student_parent_experience.py` (rule 4 update)

**New (frontend):**
- `admin-dashboard/src/pages/Notifications.tsx`
- `admin-dashboard/src/pages/Reports.tsx`
- `admin-dashboard/src/__tests__/notifications-reports.test.tsx`

**Modified (frontend):**
- `admin-dashboard/src/lib/types.ts`
- `admin-dashboard/src/lib/i18n.tsx`
- `admin-dashboard/src/components/Layout.tsx`
- `admin-dashboard/src/pages/StudentHome.tsx`
- `admin-dashboard/src/pages/ParentHome.tsx`
- `admin-dashboard/src/App.tsx`
- `admin-dashboard/src/__tests__/student.test.tsx` (mock + nav updates)

**Docs:**
- `docs/PHASE13_NOTIFICATIONS_REPORTS.md` (this file)
- `docs/RBAC_MATRIX.md` (rule 4 + "Read financial data" row)
- `docs/API_SPECIFICATION.md` (finance Who column + notifications & reports table)
- `PROJECT_STATUS.md` (Phase 13 COMPLETE)

## Next

Phase 14 — Subscription & Commercial Readiness. Still open: WhatsApp
notifications (not specified in the docs — needs a provider/template
decision before anyone builds it), platform-wide audit view for
SUPER_ADMIN (needs a separate platform endpoint), server-side burned-in
video watermark (ffmpeg, pending since Phase 12), homework endpoints
(spec-defined, no router yet), no Flutter app yet.
