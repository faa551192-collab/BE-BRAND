# PHASE 15 — Independent QA & Security Audit

**Status: COMPLETE (local).** Owner approved start Dec 9, 2026, 01:04 EET ("ابداء يا اداره").
**Baseline (Phase 14 head b55192c4):** backend 199/199, frontend 40/40, build 315.99 kB JS / gzip 85.83 kB.
**After Phase 15:** backend **226/226** (199 + 27 new), frontend **40/40**, build unchanged
315.99 kB JS / gzip 85.83 kB, smoke check **31/31** on real HTTP (port 8001, test DB).

This phase is an INDEPENDENT review of the whole system: the full test
suites were re-run and verified, the code and the live behavior were
audited for security and correctness defects, every defect found is
listed below with severity and status, and the defects in scope for
this phase were fixed. All findings are REAL — verified by running
code/tests, never assumed. No mock data, no decorative pages.

## 1. What was audited (and how)

- Read the design docs first: PRODUCT_REQUIREMENTS.md, SYSTEM_ARCHITECTURE.md,
  API_SPECIFICATION.md, RBAC_MATRIX.md, DATABASE_SCHEMA.md,
  SECURITY_REQUIREMENTS.md, THREAT_MODEL.md, TEST_STRATEGY.md,
  DECISION_LOG.md, PROJECT_STATUS.md, and the Phase 3–14 docs.
- Re-ran the full backend suite (199 baseline) and the full frontend
  suite (40 baseline) before changing anything — both green.
- Audited by hand + by targeted tests: tenant isolation, RBAC
  enforcement, auth/token handling, input validation, finance
  append-only integrity, video protection, subscription gates.
- Verified clean (no defect): no raw SQL with user input (only
  `text("SELECT 1")` in the health check); pagination capped
  (`page >= 1`, `per_page` default 20, max 100); audit log append-only
  (no UPDATE/DELETE paths); payments append-only (no UPDATE/DELETE on
  Payment); signed video URLs HMAC-SHA256 + constant-time compare +
  15-min TTL; explicit Pydantic request schemas (no mass assignment);
  import limits 500 rows / 5 MB; video mime + 500 MB checks; login rate
  limiting per email+IP + lockout; generic 401 responses (no
  enumeration); no secrets in code; Argon2id; JWT 15-min + rotating
  hashed refresh + reuse detection; RBAC matrix matches implementation;
  all service functions resolve the role via `_resolve_role` (or a
  helper that does) before touching tenant tables, except
  `student_report` (calls `load_org_row` first, then `_student_access`)
  and `stream_material_file` (token-based).

## 2. The main work: Row Level Security (RLS) — D-07 / R1

RLS is Layer 3 defense-in-depth (D-006: app checks first, composite
FKs second, RLS third — never the only layer). It closes THREAT_MODEL
residual risk R1 ("RLS not yet enabled").

### Design (see backend/app/rls.py)

