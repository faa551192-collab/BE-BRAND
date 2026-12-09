# PHASE H5 — Quality (admin dashboard)

**Date:** 2026-12-09 (EET) — continuous-work protocol, NOT pushed.
**Baseline before H5:** backend 281 passed + 7 pre-existing skips; frontend 67/67; main bundle 507.79 kB / 159.71 kB gzip (H4).
**Result after H5:** **backend 281 passed + 7 skips** (re-run after a VM replacement — see below); **frontend 71/71** (67 + 4 new); **tsc clean; `npm run build` passes**; main bundle **509.89 kB / 160.76 kB gzip** (+2.1 kB / +1.05 kB — the error boundary + PWA client).

> Every technical term is explained in one line at its first use, per the owner's rule.

## What H5 is

- "PWA" (Progressive Web App) = the site installs on a phone like a real app (icon on the home screen, standalone window) and keeps working offline from a cache.
- "Service worker" = a background script the browser runs for the site: it caches the app files and recent API reads, and serves them when the network is gone.
- "Error boundary" = a React safety net: when a page crashes while rendering, it shows a friendly "something went wrong — try again" card instead of a blank white screen.
- "Playwright" = the browser-automation tool: it opens a real Chromium, clicks like a user, and asserts what the user sees — login, attendance, payment, in RTL (Arabic) and LTR (English).
- "axe" = the automated accessibility checker: missing labels, bad ARIA, empty buttons/links, and (in a real browser) color contrast.
- "Lighthouse" = Google's audit that scores performance/accessibility/SEO out of 100 — needs a real Chrome to run.

## What was done

### PWA (vite-plugin-pwa)

- `vite-plugin-pwa@latest` configured in `vite.config.ts` (`registerType: 'autoUpdate'` = the worker updates itself on a new deploy). "Manifest" = the small JSON file that tells the phone the app's name, icons, colors, and language — generated at build time as `dist/manifest.webmanifest` (`BE BRAND — English`, Arabic, RTL, standalone, theme `#4f46e5`).
- Icons generated locally with Python/PIL (no download): indigo rounded square, white "BE", gold dot — `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` (full-bleed, for Android masking), `apple-touch-icon.png` (180px, iOS).
- Service worker (`dist/sw.js` + `dist/workbox-*.js`): precaches the app shell — **25 entries, 924.42 KiB** — and runtime-caches API GETs (`/api/v1/…`, NetworkFirst with a 5s network timeout, cache name `be-brand-api`, max 100 entries / 1 hour) so recent reads survive offline. Writes are never cached — only GETs.
- `src/main.tsx` registers the worker (`registerSW({ immediate: true })`); `src/vite-env.d.ts` references the plugin's client types. Verified in the build output: `dist/index.html` carries `<link rel="manifest" href="/manifest.webmanifest">`, and `dist/sw.js` contains the `be-brand-api` runtime cache.

### Error boundaries

- `src/components/ErrorBoundary.tsx` (class component: `getDerivedStateFromError` + `componentDidCatch`): fallback card with the error message, "إعادة المحاولة" (retry — resets the boundary) and a home link. Errors are logged to the console; sending them to Sentry needs a frontend DSN from the owner (Phase 16 item — the backend Sentry is wired, the frontend one is not).
- Wired in two places: `App.tsx` around the whole route tree (catches login + lazy-load failures) and `Layout.tsx` around the page `<Outlet />` (a crashing page keeps the sidebar/header visible).

### Playwright user journeys (14 tests, 4 files × 2 projects)

