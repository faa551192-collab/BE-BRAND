# PHASE17_STEP8_COOKIES_CSRF.md — Phase 17 Step 8: httpOnly cookie auth + CSRF (D-03)

**Status:** COMPLETE, 2026-12-10 (local only, NOT pushed — continuous-work protocol).
**Defect closed:** D-03 (JWTs in localStorage — open since the Phase 15 audit, accepted risk until now).

## Glossary (one line each, at first use)

- **httpOnly cookie:** a cookie JavaScript cannot read (`document.cookie` never sees it), so injected JavaScript (an XSS flaw) can no longer steal the token.
- **XSS (cross-site scripting):** an attacker getting their JavaScript to run inside the victim's page — with tokens in localStorage, that script just reads them and sends them home.
- **CSRF (cross-site request forgery):** a malicious site tricking the victim's browser into sending an authenticated request — cookies are sent automatically, so the attacker needs no token to trigger one.
- **Double-submit cookie:** the CSRF defense used here — the server sets a second, *readable* cookie holding a random token; JavaScript reads it and sends the same value back in an `X-CSRF-Token` header. A cross-site attacker cannot read the cookie (the same-origin policy blocks it), so it cannot forge the header.
- **SameSite:** a cookie attribute controlling when the browser attaches the cookie to a cross-site request (`Lax` = same-site requests plus top-level GET navigations; `None` = always, requires `Secure`).
- **Secure (cookie flag):** the cookie is sent only over HTTPS.
- **CORS (cross-origin resource sharing):** the browser mechanism by which an API on one origin allows a frontend on another origin to call it — with cookies it requires `Access-Control-Allow-Credentials: true` and an explicit origin (never `*`).
- **Ambient credential:** a credential the browser sends by itself (a cookie), as opposed to one the code attaches explicitly (an `Authorization` header) — only ambient credentials are forgeable cross-site, so only they need CSRF protection.

## What was wrong

Login and refresh returned the JWT access token and the refresh token in the JSON body, and the dashboard stored both in `localStorage` (`be-brand-access-token`, `be-brand-refresh-token`) and attached the access token as an `Authorization: Bearer` header on every call. Any XSS flaw anywhere in the app would have handed both tokens to the attacker — a stolen refresh token is a full session until it expires (30 days) or is revoked. The Phase 15 audit accepted this as a risk (D-03) with React auto-escaping as the only mitigation. This step removes the exposure instead of mitigating it.

## What was built

### Backend

**New module `backend/app/cookies.py`** — the cookie/CSRF rules in one place:

| Cookie | Value | httpOnly | Path | Max age | SameSite / Secure |
|---|---|---|---|---|---|
| `be-brand-access` | JWT access token (15 min) | yes | `/` | 900 s | see flags below |
| `be-brand-refresh` | opaque refresh token (30 days) | yes | `/api/v1/auth` | 30 days | see flags below |
| `be-brand-csrf` | random token (`secrets.token_urlsafe(32)`) | **no** (JavaScript must read it — that is the pattern) | `/` | 30 days | see flags below |

Cookie flags (`backend/app/config.py`, all env-driven, secrets never in code):

- `COOKIE_SECURE` — `true` = HTTPS only. `None` (default) = automatic: `true` when `APP_ENVIRONMENT=production`, `false` otherwise. Local dev is plain HTTP, so `Secure` must be off there — a `Secure` cookie over `http://` is refused by the browser and login would silently do nothing.
- `COOKIE_SAMESITE` — `lax` (default), `strict`, or `none`. **`Lax` was chosen over `Strict`:** `Strict` also blocks the cookie on top-level GET navigations from another site (e.g. a user clicking a link to the dashboard from email/WhatsApp would land logged-out and have to sign in again). `Lax` keeps that working while still blocking cross-site POST/fetch, which is what CSRF needs. `none` forces `Secure` on (browsers reject `SameSite=None` without it).
- `COOKIE_DOMAIN` — `None` (default) = host-only cookies.