- Context is carried per-session in two PostgreSQL settings:
  `app.current_org_id` (the request's organization) and
  `app.current_user_id` (the authenticated user), set with
  `set_config(..., false)` (session scope, so they survive mid-request
  `session.commit()` calls).
- Platform sentinel: the all-zero UUID
  `00000000-0000-0000-0000-000000000000`, set ONLY by server-side code
  for verified SUPER_ADMIN platform operations, never from a client.
- Policies (migration `c4d8f2a91b63`, down_revision `8316f6970259`):
  org-scoped tables require `organization_id = app_org_id() OR
  app_org_id() = sentinel`; user-keyed tables (organization_memberships
  `user_id`, student_links `user_id`, guardian_links `parent_user_id`,
  notifications `user_id`) additionally allow the user's own rows;
  `organizations` requires `id = app_org_id() OR sentinel`;
  `audit_logs` allows `organization_id = app_org_id() OR sentinel OR
  actor_user_id = app_user_id() OR organization_id IS NULL`.
- No RLS on: `users`, `refresh_tokens`, `password_resets` (auth
  primitives keyed by email/token hash, no org data),
  `subscription_plans` (platform catalogue), `alembic_version`.
- `FORCE ROW LEVEL SECURITY` on all 16 tenant tables, because the app
  connects as the table owner and plain RLS does not apply to the owner.
- Fail closed: no context → `app_org_id()` is NULL → no rows.
- `load_org_row` preserves the 404/403 distinction with a sentinel
  dance: set org context → get → if found return; if not found, set
  platform context → get again → if found raise 403 (exists in another
  org), else 404 → restore org context; expunge any cross-org row loaded
  under the sentinel so it never stays in the session identity map.
- Watch tokens now carry the org (`"o"` field); `verify_watch_token`
  returns `(material_id, user_id, organization_id)`; the `/stream`
  endpoint sets the RLS org context from the signed token (HMAC-signed,
  so the org is trustworthy) before loading the material.

### Two real bugs found while implementing RLS (both fixed in-phase)

**B-01 (High, fixed): pooled connections keep the previous request's
RLS context.** `set_config(..., false)` inside a transaction is
REVERTED when that transaction rolls back — and `session.close()`
rolls back any open transaction. So the original `get_session` finally
(clear without commit) never actually cleared: the next request on a
reused connection inherited the previous request's organization.
Proved by `test_pool_hygiene_after_session_close` (a fresh session
read back the all-zero sentinel) and by a diagnostic script
(`pg_backend_pid` + `current_setting`). Fix: `get_session` binds the
session to ONE connection for the whole request (an unbound session
may also switch pooled connections on commit and lose the context
mid-request), and the finally rolls back unfinished work, clears the
context, and COMMITS the clear before returning the connection to the
pool. The test `session` fixture mirrors the same discipline.

**B-02 (High, fixed): `INSERT ... RETURNING` checks the USING clause
too.** SQLAlchemy inserts with `INSERT ... RETURNING`, and PostgreSQL
checks the policy's USING clause for the returned row. The login audit
event (organization_id NULL, no org/user context yet) passed the WITH
CHECK (`organization_id IS NULL`) but failed USING, so EVERY login
failed with `new row violates row-level security policy for table
"audit_logs"`. Proved by a direct comparison: plain INSERT passed,
`INSERT ... RETURNING` failed. Fix: the audit_logs USING clause also
allows `organization_id IS NULL`. The app never lists NULL-org rows
to anyone (`list_audit_logs` filters by organization_id), so the
residual exposure is limited to a buggy unfiltered query seeing
login/reuse event metadata (user ids + timestamps, never secrets —
SEC-LOG-02). The same hazard was checked for every other table: all
other inserts happen with an org context (or the sentinel) set, so
their rows satisfy USING.

### Files touched for RLS

- NEW `backend/app/rls.py` — context helpers + sentinel.
- NEW `backend/alembic/versions/c4d8f2a91b63_phase_15_row_level_security_rls.py`.
- NEW `backend/tests/test_rls.py` — 10 tests (see §5).
- `backend/app/db.py` — `get_session` binds one connection per
  request; finally rolls back, clears, COMMITS the clear, closes.
- `backend/app/auth.py` — user context in `get_current_user`; org
  context in `require_org_access`; platform sentinel in
  `register_user` (SUPER_ADMIN branch), `grant_support`,
  `revoke_support`; user context in `is_support_active`,
  `support_status`.
- `backend/app/tenancy.py` — org context in `require_org_member`;
  sentinel dance in `load_org_row`.
- `backend/app/organizations.py` — sentinel in `create_organization`
  (then org context after the org row exists), `get_organization`
  (SUPER_ADMIN branch), `_require_manage_access` (support branch).
- `backend/app/subscriptions.py` — sentinel in
  `list_org_subscriptions`, `platform_stats`, `change_subscription`.
- `backend/app/routers/subscriptions.py` — `_platform_ctx`
  dependency on all 7 platform endpoints.
- `backend/app/signed_urls.py` — token gains the org (`"o"`); verify
  returns a 3-tuple.
- `backend/app/routers/stream.py` — org context from the signed token.
- `backend/app/core.py` — `material_watch_url` passes the org.
- `backend/tests/conftest.py` — fixture binds one connection, sets the
  platform sentinel for seeding, resets RLS + rate limiter per test.
- `backend/tests/test_video_protection.py` — updated for the new token
  signature.

## 3. Defect register

| ID | Severity | Defect | Status / Fix |
|----|----------|--------|--------------|
| D-01 | Medium | CSV formula injection (SEC-API-07 / T11): `export_students_csv` wrote user-controlled fields (`full_name`, `phone`, `parent_phone`, `grade_level`, `notes`) raw into CSV cells. | **FIXED** — `_sanitize_csv_cell` in `core.py` prefixes cells starting with `= + - @` (or tab/CR) with a single quote; 5 formula-name tests (incl. tab-led) in `test_phase15_fixes.py`. |
| D-02 | Low/Medium | No rate limiting on expensive operations (SEC-API-05): only login was limited; import/export/reports/audit/upload had none. | **FIXED** — in-memory per-user limiter in `security.py` (60/min per operation), `rate_limit_dependency` in `auth.py`, wired on 6 endpoints (import/export students, student/group report, audit-logs, video upload); unit + HTTP tests (61st export → 429). Single-process only — a distributed limiter (Redis) is a later phase. |
| D-03 | Low | JWTs stored in localStorage — XSS would expose tokens. Mitigation exists (no `dangerouslySetInnerHTML`, React auto-escaping). | **FIXED — Phase 17 Step 8 (2026-12-10, local only, NOT pushed)** — httpOnly cookies + CSRF (double-submit): login/refresh return no token in any JSON body, the access (15 min) + refresh (30 days) tokens travel only in httpOnly cookies, writes need the `X-CSRF-Token` header when cookie-authenticated, header auth still works for non-browser clients (dual support). See `docs/PHASE17_STEP8_COOKIES_CSRF.md`. Backend 409 passed + 1 skip, frontend 92 passed (see `docs/PHASE17_STEP8_COOKIES_CSRF.md`). |
| D-04 | Info | CI runs backend pytest only, no frontend tests. | **OPEN** — parent adds the frontend job via browser (GitHub App has no `workflows` permission). |
| D-05 | Info | No burned-in ffmpeg watermark (Phase 12 known gap). | **FIXED — Phase 17 Step 6** — ffmpeg burns `BE BRAND \| <org-slug>` into the video at upload; see `docs/PHASE17_STEP6_WATERMARK.md`. |
| D-06 | Info | Homework has no router (Phase 12 known gap). | **FIXED — Phase 17 Step 7** — homework router + lesson-upload UI; see `docs/PHASE17_STEP7_HOMEWORK.md`. |
| D-07 | — | RLS not enabled (THREAT_MODEL R1). | **FIXED in this phase** — see §2. R1 closed. |
| D-08 | Low | Password denylist only 15 entries. | **FIXED** — expanded to 38 common >=10-char passwords (`security.py`); parametrized tests + register-endpoint test (422). |
| B-01 | High | Pooled connections keep the previous request's RLS context (clear without commit is reverted by close's rollback). | **FIXED in this phase** — see §2. |
| B-02 | High | `INSERT ... RETURNING` also checks USING, so login audit events (no org context) could never be inserted. | **FIXED in this phase** — see §2. |