- `playwright.config.ts`: projects `chromium-rtl` (Arabic, `ar-EG`) and `chromium-ltr` (English, `en-US`); the config starts both servers itself — backend on **:8001 against the TEST database** (never the dev DB) and the production preview on **:4173** — leaving the demo's :8000/:5173 alone. The backend webServer runs `alembic upgrade head` first (see the test-DB note below).
- `e2e/global.setup.ts`: seeds one fresh org + owner + 2 students + 1 group (both enrolled) + 1 × 500 EGP fee through the real API, and writes `e2e/.seed.json` (git-ignored). Org creation needs a SUPER_ADMIN, so the setup registers a fixed throwaway e2e super admin on the test DB (same pattern as the demo seed script — register once, log in on later runs).
- `e2e/auth.spec.ts`: wrong password stays on `/login` with "Invalid email or password."; owner signs in and lands on the dashboard with the correct `dir`; the language toggle flips `document.dir`.
- `e2e/attendance.spec.ts`: teacher opens Attendance → "تسجيل جلسة" → picks the seeded group → both students visible → "حفظ حضور الجلسة" → "تم تسجيل حضور 2 طالب".
- `e2e/payment.spec.ts`: owner opens Finance → "الرسوم" → opens the seeded fee → fills 100 EGP, method cash (default) → "تسجيل الدفعة" → "تم تسجيل الدفعة".
- `e2e/axe.spec.ts`: real-browser axe on the login page and the dashboard after login (serious + critical violations fail the test), in both directions.
- `e2e/helpers.ts`: language table for both runs — with an honest note: page-internal labels that are still hardcoded Arabic (Attendance tabs, Finance tabs, payment form, success banners — the known H2 gap) stay Arabic in the English run too; the table records that instead of inventing English strings.

### axe checks (Vitest, jsdom)

- `src/__tests__/quality-h5.test.tsx`: 2 axe tests — login page and dashboard after login, no serious/critical violations. Color-contrast is excluded here on purpose: jsdom has no layout, so axe cannot measure real rendered colors; contrast is covered by the Playwright axe spec (real browser). Both jsdom axe tests pass.

## Tests

**New Vitest file** `src/__tests__/quality-h5.test.tsx` — 4 tests, all passing:

1. ErrorBoundary shows the friendly fallback with the error message + retry button when a child throws.
2. Retry re-renders the child once the crash is gone (stable flag, not a render counter — React double-invokes render in dev, so a counter would "recover" by itself).
3. axe: login page, no serious/critical violations.
4. axe: dashboard after login, no serious/critical violations.

**Commands run (real output):**

```text
$ npx vitest run src/__tests__/quality-h5.test.tsx
  Tests  4 passed (4)

$ npx vitest run
  Tests  71 passed (71)

$ npx tsc -b --noEmit   → clean (TSC-OK)

$ npm run build
  dist/assets/index-DKle9Kwp.js  509.89 kB │ gzip: 160.76 kB
  precache  25 entries (924.42 KiB)
  dist/sw.js, dist/workbox-efbd304a.js, dist/manifest.webmanifest generated

$ npx playwright test --list
  Total: 14 tests in 4 files

$ cd backend && python -m pytest -q     (after VM replacement, see below)
  281 passed, 7 skipped in 539.62s
```

**Test fixes on the way:** axe-core's `disableRules` is not a valid `RunOptions` key — rule disabling is `rules: { 'color-contrast': { enabled: false } }`; a throwing test component needs an explicit `ReactNode` return type for `tsc`; the retry test uses a stable flag (see above).

## What could NOT be executed — stated plainly

### Playwright browser runs: BLOCKED (needs the owner's approval)

The 14 Playwright tests are written, listed (`--list`: 14 tests, 4 files), and the whole setup path was proven to work — the servers start, migrations apply, and the seed lands in the real test DB (verified: 1 org, 2 students, 1 group, 1 fee in `bebrand_test`, seed file `e2e/.seed.json`). But the browser itself could not run in this sandbox:

1. `npx playwright install chromium` — download fails (the sandbox egress proxy blocks the Playwright CDN; `Download failure, code=1`), and the install needed an approval that timed out. Per the standing instruction, the download is **not retried** — it still needs the owner's go-ahead (or a CI machine with the browser).
2. The only browser on the machine, `/opt/meta-chromium/chrome` ("Muse Browser" 158), refuses to start under Playwright: `Hatch WebGL domain policy is required for browser startup`, exit code 13. It is the managed user browser, not an automation Chromium.

