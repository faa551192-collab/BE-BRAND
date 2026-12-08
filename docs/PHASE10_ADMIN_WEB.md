# PHASE 10 — Admin Web

**Status: COMPLETE (implementation + tests), 2026-12-08.**
First frontend phase: the admin dashboard, React + TypeScript Strict + Vite +
Tailwind CSS v4 + Lucide, Arabic-first RTL with an English LTR toggle. Every page
calls the real backend `/api/v1` — no mock data anywhere in the UI.

## What was built

`admin-dashboard/` (scaffolded from scratch; only a `.gitkeep` existed before):

| File | Purpose |
| --- | --- |
| `package.json` / `package-lock.json` | react 18.3.1, react-dom 18.3.1, react-router-dom 6.30.0, lucide-react 0.469.0; dev: vite 6.4.6, @vitejs/plugin-react 4.3.4, typescript 5.7.2, tailwindcss 4.0.0, @tailwindcss/vite 4.0.0, vitest 3.2.4, @testing-library/react 16.1.0, @testing-library/jest-dom 6.6.3, @testing-library/user-event 14.5.2, jsdom 25.0.1 |
| `vite.config.ts` | react + tailwindcss plugins; dev proxy `/api` → `http://localhost:8000`; Vitest jsdom + `src/__tests__/setup.ts` |
| `tsconfig.json` | strict, `noUnusedLocals`, `noUnusedParameters`, `verbatimModuleSyntax` |
| `index.html` | Arabic RTL default (`lang="ar" dir="rtl"`), Alexandria + Outfit Google Fonts |
| `src/index.css` | Tailwind v4 import, font theme, RTL helpers |
| `src/vite-env.d.ts` | Vite client types |
| `src/lib/types.ts` | All API types (User, Organization, Student, Group, Attendance, Exam, Fee, Payment, Arrears, …); money helpers `piastersToEgp` / `formatEgp` |
| `src/lib/api.ts` | Fetch client: JWT access token from localStorage, silent refresh on 401 (one retry), backend error envelope, `login`, `logout`, `newIdempotencyKey`, `qs` |
| `src/lib/auth.tsx` | AuthProvider, `useAuth`, ProtectedRoute; org selection from `/auth/me` memberships (persisted in localStorage); role helpers `canManageOrg`, `canSeeFinance`, `canManageStudents` |
| `src/lib/i18n.tsx` | Arabic (RTL, default) / English (LTR) strings; `dir` switched on `<html>` |
| `src/components/ui.tsx` | Card, Button, Input, Select, Field, Spinner, EmptyState, ErrorBox, PageHeader, Stat, Pagination |
| `src/components/Layout.tsx` | Sidebar + header + org switcher + language toggle + logout; Finance nav hidden unless `canSeeFinance` |
| `src/App.tsx` | Routes: `/login` public; `/`, `/organizations`, `/students`, `/groups`, `/attendance`, `/exams`, `/finance` protected |
| `src/main.tsx` | Entry (StrictMode) |
| `src/pages/Login.tsx` | Login wired to POST `/api/v1/auth/login`; backend error shown verbatim |
| `src/pages/Dashboard.tsx` | Stats (students, groups, arrears) + latest students + latest fees |
| `src/pages/Organizations.tsx` | Org detail, members list, add member, change role, remove member; SUPER_ADMIN create-org form |
| `src/pages/Students.tsx` | Search/filter/paginate, create/edit/delete, detail modal with guardians, CSV export, Excel/CSV import |
| `src/pages/Groups.tsx` | List/create/edit/delete, enrollments add/remove |
| `src/pages/Attendance.tsx` | Record session (per-student present/absent/late), records list, per-student summary |
| `src/pages/Exams.tsx` | Exams list/create, bulk results entry, single-result correction, grade summary |
| `src/pages/Finance.tsx` | Fees list/create (EGP input → piasters), payments with `Idempotency-Key`, reversals (negative amount + `reversal_of`), arrears, collection history |
| `src/__tests__/setup.ts` | `@testing-library/jest-dom/vitest` |
| `src/__tests__/app.test.tsx` | 8 tests (see below) |
| `README.md` | How to run/build/test |

### Design rules followed

- **Real API only.** Every page fetches from the backend and handles
  loading / error / empty states. No mock data, no decorative buttons.