**`backend/app/routers/auth.py`** — the contract change:

- `POST /auth/login` — still rate-limited / lockout as before; now sets the three cookies and returns `{"status": "ok", "expires_in": 900}`. **No token appears in the body.**
- `POST /auth/refresh` — the refresh token comes from the JSON body when the caller presents one, else from the httpOnly cookie; the response is again `{"status": "ok", "expires_in": 900}` with fresh cookies. The CSRF check runs *before* rotation when the token came from the cookie, so a refused request rotates nothing.
- `POST /auth/logout` — revokes the token (cookie or body, same precedence), clears all three cookies, always 200.
- `GET /auth/csrf` — **new**: mints (or re-issues) the CSRF token; the frontend calls it when it has no CSRF cookie (e.g. cookies cleared mid-session). A GET needs no CSRF token itself.
- `TokenOut` (the old `{access_token, refresh_token, ...}` response model) is deleted — nothing returns tokens in JSON anymore.

**`backend/app/auth.py` (`get_current_user`)** — dual support: the access token is read from the `Authorization: Bearer` header when present, otherwise from the `be-brand-access` cookie. A cookie-authenticated *write* (`POST`/`PUT`/`PATCH`/`DELETE`) must also carry a valid `X-CSRF-Token` header matching the CSRF cookie (constant-time comparison); otherwise 403 `csrf_failed` before any work happens. Reads never need a CSRF token; login / password-reset are unauthenticated and exempt by construction.

**CSRF rule, stated once:** CSRF is required **only** for cookie-authenticated writes. A `Bearer` header is not ambient — a malicious site cannot make the browser attach a header it does not know — so header-authenticated writes skip the check. A refresh token in the JSON body is likewise not ambient (the attacker cannot supply a value it does not know), so body-token refresh/logout skip it too. The Paymob webhook and other server-to-server calls never carry cookies, so they are unaffected.

**`backend/app/main.py` (CORS)** — `allow_credentials` is now `true` (the browser only sends cookies cross-origin when the API answers `Access-Control-Allow-Credentials: true` **and** names an explicit origin). A `*` in `CORS_ALLOW_ORIGINS` now fails the boot loudly instead of failing every login silently — browsers refuse `*` together with credentials.

**No database change.** Refresh tokens were already hashed server-side (`SHA-256`, rotation + reuse detection in `app/auth.py`); the storage did not need to change, only the transport. No Alembic migration.

### Dual support — the decision and why

**Chosen: cookies + header auth both accepted, CSRF required only for cookie-authenticated writes.**

- Dropping header auth (cookies-only) would have broken every existing backend test, every script, and any non-browser client in one step, for no security gain: header auth is not vulnerable to CSRF (the header is not ambient) and not vulnerable to XSS token theft in the way localStorage was (a script *could* still read a header it set — but the threat this step closes is the *stored* token; a non-browser client has no page for XSS to run in).
- The migration is therefore incremental and safe: the browser uses cookies, everything else keeps working, and the CSRF check applies exactly where the new ambient credential exists.
- The cost is one rule to remember (CSRF only for cookie writes) — documented here, in `app/cookies.py`, and enforced by tests on both sides.

### Frontend

**`admin-dashboard/src/lib/api.ts`** (rewritten auth core):

- Every `fetch` sends `credentials: 'include'` (cookies attached; same-origin in dev via the Vite `/api` proxy).
- Writes attach `X-CSRF-Token` from the CSRF cookie (`getCsrfToken()` reads `document.cookie`); reads never do.
- `login()` / `logout()` send no token anywhere and store nothing; `login()` returns `{expires_in}` only.
- Silent refresh on 401 is unchanged in shape (one refresh, one retry) but cookie-based: `POST /auth/refresh` with credentials. No CSRF prefetch on the refresh attempt — when there is no session the refresh answers 401 straight away, and a wasted `/auth/csrf` round-trip on every page load would double the mount cost; only a 403 (refresh cookie present, CSRF cookie missing) mints a token and retries once.
- `getAccessToken` / `getRefreshToken` / `saveTokens` / `clearTokens` are **deleted**; `TokenPair` in `types.ts` is replaced by `SessionInfo {status, expires_in}`.

