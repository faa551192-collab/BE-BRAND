# PHASE 17 Step 1 — Pricing: grade prices + 30-day trial

> **Corrected by Step 1b (owner decision Dec 9, ~22:03):** the prices
> in this step are the PLATFORM DEFAULTS, not fixed global prices.
> Pricing is per-organization configurable — see
> `docs/PHASE17_STEP1B_PER_ORG_PRICING.md` (DECISION_LOG D-016).
> Each org owner sets their own per-grade prices; an org with no
> override falls back to these 130/150 EGP defaults. Nothing in this
> step's values changed (130/150 stay the platform defaults).

**Status:** COMPLETE (implementation + tests + docs done; local only, NOT pushed).
**Date:** 2026-12-09.
**Owner decision:** Dec 9, 18:45 — Prep 1 & Prep 2 at 130 EGP/month per
student, Prep 3 at 150 EGP/month per student; every user gets 1 month
free, then renews normally. This step replaces the Phase 14
configurable defaults (Growth 299 / Pro 599 EGP) with those real prices.

## Terms, in one line each

- **Piaster:** the smallest Egyptian currency unit — 100 piasters = 1 EGP;
  all money in this codebase is stored as integer piasters, never as
  a decimal, so prices can never drift by rounding.
- **Alembic migration:** a versioned database change script — each one
  has an id, knows which migration came before it, and can be applied
  (`upgrade`) or rolled back (`downgrade`) on a real database.
- **Plan:** one row of the `subscription_plans` catalogue — a named
  price + trial length + limits that an organization subscribes to.
- **Trial:** the free period at the start of a subscription; while it
  lasts the org's status is `trial` and it can use the platform fully.
- **Grade plan:** a plan that prices one school grade (Prep 1, 2 or 3).

## What changed

### Data model (migration `5610a61ce3c7`, down_revision `a1b2c3d4e5f6`)

- `subscription_plans.grade_level` — new nullable TEXT column: NULL
  for org-wide plans, or `'prep1'` / `'prep2'` / `'prep3'` for a grade
  plan. A database CHECK constraint only allows those three values
  (or NULL).
- `subscription_plans.trial_days` column default 14 → 30.
- Seeded grade plans (all active, none the default, all trial 30 days,
  all limits NULL = unlimited):
  - **Prep 1** (`prep1`) — 13000 piasters (130 EGP)/month per student.
  - **Prep 2** (`prep2`) — 13000 piasters (130 EGP)/month per student.
  - **Prep 3** (`prep3`) — 15000 piasters (150 EGP)/month per student.
- **Starter** stays the single default trial-entry plan (free, same
  limits 50 students / 5 groups / 2 teachers / 10 lessons), but its
  `trial_days` is now 30.
- **Growth / Pro are deactivated** (`is_active = false`) — unless an
  organization is currently subscribed to one, in which case the row
  is left active so that org keeps working. The rows are never
  deleted, so past subscriptions keep their history.

### The mapping (design decision, see DECISION_LOG D-012)

The owner's prices are **per-grade, per-student** prices, but the
Phase 14 model is **one subscription per organization**. The mapping
chosen, inside the existing model (no second billing system was
invented):

1. A grade's price lives on a grade plan: the plan's `grade_level`
   says which grade it prices, and its `price_monthly_piasters` is
   that grade's per-student monthly price.
2. A new org still starts on the free Starter trial (30 days), because
   one org teaches several grades and a single default plan cannot be
   one grade. After the trial, the platform admin moves the org onto
   the grade plan matching the org's main grade (PATCH
   `/platform/organizations/{id}/subscription` — the existing
   endpoint, unchanged).
3. Grade plans carry NULL (unlimited) limits: the per-student price is
   charged through the existing fees/payments flow, so a head-count
   cap on the grade plan would count the same students twice.
4. The actual money a student owes is still recorded as a fee + an
   append-only payment (Phase 9) — the plan price is the catalogue
   price, not a second charge.

**Assumption flagged for the owner:** an org that teaches more than
one grade cannot hold three grade plans at once — the model still
allows exactly one subscription per org. Such an org keeps one grade
plan (its main grade) and its students in other grades are charged
their grade's price through fees (130/150 EGP). If the owner wants
one subscription per grade per org, that is a bigger model change and
needs his say-so; nothing here blocks it, and nothing here pretends
it already exists. Orgs already on Growth/Pro are likewise NOT moved
automatically — the admin moves each one by hand after the owner
decides which grade plan it gets.

