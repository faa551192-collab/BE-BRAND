# PHASE C — Security

**Date:** 2026-12-09
**Status:** COMPLETE (local only — NOT pushed; owner decision: no pushes until he says "ابعت")
**Tests:** backend **242/242** pytest pass (234 baseline + 8 new), frontend **40/40** Vitest pass, `tsc` clean, `npm run build` passes (315.99 kB JS / 85.83 kB gzip, unchanged), smoke check **10/10** on real HTTP (port 8001).

Terms, one line each at first use:
- **Rate limiting (حد المعدل):** refusing a client that sends too many requests in a short time, so one abuser cannot flood the API.
- **Lockout (قفل مؤقت):** blocking an account (or IP) for a while after too many failed logins.
- **Security headers (ترويسات أمان):** extra response headers that make browsers refuse common attacks (framing, MIME sniffing).
- **CORS (مشاركة الموارد عبر المصادر):** the browser rule that decides which websites may call the API from a page.
- **pip-audit / npm audit:** tools that check installed libraries against public lists of known vulnerabilities.
- **gitleaks:** a tool that scans files for accidentally committed secrets (keys, passwords, tokens).
- **HSTS:** a header telling browsers to only ever use HTTPS for this site.

## 1) What was done

### Rate limiting — login + API (SEC-API-05)
- **Login lockout already existed** (Phase 4, SEC-AUTH-04) and was verified, not duplicated: 5 failed logins per account / 20 per IP → 429 for 15 minutes, same generic error whether the account exists or not.
- **Gap fixed — lockout audit:** a lockout now writes an append-only audit row (`auth.login_locked`, details only say which counter tripped — `account` or `ip`; no email or IP is stored) before refusing. (`backend/app/routers/auth.py`)
- **Gap fixed — general API rate limiting:** new per-IP fixed-window limiter, 600 requests / 60 seconds per IP by default (configurable: `API_RATE_LIMIT_PER_MINUTE`, `API_RATE_LIMIT_WINDOW_SECONDS` in `app/config.py`). Over the limit the API answers 429 with the standard error envelope + a `Retry-After` header. `/health` and `/health/db` are exempt (a health check must never be limited) and so are `OPTIONS` preflights (they carry no auth and do no work; limiting them would break legitimate CORS flows). Single-process only — a multi-instance deployment needs a shared store (Redis, Phase D). (`backend/app/security.py`, `backend/app/rate_limit.py`, wired in `backend/app/main.py`)
- The six heavy operations keep their own per-user 60/min limiter (Phase 15, D-02).

### Security headers + CORS (SEC-API-06)
- New `SecurityHeadersMiddleware` (outermost middleware, so it covers every response including 429s and CORS preflights): `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` (the API serves JSON only), HSTS on HTTPS only. `/docs`, `/redoc`, `/openapi.json` are exempt from CSP (Swagger UI needs its assets). The `Server` header is deleted by the middleware — but uvicorn itself adds `Server: uvicorn` after the app returns, so the server must be started with `server_header=False` for it to really disappear (done in the smoke runner; noted for deployment). (`backend/app/security_headers.py`)
- **CORS verified, not changed:** allowed origins come only from the `CORS_ALLOW_ORIGINS` env var (empty = no cross-origin access; never `"*"`). Smoke-proven: an allowed origin gets `Access-Control-Allow-Origin`, a disallowed origin gets nothing.

### Vulnerability + secret scans
- **pip-audit** (backend): 22 findings, all in **PyJWT 2.10.1** (incl. CVE-2026-32597, CVE-2026-48522/23/24/25/26, CVE-2026-101917/18, CVE-2026-102267/68/69/70/71/74/75). **Fixed: PyJWT upgraded 2.10.1 → 2.15.0** in `backend/requirements.txt` (and in the venv); re-run of pip-audit: **0 vulnerabilities**. All other pinned deps were clean.
- **npm audit** (frontend): **could NOT run** — the sandbox egress proxy blocks the npm audit endpoint (`403 policy_denied` on `POST /-/npm/v1/security/audits/quick`). Reported plainly, not faked. Frontend direct deps are all recent (React 18.3.1, Vite 6.0.3, Tailwind 4, TypeScript 5.7.2, Vitest 3.2.4). **Open item:** run `npm audit` on a machine with direct internet (or in CI) before launch.
- **gitleaks 8.28.0** (secret scan over the whole working tree): 2 findings, both explained, neither a leak in Git:
  1. `backend/.env` line 3 (`JWT_SECRET_KEY`) — the local dev `.env`, gitignored (`.gitignore` lines 7–8) and never pushed. Not in the repo.
  2. `backend/tests/helpers.py` line 15 (`STRONG_PASSWORD`) — a test-only password (the well-known xkcd example) used only for accounts in the ephemeral test database. Not a real credential.
  No secret is in the repo. No history rewrite was needed (and none was done).