**`admin-dashboard/src/lib/auth.tsx`** — `loadMe` no longer gates on a local token; it just asks `GET /auth/me` (cookies do the work) and shows the login page on 401. A mounted-guard (`mountedRef`) was added because the probe is async now and can resolve after unmount (the test suite caught a post-teardown `setState`).
**`admin-dashboard/src/pages/Students.tsx`** — the CSV export used a direct `fetch` with an `Authorization` header; it now sends `credentials: 'include'` and no header.
**`admin-dashboard/vite.config.ts`** — `testTimeout` raised 5000 → 10000 ms: every test mounts the app, and the mount now probes the session over the network before the login form appears; under full-suite parallelism the 5 s default timed out two heavy UI tests (both pass alone).

**localStorage after this step:** only non-sensitive preferences remain — selected org id (`be-brand-org-id`), language, theme. **No token touches localStorage anywhere** (verified by grep — see Verification).

## CORS requirement for the deployed (Railway) setup

The deployed frontend and API are on **different origins** (`https://be-brand-production.up.railway.app` vs `https://be-brand-api-production.up.railway.app`). For cookie login to work there, the Railway **API service** needs exactly these env vars (dashboard change — the code cannot set them):

| Variable | Value |
|---|---|
| `CORS_ALLOW_ORIGINS` | `https://be-brand-production.up.railway.app` (explicit origin, never `*`) |
| `COOKIE_SECURE` | `true` (or leave unset: `APP_ENVIRONMENT=production` already makes it automatic — verify it is set) |
| `COOKIE_SAMESITE` | `none` **if** the two Railway hosts are cross-site, else `lax` |

**SameSite — the one thing to verify on deploy, not guess:** whether `be-brand-production.up.railway.app` and `be-brand-api-production.up.railway.app` are *same-site* depends on whether `up.railway.app` is on the Public Suffix List (same-site = same scheme + same registrable domain; the port does not matter). If they are same-site, `lax` works. If they are cross-site, the browser will **not** send `Lax` cookies on the frontend's cross-site `fetch` calls and every login will look successful (cookies set) while every later call 401s — the symptom is "login works, dashboard immediately logs out". In that case set `COOKIE_SAMESITE=none` + `COOKIE_SECURE=true` (the code forces `Secure` on whenever `SameSite=None`). Verify with one real login on the deployed frontend after deploy; do not guess from the docs. Local dev is unaffected (same-origin through the Vite proxy, `lax` + `Secure` off).

## Verification

### Backend — full suite, real PostgreSQL

