# TEST_STRATEGY.md — BE BRAND SaaS

**Status: Phase 2 — design (2026-12-07). Test suites are built per phase from Phase 3 onward; results are recorded in TEST_RESULTS.md with real numbers only.**

## 1. Principles

- A feature is not complete until its tests pass **and** its negative cases
  (wrong role, wrong organization, bad data, duplicate submission) are tested.
- Tests run against a real PostgreSQL database (not SQLite, not mocks) for
  anything touching persistence, because SQLite hides Postgres behavior.
- No test is deleted or disabled to make a build pass. A failing test is a
  defect, recorded in KNOWN_ISSUES.md.
- Anything not tested is written as **NOT VERIFIED** — never described as
  working.

## 2. Test levels

| Level | Tool | What it proves |
|---|---|---|
| Unit | pytest | Pure logic (calculations, validation, permission helpers) in isolation |
| Integration | pytest + FastAPI TestClient + real Postgres | Routers + services + DB together, including transactions and rollbacks |
| API | pytest + httpx (ASGI) | Full HTTP behavior: status codes, error envelope, pagination, auth headers |
| Permission | pytest (role × endpoint matrix) | Every role on every sensitive endpoint, allowed and denied |
| Tenant isolation | pytest (two organizations) | Org A cannot read/update/delete org B data — via API, search, export, reports |
| Database | pytest + Alembic | Migrations apply cleanly up and down; constraints reject bad data |
| Security | pytest + manual checklist | Injection, enumeration, mass assignment, upload abuse (per THREAT_MODEL.md) |
| UI | Vitest + React Testing Library (Phase 10) | Dashboard renders real API data; loading/empty/error states; no mock data in the final UI |

## 3. Mandatory test cases (the release blockers)

**Tenant isolation (must all pass):**
1. User in org A requests a student/group/exam/fee of org B by ID → `403`.
2. User in org A lists students with a search term matching org B → org B rows absent.
3. User in org A exports students → file contains only org A rows.
4. User in org A requests org B's report → `403`.
5. Teacher 1 requests teacher 2's group inside the same org → `403`.
6. Parent requests another parent's child → `403`.

**Permissions (must all pass):**
- Every endpoint × every role, allowed and denied, per RBAC_MATRIX.md.
- Role escalation attempt (client sends `role: SUPER_ADMIN` in a body) → ignored/rejected.
- `organization_id` sent by the client is ignored for authorization.

**Data integrity (must all pass):**
- Duplicate student enrollment in a group → rejected (unique constraint).
- Double attendance for the same student/session → rejected.
- Duplicate payment submission with the same idempotency key → one payment only.
- Grade above the exam total → rejected.
- Failed multi-row operation (e.g., bulk grade entry with one bad row) → full rollback, no partial data.
- Deleting a group that still has students → blocked.
- Import file with mixed valid/invalid rows → valid rows import, invalid rows reported, no partial corruption.

**Concurrency:**
- Two simultaneous payments on the same fee → exactly one wins per idempotency key; totals stay consistent (row locking).

## 4. Tooling & CI

- Backend: pytest, pytest-asyncio, httpx, TestClient, coverage (target ≥ 80%
  on services/auth; 100% on tenant-isolation and permission tests).
- Frontend: Vitest + React Testing Library (Phase 10).
- CI (Phase 3): GitHub Actions — lint (ruff), type check (mypy strict for the
  backend; `tsc --strict` for the dashboard), tests on every push, dependency
  vulnerability scan. A red CI blocks merging.
- Test data: factories/fixtures only; never production data, never real
  student data in tests.

## 5. Reporting

- After every phase, TEST_RESULTS.md records: tests run, passed, failed,
  skipped, and the actual failures with their fixes. A phase with failing
  tests cannot be marked PASSED.
