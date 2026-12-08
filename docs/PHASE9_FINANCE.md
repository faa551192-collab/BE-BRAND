# PHASE9_FINANCE.md — Phase 9: Finance (Fees & Payments)

**Status: COMPLETE (2026-12-08). Tests: 149 passed, 0 failed (130 Phase
3–8 + 19 new Phase 9). No Alembic migration needed (fees and payments
tables existed from Phase 3, head stays `de01f7c135e7`).**

## 1) What was implemented

### Service layer — fees & payments section in `backend/app/core.py`
Built on the Phase 5 tenancy layer (`load_org_row`, `scoped_select`,
`require_org_member`) and the Phase 6–8 helpers (`_resolve_role`,
`_student_names` batch loader pattern, `_check_not_deleted`).

- **Create fee** (`create_fee`, POST `/fees`): student (must exist in
  the org and not be soft-deleted), `amount` INTEGER piasters > 0
  (15000 = 150.00 EGP; money is never floats or NUMERIC, Phase 2
  merged decision D-007), `currency` 3-letter code (default EGP,
  normalized to upper case), optional `due_date` and `description`.
  OWNER/ADMIN only. Audit row `fees.created`.
- **Fee status is derived, never stored as a mutable field**
  (`_derive_fee_status`): paid = sum of payment amounts for the fee;
  `unpaid` when paid <= 0, `partial` when 0 < paid < amount, `paid`
  when paid >= amount. The stored `status` column is never written
  by the app — every fee response carries the derived status plus
  `paid` and `balance` (amount − paid; negative when overpaid).
- **List fees** (`list_fees`, GET `/fees`): filter by `student_id`
  and by derived `status` (the status filter is applied in SQL
  against a CASE on the payment-sum subquery, so pagination stays in
  the database), paginated (default 20, max 100), newest first.
- **Get one fee** (`get_fee`, GET `/fees/{id}`): single fee with
  derived status, paid and balance.
- **Record payment** (`record_payment`, POST `/fees/{id}/payments`):
  `amount` INTEGER, `amount <> 0` (positive = received, negative =
  reversal); `method` cash / transfer / other; `currency` default
  EGP; `received_by` is the caller; the payment's `student_id` is
  taken from the fee, never from the request. The fee row is locked
  (`SELECT ... FOR UPDATE`) before writing (API spec §3 rule 5).
  Audit row `payments.recorded` (or `payments.reversed`).
- **Append-only, with reversals** (D-007; API spec §3 rule 6): the app
  never UPDATEs or DELETEs a payment row. A correction is a NEW row
  with a negative amount and `reversal_of` pointing at the original
  payment of the SAME fee. Enforced: a negative amount without
  `reversal_of` is 422; a reversal with a non-negative amount is
  422; `reversal_of` an unknown payment is 404; `reversal_of` a
  payment of another fee is 422.
- **Idempotency** (`Idempotency-Key` header): a replayed key returns
  the original payment with HTTP 200 and writes nothing (the
  service returns `(payment, created=False)`; the router drops the
  status to 200). A key collision from another organization is a
  409, not a 500 (the schema's `idempotency_key` UNIQUE is global,
  so the IntegrityError on flush is caught and converted).
- **List one fee's payments** (`list_payments`, GET
  `/fees/{id}/payments`): paginated, newest first (`received_at`
  desc, `created_at` desc).
- **Arrears** (`arrears`, GET `/finance/arrears`): fees with
  balance > 0 (an overpaid fee is not in arrears), ordered by
  `due_date` asc (nulls last), each row with `fee_id`, student,
  amount, paid, balance, due_date, `days_overdue` (0 when the due
  date is today or in the future, null when no due date), and
  derived status. Also returns `total_outstanding` — the sum of all
  outstanding balances in the org (piasters).
- **Collection history** (`collection_history`, GET
  `/finance/collection-history`): all payments in the org, newest
  first, filterable by `student_id`, `method`, and `date_from` /
  `date_to` (on `received_at`, inclusive days). Returns
  `total_collected` — the NET sum of the filtered payments
  (reversals count negative).