### Cross-organization API isolation
- New `backend/tests/test_cross_org_api.py` (4 tests): org A's owner calling the API for org B's student / group / exam / fee is refused (403 or 404 — the API never confirms the other org's data exists) and org B's data is unchanged; org A's list endpoints never return org B's rows. This complements the DB-level tests (`test_tenant_isolation.py`) and the RLS tests.

### CI #213 fix (done inside Phase C, per parent instruction)
- CI run #213 (Phase B head `23394fe6`) failed on exactly one test: `test_backup_and_restore_round_trip` — `PermissionError`, because `scripts/backup.sh` is not executable on GitHub (files uploaded via the API lose the executable bit). The frontend job passed (40/40) and the 4 RLS tests now pass in CI (the Phase B fix works).
- **Fix:** the test now invokes the scripts through `bash` (`bash scripts/backup.sh`, `bash scripts/restore.sh`), which works with or without the +x bit. Verified locally: `1 passed in 6.90s`. The scripts were also `chmod +x` locally; the durable fix is the `bash` invocation, and the Phase C doc notes operators should run them via `bash` (or set +x after checkout).

## 2) What was tested (real evidence)
- **Backend pytest (full suite): 242/242 pass, 0 fail** in 7m 17s on real PostgreSQL (234 baseline + 8 new: 4 in `test_security_phase_c.py`, 4 in `test_cross_org_api.py`).
- **Frontend: 40/40 Vitest pass**, `tsc` clean, `npm run build` passes (315.99 kB JS / 85.83 kB gzip — unchanged, no frontend code changed).
- **Smoke check 10/10 on real HTTP** (port 8001, script `workspace/be-brand-platform/smoke_phase_c.py`, server started with `CORS_ALLOW_ORIGINS=https://allowed.example`, `API_RATE_LIMIT_PER_MINUTE=5`, `server_header=False`): health 200 + version; all four security headers present; `Server` header absent; CORS allowed origin gets the header, disallowed origin gets none; 6th request 429 with `Retry-After`; `/health` exempt.
- **pip-audit after the fix: 0 vulnerabilities.** gitleaks: 2 findings, both explained above.
- Two real bugs found + fixed during the work (not hidden):
  1. The smoke script read response headers case-sensitively (`dict(resp.headers)` + `"X-Content-Type-Options"`) while the server sends them lowercase — the script was fixed to lowercase header names first.
  2. `pkill -f "port=8001"` matched the shell's own command line and killed the exec session (SIGTERM) — the smoke server is now stopped by its PID file (`/tmp/smoke_c_server.pid`).

## 3) Result
- All green: **backend 242/242, frontend 40/40, build OK, smoke 10/10, pip-audit 0 vulns, no secrets in the repo.**
- No schema change (no migration).
- **Nothing was pushed to GitHub** (owner decision Dec 9: work continuously, no pushes until he says "ابعت"). All files below are local only.

## 4) Files changed (local only — NOT pushed)
| File | Change |
|---|---|
| `backend/app/security_headers.py` | NEW — SecurityHeadersMiddleware |
| `backend/app/rate_limit.py` | NEW — ApiRateLimitMiddleware (general per-IP limit) |
| `backend/app/security.py` | General API limiter (`check_api_rate_limit`, `reset_api_rate_limits`) |
| `backend/app/config.py` | `api_rate_limit_per_minute` (600) + `api_rate_limit_window_seconds` (60) |
| `backend/app/main.py` | Middleware wiring (CORS → rate limit → request-id → security headers) |
| `backend/app/routers/auth.py` | Lockout writes `auth.login_locked` audit row + commit |
| `backend/requirements.txt` | PyJWT 2.10.1 → 2.15.0 (22 vulnerabilities fixed) |
| `backend/tests/test_reliability.py` | Backup/restore invoked via `bash` (CI #213 fix) |
| `backend/tests/test_security_phase_c.py` | NEW — 4 tests (headers, rate limit, lockout audit) |
| `backend/tests/test_cross_org_api.py` | NEW — 4 tests (HTTP cross-org isolation) |
| `backend/tests/conftest.py` | Resets the API rate limiter between tests |
| `backend/tests/helpers.py` | Resets the API rate limiter between tests |
| `docs/PHASE_C_SECURITY.md` | This file |
| `PROJECT_STATUS.md` | Phase C COMPLETE |
| `workspace/be-brand-platform/smoke_phase_c.py` | NEW — local smoke script (not in repo) |
| `workspace/be-brand-platform/start_smoke_server.py` | NEW — local smoke server runner (not in repo) |

## 5) Open items / decisions for the owner
- **npm audit could not run in the sandbox** (proxy blocks the audit endpoint). Run it on a machine with direct internet before launch.
- **Sentry real DSN** still needed (from Phase B): the owner must create a free Sentry project and set `SENTRY_DSN`.
- **Phase C is NOT pushed** (per the new continuous-work protocol). It will be pushed with everything else when the owner says "ابعت".