### Service (`backend/app/subscriptions.py`)

- `GRADE_PLAN_PRICES_PIASTERS = {"prep1": 13000, "prep2": 13000,
  "prep3": 15000}` and `DEFAULT_TRIAL_DAYS = 30`.
- `grade_price_piasters(grade_level)` — the owner's per-student
  monthly price for a grade; 422 for any other grade.
- `get_plan_for_grade(session, grade_level)` — the active grade plan
  for a grade (or None); this is the lookup the platform admin flow
  uses to move an org onto its grade's plan.
- `create_plan` / `update_plan` accept `grade_level` (validated
  against prep1/prep2/prep3; `update_plan` can set it but not clear
  it back to NULL — create a new plan instead).
- `plan_out` now includes `grade_level`; `subscription_out` now
  includes `plan_grade_level`.
- Trial creation is unchanged in shape — `create_trial_subscription`
  and `get_or_create_subscription` still compute
  `trial_ends_at = now + plan.trial_days` — so every new trial is
  now 30 days because the plans carry 30. The enforcement model is
  untouched: trial/active = full writes within limits, past_due =
  growth frozen (422) but operate + pay allowed, suspended/cancelled
  = every write 403, reads work, expired trial is effectively
  past_due computed live.

### Endpoints (`backend/app/routers/subscriptions.py`)

- `PlanCreateRequest.trial_days` default 14 → 30; new optional
  `grade_level` field. `PlanUpdateRequest` gains `grade_level`.
- `PlanOut` gains `grade_level`; `SubscriptionOut` gains
  `plan_grade_level`. No endpoint paths, roles or gates changed.

### Frontend

- `lib/types.ts`: `SubscriptionPlan.grade_level`,
  `Subscription.plan_grade_level`.
- `lib/i18n.tsx`: new keys `planGrade`, `gradePrep1/2/3`
  (`أولى/تانية/تالتة إعدادي` / `Prep 1/2/3`), `gradeNone` — in both
  Arabic and English tables.
- `Platform.tsx` (SUPER_ADMIN): the plans table gains a Grade column;
  the new-plan form gains a grade selector and defaults
  `trial_days` to 30. Existing `text-start` classes keep RTL/LTR
  working; the RTL/LTR Vitest suite passes (see Tests).
- `Subscription.tsx` (OWNER/ADMIN): the plan card now shows the
  grade under the plan name for grade plans (e.g. `أولى إعدادي` under
  `Prep 1`); org-wide plans still show the slug.

## Tests

### Backend — 5 new tests in `backend/tests/test_pricing_phase17.py`

- Seeded grade prices (13000/13000/15000, trial 30, grade_level set,
  unlimited limits) + Growth/Pro inactive but kept with old prices +
  service mapping agrees + unknown grade 422.
- Plan creation defaults to a 30-day trial when `trial_days` is
  omitted; unknown `grade_level` 422.
- New org trial lasts exactly 30 days
  (`trial_ends_at - current_period_start == 30 days`,
  `trial_days_left >= 29`).
- Trial-end math at the 30-day boundary: ending in 29 days is still
  `trial`; ended 1 second ago is effectively `past_due` (stored
  status stays `trial`).
- Enforcement intact on a grade plan: org moved to Prep 1 (active)
  creates a student; suspended blocks writes (403
  `subscription_suspended`) while reads still work.
- Existing Phase 14 tests updated for the new pricing: seeded-plans
  test now expects Starter trial 30 + grade plans + Growth/Pro
  inactive; the change-subscription test now moves the org to Prep 3
  (unlimited limits) instead of Growth.

### Frontend — 1 new test in `admin-dashboard/src/__tests__/subscriptions.test.tsx`

- Grade-plan subscription page shows `Prep 1`, the grade
  `أولى إعدادي`, status `نشط`, and unlimited usage (`3 / ∞`).
- Fixtures updated to the new pricing: Starter trial 30 days,
  Prep 1 (130 EGP) and Prep 3 (150 EGP) plans, second platform org
  on Prep 3; platform test asserts `130 ج.م` / `150 ج.م` and the
  grade column. Total plans in the stats fixture 3 → 6.

## Commands & results

