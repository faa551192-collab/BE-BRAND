# PHASE 17 Step 1b — Per-organization configurable pricing

**Status:** COMPLETE (implementation + tests + docs done; local only, NOT pushed).
**Date:** 2026-12-09.
**Owner decision:** Dec 9, ~22:03 — pricing is PER-TEACHER
(per-organization) configurable, not a fixed global price. Each org
owner sets their own per-grade (or per-group) student prices, because
every teacher runs a separate business. 130 EGP (Prep 1 & 2) and
150 EGP (Prep 3) are BE BRAND's own org prices — they are the
platform's DEFAULT/SEED values, NOT hardcoded global prices. This
step corrects Step 1 (see the note at the top of
`docs/PHASE17_STEP1_PRICING.md`); it changes where `Fee.amount`
comes from at fee creation, exactly the follow-up hook point Step 4
documented (`docs/PHASE17_STEP4_PAYMOB.md` §4).

## Terms, in one line each

- **Piaster:** the smallest Egyptian currency unit — 100 piasters = 1 EGP;
  all money in this codebase is stored as integer piasters, never as
  a decimal, so prices can never drift by rounding.
- **Alembic migration:** a versioned database change script — each one
  has an id, knows which migration came before it, and can be applied
  (`upgrade`) or rolled back (`downgrade`) on a real database.
- **Organization (org):** one teacher's / center's account on the
  platform — a tenant. Every student, fee and payment belongs to
  exactly one org.
- **Override:** a price the org owner sets for their own org, replacing
  the platform default for that grade only.
- **Platform default:** the price an org is charged when it sets no
  override — the active grade plan's price for that grade (130 EGP
  Prep 1/2, 150 EGP Prep 3, seeded in Step 1).
- **Derived fee amount:** a fee amount the backend computes from the
  org's grade price instead of the caller sending one.
- **Amount source:** the recorded origin of a fee's amount —
  `explicit` (staff sent an amount), `org_override` (derived from
  the org's own price) or `platform_default` (derived from the
  platform default); stored on the fee's audit event.

## What changed

### Data model (migration `ed3cdc9f9299`, down_revision `e7a8b9c0d1e2`)

Three new nullable columns on `organizations` (no new table — see
the design decision below):

- `price_prep1_piasters` — the org's OWN Prep 1 student price.
- `price_prep2_piasters` — the org's OWN Prep 2 student price.
- `price_prep3_piasters` — the org's OWN Prep 3 student price.
- Each column has a CHECK (NULL or > 0): a derived fee amount of 0
  or less is never valid (fees require amount > 0).
- NULL on a column means "no override — use the platform default
  for that grade". Every existing org gets NULL on all three, so
  their fee defaults are unchanged (platform default).

### Design decision — columns on the org, not a pricing table (see DECISION_LOG D-016)

There are exactly three fixed grades, and the prices are org
attributes read on every fee creation. Three columns on the org row
mean one row, no join, no extra RLS policy, and no new tenant
table. A separate table would buy nothing until per-group pricing
exists — and per-group pricing (the owner decision said
"per-grade (or per-group)") is NOT built here: it needs one price
row per group, i.e. a table, and is a future step if the owner asks
for it. The global grade-plan defaults keep their values (130/150
unchanged); the Step 1 constant `GRADE_PLAN_PRICES_PIASTERS` stays
as the last-resort fallback only.

### Price resolution — default vs override (service `subscriptions.org_grade_price_piasters`)

First match wins, for one org and one grade:

1. **`org_override`** — the org's own price for that grade
   (`organizations.price_prepN_piasters`), set by its OWNER/ADMIN.
   This is the org's business decision.
2. **`platform_default`** — the ACTIVE grade plan's price for that
   grade (the Step 1 seed: 130 EGP Prep 1/2, 150 EGP Prep 3). The
   plan row is the default price list, so a platform admin
   repricing the grade plan moves the default for every org
   without an override.
