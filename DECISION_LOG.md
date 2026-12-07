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
