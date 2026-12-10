# PHASE 14 — Subscriptions & Commercial Readiness

> **Pricing superseded by Phase 17 Step 1** (owner decision Dec 9,
> 18:45; see `docs/PHASE17_STEP1_PRICING.md`, DECISION_LOG D-012):
> the seeded plans below are no longer the prices — Prep 1 / Prep 2
> are 130 EGP and Prep 3 is 150 EGP per student per month, the trial
> is 30 days, and Growth / Pro are deactivated. Everything else in
> this document (service, endpoints, gates, statuses) is unchanged.

**Status:** COMPLETE (implementation + tests + docs done; awaiting owner approval to start Phase 15).
**Date:** 2026-12-09.
**Owner approval to start:** Dec 9, 00:21 ("نفذ").

Implements the Phase 2 design fragments that point at Phase 14:

- `docs/DATABASE_SCHEMA.md` — `organizations.subscription_status`
  (`trial` / `active` / `past_due` / `suspended`) and
  "Subscriptions/billing tables (Phase 14)".
- `docs/RBAC_MATRIX.md` rule 5 — platform administration
  (organizations, subscriptions, platform stats) is SUPER_ADMIN scope.
- `docs/PHASE0_AUDIT.md` — "PHASE 14 — Subscription & Commercial
  Readiness — plans, billing, limits".
- `PRODUCT_REQUIREMENTS.md` open questions 2 and 3 — payment provider
  and pricing plans are Phase 14 decisions.

## What was built

### Data model (migration `8316f6970259`, down_revision `9c4d2e6f8a1b`)

- `subscription_plans` — the platform-level plan catalogue. Money is
  INTEGER piasters (D-007). Limits are NULL = unlimited. Columns:
  `name`, `slug` (UNIQUE), `description`, `price_monthly_piasters`,
  `currency` (default EGP), `trial_days`, `max_students`,
  `max_groups`, `max_teachers`, `max_video_lessons`, `is_active`,
  `is_default`, timestamps. CHECKs: price/trial days non-negative.
- `subscriptions` — one current subscription per organization (UNIQUE
  `organization_id`). Columns: `plan_id` FK, `status` (`trial` /
  `active` / `past_due` / `cancelled` / `suspended`, CHECK),
  `provider` (`manual` / `stripe`, default `manual`),
  `provider_customer_id`, `provider_subscription_id` (nullable, ready
  for a future test-mode wiring), `trial_ends_at`,
  `current_period_start`, `current_period_end`, `cancelled_at`.
- The migration seeds three **configurable default plans** (see
  "Open decisions" below — these are NOT owner-approved prices):
  - **Starter** — 0 piasters/month, 14 trial days, 50 students /
    5 groups / 2 teachers / 10 video lessons, `is_default`.
  - **Growth** — 29900 piasters (299 EGP)/month, 14 trial days,
    300 students / 20 groups / 10 teachers / 100 lessons.
  - **Pro** — 59900 piasters (599 EGP)/month, 14 trial days,
    unlimited (NULL limits).

### Service (`backend/app/subscriptions.py`)

- `effective_status(sub)` — the status that actually applies right
  now. A trial whose `trial_ends_at` has passed is effectively
  `past_due`, computed live — no background job is needed to expire
  trials. The stored status stays `trial` until someone changes it.
- `get_or_create_subscription(session, org_id)` — lazy trial creation
  on the default plan for every org created before Phase 14 (and any
  org whose creation path did not go through `create_organization`).
  Flushes only; the caller commits.
- `create_trial_subscription(session, org)` — called from
  `organizations.create_organization` inside its transaction, so every
  new org starts on a trial subscription and `subscription_status`
  is `trial`.
- `plan_usage(session, org_id)` — `{dimension: {"used", "limit"}}` for
  students / groups / teachers / video lessons.
- `check_limit(session, org_id, dimension, additional=1)` — 422
  `plan_limit_reached` (with `details: {dimension, limit, used}`)
  when creating more items would exceed the plan's limit.
- `require_writes_allowed(session, org_id)` — 403
  `subscription_suspended` for `suspended` / `cancelled`. Reads are
  never blocked.
- `require_growth_allowed(session, org_id)` — writes gate, then 422
  `subscription_past_due` for `past_due`: growth is frozen but the org
  can still operate and pay, so it can get current again.
- Plans (SUPER_ADMIN): `list_plans`, `create_plan` (duplicate slug
  409, negative price/limits 422, single default plan), `update_plan`
  (cannot deactivate a plan in use — 409; cannot unset the only
  default — 409).