- **Backend: 409 passed + 1 pre-existing skip (Redis live test), 0 failed** (396 baseline after Step 7 + 13 new in `tests/test_cookies_csrf.py`; `tests/test_auth.py` refresh tests + `tests/test_reliability.py` log test updated to the cookie contract — see below).
- New tests (`backend/tests/test_cookies_csrf.py`, 13 tests): login sets httpOnly cookies with the exact flags asserted (`httponly`, `samesite=lax`, no `secure` in dev, access `path=/` `max-age=900`, refresh `path=/api/v1/auth` `max-age=2592000`, CSRF cookie *not* httpOnly); login/refresh bodies carry no token; refresh works from the cookie (+CSRF) and from the body (dual support); refresh from cookie without CSRF → 403 `csrf_failed` and rotates nothing; forged CSRF → 403; cookie-authenticated `POST /organizations` without/forged CSRF → 403, with valid CSRF → 201; header-authenticated `POST /organizations` needs no CSRF → 201; logout clears all three cookies (`max-age=0`) and revokes; logout without CSRF from cookie → 403 and the session survives; refresh-token reuse via cookies revokes the whole family; `GET /auth/csrf` mints a token matching its cookie; no token value appears in any login/refresh response body (the XSS scenario, asserted on the raw text).
- `tests/helpers.py`: `login()` now parses the pair out of `Set-Cookie` (new `tokens_from_response()`) and **clears the client's cookie jar** afterwards, so tests keep authenticating explicitly via `auth_headers()` and an "anonymous" call later in the same test cannot be accidentally authenticated by ambient cookies.
- `tests/test_auth.py`: refresh rotation + reuse tests read the rotated pair from `Set-Cookie` (same helper); `tests/test_reliability.py`: the "logs never contain tokens" test reads the token from `Set-Cookie`.
- Test-order note: `test_cookies_csrf.py` creates `SUPER_ADMIN` users, so it must not run before `test_auth.py::test_bootstrap_first_super_admin` — it does not in the default collection order (`test_auth.py` sorts first alphabetically; running the files in the opposite order on the command line breaks bootstrap for that reason, not because of the code).

### Frontend — full suite + typecheck + build

- **Frontend: 92 passed, 0 failed** (86 baseline after Step 7 + 6 new in `src/__tests__/cookies-csrf.test.tsx`; 13 files).
- New tests (`src/__tests__/cookies-csrf.test.tsx`, 6 tests): login sends `credentials: 'include'` and stores no token in localStorage; writes attach `X-CSRF-Token` from the CSRF cookie, reads do not; a 401 triggers exactly one silent cookie refresh and retries; a failed refresh throws 401 (no infinite retry); logout posts with credentials + CSRF header; UI login leaves no token in localStorage.
- All 12 pre-existing test files' fetch mocks now simulate cookie sessions (`loggedIn` flag: `/auth/me` 401s until the mocked login succeeds; login returns `{status: 'ok', expires_in: 900}`) and wait for the login form with `findBy` instead of querying it synchronously after render (the mount now probes the session asynchronously first).
- `npx tsc -b --noEmit` clean; `npm run build` passes.

### Local end-to-end login (real backend :8000 + Vite dev server)

Run 2026-12-10 ~22:36–22:40 EET against the real backend (uvicorn on `:8000`, dev DB) and Vite dev on `:5173`, with a seeded super-admin owner (`e2e-owner@bebrand.demo`, created in the local dev DB only for this check):

