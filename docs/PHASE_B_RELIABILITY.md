# Phase B — Reliability (الموثوقية)

**Date:** 2026-12-09. **Status:** COMPLETE — backend 234/234, frontend 40/40, smoke 11/11, backup/restore proven for real. Awaiting owner approval ("اعتمد") before Phase C.
**Scope (owner decision Dec 9, 01:15 — "كله قبل الإطلاق"):** health endpoint, structured
JSON logs with request_id, Sentry error tracking, PostgreSQL backup + restore (tested for
real). Plus the urgent CI fix for the 4 failing RLS tests (CI run #197).

Every technical term is explained in one line at its first use, per the owner's rule.

---

## 1. Health endpoint (نقطة فحص صحة التطبيق)

- **Health endpoint** — a small URL (`/health`) that answers "is the app alive?" so a
  monitoring tool or a human can check it without logging in.
- `/health` already existed from Phase 3. Phase B verified it on the real running backend
  and extended it with the **app version** (رقم إصدار التطبيق — which build is answering),
  so an operator can see which code is live: `{"status": "ok", "app": "BE BRAND SaaS",
  "version": "0.1.0"}`. `/health/db` is unchanged (`{"status": "ok", "database":
  "connected"}`).
- The version comes from `settings.app_version` (`backend/app/config.py`), not from a
  hard-coded string in the route.

## 2. Structured JSON logs (سجلات منظمة بصيغة JSON)

- **Structured log** — every log line is ONE JSON object (`{"ts": ..., "level": ...,
  "message": ..., ...}`), so a machine can parse it and a log service can search it —
  unlike free-form text lines.
- **request_id** — a unique ID (UUID4, a random 128-bit identifier) generated for every
  HTTP request. The same ID is attached to every log line of that request and returned
  in the `X-Request-ID` response header, so one request's logs can be traced end to end.
  A client may send its own `X-Request-ID` header; the server honors it when present.
- **Middleware** — code that runs around every request (before the route handler and
  after it), here: assigns the request_id and logs one JSON line per request.
- **ContextVar** — a value that is local to the current async task, so concurrent
  requests never see each other's request_id.
- Implementation: `backend/app/logging_config.py` — `JsonFormatter` (one JSON object per
  line), `redact()` + `SENSITIVE_KEYS` (any log field whose key contains `password`,
  `token`, `secret`, `authorization`, `dsn`, … is replaced with `[REDACTED]`), `configure_logging()`
  (routes all app logs through the JSON formatter, silences uvicorn's duplicate access
  log), `RequestIdMiddleware` (assigns the ID, logs `method`/`path`/`status_code`/
  `duration_ms`, returns the ID in the response header; never logs bodies, headers,
  tokens or passwords).
- **Real bug found and fixed in-phase:** the middleware first reset the ContextVar in a
  `finally` block and only then logged — but the formatter reads the request_id from the
  ContextVar at format time, so the log line had NO request_id even though the response
  header echoed it correctly. The log call now happens inside the `try`, before the
  `finally` resets the variable. Proven by a real request: the JSON line now carries
  `"request_id": "trace-123"` when the client sends `X-Request-ID: trace-123`.
- Wiring: `backend/app/main.py` — `configure_logging(settings.log_level)` and
  `RequestIdMiddleware` added after the CORS block so it is outermost.

## 3. Sentry error tracking (تتبع الأخطاء)

- **Sentry** — a service that reports errors to us instantly when they happen in
  production (instead of discovering them from angry users).
- **DSN** — the Sentry project's address/key (a secret) that tells the SDK where to send
  errors. It is read ONLY from the environment variable `SENTRY_DSN`
  (`backend/app/config.py`: `sentry_dsn`, `sentry_environment`, `log_level`); it is
  never in code or Git.
- Implementation: `backend/app/sentry_config.py` — `init_sentry(dsn, environment)` returns
  True/False and never raises; `is_sentry_active()` reports whether reporting is on.
  `backend/app/main.py` calls it at startup. When the DSN is empty/unset, error tracking
  is OFF and the app runs normally (no crash).
- **Verified by running code (sentry-sdk 3.0.2):** `send_default_pii` is NOT a valid
  option in 3.x (raises `TypeError`); `Client.is_active()` returns True unconditionally,
  so the real "is Sentry on" signal is `client.dsn is not None`; `init(dsn='https://
  public@o0.ingest.sentry.io/123')` activates the client; `init(dsn=None)` resets it.
- **A real DSN still does not exist** — the owner has not created a Sentry project.
  The wiring is proven with a dummy DSN (tests below), but live error reporting is NOT
  claimed until a real DSN is set and a test error is seen in Sentry. The owner needs
  to create a free Sentry project (or the parent sets it up via browser) and put its DSN
  in `SENTRY_DSN`.

## 4. PostgreSQL backup + restore (نسخ احتياطي واسترجاع)

- **pg_dump / pg_restore** — PostgreSQL's own tools: `pg_dump` writes the whole database
  (schema + data) into one archive file; `pg_restore` loads it back into a database.
- **Backup script:** `scripts/backup.sh [out-dir]` — dumps `DATABASE_URL` (from
  `backend/.env`, never printed) in custom format (`-Fc`, compressed) to
  `backups/bebrand-YYYYMMDD-HHMMSS.dump`, then verifies the archive with `pg_restore -l`.
- **Restore script:** `scripts/restore.sh <dump-file> [target-db]` — restores into a
  SEPARATE database (default `bebrand_restore_test`), never the dev database; creates
  the target when missing (with a clear superuser one-liner when the app user cannot,
  because it has no CREATEDB privilege); re-enables FORCE RLS (below); verifies table
  and row counts source-vs-restored and exits non-zero on any mismatch.
- **Two real problems found and fixed while testing the restore:**
  1. **FORCE RLS blocks pg_dump.** `FORCE ROW LEVEL SECURITY` (حماية مستوى الصف المفروضة
     — even the table owner cannot bypass it) makes `pg_dump` refuse to copy a table
     ("query would be affected by row-level security policy"). `SET row_security = off`
     does NOT help the owner — verified: the SET succeeds but the SELECT still fails.
     The backup script therefore lifts FORCE on the 16 tenant tables for the duration
     of the dump and re-enables it immediately after, guarded by a `trap` so FORCE is
     restored even if `pg_dump` fails or the script is interrupted. While FORCE is off,
     the app layer (Layer 1 scoping + Layer 2 composite FKs) still enforces tenant
     isolation — RLS is defense-in-depth, not the only layer. Production alternative
     (documented): a dedicated backup role with `BYPASSRLS` (a privilege that lets a
     role bypass row-level security).
  2. **The dump does not preserve FORCE.** Because FORCE was lifted at dump time, the
     restored database had RLS enabled but 0 of 16 tables FORCED — the owner would
     then bypass RLS there. The restore script now re-enables FORCE on every
     RLS-enabled table after `pg_restore` (verified: 16/16 FORCED after restore).
  3. **Verification must use the platform sentinel.** With FORCE on, the owner reading
     a tenant table with no org context sees 0 rows — so a naive count comparison
     proves nothing. The verification sets the platform sentinel (`app.current_org_id`
     = all-zero UUID) so RLS lets the owner see every org's rows on both sides.
  4. **SIGPIPE in the verification pipe:** piping `pg_restore -l` straight into
     `head -5` killed pg_restore with SIGPIPE (exit 141) once head closed the pipe,
     failing the script even though the backup succeeded. The listing is now captured
     into a variable first, then printed.
- **Real backup/restore evidence (2026-12-09, 00:32 Cairo):**
  - `scripts/backup.sh` → `backups/bebrand-20261209-003240.dump` (92K, 223 TOC entries,
    "FORCE RLS re-enabled on all tables", "backup OK").
  - `scripts/restore.sh backups/bebrand-20261209-003240.dump bebrand_restore_test` →
    `pg_restore exit code: 0`, `tables with FORCE RLS in bebrand_restore_test: 16`,
    verification: `tables: source=23 restored=23`, `users: 4=4`, `organizations: 1=1`,
    `students: 3=3`, `groups: 1=1`, `attendance_records: 6=6`, `exams: 1=1`, `fees: 1=1`,
    `payments: 1=1` → `restore OK: bebrand_restore_test matches bebrand (23 tables,
    16 with FORCE RLS)`.
  - The source database still has 16 FORCE tables after the backup (verified by query).
  - The dump file is git-ignored (`backups/` added to `.gitignore`) — database dumps
    contain real data and must never be committed.
  - The first (failed) backup attempt's partial file was deleted.

## 5. Urgent fix: RLS tests in CI (CI run #197)

- **The problem:** CI run #197 (head `f1c5921c`) failed — 4 tests in
  `tests/test_rls.py` failed (222 passed). Locally all 226 passed. The 4 tests prove RLS
  (row-level security — the database itself hiding one org's rows from another org)
  prevents cross-org reads.
- **Root cause (verified):** the CI database user is a **superuser** (the POSTGRES_USER
  in the postgres:16 Docker image is a superuser), and a PostgreSQL superuser bypasses
  RLS even with FORCE ROW LEVEL SECURITY on. Locally `bebrand` is NOT a superuser
  (`rolsuper=f`, `rolbypassrls=f`), so RLS is enforced and the tests pass. This is a
  test-environment problem, not a bug in the RLS policies themselves.
- **The fix:** `backend/tests/conftest.py` gained a session fixture `_rls_test_role_url`
  that ensures a dedicated non-superuser role exists (`bebrand_rls_test`, NOSUPERUSER /
  NOBYPASSRLS), grants it SELECT on all tables, and returns its connection URL (or
  None → the tests skip with a clear message). `backend/tests/test_rls.py` gained an
  `rls_session` fixture (AsyncSession as that role) and 5 tests now assert visibility
  through it: `test_direct_sql_respects_org_context`,
  `test_direct_sql_no_context_sees_nothing`, `test_direct_sql_platform_sentinel_sees_all`,
  `test_simulated_app_bug_still_isolated`, `test_user_context_exposes_only_own_memberships`.
  The RLS tests now prove RLS applies to an ordinary user, exactly like the production
  app user.
- **Also fixed in conftest (found while investigating):** the bootstrap test
  (`test_bootstrap_first_super_admin`) failed on a second full run because leftover data
  in `bebrand_test` (a SUPER_ADMIN from an earlier run killed mid-way) survived between
  runs. `_migrated_test_db` now drops all tables before applying migrations, so every
  run starts clean.
- **CI still needs confirmation:** the fix is proven locally (see test counts); the CI
  run after this push must be checked by the parent — a green CI run is the final proof
  the RLS tests pass as a non-superuser in CI. No RLS policy was changed, and
  `.github/workflows/ci.yml` was NOT touched (the parent owns it via browser).
- **Out-of-band setup (one-time, cluster-wide, survives DB drops):** locally `bebrand`
  has no CREATEROLE, so the role was created once by a superuser:
  `sudo -u postgres psql -d bebrand_test -c "DO $$ BEGIN IF NOT EXISTS (SELECT FROM
  pg_roles WHERE rolname='bebrand_rls_test') THEN CREATE ROLE bebrand_rls_test LOGIN
  PASSWORD 'rls-test-only' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS; END IF; END
  $$;"` — in CI the connecting user IS a superuser, so the fixture creates the role
  itself there.

## 6. Files changed

| File | Change |
|---|---|
| `backend/app/logging_config.py` | NEW — JsonFormatter, redact/SENSITIVE_KEYS, request_id_var, configure_logging, RequestIdMiddleware (incl. the log-before-reset fix) |
| `backend/app/sentry_config.py` | NEW — init_sentry / is_sentry_active |
| `backend/app/config.py` | + `app_version`, `sentry_dsn`, `sentry_environment`, `log_level` |
| `backend/app/main.py` | Wiring: configure_logging, init_sentry, RequestIdMiddleware; /health now returns version |
| `backend/requirements.txt` | + `sentry-sdk==3.0.2`, `urllib3==2.8.0` |
| `backend/.env.example` | + `SENTRY_DSN=`, `SENTRY_ENVIRONMENT=development`, `LOG_LEVEL=INFO` (placeholders only) |
| `scripts/backup.sh` | NEW — pg_dump backup with FORCE-RLS handling + archive verification |
| `scripts/restore.sh` | NEW — pg_restore into a separate DB + FORCE re-enable + sentinel verification |
| `backend/tests/test_reliability.py` | NEW — 8 Phase B tests (health, JSON logs + request_id, no secrets in logs, Sentry off/on, backup/restore round-trip) |
| `backend/tests/test_health.py` | /health expectation updated to include `version` |
| `backend/tests/conftest.py` | Clean-before-migrate (bootstrap fix) + `_rls_test_role_url` fixture |
| `backend/tests/test_rls.py` | `rls_session` fixture + 5 tests via the non-superuser role |
| `.gitignore` | + `backups/` (dumps must never be committed) |
| `docs/PHASE_B_RELIABILITY.md` | This document |
| `PROJECT_STATUS.md` | Phase B row + current-phase line |

No database schema change was needed (no Alembic migration for Phase B).

## 7. Tests — real results

- **Backend pytest:** **234/234 passed, 0 failed** (226 baseline + 8 new Phase B
  tests), in 6m 38s on real PostgreSQL. The RLS tests run through the
  non-superuser role. (One failure was found and fixed during the final run: the
  two log-capture tests failed in the full suite only — Alembic's migration
  commands in test_db.py call `logging.config.fileConfig`, whose default
  `disable_existing_loggers=True` sets `disabled=True` on the "bebrand.http"
  logger mid-suite, so the test handler captured nothing. The test helper now
  re-enables the logger while capturing; the real server was never affected —
  its smoke check proves the JSON lines are emitted.)
- **Frontend Vitest:** 40/40 passed (5 files), `tsc` clean, `npm run build` passes
  (315.99 kB JS, gzip 85.83 kB — unchanged from baseline).
- **Smoke check:** **11/11 passed** on the real running backend (port 8001, dev DB,
  script `/tmp/smoke_phaseb.py`): /health + version, /health/db, X-Request-ID
  present + honoured, demo-owner login, GET /auth/me, JSON log lines with
  request_id, no password/token in logs, boots with no SENTRY_DSN.
- **Sentry:** app boots and serves requests with the DSN unset (OFF) and with a dummy
  DSN set (ON) — proven by `test_sentry_off_without_dsn` and
  `test_sentry_on_with_dummy_dsn`.
- **Backup/restore:** proven by the real round-trip in §4 and by
  `test_backup_and_restore_round_trip` (dumps the test DB, restores into
  `bebrand_restore_test`, compares row counts with the platform sentinel).

## 8. Open items / what still needs the owner

- **A real Sentry DSN:** the owner has not created a Sentry project. Create a free
  Sentry project and put its DSN in `SENTRY_DSN` — until then, live error reporting
  is NOT active (by design, the app runs fine without it).
- **CI confirmation:** after this push, the parent must check the CI run — the RLS
  fix is proven locally, but only a green CI run proves it in CI.
- **Next step:** stop here and wait for the owner's "اعتمد" before Phase C (Security).