- `change_subscription` (SUPER_ADMIN): change plan and/or status
  and/or provider ids; activating sets a fresh 30-day period;
  cancelling stamps `cancelled_at` (cleared when the status leaves
  `cancelled`); syncs `organizations.subscription_status` (cancelled
  maps to `suspended`, the only blocked value the org column has);
  writes an `audit_logs` event (`subscription.changed`).
- `list_org_subscriptions` (SUPER_ADMIN): every org with its
  subscription (effective status), plan and student count; filter by
  effective status and/or name/slug search.
- `platform_stats` (SUPER_ADMIN): aggregate counts (orgs by status,
  users, students, groups, teachers, total positive payments in
  piasters, plans). Aggregates only — never one org's breakdown.

### Endpoints (`backend/app/routers/subscriptions.py`, registered in `main.py`)

| Method | Path | Who |
|---|---|---|
| GET | `/platform/plans` | SUPER_ADMIN |
| POST | `/platform/plans` | SUPER_ADMIN |
| PATCH | `/platform/plans/{id}` | SUPER_ADMIN |
| GET | `/platform/stats` | SUPER_ADMIN |
| GET | `/platform/organizations` | SUPER_ADMIN |
| GET | `/platform/organizations/{id}/subscription` | SUPER_ADMIN |
| PATCH | `/platform/organizations/{id}/subscription` | SUPER_ADMIN |
| GET | `/organizations/{id}/subscription` | ORG_OWNER / ADMIN of that org |

A non-SUPER_ADMIN gets a generic 403 on every `/platform/*` route;
a member of another org gets a generic 403 on the org route.

### Enforcement (backend — the UI only hides what the backend forbids)

Gates are inserted AFTER each function's role/permission check
(authorize first, then the subscription state), so existing 403
`forbidden` behaviour for unauthorized roles is unchanged. 22 gates
in `backend/app/core.py` + 4 in `backend/app/organizations.py`:

- Growth (`require_growth_allowed` + `check_limit`): `create_student`
  (students), `create_group` (groups), `import_students` (students,
  whole file count), `upload_material` (video lessons),
  `organizations.add_member` (teachers, only when role == TEACHER).
- Every other write (`require_writes_allowed`): `update_student`,
  `delete_student`, `link_guardian`, `unlink_guardian`,
  `update_group`, `delete_group`, `add_enrollment`,
  `remove_enrollment`, `record_attendance`, `update_attendance`,
  `create_exam`, `record_results`, `update_result`, `create_fee`,
  `record_payment`, `delete_material`, `link_student_user`,
  `unlink_student_user`, `organizations.update_organization`,
  `change_member_role`, `remove_member`.
- Status semantics: trial/active = full writes within limits;
  past_due = growth frozen (422) but attendance/grades/fees/payments
  still allowed; suspended/cancelled = every write 403, reads work.
- Support mode does not bypass billing state: a SUPER_ADMIN with an
  active support grant is still blocked by the org's subscription.

### Frontend

- `Platform.tsx` (SUPER_ADMIN, route `/platform`, nav only for
  SUPER_ADMIN via new `isSuperAdmin` helper; SUPER_ADMIN lands on it
  from `/`): platform stats, orgs table (status filter + search +
  pagination), per-org subscription editor (plan + status), plans
  table (create plan form, set-default, activate/deactivate).
- `Subscription.tsx` (OWNER/ADMIN, route `/subscription`, nav item
  "اشتراكي"): current plan, effective status, trial countdown, usage
  bars per limit dimension, past-due / suspended warnings. Plan
  changes are done by the platform admin — this page never invents a
  price or a checkout.
- Dashboard subscription banner: past-due (amber), suspended/cancelled
  (red), trial ending in ≤ 3 days (indigo). Loads the subscription
  alongside the dashboard data; a 403 (teacher) hides it silently.
- Types: `SubscriptionPlan`, `Subscription`, `UsageEntry`,
  `PlatformOrgRow`, `PlatformStats` in `lib/types.ts`; i18n keys
  (ar/en) for platform, subscription, plans, statuses, warnings.

## Tests

### Backend — 199/199 pytest pass on real PostgreSQL

178 baseline (Phases 3–13) + 21 new Phase 14 tests in
`backend/tests/test_subscriptions.py`, all green. Full run: **199
passed, 0 failed** (see "Commands & results" below).