3. **`platform_default` (constant)** — last resort only, when no
   active grade plan prices the grade (e.g. the plan was
   deactivated). Same values as the seed, so the answer never
   changes, only its source does.

Unknown grade → 422; missing org → 404. `org_pricing_out`
returns the same resolution per grade for the settings UI
(override + effective price + source).

### Fee creation — the only place the amount chain changed (`core.create_fee`, `routers/finance.py`)

- `POST /fees` `amount` is now OPTIONAL (`FeeCreateRequest.amount:
  int | None = None`, still `gt=0` when sent).
- **Omitted** → the amount is DERIVED from the student's grade
  price in THEIR org (override else default), via
  `org_grade_price_piasters`.
- **Explicit** → used as-is. Staff may still set a custom amount
  for one student; an explicit amount always wins over any
  derivation.
- The `fees.created` audit event records `amount_source`
  (`explicit` / `org_override` / `platform_default`), so any fee's
  price origin is traceable.
- Everything downstream is UNTOUCHED (Step 4): balance
  (`fee.amount − paid`) → `create_online_checkout` (remaining
  balance → `PaymentIntent.amount`) → webhook + server
  verification (expected amount = `intent.amount`). A derived fee
  is charged and verified exactly like an explicit one, and a
  webhook claiming another org's price is held as
  `amount_mismatch` — never recorded. The Paymob webhook code was
  not modified in this step.

### API + RBAC (`routers/organizations.py`, `organizations.get_org_pricing` / `update_org_pricing`)

- `GET /organizations/{id}/pricing` → `{organization_id, prices:
  {prep1/2/3: {override_piasters, effective_piasters, source}}}`.
- `PATCH /organizations/{id}/pricing` with any subset of
  `price_prep1_piasters` / `price_prep2_piasters` /
  `price_prep3_piasters` (integer piasters, > 0 when set).
  Only the grades present in the request change — the router
  passes `model_fields_set` so "omitted" is told apart from
  "explicitly null": **an explicit null CLEARS that grade's
  override back to the platform default**. An empty PATCH changes
  nothing and still succeeds.
- **RBAC:** OWNER/ADMIN only, via the same `_require_manage_access`
  gate as org updates. TEACHER, ASSISTANT, STUDENT and PARENT get
  a generic 403 on read and on write, and an owner of another org
  gets 403 on this org's prices (cross-org 403). A suspended /
  cancelled subscription blocks price writes like every other
  write. Audit event `org.pricing_updated` records old → new per
  grade.
- The general `GET /organizations/{id}` does NOT expose prices:
  any member may read org metadata, but prices are only readable
  through the pricing endpoint.

### Frontend (Subscription page — OWNER/ADMIN only)

- `lib/types.ts`: `OrgPricing` / `OrgGradePrice`.
- `lib/i18n.tsx`: `orgPricing`, `pricingHint`, `priceDefault`,
  `priceCustom`, `savePricing`, `pricingSaved`,
  `pricingPerMonth` — in both Arabic and English tables.
- `Subscription.tsx`: a pricing card under the usage card —
  one row per grade showing the grade, the effective price
  (e.g. `100 ج.م` / `100 EGP`) with a **مخصص / Custom** badge
  when it is the org's own price or a **افتراضي / Default** badge
  when it falls back, plus an EGP input per grade (pre-filled
  with the override, blank = default; placeholder shows the
  effective price). Save sends only the changed grades, in
  piasters (EGP × 100); clearing an input clears that grade's
  override. A pricing-read failure hides the section instead of
  breaking the page. Existing `text-start` / `ltr` classes keep
  RTL/LTR working; verified in both directions by test (see
  Tests).

### Where prices are (and are not) read — audit of the old global price

- `grade_price_piasters` / `GRADE_PLAN_PRICES_PIASTERS` (Step 1)
  are still the PLATFORM DEFAULT catalogue: `get_plan_for_grade`
  (the platform-admin flow that moves an org onto its grade's
  plan) validates against them, and the org resolver falls back
  to them. They are never used as if they were an org's price.