- **Organization is a selector, not the authority.** Every list/create call
  sends the selected org as a required `?organization_id=` query parameter;
  membership is verified by the backend (a SUPER_ADMIN without support mode
  gets 403 — verified in the smoke check).
- **RBAC is backend-enforced.** The UI only hides what the backend already
  forbids: Finance nav is hidden unless the role is ORGANIZATION_OWNER/ADMIN
  (RBAC rule 4); teachers/assistants/students/parents get 403 from the API.
- **Money is integer piasters in the API.** The UI accepts EGP and converts
  (×100) before sending, and formats responses back to EGP.
- **No secrets in code or Git.** The API base is `VITE_API_URL` or the dev
  proxy; `node_modules/`, `dist/`, `*.tsbuildinfo` are gitignored.

## Environment incident (8th VM replacement)

PostgreSQL was gone again at the start of Phase 10 (`pg_isready` not found).
A system `apt-get update` (PID 817) was still downloading on the slow mirror
(~22 kB/s, 187 MB of lists in `partial/`). After it finished:

```bash
sudo apt-get install -y postgresql   # already newest: 16+257build1.1
sudo pg_ctlcluster 16 main start     # cluster existed, was down
pg_isready                            # /var/run/postgresql:5432 - accepting connections
```

Role + databases recreated from `backend/.env` (DATABASE_URL /
TEST_DATABASE_URL parsed with Python; values never printed):

```bash
cd backend && alembic upgrade head    # -> de01f7c135e7, create all phase 3 foundation tables
python -m pytest -q                   # 149 passed in 249.25s (0:04:09)
```

Baseline re-verified: **149/149 backend tests pass** (Phases 3–9 unchanged).

## Commands and real results

```bash
node --version   # v24.22.1
npm --version    # 10.9.4
cd admin-dashboard
npm install      # added 204 packages in 1m
npx tsc -b --noEmit   # clean (0 errors)
npx vitest run        # Test Files 1 passed (1); Tests 8 passed (8); Duration 3.50s
npm run build         # tsc -b && vite build; vite v6.4.6 building for production...
                      # ✓ 1595 modules transformed; ✓ built in 4.05s
                      # dist/index.html 0.76 kB; dist/assets/index-DJkWCj9Y.js 248.46 kB (gzip 71.28 kB)
```

### Problems found and fixed (not hidden)

1. **Vitest 2.1.8 bundles its own nested Vite 5**, which conflicted with the
   top-level Vite 6 plugin types (`vite.config.ts` failed typecheck with a
   `Plugin<any>` mismatch). Fixed by upgrading Vitest to **3.2.4** (the
   Vite 6 matched pair); `tsc -b --noEmit` then passed clean.
2. **i18n type mismatch**: `Strings = (typeof STRINGS)['ar']` made the English
   object unassignable (literal types). Fixed with
   `Record<Lang, Record<string, string>>`.
3. **Finance reversal used stale state**: the reversal button set
   `payAmountEgp` with `setState` then immediately called `recordPayment`,
   which read the old value. Fixed by passing the amount as a parameter
   (`amountEgpOverride`).
4. **Three test-selector failures** (not app bugs): the login test looked for
   a heading that is never rendered, and two tests used `getByText('الطلاب')`
   which matches both the sidebar link and the page title. Fixed the
   selectors (placeholder/button assertions; `getByRole('link', ...)`).

## Frontend tests (Vitest + React Testing Library, jsdom)

`src/__tests__/app.test.tsx` — backend mocked at the fetch level with real API
shapes; the real backend is exercised by the smoke check below. **8/8 pass:**

1. login renders the form (email placeholder, password label, دخول button).
2. login shows the backend error on wrong credentials (401 envelope message).
3. login succeeds and lands on the dashboard with real student data.
4. role gating: Finance nav hidden for a TEACHER.
5. role gating: Finance nav shown for an ORGANIZATION_OWNER.
6. students page renders the API list and opens the detail view (guardians).
7. students page shows the empty state when the API returns no students.
8. api client sends the `organization_id` selector on list calls.

## Smoke check against the real running backend