```bash
# Migration on the real dev DB (bebrand):
alembic upgrade head            # a1b2c3d4e5f6 -> 5610a61ce3c7
# Downgrade round-trip on the same DB, then upgrade again:
alembic downgrade -1 && alembic upgrade head   # both clean; 3 grade plans back
# Dev DB after migration:
#   starter (NULL grade, 0, trial 30, default, active)
#   prep1 (prep1, 13000, trial 30, active), prep2 (prep2, 13000, trial 30, active)
#   prep3 (prep3, 15000, trial 30, active)
#   growth (29900, trial 14, inactive), pro (59900, trial 14, inactive)

# Backend (test DB is rebuilt from migrations by conftest, so the new
# migration runs there on every suite run):
python3 -m pytest tests/test_pricing_phase17.py tests/test_subscriptions.py -q
#   26 passed (21 Phase 14 + 5 new)
python3 -m pytest -q            # FULL SUITE: 286 passed, 7 skipped, 0 failed
#   (baseline 281 passed + 7 skipped; +5 new Phase 17 pricing tests)
#   Full suite ran twice during this step: the first run caught 2
#   real migration bugs (see "Bugs found and fixed" below); the
#   final run above is green after the fixes.

# Frontend:
npx tsc -b --noEmit             # exit 0
npm test -- --run               # 72 passed (10 files) — was 71, +1 new
```

## Bugs found and fixed (not hidden)

1. **Migration guards were blind under RLS** — the first version's
   `id NOT IN (SELECT plan_id FROM subscriptions)` guards saw zero
   rows, because Phase 15 FORCE RLS hides every subscription row
   from a connection with no session context. The downgrade then
   tried to delete a grade plan an org was subscribed to (FK
   violation, caught by `test_migration_downgrade_upgrade_round_trip`
   in the full suite). Fixed in the migration: it sets the platform
   sentinel (`app.current_org_id` = all-zero UUID) before any guard
   that reads `subscriptions`.
2. **Re-upgrade lost `grade_level`** — after the round-trip
   downgrade, a referenced grade plan survived without its
   `grade_level` column, and the `ON CONFLICT DO NOTHING` seed
   skipped it, so the plan came back with `grade_level = NULL`
   (caught by `test_seeded_plans_listed_for_super_admin` in the
   full suite, after the pricing tests had put an org on Prep 1).
   Fixed: the seed is now `ON CONFLICT ... DO UPDATE SET
   grade_level = EXCLUDED.grade_level` — it restores only the
   dropped column and never overwrites an admin's price edits.

## Files changed (Phase 17 Step 1)

New:

- `backend/alembic/versions/5610a61ce3c7_phase_17_step_1_grade_pricing_and_30_day_.py`
- `backend/tests/test_pricing_phase17.py`
- `docs/PHASE17_STEP1_PRICING.md`

Modified:

- `backend/app/models.py` (`SubscriptionPlan.grade_level` + CHECK,
  `trial_days` server default 14 → 30)
- `backend/app/subscriptions.py` (grade price map + helpers,
  `grade_level` in create/update/plan_out/subscription_out)
- `backend/app/routers/subscriptions.py` (schemas: `grade_level`,
  `plan_grade_level`, create default trial 30)
- `backend/tests/test_subscriptions.py` (seeded-plans + change-plan
  expectations updated to the new pricing)
- `admin-dashboard/src/lib/types.ts` (`grade_level`,
  `plan_grade_level`)
- `admin-dashboard/src/lib/i18n.tsx` (`planGrade`, `gradePrep1/2/3`,
  `gradeNone`, ar + en)
- `admin-dashboard/src/pages/Platform.tsx` (Grade column, grade
  selector in the new-plan form, trial default 30)
- `admin-dashboard/src/pages/Subscription.tsx` (grade under the plan
  name)
- `admin-dashboard/src/__tests__/subscriptions.test.tsx` (fixtures +
  1 new grade-plan test)
- `docs/DATABASE_SCHEMA.md` (subscription_plans table)
- `docs/PHASE14_SUBSCRIPTIONS_COMMERCIAL.md` (pointer note at the top)
- `DECISION_LOG.md` (D-012)
- `PROJECT_STATUS.md` (Phase 17 Step 1 row)

## Not done / open

- Multi-grade orgs: one subscription per org is unchanged (see the
  flagged assumption above) — needs an owner decision if he wants
  per-grade subscriptions.
- Orgs on Growth/Pro are not moved automatically — admin moves them
  by hand once the owner picks their grade plan.
- No change to billing provider (still `manual`), no Paymob/Stripe
  work, no change to the Railway deployment or its demo data, nothing
  pushed to GitHub (continuous-work protocol).
