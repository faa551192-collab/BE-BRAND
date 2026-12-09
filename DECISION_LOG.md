# DECISION_LOG.md — BE BRAND SaaS

Every important decision: what was decided, alternatives, why, cost/security/
performance/scale impact, and whether it can be reversed. A decision is never
changed silently — a correction adds a new entry that supersedes the old one.

## D-001 — Modular monolith (not microservices)

- **Decision (2026-12-07, Phase 2):** one FastAPI backend, one PostgreSQL
  database, one React admin app. No microservices for the MVP.
- **Alternatives:** microservices per domain (auth, students, billing);
  serverless functions.
- **Why:** small team; tenant isolation is easier to test in one process;
  one deployable, one backup, one log stream.
- **Cost:** lower (one service to run). **Security:** fewer network boundaries
  to secure; isolation is enforced in code + tests. **Performance:** in-process
  calls, no network hops. **Scale:** vertical scaling + read replicas cover the
  first years; services can be extracted later per bounded context.
- **Reversible:** yes — modules are separated by service layer, so a module can
  be extracted without rewriting the others.

## D-002 — Shared-schema multi-tenancy with organization_id + app-level checks

- **Decision (2026-12-07, Phase 2):** one database, one schema, every tenant
  row carries `organization_id`; the organization is derived from the
  authenticated user's membership, never from client input; every query is
  scoped and every resource read verifies ownership.
- **Alternatives:** PostgreSQL Row-Level Security as the primary layer;
  schema-per-tenant; database-per-tenant.
- **Why:** simplest to operate and test; schema-per-tenant and DB-per-tenant
  make migrations, backups, and cross-org reporting far harder at this stage.
- **Cost:** lowest. **Security:** strong if the scoping discipline + tests hold;
  RLS is evaluated as defense-in-depth in Phase 15. **Performance:** one
  indexed `organization_id` filter per query. **Scale:** fine to thousands of
  organizations; sharding is a Phase 3 concern.
- **Reversible:** painful (a migration to RLS or per-tenant schemas is a
  project of its own) — hence the mandatory cross-tenant tests in Phase 5.

## D-003 — No third-party SaaS starter template adopted

- **Decision (2026-12-07, Phase 2):** GitHub research found only small,
  unproven FastAPI multi-tenant starters (0–3 stars, recently created, no
  track record). None was adopted; the foundation is hand-built from the
  approved stack with established libraries only.
- **Alternatives:** adopt `zerexei/fastapi-saas-boilerplate`,
  `kemalcalak/Fastapi-Template`, `AkibUllah/saas-starter-kit`, or similar.
- **Why:** a commercial product holding student and payment data must not be
  founded on an unreviewed template. The time saved would be spent later
  auditing unknown code.
- **Cost:** slightly slower start. **Security:** higher (every line is ours and
  reviewed). **Performance/scale:** neutral.
- **Reversible:** yes — libraries can be swapped per module later.

## D-004 — UUID primary keys

- **Decision (2026-12-07, Phase 2):** `UUID` (`gen_random_uuid()`) for all
  primary keys; no sequential integer IDs exposed in the API.
- **Alternatives:** `BIGINT GENERATED ALWAYS AS IDENTITY`.
- **Why:** UUIDs cannot be enumerated by guessing the next ID (helps against
  IDOR probing); they merge cleanly if data is ever sharded or imported.
- **Cost:** slightly larger indexes. **Security:** helps. **Performance:**
  negligible at this scale. **Scale:** good.
- **Reversible:** no — changing PK types later is a full migration.

## D-005 — JWT access tokens + rotating, revocable refresh tokens

- **Decision (2026-12-07, Phase 2):** short-lived JWT access tokens; refresh
  tokens stored hashed (SHA-256) in `refresh_tokens`, rotated on use,
  revocable on logout / password change / admin action.
- **Alternatives:** server-side sessions only; long-lived JWTs.
- **Why:** stateless access (scales), but logout and theft response stay
  possible because refresh tokens are server-side and revocable.
- **Cost:** one table + rotation logic. **Security:** high; a stolen access
  token dies in minutes. **Performance:** one DB lookup per refresh only.
  **Scale:** good.
- **Reversible:** yes — the token layer is isolated in the auth module.

## D-006 — Isolation hardened: composite FKs + RLS as defense-in-depth

- **Decision (2026-12-07, Phase 2, merged from external review):** in addition to app-level scoping (D-002), composite foreign keys include `organization_id`, and PostgreSQL Row-Level Security is planned as an additional layer in Phase 15 hardening.
- **Implemented in Phase 15 (2026-12-09):** RLS enabled + FORCED on all 16 tenant tables (migration `c4d8f2a91b63`); context via `app.current_org_id` / `app.current_user_id` session settings + all-zero-UUID platform sentinel; see D-011 and `docs/PHASE15_QA_SECURITY_AUDIT.md` §2.
- **Why:** a cross-org reference becomes impossible at the database level, not just in application code; RLS adds a second net if application code ever misses a filter.
- **Cost:** small (unique constraints + policies). **Security:** higher. **Reversible:** RLS can be added/removed per policy; composite FKs are a schema change.

## D-007 — Money as integer minor units; payments append-only

