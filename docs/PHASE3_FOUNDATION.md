# PHASE 3 — Foundation: real results (2026-12-07)

**Status: COMPLETE — awaiting owner approval to start Phase 4.**
Phase 2 was approved by the owner on 2026-12-07; Phase 3 started the same day.
No Phase 4 work (auth endpoints) was started.

## 1. PostgreSQL — installed and verified

- `sudo apt-get install -y postgresql postgresql-contrib`
- Version: **PostgreSQL 16.15** (Ubuntu 16.15-0ubuntu0.24.04.1), cluster `16/main`,
  online on port `5432` (`pg_lsclusters` shows `online`).
- Dev database `bebrand` + test database `bebrand_test`, both owned by user
  `bebrand`; `citext` extension created in both.
- Credentials live only in `backend/.env` (git-ignored, `chmod 600`) and in
  environment variables. **No password is in Git or in this document.**
- Verified with a real connection:
  `psql -h localhost -U bebrand -d bebrand` →
  `connection-ok|bebrand|bebrand`; test DB → `test-db-ok|bebrand_test`.

## 2. Backend structure

```
backend/
  app/
    __init__.py
    config.py      # pydantic-settings; everything from env / .env
    db.py          # async SQLAlchemy 2.0 engine + session factory
    main.py        # FastAPI app; /health and /health/db
    models.py      # all 17 tables (see §3)
  alembic/
    env.py         # async env; URL from app.config, never from alembic.ini
    versions/de01f7c135e7_create_all_phase_3_foundation_tables.py
  tests/
    conftest.py    # forces DATABASE_URL to bebrand_test; migrates, then drops
    test_health.py
    test_db.py
    test_money.py
    test_tenant_isolation.py
  requirements.txt # pinned (pip freeze)
  pytest.ini       # asyncio_mode=auto, session-scoped event loop
  .env.example     # placeholders only
  .env             # real values — git-ignored, NOT pushed
  venv/            # git-ignored, NOT pushed
```

Pinned versions (pip freeze, 2026-12-07): fastapi 0.165.2, uvicorn 0.55.0,
SQLAlchemy 2.1.10, alembic 1.20.1, asyncpg 0.32.0, greenlet 3.5.6,
pydantic 2.14.4, pydantic-settings, pytest 9.2.0, pytest-asyncio 1.5.0,
httpx 0.29.0, anyio 4.16.0, starlette 1.10.0.

## 3. Models + migration (Phase 2 schema, implemented)

`app/models.py` implements all 17 tables from `docs/DATABASE_SCHEMA.md`:
organizations, users, organization_memberships, students, guardian_links,
groups, group_enrollments, attendance_records, exams, exam_results,
homework, homework_submissions, fees, payments, audit_logs,
refresh_tokens, password_resets.

Phase 2 merged decisions implemented in the models:
- Money is `Integer` (piasters): `fees.amount`, `payments.amount`.
- Payments append-only (no UPDATE/DELETE code path in the app); correction =
  a new row with negative amount + `reversal_of`.
- Composite FKs include `organization_id` (e.g. `group_enrollments` references
  `groups(id, organization_id)` and `students(id, organization_id)`); every
  tenant table carries `UNIQUE (id, organization_id)`.
- `refresh_tokens` has `replaced_by` / `rotated_at` (reuse detection, Phase 4).
- `guardian_links` table for parent↔student links.
- All timestamps are `TIMESTAMPTZ` (`DateTime(timezone=True)`).

First migration: **revision `de01f7c135e7`** (`alembic revision --autogenerate`).
It also runs `CREATE EXTENSION IF NOT EXISTS citext` first (needed for
`users.email CITEXT` on a fresh database, e.g. CI).

Applied with `alembic upgrade head` against the real dev DB; `alembic current`
→ `de01f7c135e7 (head)`. Verified with psql `\dt`: **18 tables**
(17 app tables + `alembic_version`). Verified directly:
`payments.amount` → `integer`; `group_enrollments` has FKs
`group_enrollments_group_id_organization_id_fkey` and
`group_enrollments_student_id_organization_id_fkey`.

## 4. Tests — real results

Command: `cd backend && ./venv/bin/python -m pytest -v`

**Result: 10 passed, 0 failed (1.18s).**

| Test | What it proves |
|---|---|
| test_db_connection | Real `SELECT 1` against PostgreSQL |
| test_all_tables_exist_after_migration | All 17 tables exist after `upgrade head` |
| test_migration_downgrade_and_upgrade | `downgrade base` removes all tables; `upgrade head` recreates them |
| test_health_returns_ok | `GET /health` → 200 `{"status":"ok","app":"BE BRAND SaaS"}` |
| test_health_db_returns_connected | `GET /health/db` → 200, real DB query inside |
| test_money_columns_are_integer | `fees.amount` and `payments.amount` are `integer` in information_schema |
| test_fractional_amount_rejected_by_database | Raw `INSERT ... amount=150.5` is rejected by PostgreSQL (DBAPIError); nothing stored |
| test_payment_and_reversal_sum_to_zero | Payment 15000 + reversal −15000 (with `reversal_of`) sums to 0 |
| test_org_scoped_query_returns_no_other_org_rows | Query scoped to org A returns only org A students |
| test_cross_org_enrollment_rejected_by_composite_fk | Enrollment with org A group + org B student → `IntegrityError` from the DB |

Tests run against the **real PostgreSQL test database** (`bebrand_test`),
migrated with the real Alembic migration — not SQLite, not mocks.

### Failures found and fixed during development (not hidden)

1. First run: **6 failed, 4 passed** — `RuntimeError: ... attached to a
   different loop`. Cause: pytest-asyncio created a new event loop per test,
   but asyncpg connections are bound to the loop that created them.
   Fix: session-scoped event loop in `pytest.ini`
   (`asyncio_default_test_loop_scope = session`), httpx `AsyncClient` with
   ASGI transport instead of `TestClient` (its portal loop broke the shared
   engine), and alembic commands run in a worker thread in the migration test.
2. `test_fractional_amount_rejected_by_database` first failed with
   `DID NOT RAISE`: the ORM's `Integer` type coerces `150.5 → 150`
   client-side. Fix: the test now uses raw SQL, which proves the **column**
   rejects fractional values. Noted here so the behavior is explicit.

## 5. App smoke test (real HTTP)

Started `uvicorn app.main:app` on 127.0.0.1:8123 and curled it:
- `GET /health` → `{"status":"ok","app":"BE BRAND SaaS"}`
- `GET /health/db` → `{"status":"ok","database":"connected"}`

## 6. CI

`.github/workflows/ci.yml` added: on push/PR to `main`, runs pytest on
Python 3.12 with a `postgres:16` service (database `bebrand_test`).
The workflow file is in the repo; the first run happens on push to GitHub
(the run itself cannot be observed from this machine — its result must be
checked on GitHub after the push).

Note: the workflow contains a throwaway CI-only password (`bebrand-ci`) for
the ephemeral Postgres service container. It is not a real credential: the
container lives only for the CI run and is unreachable from outside.

## 7. What is NOT done / NOT verified

- No auth endpoints (Phase 4): no login, JWT, Argon2id, or RBAC enforcement
  yet — `password_hash` is only a column.
- No RLS policies yet (Phase 15 defense-in-depth, per D-006).
- No lint/type-check in CI yet (ruff/mypy are in TEST_STRATEGY but not wired;
  CI currently runs pytest only).
- No admin dashboard, no Flutter app (later phases).
- The CI run result on GitHub is not yet observed (see §6).