New tests cover: seeded plans + RBAC (platform endpoints 403 for an
org owner); plan create (duplicate slug 409, negative price 422);
default-plan swap + unset blocked (409) + restore; cannot deactivate
a plan in use (409); auto-trial on org creation via API (trial on
starter, usage 0/50, 0/5, 0/2, 0/10, trial days left > 0); lazy
trial for a legacy DB-level org; trial full journey (student, group,
enroll, attendance, exam, results, fee, payment); student limit
(422 `plan_limit_reached` with details), group limit, teacher limit
on add_member (and a non-teacher add is not blocked by it), video
lesson limit, import limit (whole file rejected, nothing created);
suspended blocks all writes (403 `subscription_suspended`) but reads
work; cancelled blocks writes and maps the org column to suspended;
past_due freezes growth (422 `subscription_past_due`) but attendance
+ fee + payment still work; expired trial is effectively past_due
(stored status stays `trial`); plan/status change syncs the org
status and writes an audit event; platform stats + orgs list +
status filter; cross-org isolation (org B owner 403 on org A's
subscription; org A owner 403 on platform PATCH; org B untouched);
change-subscription validation (unknown status 422, unknown plan 404,
unknown org 404).

### Frontend — 40/40 Vitest pass

32 baseline (Phases 10–13) + 8 new in
`admin-dashboard/src/__tests__/subscriptions.test.tsx`: subscription
page shows plan/status/trial countdown/usage; past-due warning +
dashboard banner; suspended warning; trial-ending banner (≤ 3 days);
platform nav hidden from an org owner; super admin lands on the
platform page (stats, orgs, plans); changing an org subscription
calls PATCH `/platform/organizations/{id}/subscription`; platform nav
visible to a super admin.

`npx tsc -b --noEmit` clean (exit 0). `npm run build` passes:
315.99 kB JS, gzip 85.83 kB.

### Smoke check (real running backend)

Script `/tmp/smoke_phase14.py` against uvicorn on :8001 (dev DB) +
vite dev on :5174 — **34 checks, all OK**: plans list (3 seeded,
starter default, limits 50/5/2/10); new org via API gets a trial
subscription on starter (13 trial days left); tiny plan
(max_students=1): 1st student 201, 2nd 422 `plan_limit_reached`;
past_due: new student 422 `subscription_past_due`, fee + payment 201;
suspended: new student 403 `subscription_suspended`, reads 200;
reactivated (active): tiny plan still enforces its limit (422), back
to starter → student 201; platform stats (2 orgs, 5 students, 25000
piasters received); platform orgs list contains the smoke org; demo
org (lazy subscription) reads as trial; vite dev 200 + HTML; vite
`/api` proxy returns the 401 envelope for anonymous `/auth/me`.

## Commands & results

```bash
# Baseline before starting (Dec 9, ~00:22):
python3 -m pytest -q            # 178 passed in 336.34s
npm test -- --run               # 32 passed (4 files)

# Migration (dev DB):
alembic upgrade head            # 9c4d2e6f8a1b -> 8316f6970259 (head)

# Phase 14 backend tests (after fixes):
python3 -m pytest tests/test_subscriptions.py -q   # 21 passed in 37.24s

# Full backend suite:
python3 -m pytest -q            # 199 passed in 370.41s (0:06:10)

# Frontend:
npm test -- --run               # 40 passed (5 files) in 19.14s
npx tsc -b --noEmit             # exit 0
npm run build                   # 315.99 kB JS, gzip 85.83 kB, built in 4.40s

# Smoke check (uvicorn :8001 + vite :5174):
python3 /tmp/smoke_phase14.py   # SMOKE OK: all checks passed (34 checks)
```

## Bugs found and fixed (not hidden)

1. **Migration failed on first apply** — `InvalidForeignKeyError:
   there is no unique constraint matching given keys for referenced
   table "subscription_plans"`. The migration's `id` columns were
   missing `primary_key=True` (the FK then had no unique target).
   Fixed in the migration; `alembic upgrade head` then applied cleanly
   to `8316f6970259`.
2. **`check_limit` off-by-one** — the first implementation called
   `check_limit(..., additional=0)` (the default) for single-item
   creation, so `used + 0 > limit` never fired at the boundary (1
   student on a max-1 plan allowed a 2nd). The default is now
   `additional=1` (one item being created); bulk import passes the
   whole file's row count explicitly. Caught by 4 limit tests failing
   with 201 instead of 422; fixed in the service, not the tests.
3. **Test pollution via the global default plan** — the
   default-plan-swap test set another plan as default and never
   restored starter, so later tests saw `mini2` as the default plan.
   The test now restores starter as default at the end.
4. **Test dates in the future (UTC)** — the tests used `2026-12-09`
   as session/exam dates, but the server clock was still Dec 8 UTC,
   so attendance rejected them as future dates. Changed to
   `2026-12-01`.
