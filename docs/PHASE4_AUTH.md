# PHASE4_AUTH.md — BE BRAND SaaS, Phase 4: Authentication & Authorization

**Date:** Tue 2026-12-08 (EET)
**Status:** COMPLETE — implemented, tested on real PostgreSQL, pushed to GitHub.
**Owner approval to start:** Dec 7, 23:59 (after Phase 3 fully verified).

Implements the Phase 2 design exactly (no invented design):
- `docs/RBAC_MATRIX.md` — roles, hard rules (incl. rule 5: time-limited
  SUPER_ADMIN support mode; rule 6: no self role escalation).
- `docs/SECURITY_REQUIREMENTS.md` — SEC-AUTH-01..08, SEC-AUTHZ-01..06,
  SEC-API-01/02/04, SEC-DATA-05/06/07/08, SEC-LOG-01/02.
- `docs/API_SPECIFICATION.md` §1 (error envelope, 401/403/404/422),
  §2 (auth endpoints), §3 (auth first, then authorize; org from the caller's
  membership, never from the request).

## 1. What was implemented

### Auth primitives — `backend/app/security.py` (new)
- Argon2id password hashing (SEC-AUTH-01): time_cost=3, memory_cost=65536
  (64 MiB), parallelism=4 — from config, never hard-coded weak values.
- JWT access tokens (SEC-AUTH-02): HS256, 15-minute expiry, `type: "access"`,
  unique `jti` per token; secret from `JWT_SECRET_KEY` env (dev placeholder
  only in code; real random secret in local `backend/.env`, git-ignored).
- Refresh tokens (SEC-AUTH-03): raw token returned once (`secrets.token_urlsafe(48)`),
  only its SHA-256 hash stored; 30-day expiry.
- Password policy (SEC-AUTH-07): length >= 10 + denylist of commonly breached
  passwords.
- Login rate limiting / temporary lockout (SEC-AUTH-04): in-memory, per
  account (5 failures → 15 min lock) and per IP (20 failures → 15 min lock).

### Audit log — `backend/app/audit.py` (new)
- Append-only helper (SEC-DATA-05). Details never contain passwords, tokens,
  or secrets (SEC-LOG-02).

### Auth service + RBAC — `backend/app/auth.py` (new)
- `register_user`: bootstrap first SUPER_ADMIN (unauthenticated, only when
  none exists); SUPER_ADMIN creates anyone; ORG_OWNER/ADMIN create members
  inside their OWN organization only, with an organization role (never
  SUPER_ADMIN). Duplicate email → 409.
- `authenticate`: generic failure for unknown user / wrong password / inactive
  (SEC-AUTH-05); a dummy Argon2id verification keeps the timing uniform.
- `issue_tokens` / `refresh_tokens` / `revoke_refresh_token` /
  `revoke_all_sessions`: rotation on every use; presenting an already-rotated
  token is reuse (SEC-AUTH-08) — the whole token family (rotation chain,
  walked both ways via `replaced_by`) is revoked and a security event
  `auth.refresh_token_reuse` is logged.
- `request_password_reset` / `confirm_password_reset`: single-use,
  1-hour, hashed tokens (SEC-AUTH-06); confirm revokes all sessions
  (SEC-AUTH-03). The endpoint always answers the same way (SEC-AUTH-05).
- Support mode (RBAC rule 5, D-008): `grant_support` / `revoke_support` /
  `is_support_active` / `support_status` — recorded in `audit_logs` with
  start/end (max 480 minutes), auto-expiring, never open-ended. No separate
  table: the schema doc records support in audit_logs, so no migration.
- FastAPI dependencies: `get_current_user` (Bearer JWT), `require_super_admin`,
  `require_org_access` (membership + role, generic 403), `require_org_role`
  factory for path-based org endpoints (Phase 5+).

### Endpoints — `backend/app/routers/auth.py` (new), mounted at `/api/v1`
| Method | Path | Who |
|---|---|---|
| POST | `/auth/register` | bootstrap / SUPER_ADMIN / ORG_OWNER, ADMIN (own org) |
| POST | `/auth/login` | public (rate-limited) |
| POST | `/auth/refresh` | valid refresh token |
| POST | `/auth/logout` | any refresh token (always 200) |
| POST | `/auth/password-reset/request` | public (generic response) |
| POST | `/auth/password-reset/confirm` | valid reset token |
| GET | `/auth/me` | authenticated |
| POST | `/auth/support/grant` | SUPER_ADMIN |
| POST | `/auth/support/revoke` | SUPER_ADMIN |
| GET | `/auth/support/status?organization_id=` | SUPER_ADMIN |

### Error envelope — `backend/app/errors.py` (new) + `backend/app/main.py`
- Every error is `{"error": {"code": ..., "message": ...}}` (SEC-API-04).
  401 `unauthorized`, 403 `forbidden`, 404 `not_found`, 422
  `validation_error` (with field-level details), 429 `rate_limited`.