- The only per-student charge derivation is `create_fee`, now
  org-aware. Checkout, webhook and verification read only the
  stored `Fee.amount` (verified by grep: no `GRADE_PLAN_PRICES`,
  `grade_price_piasters` or 13000/15000 in the payment paths).
- The global grade-plan defaults' values are unchanged
  (13000/13000/15000).

## Tests

### Backend — 8 new tests in `backend/tests/test_per_org_pricing_phase17_step1b.py`

- Fee without an amount uses the platform default per grade
  (prep1/prep2 → 13000, prep3 → 15000; audit `amount_source` =
  `platform_default`); the pricing GET shows NULL overrides with
  the default effective prices.
- Override used then cleared: owner sets Prep 1 to 100 EGP →
  derived fee is 10000 (`org_override`), Prep 3 stays 15000;
  explicit null clears the override and the next fee is 13000
  again.
- Explicit amount still wins: override 100 EGP set, fee sent
  with 20000 → 20000 (`explicit`).
- Validation: 0, negative and non-integer prices → 422; an empty
  PATCH changes nothing (200).
- Service tiers: override → active grade plan → constant when
  the grade plan is deactivated (plan reactivated afterwards so
  the shared seed stays intact for later files); unknown grade →
  422.
- Cross-org independence at fee + checkout: org A Prep 1 = 100
  EGP, org B Prep 1 = 200 EGP → fees 10000 / 20000 and checkout
  intents 10000 / 20000, each org's own price.
- Webhook enforces each org's own price (full chain, Step 4
  helpers reused for identical HMAC construction): verified
  webhooks record exactly 100 EGP for org A and 200 EGP for
  org B; a webhook claiming org B's price for org A's fee (and
  vice versa) → `amount_mismatch`, intent `needs_review`, NO
  payment recorded.
- RBAC: OWNER/ADMIN read + write (200); TEACHER, ASSISTANT,
  STUDENT, PARENT → 403 on read and write; org B's owner → 403
  on org A's prices both ways; org A's prices untouched by the
  attempts.

### Frontend — 3 new tests in `admin-dashboard/src/__tests__/subscriptions.test.tsx`

- Pricing card shows per-grade prices with custom vs default
  badges (Prep 1 custom 100 EGP, Prep 2/3 defaults 130/150 EGP);
  the custom override is pre-filled in its input, defaults are
  blank. (The older grade-plan test's `getByText('أولى إعدادي')`
  was updated to `getAllByText` — the grade name now also appears
  in the pricing rows.)
- Saving a custom price: typing 120 EGP for Prep 2 PATCHes
  `price_prep2_piasters: 12000`, shows "تم حفظ الأسعار" and the
  updated `120 ج.م`.
- LTR/English: after the language toggle the page is `dir=ltr`,
  `lang=en` and shows "Organization prices", "Custom"/"Default"
  badges and `100/130/150 EGP`.

## Commands & results

```bash
# Migration on the real dev DB (bebrand):
alembic upgrade head            # e7a8b9c0d1e2 -> ed3cdc9f9299
# Downgrade round-trip on the same DB, then upgrade again:
alembic downgrade -1 && alembic upgrade head   # both clean

# Backend (test DB is rebuilt from migrations by conftest, so the new
# migration runs there on every suite run):
python3 -m pytest tests/test_per_org_pricing_phase17_step1b.py -q
#   8 passed
python3 -m pytest -q            # FULL SUITE: 364 passed, 1 skipped, 0 failed
#   (baseline 356 passed + 1 skip after Step 4; +8 new Step 1b tests,
#   +1 previously-skipped backup/restore test now passing after the
#   wiped bebrand_restore_test database was recreated — see
#   "Environment incident" below; the 1 remaining skip is the
#   pre-existing Redis live test, Redis is not installed in this VM)

# Frontend:
npx tsc -b --noEmit             # exit 0
npm test -- --run               # 82 passed (11 files) — was 79, +3 new
npm run build                   # passes
```