### Role scoping (RBAC_MATRIX.md rule 4 + API_SPECIFICATION.md §2 Finance)
- **Financial data is visible only to ORGANIZATION_OWNER and ADMIN.**
  Every finance endpoint enforces this in `_finance_scope`
  (SUPER_ADMIN with an active support grant acts as OWNER, per
  `_resolve_role`). TEACHER, ASSISTANT, PARENT and STUDENT all get a
  generic 403 — on fees, payments, arrears and collection history
  alike. The matrix has no finance row for them, and there is no
  "own fee status" exception for students or parents in the spec, so
  none was invented.
- Cross-organization access is a 403 via `load_org_row` (single
  resource) or an empty scoped list (list endpoints).

### Endpoints — `backend/app/routers/finance.py`
- POST `/api/v1/fees` (201), GET `/api/v1/fees`,
  GET `/api/v1/fees/{id}` (two routers in the same file: `router`
  with prefix `/fees`, `finance_router` with prefix `/finance` —
  same pattern as the exams router's second `/students` router).
- POST `/api/v1/fees/{id}/payments` (201; 200 on idempotent replay),
  GET `/api/v1/fees/{id}/payments`.
- GET `/api/v1/finance/arrears`, GET `/api/v1/finance/collection-history`.
- Money is integer piasters in requests and responses; Pydantic
  rejects non-integer amounts (e.g. `100.5` is a 422) before they
  reach the service.

### Deliberate omissions (documented, not silent)
- **No PATCH/DELETE for fees or payments.** The API spec defines
  only create + read for fees, and only record + read for payments
  (spec §3 rule 6: corrections are reversal rows); the RBAC matrix
  has no update/delete finance rows. A wrong fee amount is fixed by
  recording/reversing payments, not by mutating the fee.
- **No student/parent fee-status read.** Rule 4 of the RBAC matrix
  is absolute ("never to teachers, assistants, students, or
  parents"); the spec defines no such endpoint. Student/parent
  self-service finance views are a Phase 12 decision, not silently
  added here.
- **No overpayment rejection.** Paying more than the fee amount is
  allowed (e.g. paying in advance); the fee shows `paid` with a
  negative `balance` and leaves arrears. The spec defines no cap.

## 2) What was tested

`pytest -q` on real PostgreSQL (bebrand_test): full suite Phases 3–9.
New tests in `backend/tests/test_finance.py` (19 tests):

- Create fee: owner 201 (unpaid, paid 0, balance = amount, currency
  EGP default, due date/description stored); admin 201; TEACHER /
  ASSISTANT / PARENT / STUDENT 403; anonymous 401.
- Create validation: amount 0 / negative / fractional (100.5) all
  422; currency "EG" 422, "usd" accepted and stored "USD"; unknown
  student 404; other-org student 403.
- Fee status derived + filter: unpaid / partial / paid filters each
  return exactly the right fee; invalid status 422.
- Get fee transitions: partial after 4000/10000 (paid 4000, balance
  6000), paid after the remaining 6000 (balance 0); overpayment
  12000/10000 shows paid with balance −2000.
- Idempotency: same `Idempotency-Key` twice returns the same payment
  id, second response 200, one payment row, paid 4000 (not 8000).
- Reversal: pay 10000 (paid), reverse −10000 with `reversal_of`
  (201, amount −10000, `reversal_of` set), fee back to unpaid with
  paid 0 and balance 10000; two payment rows.
- Reversal validation: negative without `reversal_of` 422; reversal
  with positive amount 422; unknown original 404; original from
  another fee 422.
- Payment validation: amount 0 / bad method (`card`, `cheque`) 422;
  `transfer` accepted.
- Payment roles: TEACHER / ASSISTANT / PARENT / STUDENT 403 on
  record, on fee read, and on arrears.
- Arrears: unpaid 10000 + partial (paid 6000/10000, balance 4000)
  listed with `total_outstanding` 14000 and `days_overdue` set for
  the past-due fee; the fully paid fee is excluded.
- Collection history: 3 payments (4000 cash, 5000 transfer, −4000
  reversal) with net `total_collected` 5000; newest-first ordering
  by `received_at`; method and student filters.
- Isolation proofs: org B owner read / pay / list attempts against
  org A fees all 403 (org B's own list is empty, arrears 0), and org
  A's fee is byte-for-byte unchanged afterwards (paid 5000,
  partial, 2 payments — snapshot comparison).
- No update/delete routes: PATCH/DELETE on a payment → 404/405,
  PATCH/DELETE on a fee → 405, PUT on payments → 405.

Uvicorn smoke test on real HTTP: health 200, health/db 200,
anonymous 401, register super admin 201, login 200, create org 201,
login as org owner 200, create student 201, create fee 201 (unpaid),
record payment 201, idempotent replay 200 same id, fee partial
(paid 4000, balance 6000), reversal 201, arrears 200
(total_outstanding 10000), collection-history 200 (total 2, net
collected 0). SMOKE: PASS.

## 3) Test result

**149 passed, 0 failed** (243.94s, real PostgreSQL). Full command:
`cd backend && venv/bin/python -m pytest -q` → `149 passed` (130 Phase
3–8 + 19 new Phase 9). Dev DB `bebrand` kept all 18 tables after the
run; migration head unchanged `de01f7c135e7`.

## 4) Bugs found and fixed during this phase (not hidden)

1. **PostgreSQL was gone when the work started (6th VM replacement,
   then a 7th mid-run).** First start: cluster down, role and both
   databases missing — recreated the `bebrand` role + `bebrand` /
   `bebrand_test` databases from `backend/.env` (credentials never
   printed) with the `citext` extension, re-applied migration
   `de01f7c135e7`, baseline 130/130 re-verified. Mid-run the exec
   service restarted and the VM was replaced again (role + databases
   gone a second time) — same recreation, same migration, baseline
   re-verified before continuing.
2. **Phase 3 money test failed in the full run (order-dependent
   assertion, exposed by Phase 9).**
   `test_fractional_amount_rejected_by_database` asserted the global
   `fees` count was 1 — but conftest never truncates tables between
   tests, and Phase 9's finance tests (alphabetically before
   `test_money.py`) create fees, so the count was no longer 1. Fixed
   the TEST, not the code: the count is now scoped to the test's own
   organization (the assertion's real point — the fractional row was
   rejected — is unchanged). First fix attempt hit a second trap:
   accessing `org.id` after `session.rollback()` raises
   `MissingGreenlet` (rollback expires ORM attributes; a sync lazy
   load outside the greenlet). Fixed by capturing plain UUIDs before
   the rollback.
3. **Two aggregate queries referenced the outer table instead of the
   subquery columns** (found by code review before running tests):
   `arrears.total_outstanding` and `collection_history.total_collected`
   selected `Fee.amount` / `Payment.amount` while selecting FROM a
   subquery — which would have computed wrong totals (a cartesian
   product with the unfiltered table). Fixed to use the subquery's
   columns (`sub.c.amount`, `sub.c.paid`); covered by the arrears
   (14000) and collection-history (net 5000) assertions.
4. **Smoke-script issues (script only, not the app):** this httpx
   version misparses NO_PROXY's bracketed IPv6 entries — fixed with
   `trust_env=False` (same as Phase 7); bootstrap register needs
   `is_super_admin: true` and returns a user, not tokens — fixed by
   logging in afterwards; org creation needs `owner_email` /
   `owner_password` / `owner_full_name` and creates a separate owner
   user — fixed by logging in as the owner for the finance calls.

## 5) Files changed

- Modified: `backend/app/core.py` (finance service section:
  `_finance_scope`, fee/payment validators, `_derive_fee_status`,
  `_fees_paid_query`, create/list/get fee, record/list payment,
  arrears, collection history; `Fee`/`Payment`/`case`/
  `IntegrityError` imports; docstring),
  `backend/app/main.py` (finance routers registered),
  `backend/tests/test_money.py` (fractional-amount count scoped to
  the test's own org; plain UUIDs captured before rollback),
  `PROJECT_STATUS.md`.
- New: `backend/app/routers/finance.py`,
  `backend/tests/test_finance.py`, `docs/PHASE9_FINANCE.md`.
- No migration: no model changed; head stays `de01f7c135e7`.
- Dev-database leftovers (clearly identifiable dev data, same as
  previous phases): smoke test left org "Smoke Center 9" + users /
  student / fee / payments in `bebrand`. Not deleted: deleting them
  would require deleting append-only audit rows.

## 6) Next step

Phase 10 (Admin dashboard — React + TypeScript Strict + Vite +
Tailwind + Lucide, RTL/LTR) builds on the Phase 9 finance API plus
all earlier endpoints. It is one of the two heaviest phases (with
Phase 12) because it is the first real interface.