5. **Frontend test selector** — `getByText('Growth')` matched twice
   (orgs table plan + plans table). Changed to `getAllByText` with
   length 2.
6. **Frontend tsc error** — the test's `installFetch` parameter was
   typed from the trial subscription (trial_ends_at: string), so the
   past-due/suspended variants (null) were not assignable. The
   fixtures are now annotated with the `Subscription` type.
7. **Vite on :5174 bound to IPv6 only** — the first vite start
   listened on `[::1]:5174`, so `curl 127.0.0.1:5174` failed.
   Restarted with `--host 127.0.0.1`.

## Open decisions (the owner still needs to make these)

- **Pricing plans — UNDECIDED.** The three seeded plans (Starter
  free / Growth 299 EGP / Pro 599 EGP per month) are configurable
  defaults chosen by the implementer so the mechanism could be built
  and tested. They are NOT the owner's prices. He sets the real
  prices (and trial lengths / limits) — the SUPER_ADMIN can change
  them from the Platform page, or they can be changed in the
  migration seed before launch.
- **Payment provider — UNDECIDED.** Billing is `manual` by default.
  Stripe is connected to the owner's account (verified Dec 9, 00:22:
  `auth_status: connected`, `authenticated: true`), but no live
  Stripe integration was built: the subscription stores a `provider`
  field plus Stripe customer/subscription id columns, and makes NO
  live Stripe call and stores no live secret. The recommended next
  step — pending his decision — is a Stripe test-mode checkout
  integration (no real charges), then live keys only when he approves.
- **Hosting / cloud database / exact running cost — Phase 16, not
  Phase 14.** `PRODUCT_REQUIREMENTS.md` open question 1 and
  `PHASE0_AUDIT.md` place the hosting decision at deployment
  (Phase 16). No deployment was built here; no provider was picked
  and no cost was committed.
- **Branches — deferred.** `DATABASE_SCHEMA.md` mentions "Branches
  (Phase 14, Phase 3 scope)" but the API spec defines no branch
  endpoints. No branch feature was built; it needs an owner decision
  and a spec.
- **Burned-in ffmpeg video watermark** — still pending (Phase 12 did
  overlay + signed URLs + download prevention only). Not a Phase 14
  item; noted here so it is not lost.

## Files changed (Phase 14)

New:

- `backend/alembic/versions/8316f6970259_phase_14_subscription_plans_and_sub.py`
- `backend/app/subscriptions.py`
- `backend/app/routers/subscriptions.py`
- `backend/tests/test_subscriptions.py`
- `admin-dashboard/src/pages/Platform.tsx`
- `admin-dashboard/src/pages/Subscription.tsx`
- `admin-dashboard/src/__tests__/subscriptions.test.tsx`
- `docs/PHASE14_SUBSCRIPTIONS_COMMERCIAL.md`

Modified:

- `backend/app/models.py` (`SubscriptionPlan`, `Subscription`)
- `backend/app/main.py` (register the two subscription routers)
- `backend/app/organizations.py` (auto-trial on creation; write/growth
  gates on update/add-member/change-role/remove-member)
- `backend/app/core.py` (22 subscription gates)
- `admin-dashboard/src/lib/types.ts` (Phase 14 types)
- `admin-dashboard/src/lib/auth.tsx` (`isSuperAdmin`)
- `admin-dashboard/src/lib/i18n.tsx` (platform/subscription keys, ar/en)
- `admin-dashboard/src/components/Layout.tsx` (Platform + Subscription
  nav, SUPER_ADMIN gating)
- `admin-dashboard/src/App.tsx` (routes + SUPER_ADMIN landing)
- `admin-dashboard/src/pages/Dashboard.tsx` (subscription banner)
- `docs/RBAC_MATRIX.md` (subscription rows)
- `docs/API_SPECIFICATION.md` (new endpoints)
- `docs/DATABASE_SCHEMA.md` (two new tables)
- `DECISION_LOG.md` (D-010)
- `PROJECT_STATUS.md` (Phase 14 COMPLETE)

## Notes

- The demo subagent's servers (uvicorn :8000, vite :5173) were NOT
  touched; Phase 14 test runs used :8001 / :5174. The demo org in the
  dev DB got its trial subscription lazily (verified in the smoke
  check).
- `.github/workflows/ci.yml` was NOT modified (GitHub App has no
  workflows permission) and still does not run frontend tests — the
  parent adds the frontend job via browser if wanted.
- No secrets in code or Git; `backend/.env` was never pushed.
