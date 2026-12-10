# PHASE 17 Step 10 — E2E tests + Lighthouse (first real execution)

**Date:** 2026-12-10 (EET) — local only, NOT pushed.
**Baseline before this step:** backend 409 passed + 1 skip (Step 8); frontend 97 passed (Step 9); Playwright E2E 14 tests written in Phase H5 but **never run**; Lighthouse **never measured**.

> Every technical term is explained in one line at its first use, per the owner's rule.

## Result

- **Playwright E2E: 14/14 passed** (7 RTL + 7 LTR), final run 31.4s, exit 0 — the first time the H5 suite has ever executed.
- **Lighthouse (Google's audit that scores a page out of 100 — needs a real Chrome to run) measured for the first time**, v13.8.0, against the local production build: login page and the authenticated dashboard, mobile + desktop.
- **Frontend Vitest: 97/97, tsc clean.** Backend not re-run — untouched by this step, no DB change, no migration.

## What "E2E" and "Lighthouse" are

- "E2E" (end-to-end test) = a test that drives the real app in a real browser like a user would: open the login page, type credentials, click, and assert what the user sees — no mocks.
- "Playwright" = the browser-automation tool that runs those tests: it opens a real Chromium, clicks like a user, and asserts what the user sees.
- "Lighthouse" = Google's audit that scores performance/accessibility/SEO out of 100 — needs a real Chrome to run.
- "axe" = the automated accessibility checker: missing labels, bad contrast, and other barriers for users with disabilities.
- "RTL/LTR" = right-to-left (Arabic) vs left-to-right (English) page direction.
- "PWA" (Progressive Web App) = the site installs on a phone like a real app and keeps working offline from a cache.
- "CSRF" (cross-site request forgery) = a malicious site tricking the victim's browser into sending an authenticated request; the defense here is a double-submit cookie (a readable cookie whose value JavaScript echoes back in a header).
- "httpOnly cookie" = a cookie JavaScript cannot read, so a cross-site-scripting flaw cannot steal the token.
- "CORS" (cross-origin resource sharing) = the browser rule that a page on one origin (here `:4173`) may only call an API on another origin (`:8001`) when that API explicitly allows it.
- "Service worker" = a background script the browser runs for the site: it caches the app files and serves them when the network is gone.
- "LCP" (Largest Contentful Paint) = how long until the biggest visible element appears; "TBT" (Total Blocking Time) = how long the page is frozen while JavaScript runs.

## Browser status — the H5 block is gone

H5 could not run the suite because (1) `npx playwright install chromium` was blocked by the sandbox egress proxy and (2) the only browser on the machine, `/opt/meta-chromium/chrome` ("Muse Browser" 158), refuses to start under Playwright: `Hatch WebGL domain policy is required for browser startup`, exit code 13.

Both facts changed or were worked around in this step:

1. **`npx playwright install chromium` now works** — the proxy no longer blocks the Playwright CDN. Installed: Chrome for Testing 159.0.8154.6 (Playwright chromium v1255) + headless shell + FFmpeg, into `~/.cache/ms-playwright/` (persists in the home directory). No owner approval was needed; no sketchy mirror was used.
2. **`/opt/meta-chromium/chrome` still refuses under Playwright** (same exit-13 error, re-verified this step: all 14 tests failed at browser launch while the config pointed at it). The config now prefers the bundled Chromium and falls back to the managed browser only when no bundled browser exists.

## E2E results — 14/14 passed

Final run (`npx playwright test`, exit 0, 31.4s), against the real local stack: backend uvicorn on `:8001` against the **test** database (`bebrand_test`, migrations applied by the config), production frontend preview on `:4173`. The seed (fresh org + owner + 2 students + 1 group + 1 × 500 EGP fee) is created through the real API per run.

| # | Test | RTL | LTR |
|---|---|---|---|
| 1 | wrong password stays on the login page with an error | ✓ 1.3s | ✓ 1.3s |
| 2 | owner signs in and lands on the dashboard | ✓ 1.5s | ✓ 1.4s |
| 3 | language toggle flips the document direction | ✓ 1.5s | ✓ 1.6s |
| 4 | teacher records a session for the seeded group | ✓ 2.3s | ✓ 2.1s |
| 5 | owner records a manual cash payment on the seeded fee | ✓ 2.3s | ✓ 2.2s |
| 6 | login page has no serious or critical axe violations | ✓ 1.5s | ✓ 1.4s |
| 7 | dashboard after login has no serious or critical axe violations | ✓ 2.4s | ✓ 2.5s |

## Bugs found and fixed (all with evidence — nothing faked)

The suite went 0/14 → 4/14 → 11/14 → 12/14 → 13/14 → 14/14 across the runs in this step. Each failure was a real defect, fixed and re-run.

### Setup / config bugs (the suite could not run at all)

1. **`e2e/global.setup.ts` — seed 401'd (Step 8 fallout).** The setup read `access_token` from the login JSON, but Step 8 returns no token in JSON anymore (httpOnly cookies only), so every seeded call sent `Authorization: Bearer undefined` and got 401. Fixed: the setup now keeps a cookie jar across its API calls and sends the `X-CSRF-Token` header on writes (cookie-authenticated writes require it). Evidence: first run failed at `POST /organizations → 401`; after the fix the seed prints `e2e seed: org …, group …, fee …`.
2. **`playwright.config.ts` — pointed at the managed browser.** It used `/opt/meta-chromium/chrome` whenever it existed; that binary exits 13 under Playwright. Fixed: prefer the bundled Chromium (`~/.cache/ms-playwright/chromium-*/chrome-linux64/chrome`), fall back to the managed browser only when no bundled browser exists.
3. **Config parse error (my own typo, fixed same step).** A comment I added contained `*/` inside a `/* */` block comment, closing it early (`chromium-*/chrome-linux`). Fixed the comment text.
4. **Bundled-browser detection looked in the wrong folder.** Playwright installs to `chrome-linux64`, not `chrome-linux`. Fixed the detection (checks both).
5. **The built frontend talked to the wrong backend, and CORS blocked the right one.** The checked-in `dist/` was built with the default API URL `http://localhost:8000/api/v1` (the demo/dev backend), but the E2E backend runs on `:8001` against the test DB — so the seeded user did not exist where the app looked, and the login failed with a generic error (the browser also blocked the cross-origin call: the local `.env` sets no `CORS_ALLOW_ORIGINS`). Fixed in the config: the frontend webServer now rebuilds with `VITE_API_URL=http://localhost:8001/api/v1` before serving preview, and the backend webServer gets `CORS_ALLOW_ORIGINS=http://localhost:4173`. Evidence: direct `curl` login to `:8001` with the seed credentials returned 200 while the UI showed "حدث خطأ غير متوقع".

### Test bugs (the specs were wrong, not the app)

6. **`attendance.spec.ts` — `selectOption({ label: /E2E Group/ })`.** Playwright's `label` takes a plain string, not a regex (immediate error: `options[0].label: expected string, got object`). Fixed to a string — which then exposed the deeper issue: the option's label is `E2E Group · prep1`, and `selectOption` label-matching is exact, so `'E2E Group'` retried the full 30s and never matched (proven with a probe script that logged every request: no `POST /attendance` ever arrived). Fixed properly: select by the seeded group id (`selectOption(seed.groupId)`).
7. **Specs hardcoded the sidebar name as Arabic `'القائمة الرئيسية'`.** The nav label is translated (`t.mainMenu` → "Main menu" in English), so both LTR journeys timed out waiting for it. Fixed: `mainMenu` added to the helpers language table; specs use `t.mainMenu`.
8. **The helpers' English table was stale (Step 9 fallout).** H5 recorded the Attendance/Finance tabs, payment form and success banners as hardcoded Arabic; Step 9 translated them. The LTR runs timed out on `'تسجيل جلسة'` / `'الرسوم'` while the page showed "Record session" / "Fees". Fixed: the English table now carries the real strings, verified against `src/lib/i18n.tsx` and the LTR snapshots (`Record session`, `Group`, `Save session attendance`, `Fees`, `Amount (EGP)`, `Record payment`, `Payment recorded`, `Recorded attendance for 2 students`).

### Real app bugs (found by the tests, fixed in the app)

9. **Login button rendered indigo instead of brand red — and failed contrast.** The shared `Button` concatenated classes as a plain string (`${styles} ${className}`), so both `bg-accent` and the Login page's `bg-[#e8112d]` landed in the class list and `bg-accent` won in the built CSS. On the dark-scoped login page `--accent` is `#818cf8` (indigo-400): white text on it is 2.98:1, below the 4.5:1 WCAG AA bar — axe flagged it serious. Fixed: `Button` now merges with the existing `cn()` (tailwind-merge) helper, so a caller's `className` really overrides the variant. Login is the only call site passing a `bg-` override (verified by grep), so nothing else changes. The button is now red `#e8112d` on white text (~4.6:1, passes).
10. **Login tagline too faint.** `text-zinc-500` (`#71717b`) on the dark card, 3.03:1 — axe serious. Fixed: `text-zinc-400`.
11. **Dashboard "faint" text too faint (light theme).** `--faint: #94a3b8` (slate-400) on white is 2.56:1 — axe flagged 4 nodes on the dashboard. Fixed: light-theme `--faint` is now `#64748b` (slate-500, 4.76:1 on white — the same value as `--muted`). Faint text is slightly darker across the light dashboard; it is still visibly secondary to main text.
12. **The `Ctrl K` hint chip too faint.** `text-faint` on `bg-surface-muted` (`#f1f5f9`) was 2.34:1. Fixed: the kbd is now `bg-surface text-muted` — 4.76:1 in light theme, ~5.3:1 in dark.
13. **Quick-search button: no accessible name on mobile + name mismatch on desktop.** The button's label and hint were `بحث سريع (Ctrl+K)`, but the visible text is `بحث سريع` + `Ctrl K` (no parens, no `+`) — axe's `label-content-name-mismatch` (serious). Removing the `aria-label` fixed desktop (visible text becomes the name) but Lighthouse mobile caught the follow-on: at mobile width the label and hint are hidden (`md:block`), so the button is icon-only with no name at all (`button-name` fail). Fixed properly: `aria-label` restored, `quickSearchHint` values changed to `بحث سريع Ctrl K` / `Quick search Ctrl K` (exactly the visible text), and a `{' '}` text node added between the label span and the kbd — without it the two inline elements concatenate with no space (`Quick searchCtrl K`) and the name check fails in the LTR run. Evidence: LTR dashboard axe failed on the restored label, passed after the space node; all 4 axe tests pass now.

## Lighthouse results — measured for the first time

Tool: Lighthouse 13.8.0 via `npx` (npm registry reachable), `CHROME_PATH` = the Playwright bundled Chromium, flags `--no-sandbox --disable-dev-shm-usage --disable-gpu --headless=new`. Two gotchas on the way: Lighthouse 13 ignores `--chrome-path` and needs the `CHROME_PATH` env var; and chrome-launcher starts Chrome headed by default, which dies with `Missing X server or $DISPLAY` in this sandbox — `--headless=new` fixes it. Target: the local production build (`vite preview` on `:4173`, backend `:8001`, test DB). The dashboard runs used the seeded owner's real session cookie (`--extra-headers`); the runs show 0 × 401, so the authenticated dashboard was really measured. Raw JSON saved under `docs/lighthouse/` (`login-desktop.json`, `login-mobile.json`, `dashboard-desktop.json`, `dashboard-mobile.json`).

### Login page (`/login`)

| | Performance | Accessibility | Best practices | SEO |
|---|---|---|---|---|
| Desktop | **100** | **98** | **96** | **83** |
| Mobile | **92** | **98** | **96** | **83** |

Mobile metrics: FCP 1.4s, LCP 1.4s, TTI 2.6s, TBT 330ms, CLS 0. Desktop: FCP/LCP 0.4s, TTI 0.6s, TBT 20ms, CLS 0. Total transfer 193 KiB over 11 requests (main bundle 170 KiB).

Failing audits (same on both): `landmark-one-main` (login page has no `<main>` landmark — real, small); `errors-in-console` (Google Fonts CSS fails with `ERR_TUNNEL_CONNECTION_FAILED` — the sandbox proxy blocks Google Fonts, an environment artifact, not the app; plus the logged-out session probe `GET /auth/me` → 401 and `POST /auth/refresh` → 401, by design; plus `/favicon.ico` → 404 — real, the app ships no favicon, only PWA icons); `valid-source-maps` (the build ships no source maps — real, small); `meta-description` (no meta description — real, small); `robots-txt` (29 parse errors — `vite preview`'s SPA fallback serves `index.html` for `/robots.txt`, a preview artifact, not a real defect); `unused-javascript` (84 KiB of the main bundle unused on the login page — real, small; the login page loads the whole app bundle).

### Dashboard (`/`, authenticated as the seeded owner)

| | Performance | Accessibility | Best practices | SEO |
|---|---|---|---|---|
| Desktop | **88** | **100** | **96** | **82** |
| Mobile | **66** | **100** | **96** | **82** |

Mobile metrics: FCP 1.4s, LCP 4.0s, TTI 4.0s, TBT 1,840ms, CLS 0.001. Desktop: FCP 0.4s, LCP 1.2s, TTI 1.2s, TBT 250ms, CLS 0.012. Same failing audits as login (meta description, robots-txt preview artifact, source maps, console errors — here only the Fonts tunnel failure + favicon 404, no 401s), plus on mobile: `unused-javascript` (70 KiB), `bootup-time` 1.4s, `mainthread-work-breakdown` 4.6s — the single 170 KiB bundle's script evaluation (1,163ms) plus long tasks up to 807ms under mobile CPU throttling.

**The headline:** mobile dashboard performance is the weak spot (59–66 across three runs — run-to-run variance under throttling, latest 66; desktop 88). The cause is one big bundle doing all its work on the main thread, not the network (192 KiB total). The fix is code-splitting the route chunks (the login page already shows the pattern: 84 KiB unused there) — **not done in this step**; it is the follow-up. The H5 target of "Lighthouse 90+" is met on the login page and on desktop dashboard, but **not on mobile dashboard (66)**.

**Accessibility after the fixes: 100 on the dashboard (both), 98 on login** (only the missing `<main>` landmark). Best practices 96 everywhere (console errors + source maps, above).

## Commands run (real output)

```text
$ npx playwright install chromium
  Chrome for Testing 159.0.8154.6 (playwright chromium v1255) downloaded to ~/.cache/ms-playwright/chromium-1255
  Chrome Headless Shell 159.0.8154.6 downloaded to ~/.cache/ms-playwright/chromium_headless_shell-1255

$ npx playwright test --list
  Total: 14 tests in 4 files

$ npx playwright test        (final run, after all fixes)
  14 passed (31.4s)

$ npx tsc -b --noEmit        → clean
$ npx vitest run
  Test Files  14 passed (14)
  Tests  97 passed (97)

$ npx lighthouse@13.8.0 http://localhost:4173/login --preset=desktop   → 100 / 98 / 96 / 83
$ npx lighthouse@13.8.0 http://localhost:4173/login (mobile)           → 92 / 98 / 96 / 83
$ npx lighthouse@13.8.0 http://localhost:4173/ --preset=desktop (authed) → 88 / 100 / 96 / 82
$ npx lighthouse@13.8.0 http://localhost:4173/ (mobile, authed)        → 66 / 100 / 96 / 82
```

## Files created / modified (local only — NOT pushed)

Created:

- `docs/PHASE17_STEP10_E2E_LIGHTHOUSE.md` — this file.
- `docs/lighthouse/login-desktop.json`, `login-mobile.json`, `dashboard-desktop.json`, `dashboard-mobile.json` — raw Lighthouse reports.

Modified:

- `admin-dashboard/e2e/global.setup.ts` — cookie-jar auth + CSRF header (Step 8 fallout).
- `admin-dashboard/playwright.config.ts` — prefer bundled Chromium; rebuild frontend with `VITE_API_URL=http://localhost:8001/api/v1`; backend webServer gets `CORS_ALLOW_ORIGINS=http://localhost:4173`.
- `admin-dashboard/e2e/helpers.ts` — `mainMenu` in the language table; English strings updated to the real Step 9 translations; stale "hardcoded Arabic" note corrected.
- `admin-dashboard/e2e/attendance.spec.ts` — select the group by seeded id, not by label.
- `admin-dashboard/e2e/payment.spec.ts` — sidebar lookup uses `t.mainMenu`.
- `admin-dashboard/src/components/ui.tsx` — `Button` merges classes with `cn()` (tailwind-merge) so caller overrides win.
- `admin-dashboard/src/pages/Login.tsx` — tagline `text-zinc-500` → `text-zinc-400`.
- `admin-dashboard/src/index.css` — light-theme `--faint` `#94a3b8` → `#64748b`.
- `admin-dashboard/src/components/Layout.tsx` — search-button `aria-label` restored with a matching value; `{' '}` between label and kbd; kbd `bg-surface text-muted`.
- `admin-dashboard/src/lib/i18n.tsx` — `quickSearchHint` values `بحث سريع Ctrl K` / `Quick search Ctrl K`.

Not modified: backend (untouched), live Railway deployment, demo data. `dist/` was rebuilt during the step and restored to the default build (API URL `:8000`) at the end, as found.

## Known limitations / follow-ups (not done here)

- **Mobile dashboard performance (66) is below the 90+ target.** Needs route code-splitting; follow-up step, not a config tweak.
- **Small Lighthouse items left:** login page needs a `<main>` landmark; add a meta description; ship a `favicon.ico`; ship source maps (or accept the best-practices point loss); the logged-out session probe logs two 401s to the console (by design — the app probes the session on mount).
- **Dark-theme contrast is only partly covered.** The axe suite runs in the default (light) theme. Untested: dark-theme `--faint` (`#64748b` on dark surface ≈ 2.7:1) and dark-theme `--accent` (`#818cf8` with white text ≈ 2.98:1) wherever a primary `Button` renders inside a `.dark` scope outside the cinema scope (which uses red). Same class of defect as the ones fixed here — worth a dark-mode axe pass later.
- **Gotcha for the next run:** `reuseExistingServer: true` (non-CI) means a stale `vite preview` already listening on `:4173` shadows the config's rebuild — the suite then tests the old bundle. This step hit it once (the Lighthouse re-run measured a stale build until `dist/` was rebuilt by hand). Kill any preview on `:4173` before running, or run with `CI=1`.
- **Playwright browsers are installed in this sandbox only** (`~/.cache/ms-playwright/`). A fresh VM needs `npx playwright install chromium` again (now unblocked) or a CI run.
- The E2E seed (`e2e/.seed.json`, throwaway test accounts) lives on the **test** database only and is git-ignored.