```bash
# backend
cd backend && source venv/bin/activate
uvicorn app.main:app --host 127.0.0.1 --port 8000
curl http://127.0.0.1:8000/health       # {"status":"ok","app":"BE BRAND SaaS"}
curl http://127.0.0.1:8000/health/db   # {"status":"ok","database":"connected"}

# frontend dev server (proxy /api -> localhost:8000)
cd admin-dashboard && npx vite --host 127.0.0.1 --port 5173
curl http://127.0.0.1:5173/            # 200, <html lang="ar" dir="rtl">
curl http://127.0.0.1:5173/api/v1/auth/me
  # {"error":{"code":"unauthorized","message":"Authentication required."}} 401
  # identical to the direct backend call — proxy forwards correctly

# production build served
npx vite preview --host 127.0.0.1 --port 4173
curl http://127.0.0.1:4173/            # 200, <div id="root"> present
curl http://127.0.0.1:4173/assets/index-DJkWCj9Y.js  # 200
```

Real auth flow (curl, against the live backend):

| Step | Result |
| --- | --- |
| POST `/auth/register` (bootstrap, `is_super_admin: true`) | **201** — user `smoke10@example.com` |
| POST `/auth/login` | **200** — access + refresh tokens |
| GET `/auth/me` | **200** — `is_super_admin: true`, memberships `[]` |
| POST `/organizations` (owner_email/owner_password/owner_full_name) | **201** — `Smoke Center 10`, slug `smoke-center-10`, status `trial` |
| POST `/auth/login` as org owner | **200** — membership `ORGANIZATION_OWNER` on the new org |
| GET `/students?organization_id=…` (owner) | **200** — `total: 0`, then create student → `total: 1`, `Smoke Student`, `prep1` |
| GET `/groups`, `/exams`, `/attendance`, `/fees`, `/finance/arrears`, `/finance/collection-history` (owner) | **200** each |
| GET `/students?organization_id=…` (SUPER_ADMIN, no support mode) | **403** `forbidden` — correct RBAC |

Notes:

- The first register attempt without `is_super_admin: true` correctly
  returned 401 (bootstrap requires the first super admin); that is backend
  behavior, not a bug.
- Org creation requires `owner_email`, `owner_password`, **and**
  `owner_full_name` (Phase 5: org + owner in one transaction).
- Leftover smoke data in dev DB `bebrand` (clearly identifiable dev data,
  same pattern as Phases 5–7): user `smoke10@example.com` (SUPER_ADMIN),
  org `Smoke Center 10` + owner `owner10@example.com`, student
  `Smoke Student`. It cannot be removed without deleting append-only audit
  rows.

## CI note (needs the parent / browser)

`.github/workflows/ci.yml` does **not** run frontend tests — the GitHub App has
no `workflows` permission, so this phase could not update it (a write fails
with 403). The frontend tests (`npm test`) and build (`npm run build`) were
run locally and pass. If CI should run them, the parent adds a frontend job
to `ci.yml` via browser (e.g. `npm ci && npm run build && npm test` in
`admin-dashboard/` on Node 24).

## Files created/modified in this phase

New under `admin-dashboard/` (27 files): `README.md`, `index.html`,
`package.json`, `package-lock.json`, `vite.config.ts`, `tsconfig.json`,
`src/App.tsx`, `src/main.tsx`, `src/index.css`, `src/vite-env.d.ts`,
`src/lib/types.ts`, `src/lib/api.ts`, `src/lib/auth.tsx`, `src/lib/i18n.tsx`,
`src/components/ui.tsx`, `src/components/Layout.tsx`,
`src/pages/Login.tsx`, `src/pages/Dashboard.tsx`,
`src/pages/Organizations.tsx`, `src/pages/Students.tsx`,
`src/pages/Groups.tsx`, `src/pages/Attendance.tsx`, `src/pages/Exams.tsx`,
`src/pages/Finance.tsx`, `src/__tests__/setup.ts`,
`src/__tests__/app.test.tsx`.

Modified: `.gitignore` (`*.tsbuildinfo`), `PROJECT_STATUS.md` (Phase 10
COMPLETE), `docs/PHASE10_ADMIN_WEB.md` (this file).

Never pushed: `backend/.env`, `node_modules/`, `dist/`, `*.tsbuildinfo`.

## Next

Phase 11 — Teacher Experience. The dashboard shell, auth, i18n, and API
client from this phase are the pattern for the remaining web/mobile work.