- `POST /api/v1/auth/login` → `200 {"status": "ok", "expires_in": 900}` — no token in the body. `Set-Cookie`: `be-brand-access` (`HttpOnly; Max-Age=900; Path=/; SameSite=lax`), `be-brand-refresh` (`HttpOnly; Max-Age=2592000; Path=/api/v1/auth; SameSite=lax`), `be-brand-csrf` (`Max-Age=2592000; Path=/; SameSite=lax`, not httpOnly). No `Secure` flag — correct on dev HTTP.
- Cookie-only `GET /api/v1/auth/me` → `200` (the seeded owner's record).
- Cookie `POST /api/v1/auth/refresh` without CSRF → `403`; with `X-CSRF-Token` from the cookie → `200 {"status": "ok", "expires_in": 900}`; the CSRF token is preserved across the rotation; `GET /auth/me` after rotation → `200`.
- `POST /api/v1/auth/logout` with the current CSRF token → `200`, all three cookies cleared (`Max-Age=0`); `GET /auth/me` after logout → `401`.
- Vite serves the app (`GET /` returns the RTL Arabic shell, `GET /login` → `200`) and its `/api` proxy reaches the backend (`GET /api/v1/auth/csrf` through `:5173` → `200 {"csrf_token": ...}`).
- Real bug found by this check and fixed in-step: the first version rotated the CSRF token on every refresh, so a logout attempted with the pre-refresh token 403'd and the session survived — refresh now preserves the existing CSRF token (see "What was built" above).
- The true browser click-through (typing email/password in the login page, landing on the dashboard, confirming no token in localStorage) was **NOT** run here: no browser binary exists on this VM and a subagent cannot drive the live browser. The parent agent runs it with the live browser against this same local setup (backend `:8000` + Vite `:5173`, user `e2e-owner@bebrand.demo`).

### Grep proof — no token in localStorage or in a response body

- `grep -rn "localStorage" admin-dashboard/src/lib/api.ts admin-dashboard/src/lib/auth.tsx` → only `be-brand-org-id` (selected-org preference, not a credential).
- `grep -rn "access_token\|refresh_token" admin-dashboard/src --include=*.ts/tsx` (excluding `__tests__`) → no matches except the CSRF cookie *name* constant and comments.
- Backend: `login`/`refresh` responses assert `{"status": "ok", "expires_in": 900}` in tests; `TokenOut` deleted.

## Files changed

| File | Change |
|---|---|
| `backend/app/cookies.py` | **New** — cookie names/flags, set/clear helpers, double-submit CSRF check. |
| `backend/app/config.py` | `cookie_secure` (auto by environment), `cookie_samesite` (validated `lax`/`strict`/`none`), `cookie_domain`, `cookie_secure_effective`. |
| `backend/app/auth.py` | `get_current_user`: header token first, else httpOnly cookie; CSRF required for cookie-authenticated writes. |
| `backend/app/routers/auth.py` | Login/refresh set cookies + return `SessionOut` (no tokens); refresh/logout accept body token (explicit, wins) or cookie (CSRF-checked); new `GET /auth/csrf`; `TokenOut` deleted. |
| `backend/app/main.py` | CORS `allow_credentials=True`; `*` origin fails boot. |
| `backend/.env.example` | Documents `CORS_ALLOW_ORIGINS`, `COOKIE_SECURE`, `COOKIE_SAMESITE`. |
| `backend/tests/helpers.py` | `tokens_from_response()`; `login()` parses `Set-Cookie` + clears the jar. |
| `backend/tests/test_cookies_csrf.py` | **New** — 11 tests (above). |
| `backend/tests/test_auth.py` | Refresh tests read rotated tokens from `Set-Cookie`. |
| `backend/tests/test_reliability.py` | Log-secrecy test reads the token from `Set-Cookie`. |
| `admin-dashboard/src/lib/api.ts` | Cookie client: `credentials: 'include'`, CSRF header on writes, cookie silent refresh; token helpers deleted. |
| `admin-dashboard/src/lib/auth.tsx` | Ungated `loadMe` + unmount guard. |
| `admin-dashboard/src/lib/types.ts` | `TokenPair` → `SessionInfo`. |
| `admin-dashboard/src/pages/Students.tsx` | CSV export via cookies, no `Authorization` header. |
| `admin-dashboard/vite.config.ts` | `testTimeout` 10000. |
| `admin-dashboard/src/__tests__/*.tsx` (12 files) | Mocks simulate cookie sessions; `findBy` for the login form. |
| `admin-dashboard/src/__tests__/cookies-csrf.test.tsx` | **New** — 6 tests (above). |
| `docs/PHASE15_QA_SECURITY_AUDIT.md` | D-03 marked FIXED. |
| `PROJECT_STATUS.md` | Step 8 row. |

## What is NOT done / open items

- **Railway env vars + SameSite verification** (above): set `CORS_ALLOW_ORIGINS`, `COOKIE_SECURE`, and verify `COOKIE_SAMESITE` (`lax` vs `none`) with one real deployed login after this step is pushed and deployed. Nothing in this step touches the live Railway deployment or its demo data.
- D-04 (frontend CI job) is still open — unrelated to this step.
- The e2e Playwright specs (`admin-dashboard/e2e/auth.spec.ts`) log in through the real UI, so they work with cookies unchanged — but they were **not run** here (Playwright browser download needs the owner's approval, per the standing rule).