So the journeys (login / attendance / manual payment / axe-in-browser, RTL + LTR) are **written but not executed**. They will run the first time the owner approves the browser download or they run in CI with Playwright's browser installed. Nothing in them was faked: the selectors were taken from the real pages, and the seed path is proven.

### Lighthouse: NOT measurable

No usable Chrome exists in the sandbox (same two reasons as above), and Lighthouse is not installed. There is no Lighthouse score — before or after — and none is claimed. What was measured instead, honestly: main bundle 509.89 kB / 160.76 kB gzip (+2.1 kB vs H4), Students chunk unchanged 261.39 kB / 75.44 kB gzip, PWA precache 25 entries / 924.42 KiB, Vitest 71/71, backend 281 passed + 7 skipped, axe (jsdom) clean on login + dashboard, Playwright tests listed 14/14. Lighthouse 90+ remains a Phase 16 / CI target.

### VM replacement during H5 (12th time)

Mid-task the service restarted and PostgreSQL was gone again (no processes, no `/var/lib/postgresql`, no `pg_isready`). The dead mirror was NOT the cause this time (`ubuntu.sources` is clean, azure archive). Recovery, all verified: PostgreSQL 16.16 was already installed by the VM replay and accepting connections; databases `bebrand` + `bebrand_test` and the `bebrand` role already existed; the dev DB kept its 27 tables and Alembic head `a1b2c3d4e5f6` (Phase G). Backend re-run after recovery: **281 passed, 7 skipped**. One extra finding: the TEST database has no schema outside pytest runs (pytest creates/drops tables per run — the e2e backend hit `relation "users" does not exist`), so the Playwright backend webServer now runs `alembic upgrade head` before starting uvicorn.

## Bundle size — before / after

| | main JS | gzip |
|---|---|---|
| H4 | 507.79 kB | 159.71 kB |
| **H5** | **509.89 kB** | **160.76 kB** |

Students chunk 261.39 kB / 75.44 kB gzip and Attendance 47.98 kB / 14.27 kB gzip unchanged. PWA adds no runtime cost beyond the service worker (registered once, runs in the background).

## Files created / modified (local only — NOT pushed)

Created:

- `admin-dashboard/public/icons/icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png` — PWA icons (PIL-generated)
- `admin-dashboard/src/components/ErrorBoundary.tsx` — crash fallback + retry
- `admin-dashboard/src/__tests__/quality-h5.test.tsx` — 4 H5 tests (boundary ×2, axe ×2)
- `admin-dashboard/playwright.config.ts` — 2 projects (RTL + LTR), servers on :8001/:4173
- `admin-dashboard/e2e/global.setup.ts` — API seed (org + owner + students + group + fee)
- `admin-dashboard/e2e/helpers.ts` — login helper + RTL/LTR label table
- `admin-dashboard/e2e/auth.spec.ts`, `attendance.spec.ts`, `payment.spec.ts`, `axe.spec.ts` — 14 tests
- `admin-dashboard/e2e/.seed.json` — generated seed (git-ignored, test DB only)

Modified:

- `admin-dashboard/vite.config.ts` — VitePWA plugin (manifest + workbox)
- `admin-dashboard/src/main.tsx` — service worker registration
- `admin-dashboard/src/vite-env.d.ts` — PWA client types reference
- `admin-dashboard/src/App.tsx` — top-level ErrorBoundary
- `admin-dashboard/src/components/Layout.tsx` — page-level ErrorBoundary
- `admin-dashboard/package.json`, `package-lock.json` — vite-plugin-pwa, @playwright/test, @axe-core/playwright, axe-core (dev)
- `.gitignore` — e2e seed + Playwright artifacts

## Known limitations

- Playwright journeys + browser axe + Lighthouse are written but unexecuted in this sandbox (browser blocked — see above). They need the browser download approved or a CI run.
- Frontend Sentry DSN is still missing (owner must create the project) — the boundary logs to console only.
- The e2e super admin (`e2e-admin@example.com`) is a fixed throwaway account on the test DB only — never on the dev DB.
- Page titles/subtitles still hardcoded Arabic (H2 gap) — the e2e LTR run documents which strings stay Arabic.