## Environment incident (not hidden)

PostgreSQL was down when this step started (VM replacement: no
postgres process, no socket, no installed packages; the dead
mirror `mirror.cogentco.com` was back in
`/etc/apt/sources.list.d/ubuntu.sources`). Recovered per the
standing procedure: removed the dead mirror, reinstalled
PostgreSQL 16, recreated the `bebrand` / `bebrand_test` databases
via `demo/setup_db.py`, recreated the `bebrand_rls_test` role as
superuser, re-applied migrations. Two full-suite skips were
traced to the wiped environment, not to this step: the Redis live
test (Redis is not installed in this VM — pre-existing skip) and
the backup/restore test, which skipped because the wiped
`bebrand_restore_test` database no longer existed; it was
recreated once as superuser (`CREATE DATABASE
bebrand_restore_test OWNER bebrand;`) and its 8 tests pass again.

## Bugs found and fixed (not hidden)

1. **Stale identity map in the tiers test** — a service-level price
   read after an HTTP PATCH returned the pre-PATCH override (None)
   because the test session's cached org row was never refreshed.
   Test-only fix: `session.expire_all()` after out-of-band changes
   before service-level reads (production request sessions are
   fresh per request, so this cannot happen there).
2. **Expired ORM objects after `_reload_intent`** — the Step 4
   helper calls `session.expire_all()`, after which plain
   attribute access on the shared org/owner objects raises
   `MissingGreenlet`. Test-only fix: the webhook test passes plain
   UUIDs and re-fetches the owner via `session.get`.

## Files changed (Phase 17 Step 1b)

New:

- `backend/alembic/versions/ed3cdc9f9299_phase_17_step_1b_per_org_pricing.py`
- `backend/tests/test_per_org_pricing_phase17_step1b.py`
- `docs/PHASE17_STEP1B_PER_ORG_PRICING.md`

Modified:

- `backend/app/models.py` (`Organization.price_prep1/2/3_piasters` + CHECKs)
- `backend/app/subscriptions.py` (`org_grade_price_piasters`, `org_pricing_out`)
- `backend/app/organizations.py` (`get_org_pricing`, `update_org_pricing`)
- `backend/app/core.py` (`create_fee`: optional amount + derivation + `amount_source` audit)
- `backend/app/routers/finance.py` (`FeeCreateRequest.amount` optional)
- `backend/app/routers/organizations.py` (GET/PATCH `/{id}/pricing`, `OrgPricingOut`)
- `admin-dashboard/src/lib/types.ts` (`OrgPricing`, `OrgGradePrice`)
- `admin-dashboard/src/lib/i18n.tsx` (pricing keys, ar + en)
- `admin-dashboard/src/pages/Subscription.tsx` (pricing card: display + edit)
- `admin-dashboard/src/__tests__/subscriptions.test.tsx` (pricing mock + 3 new tests)
- `docs/DATABASE_SCHEMA.md` (organizations table)
- `docs/PHASE17_STEP1_PRICING.md` (pointer note at the top)
- `docs/PHASE17_STEP4_PAYMOB.md` (§4 hook point marked DONE)
- `DECISION_LOG.md` (D-016)
- `PROJECT_STATUS.md` (Phase 17 Step 1b row)

## Not done / open

- Per-group pricing is NOT built (see the design decision above) —
  needs the owner's say-so; the per-grade columns do not block it.
- A fee created through the dashboard Finance page still sends an
  explicit amount (the form requires one); the derived-amount path
  is API-level today — a "use the org's grade price" option in the
  fee form is a small frontend follow-up if the owner wants it.
- No change to the Paymob webhook code, no change to the global
  grade-plan default values, nothing pushed to GitHub, nothing
  changed on the live Railway deployment or its demo data
  (continuous-work protocol).