Counts: **10 defects found, 6 fixed in-phase** (D-01, D-02, D-07, D-08,
B-01, B-02), **4 open** (D-03 accepted risk, D-04, D-05, D-06).
Update 2026-12-10 (Phase 17): D-03 FIXED in Step 8, D-05 FIXED in Step 6,
D-06 FIXED in Step 7 — **9 fixed, 1 open** (D-04 only).

## 4. Checklist A — backend / platform (read-only audit, owner decision Dec 9, 01:15)

For each item: موجود / ناقص / جزئي, with evidence. This section is a
READ-ONLY comparison — nothing was changed for the checklist itself.

| # | Item | Verdict | Evidence |
|---|------|---------|----------|
| A1 | نسخ احتياطي (backup) | **ناقص** | No backup code/script anywhere. `docs/README.md` lists `BACKUP_AND_RECOVERY.md` as "Not started". `SYSTEM_ARCHITECTURE.md` only says "Backups are automated" as an aspiration. No `pg_dump` / restore test. |
| A2 | مراقبة أخطاء (error monitoring) | **ناقص** | No Sentry/Rollbar/Bugsnag in code or deps. Errors surface only as the generic 500 envelope (`main.py`) and uvicorn logs. |
| A3 | Logs منظمة (structured logs) | **ناقص** | No `logging`/`structlog` import anywhere in `backend/app/`; no JSON logs, no `request_id`. Only uvicorn's default access logs + the audit log table (which is an audit trail, not app logs). |
| A4 | Rate limiting | **جزئي** | موجود: login per email+IP + lockout (`security.py`, SEC-AUTH-04, tests in `test_auth.py`); Phase 15 added per-user 60/min on 6 expensive ops (D-02). ناقص: no global per-IP limiter, no distributed limiter (in-memory only, single-process). |
| A5 | قفل الحساب بعد محاولات فاشلة | **موجود** | `security.py` `_login_failures` + `is_login_locked` (SEC-AUTH-04); enforced in `routers/auth.py` login (429 after 5 failures); covered by `test_auth.py`. |
| A6 | Security headers | **جزئي** | موجود: `X-Content-Type-Options: nosniff` on video stream (`routers/stream.py:90`, asserted in `test_video_protection.py:225`). ناقص: no global middleware — no HSTS, no CSP, no X-Frame-Options, no Referrer-Policy. |
| A7 | فحص الثغرات في المكتبات | **ناقص** | No `pip-audit`/`npm audit` step in `.github/workflows/ci.yml`, no Dependabot config, no scan ever run (no report in repo). |
| A8 | المهام الخلفية (background jobs) | **ناقص** | No Celery/RQ/Redis/arq anywhere; only a comment in `security.py` noting a multi-instance deployment "needs a shared store (Redis) in a later phase". All work is synchronous in-request. |
| A9 | الإشعارات (notifications) | **جزئي** | موجود: in-app notifications from real events (Phase 13) — `routers/notifications.py` (4 endpoints), bell + page in the dashboard, deduped. ناقص: no WhatsApp/SMS/push channel (docs don't specify it; the WhatsApp adapter is a Phase E item). |
| A10 | بوابة دفع (payment gateway) | **جزئي** | موجود: manual payments, append-only + idempotency (`routers/finance.py`, Phase 9). ناقص: no live gateway — Stripe ids are stored for a future test-mode wiring (`subscriptions.py:34` "NO live Stripe call"), Paymob not implemented (owner chose Paymob Dec 9, 01:18 for Phase F). |
| A11 | فهارس قاعدة البيانات (DB indexes) | **موجود** | Indexes on all org FKs + hot filters: `ix_audit_logs_organization_created`, `ix_notifications_org_user_created`, `ix_notifications_user_unread`, `ix_subscriptions_organization_id`, `ix_student_links_user_id/student_id`, `ix_learning_materials_group_id`, plus per-table `ix_*_organization_id` (migrations `de01f7c135e7`, `9c4d2e6f8a1b`, `7f3a9c1e5b2d`, `8316f6970259`). No index review/load test has been run yet (Phase G item). |
| A12 | Pagination | **موجود** | Every list endpoint takes `page`/`per_page` (default 20, max 100) with `offset/limit` in `core.py`; asserted by tests. |
| A13 | PWA | **ناقص** | No service worker, no `manifest.json`, no installability (see also H0). |

Tests run as part of A: backend **226/226** (see §5), frontend **40/40** + build (see §6).

## 5. Tests — backend

Command: `cd backend && ./venv/bin/python -m pytest -q -p no:cacheprovider`

**Result: 226 passed in 413.79s (0:06:53), 0 failed.**

- Baseline 199/199 re-verified before changes (365.55s).
- New Phase 15 tests: **27** (all green).
  - `tests/test_rls.py` — 10 tests: RLS enabled+forced on all 16 tenant
    tables with a policy; direct SQL under org A/B/no/platform context;
    simulated app bug (query without org filter) still isolated; user
    context exposes only own memberships; pool hygiene after session
    close (B-01 regression); NULL-org audit insert with no context
    (B-02 regression); HTTP cross-org read still 403 with RLS on;
    migration downgrade→upgrade round-trip.
  - `tests/test_phase15_fixes.py` — 17 tests: CSV formula neutralization
    (5 formula names incl. tab-led); operation rate limiter unit (60
    then 429, per-operation/per-user buckets, reset); export endpoint
    61st call → 429 over HTTP; expanded denylist (12 parametrized +
    strong password accepted + register endpoint 422).

Real problems found by running the tests (all fixed, none hidden):
- B-01 pool-context leak (see §2) — found by the pool-hygiene test.
- B-02 INSERT...RETURNING audit failure (see §2) — found by the first
  HTTP test run (every login failed).
- `test_rls.py` initially imported a wrong constant name
  (`PLATFORM_SENTINEL` vs `PLATFORM_ORG_ID`) — test bug, fixed.
- Alembic commands inside an async test fail (`asyncio.run` in a
  running loop) — migration test now uses `asyncio.to_thread`.
- `client` fixture must be imported in the test module to register.
- `get_session` first used plain `AsyncSession` instead of
  `AsyncSessionLocal` — `expire_on_commit=True` expired `user.id`
  after a mid-request commit (`MissingGreenlet` in `issue_tokens`).
- The migration test's policy-count assertion needed org-scoped
  filtering (earlier tests' students are visible under the sentinel).
- `auth_headers` needs one role's token dict, not the per-role dict
  (test bugs in 3 places).
- CSV tab-led name is stripped by the API on create, so the test
  expects the stripped+prefixed form.

Environment incident during this phase: PostgreSQL was gone on the
11th VM replacement (nothing on :5432, `pg_isready`/`psql` missing).
The VM's own OS-intent replay was running `apt-get install -y
postgresql-16` (process 2808) — it installed PostgreSQL 16 itself
(cluster 16/main, online). Databases/role survived this time; both
DBs were re-verified at head `c4d8f2a91b63` (23 tables each). No dead
mirror this time (`azure.archive.ubuntu.com` only).

## 6. Tests — frontend + Checklist H0 (read-only audit)

### Vitest + build (run Dec 9, ~01:35 EET)

- `npm test -- --run`: **40 passed (40) in 30.41s**.
- `npm run build` (`tsc -b && vite build`): **passed in 7.82s** —
  `dist/assets/index-ph-4gKQC.js 315.99 kB │ gzip: 85.83 kB`,
  CSS 29.64 kB / gzip 6.39 kB, `index.html` 0.76 kB. Unchanged from
  Phase 14 (no frontend code changed in this phase).

### Lighthouse — could NOT be measured

Tried, honestly blocked by the sandbox:
- Lighthouse installed via `npx` (downloaded fine).
- The VM's Chrome (`/opt/meta-chromium/chrome`) refuses to start:
  `ERROR: chrome/app/chrome_main_delegate.cc:1292 — Hatch WebGL domain
  policy is required for browser startup`.
- Standalone Chrome download (`@puppeteer/browsers install
  chrome@stable`) filled the 512 MB `/tmp` tmpfs (447 MB) and the
  process was killed (SIGTERM) before finishing; `/tmp` was later
  freed. No usable Chrome exists on this machine.
- So: **no Lighthouse numbers for the login page or any page**.
  Authenticated pages would need a logged-in session anyway (Lighthouse
  can't log in by itself). Re-measure in Phase H5 with a real Chrome
  (or Playwright's bundled browser on a machine with disk space).

### H0 comparison (read-only — nothing changed for the checklist)

| # | Item | Verdict | Evidence |
|---|------|---------|----------|
| H1 | TanStack Query | **ناقص** | Not in `package.json` deps. Data fetching is hand-rolled `fetch` in `src/lib/api.ts` (3 `fetch(` calls: refresh/login/api) with manual loading/error state per page. |
| H2 | Optimistic UI | **ناقص** | No optimistic updates anywhere (`optimistic`/`setQueryData`/`onMutate`: 0 hits). Mutations await the server, then refetch. |
| H3 | Skeleton loaders | **ناقص** | No skeleton components, no `animate-pulse` in `src/`. Pages show plain "جارٍ التحميل…" text states. |
| H4 | Code splitting | **ناقص** | No `React.lazy` / `Suspense` / dynamic `import()` in `src/`; the whole app ships as one 315.99 kB JS chunk. |
| H5 | ms-/me- بدل ml-/mr- | **موجود** | Logical properties are used (`ms-2`, `ms-auto`, `ms-start`, `ms-end`); zero `ml-`/`mr-` classes in `src/`. (The 78 `ms-center` grep hits are false positives from `items-center`.) |
| H6 | react-i18next | **جزئي** | i18n exists but is hand-rolled (`src/lib/i18n.tsx`, a `STRINGS` record + context, ar/en). No `react-i18next`/`i18next` package, no namespaces/pluralization/formatting. |
| H7 | React Hook Form + Zod | **ناقص** | Neither package installed; forms use controlled `useState` + manual validation. |
| H8 | Virtualization للجداول | **ناقص** | No virtualization lib; tables render all rows (paginated server-side at 20/page, which bounds the damage). |
| H9 | Command palette | **ناقص** | No `cmdk`/palette component, no `Ctrl+K` handler. |
| H10 | Dark mode | **ناقص** | No `dark:` variants, no dark tokens, no theme toggle. |
| H11 | PWA | **ناقص** | No service worker, no `manifest.json`, no install prompt (matches A13). |
| H12 | Error boundaries | **ناقص** | No `ErrorBoundary` / `componentDidCatch` in `src/` — a render crash takes down the whole app. |
| H13 | Playwright | **ناقص** | Not in devDeps; no e2e tests. Only Vitest + Testing Library (40 tests). |

Summary H0: **1 موجود (ms-/me-), 1 جزئي (hand-rolled i18n), 11 ناقص**.
The frontend is a solid, tested, single-chunk SPA with hand-rolled
data/i18n layers — the H1–H5 phases have real work to do, none of it
is a surprise.

## 7. Smoke check (real HTTP, port 8001, test DB)

Script: `workspace/be-brand-platform/smoke_phase15.py`
(runner `run_smoke15.sh` — resets the test DB, migrates, starts
uvicorn on :8001, runs the checks, stops the server).

**Result: 31 passed, 0 failed.**

Covered: health + health/db; bootstrap register + login; org creation
(platform sentinel) + owner login; student/group/enrollment; CSV
export formula neutralization (D-01); export rate limit 429 on the
61st call (D-02); second org + cross-org student read 403 + own-org
read 200 (RLS over HTTP); attendance, exam, grade entry, fee
(regression); video upload + student link + signed watch URL + stream
with matching bytes (new org-bound token); notifications list; org
subscription; platform stats; anonymous 401.

Notes: the smoke backend runs on :8001 because the demo owns :8000/:5173
(demo NOT touched — verified still 200 after this phase). The dev DB
was NOT migrated by hand for the smoke run; the smoke run uses the
test DB. The first smoke attempt caught the 11th PostgreSQL loss
(see §5). Smoke-script-only fixes: `trust_env=False` (sandbox proxy
env breaks httpx URL parsing), attendance field is `session_date`
(not `date`), unique emails per run (test DB persists between runs).

## 8. What was NOT done / open items

- D-03 (JWT in localStorage), D-04 (frontend CI job), D-05 (burned-in
  watermark), D-06 (homework router) — open, see §3.
- Checklist A: backup, error monitoring, structured logs, background
  jobs, PWA, lib vuln scan — all ناقص; they belong to Phases B/C/D/G.
- Checklist H0: 11 of 13 items ناقص; they belong to Phases H1–H5.
- Lighthouse numbers: unmeasured (no usable Chrome — see §6).
- The deployment worker's local changes (if any) were not touched;
  no deployment config file is pushed in this phase. `render.yaml`
  (added by that worker, at repo root) is NOT part of this push.
- `backend/.env`, `node_modules/`, `dist/`, `backend/storage/` were
  never pushed. `.github/workflows/ci.yml` was NOT touched.

## 9. Files created / modified (Phase 15)

New:
- `backend/app/rls.py`
- `backend/alembic/versions/c4d8f2a91b63_phase_15_row_level_security_rls.py`
- `backend/tests/test_rls.py`
- `backend/tests/test_phase15_fixes.py`
- `docs/PHASE15_QA_SECURITY_AUDIT.md` (this file)

Modified:
- `backend/app/db.py` (get_session: one bound connection + committed clear)
- `backend/app/auth.py` (RLS contexts + rate-limit dependency factory)
- `backend/app/tenancy.py` (org context + load_org_row sentinel dance)
- `backend/app/organizations.py` (platform sentinel paths)
- `backend/app/subscriptions.py` (platform sentinel)
- `backend/app/routers/subscriptions.py` (`_platform_ctx` dependency)
- `backend/app/signed_urls.py` (org in watch token)
- `backend/app/routers/stream.py` (org context from token)
- `backend/app/core.py` (CSV sanitize + token org)
- `backend/app/security.py` (operation rate limiter + 38-entry denylist)
- `backend/app/routers/students.py` (rate limits on import/export)
- `backend/app/routers/reports.py` (rate limits on reports/audit-logs)
- `backend/app/routers/learning.py` (rate limit on upload)
- `backend/tests/conftest.py` (bound connection + sentinel + resets)
- `backend/tests/test_video_protection.py` (new token signature)
- `docs/THREAT_MODEL.md` (R1 closed)
- `docs/SECURITY_REQUIREMENTS.md` (Phase 15 re-check note)
- `docs/SYSTEM_ARCHITECTURE.md` (Layer 3 RLS note)
- `DECISION_LOG.md` (D-006 update + D-011 RLS design)
- `PROJECT_STATUS.md` (Phase 15 COMPLETE)

## 10. Next step

Phase 15 is done locally and ready to push (all files together, per
the owner's protocol — approvals collected at the end). After the push
+ green CI, the next phase is **Phase 16 — Deployment & Launch**,
unless the owner orders the hardening sequence first (B → C → D → E →
F → G → H1 → H2 → H3 → H4 → H5, per his Dec 9, 01:15 decision
"كله قبل الإطلاق").