### Config — `backend/app/config.py`
- `jwt_secret_key`, `access_token_expire_minutes=15`,
  `refresh_token_expire_days=30`, `password_reset_expire_minutes=60`,
  Argon2 parameters, lockout thresholds, `support_max_duration_minutes=480`.
- `backend/.env` gained a real random `JWT_SECRET_KEY` (git-ignored, mode
  600 — never committed). `backend/.env.example` gained the placeholder.

### Dependencies — `backend/requirements.txt`
- Added `argon2-cffi==25.1.0`, `argon2-cffi-bindings==26.2.0`,
  `cffi==2.1.1`, `PyJWT==2.10.1` (installed in `backend/venv`).

### Schema
- **No Alembic migration needed.** `refresh_tokens` (with `replaced_by` /
  `rotated_at`), `password_resets`, `audit_logs`, `users`,
  `organization_memberships` already exist from Phase 3 migration
  `de01f7c135e7`. Verified: dev DB has 18 tables after `alembic upgrade head`.

## 2. What was tested

- `pytest -v` on real PostgreSQL (`bebrand_test`, migrated schema):
  **40 passed, 0 failed** (10 Phase 3 + 30 new Phase 4).
- New tests: `backend/tests/test_auth.py` (21 tests) and
  `backend/tests/test_rbac.py` (9 tests), plus `backend/tests/helpers.py`
  (seeding helpers, real Argon2id hashes, no mocks).
- Coverage: bootstrap + registration rules (weak/common password 422,
  duplicate 409, teacher 403, cross-org 403, super-admin creation 403);
  login success/wrong password/unknown user (identical 401 message),
  inactive user 401; expired access token 401; refresh token as bearer 401;
  refresh rotation (old refresh dead, new works); reuse detection (family
  revoked + audit event); logout revokes; password reset (generic request,
  full flow, single-use, expiry, session revocation); login lockout (5
  failures → 429 even with the correct password); support grant/revoke/
  status, grant rules (non-admin 403, >max duration 422, missing org 404),
  expired grant inactive; RBAC service-level (matching role, wrong role,
  cross-org, non-member, super-admin default deny, support access);
  error-envelope shapes; no password hash in responses.
- Real HTTP smoke test (uvicorn, port 8123): `/health` ok; login unknown
  user → 401 envelope; `/me` without token → 401; bootstrap register → 201.
  Smoke-test user deleted from the dev DB afterwards (0 users left).

## 3. Environment incidents (real, found and fixed during this phase)

1. **PostgreSQL cluster down after a VM replacement** (Dec 8, ~00:02):
   `pg_isready` → no response; cluster `16/main` was `down`. Fixed with
   `pg_ctlcluster 16 main start`. Then the databases were gone (fresh data
   directory): recreated role `bebrand` + databases `bebrand` /
   `bebrand_test` + `citext` extension from `backend/.env` credentials
   (never printed), re-applied `alembic upgrade head`, tests re-passed.
2. **Second VM replacement mid-run** (Dec 8, ~00:07): `pg_isready` →
   command not found (PostgreSQL binaries gone); `apt-get` was locked by
   another process (pid 812). Waited, re-ran the install (package was
   already newest), cluster existed but down; started it, recreated the
   role + databases + `citext` again, re-applied the migration, tests
   re-passed 40/40. Lesson (again): apt-installed PostgreSQL does not
   survive a VM replacement; the durable dev DB home is still an open
   Phase 4+ consideration.
3. **Two real test failures found and fixed during development** (not hidden):
   - Access tokens issued in the same second were identical (same claims).
     Fix: unique `jti` per access token in `security.py`.
   - `test_refresh_rotation` presented the old refresh token after rotation
     and expected a plain 401 — but presenting a rotated token IS reuse and
     correctly revokes the whole family. Fix: the test (not the code) —
     rotation is verified by chaining forward; reuse is covered by its own
     test.
4. **Dev DB migration looked applied but was not** (smoke test returned 500
   `relation "users" does not exist`): the `alembic upgrade head` output had
   been piped through `tail -1`, which masked the failure. Fix: re-ran
   `alembic upgrade head` without the pipe (18 tables verified), smoke test
   passed. Lesson: never pipe a migration command through `tail` when
   verifying.

## 4. Files created / modified

Created: `backend/app/security.py`, `backend/app/audit.py`,
`backend/app/errors.py`, `backend/app/auth.py`,
`backend/app/routers/__init__.py`, `backend/app/routers/auth.py`,
`backend/tests/helpers.py`, `backend/tests/test_auth.py`,
`backend/tests/test_rbac.py`, `docs/PHASE4_AUTH.md`.
Modified: `backend/app/config.py`, `backend/app/main.py`,
`backend/requirements.txt`, `backend/.env.example`, `PROJECT_STATUS.md`.
NOT pushed (git-ignored, never in Git): `backend/.env` (gained a real
random `JWT_SECRET_KEY`).

## 5. Next step

Phase 5 — Organization & Tenant Isolation (organizations CRUD, members,
tenant-isolation enforcement on the new endpoints). Needs owner approval
to start (phase gates).