- **Decision (2026-12-07, Phase 2, merged from external review):** money is stored as integer minor units (piasters for EGP); payments are append-only (no UPDATE/DELETE), corrections via a new row with a negative amount and `reversal_of`.
- **Why:** integers cannot suffer rounding errors; append-only payments give a trustworthy financial trail and make double-charging provably impossible with idempotency keys.
- **Cost:** the UI formats piasters to pounds. **Security/integrity:** higher. **Reversible:** a migration, but not before launch.

## D-008 — guardian_links; refresh-token reuse detection; time-limited support mode

- **Decision (2026-12-07, Phase 2, merged from external review):** parent–child links live in a `guardian_links` table (not a column on students); presenting an already-rotated refresh token revokes the whole token family; SUPER_ADMIN support access is a separate, time-limited, explicitly granted mode recorded in `audit_logs`.
- **Why:** a link table supports several parents per student and several students per parent; reuse detection turns a stolen refresh token into an alarm; a bounded support mode prevents silent snooping.
- **Cost:** small. **Security:** higher. **Reversible:** yes.

## D-009 — Teacher Studio / Secret Door deferral NOT adopted

- **Decision (2026-12-07, Phase 2):** the external review proposed deferring Teacher Studio and Secret Door to after the first launch. **Not adopted.** Both remain in scope per the earlier approved decisions (Phase 3A-5 Teacher Studio Blueprint; Vertical Slice 1 Secret Door). Deferring them is the owner's call, not an architect's silent change.
- **Why:** changing approved scope silently would break the phase record. The owner may still choose to defer either one, with the time impact documented.

## D-010 — Subscriptions: configurable plans, manual billing, live status gates (Phase 14)

- **Decision (2026-12-09, Phase 14):** the subscription mechanism is built with plans as configurable data (SUPER_ADMIN manages them from the Platform page), one subscription per organization, and backend-enforced status gates + plan limits. The three seeded plans (Starter free / Growth 299 EGP / Pro 599 EGP per month, 14-day trials) are **configurable defaults chosen by the implementer so the mechanism could be built and tested — they are NOT the owner's prices**; he sets the real prices, trial lengths and limits.
- **Billing provider: `manual` by default.** Stripe is connected to the owner's account, but no live Stripe integration was built in this phase: the subscription stores a `provider` field plus Stripe customer/subscription id columns, makes no live Stripe call and stores no live secret. The recommended next step — pending his decision — is a Stripe test-mode checkout integration (no real charges), then live keys only when he approves.
- **Status semantics:** trial/active = full writes within limits; past_due = growth frozen (422) but operate + pay still allowed, so an org can get current again; suspended/cancelled = every write 403, reads still work. An expired trial is effectively past_due, computed live from `trial_ends_at` — no background job. `organizations.subscription_status` is a cached copy kept in sync on explicit changes (`cancelled` maps to `suspended`, the only blocked value that column has). Support mode never bypasses billing state.
- **Hosting / cloud database / exact running cost: NOT Phase 14.** `PRODUCT_REQUIREMENTS.md` open question 1 and `PHASE0_AUDIT.md` place the hosting decision at deployment (Phase 16). No deployment was built here; no provider was picked and no cost committed.
- **Branches: deferred.** `DATABASE_SCHEMA.md` mentions branches for Phase 14 but the API spec defines no branch endpoints; no branch feature was built. It needs an owner decision + spec.
- **Why:** plans must be changeable without a code deploy; a past-due org that can still operate and pay can recover, while a suspended org must be fully read-only; manual billing keeps the launch unblocked while the provider decision is still the owner's.
- **Cost:** two tables + one service module + gates on write paths; the UI only hides what the backend forbids. **Security:** higher — billing state is enforced server-side on every write, and cross-org subscription access is a generic 403. **Reversible:** plan prices/limits are data; the gate semantics are a service-layer change.

## D-011 — RLS design: session settings, platform sentinel, one connection per request (Phase 15)

- **Decision (2026-12-09, Phase 15):** RLS context is two session-level PostgreSQL settings (`app.current_org_id`, `app.current_user_id`, via `set_config(..., false)`), read by helper functions `app_org_id()` / `app_user_id()`; the platform sentinel is the all-zero UUID, set only by server-side code for verified SUPER_ADMIN operations. `FORCE ROW LEVEL SECURITY` on all 16 tenant tables (the app connects as table owner). Fail closed (no context → no rows).
- **Why session-level (not transaction-local):** service functions `commit()` mid-request; a transaction-local setting would vanish on commit. Two consequences proved by tests: (1) one connection per request — an unbound AsyncSession may switch pooled connections on commit and lose the context mid-request, so `get_session` binds one connection; (2) the context clear must be COMMITTED — `set_config(..., false)` inside a transaction is reverted when that transaction rolls back, and `session.close()` rolls back, so an uncommitted clear never sticks (a fresh session inherited the sentinel before this fix).
- **INSERT ... RETURNING also checks USING:** SQLAlchemy inserts with RETURNING, and PostgreSQL checks the USING clause for the returned row. The audit_logs USING clause therefore also allows `organization_id IS NULL`, or login audit events (no org, no user context yet) could never be inserted. The app never lists NULL-org rows to anyone.
- **Cost:** one `set_config` round-trip per context set; one bound connection per request. **Security:** higher — the database enforces isolation even if app code forgets a filter (proved by a simulated-bug test). **Reversible:** drop the policies / disable RLS via the migration downgrade (tested).
