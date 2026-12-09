# SYSTEM_ARCHITECTURE.md — BE BRAND SaaS

**Status: Phase 2 — in progress (2026-12-07). Approved stack, design in review.**
**Source:** approved PRODUCT_REQUIREMENTS.md + Master Execution Prompt. Nothing here is implemented yet.

## 1. Overview

BE BRAND SaaS is a **modular monolith**: one FastAPI backend, one PostgreSQL
database, one React admin web app (Flutter mobile app in a later phase).
One deployable backend serves all organizations (multi-tenant).

Why a monolith, not microservices: a small team, one codebase, and tenant
isolation is far easier to test in one process. Microservices would add
operational cost and cross-service isolation risk with no benefit at this
scale. (Decision D-001 in DECISION_LOG.md.)

## 2. Components

```text
                    ┌─────────────────────┐
                    │  Admin Dashboard    │  React + TypeScript + Vite
                    │  (RTL/LTR)          │  talks to the API only
                    └──────────┬──────────┘
                               │ HTTPS / REST + JSON
                    ┌──────────▼──────────┐
                    │  FastAPI backend    │
                    │  ┌───────────────┐  │
                    │  │ Routers (API) │  │  /api/v1, OpenAPI docs
                    │  ├───────────────┤  │
                    │  │ Services      │  │  business logic, tenant checks
                    │  ├───────────────┤  │
                    │  │ Repositories  │  │  SQLAlchemy 2.0 (async)
                    │  ├───────────────┤  │
                    │  │ Auth / RBAC   │  │  JWT + Argon2id, permissions
                    │  │ Audit log     │  │  append-only record of key ops
                    │  └───────────────┘  │
                    └──────────┬──────────┘
                               │ SQL
                    ┌──────────▼──────────┐
                    │  PostgreSQL         │  one DB, shared schema
                    │  (Alembic)          │  organization_id on every
                    └─────────────────────┘  tenant row
```

Later phases add: background jobs, file storage, notifications, billing.
None of them changes this shape.

## 3. Multi-tenant model (the most dangerous part — designed first)

- **Shared database, shared schema.** Every tenant-owned row carries
  `organization_id` (UUID, NOT NULL, foreign key to `organizations`).
- **The organization never comes from the client.** It is derived from the
  authenticated user's membership (JWT → user → membership → organization).
  An `organization_id` sent by the client in a URL or body is ignored for
  authorization; it is only used as a lookup key after the membership check.
- **Layer 1 — application:** every service function receives the caller's
  organization and filters by it. Every single-resource read verifies
  ownership (resource.organization_id == caller's organization) before
  returning it — this stops IDOR/BOLA (changing an ID in a URL).
- **Layer 2 — database constraints:** composite foreign keys include
  `organization_id`, so a row can never reference another organization's row.
- **Layer 3 — Row-Level Security (defense in depth, Phase 15):** RLS policies
  are IMPLEMENTED (migration `c4d8f2a91b63`, `backend/app/rls.py`) as an
  additional layer on top of layers 1–2 — FORCED on all 16 tenant tables,
  context via `app.current_org_id` / `app.current_user_id` session settings,
  platform sentinel for SUPER_ADMIN operations. RLS is never the only
  isolation layer. Two rules proved by Phase 15 tests: one connection per
  request (an unbound session may switch pooled connections on commit and
  lose the context), and the context clear must be COMMITTED (an
  uncommitted clear is reverted by the close's rollback).
- **Cross-tenant tests are mandatory** (Phase 5): a user in organization A
  must fail to read, update, or delete organization B's data, including via
  search, export, and reports. Any failure blocks release.

## 4. Authentication & authorization

- **Passwords:** Argon2id only. Never stored in plain text, never logged.
- **Tokens:** short-lived JWT access tokens + rotating refresh tokens.
  Refresh tokens are stored hashed server-side and can be revoked (logout,
  password change, admin action). Reuse detection: presenting an
  already-rotated refresh token revokes the whole token family for that user
  and logs a security event.
- **Login protection:** rate limiting on login, no message that reveals
  whether an email/phone is registered (no account enumeration).
- **Authorization:** enforced in the backend on every endpoint via
  permission dependencies (role + resource + ownership). Hiding a button in
  the UI is never a permission. See RBAC_MATRIX.md.
- **Concurrency:** sensitive operations (grades, payments, attendance) use
  transactions and row locking (`SELECT ... FOR UPDATE`) where a race could
  corrupt data — the TOCTOU fix approved in Phase 3A-6.

## 5. Data model (summary)

Full tables, columns, constraints, and indexes: DATABASE_SCHEMA.md.

Core tables: `organizations`, `users`, `organization_memberships`
(user ↔ organization + role), `students`, `groups`, `group_enrollments`,
`attendance_records`, `exams`, `exam_results`, `homework`,
`homework_submissions`, `fees`, `payments`, `audit_logs`,
`refresh_tokens`, `password_resets`.

Conventions: UUID primary keys (no sequential IDs exposed, no enumeration);
`created_at`/`updated_at` on every table; `organization_id` NOT NULL + index
on every tenant table; soft delete (`deleted_at`) only for students and
groups; everything else uses foreign-key restrictions.

## 6. API

- REST + JSON, versioned under `/api/v1`.
- OpenAPI documentation generated from the code (no hand-written spec drift).
- Standard error format, pagination on every list, filtering and search
  parameters, no internal details in error messages.
- Rate limiting on auth endpoints and on expensive operations.

## 7. Frontend

- Admin Dashboard (React + TypeScript strict + Vite + Tailwind + Lucide)
  consumes the API only. It never touches the database and never decides
  permissions — the backend decides, the UI only reflects it.
- RTL (Arabic) first, LTR (English) supported. Responsive (phone/tablet/desktop).

## 8. Technology choices (approved stack — why)

| Choice | Why |
|---|---|
| Python + FastAPI | Approved; async, typed, auto OpenAPI, fast to build and test |
| PostgreSQL | Approved; the only DB that gives us constraints, transactions, RLS, and JSON when needed |
| SQLAlchemy 2.0 (async) + Alembic | Approved; typed ORM, safe migrations, no raw string SQL in handlers |
| JWT + Argon2id | Approved; stateless access, revocable refresh, modern password hashing |
| React + TypeScript strict + Vite | Approved; type safety catches UI/API drift, fast builds |
| Flutter (later) | Approved for mobile when the web MVP is selling |

## 9. GitHub research (Phase 2, 2026-12-07) — no template adopted

Searched GitHub for FastAPI multi-tenant SaaS starters / JWT+RBAC+Alembic
boilerplates. The only results were small, unproven starters (0–3 stars,
recently created, no track record): `kinged007/saas-template`,
`zerexei/fastapi-saas-boilerplate`, `christianavila703/fastapi-saas-kit`,
`AnirudhVermaCoding/secure-multitenant-saas-starter`,
`AkibUllah/saas-starter-kit`, `kemalcalak/Fastapi-Template`,
`plasmacat420/fastapi-production-boilerplate`, `thehimel/fast-auth`.

**Decision (D-003): adopt none of them.** A commercial product handling
student and payment data must not be founded on an unreviewed 0-star
template. The backend is built on the approved stack with established
libraries only, and every isolation/permission rule is tested explicitly.
(One line per the working protocol: no template was downloaded; the research
result is that no suitable template exists, so the foundation is hand-built
from the approved stack.)

## 10. Deployment shape (Phase 16)

Single backend process + PostgreSQL, behind HTTPS. Backups are automated and
restore is tested (a backup file alone is not proof). Monitoring, error
alerting, and a rollback plan are part of launch, not afterthoughts.
