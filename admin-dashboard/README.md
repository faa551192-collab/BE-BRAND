# Be Brand — Admin Dashboard (Phase 10)

React + TypeScript Strict + Vite + Tailwind CSS v4 + Lucide. Arabic-first (RTL),
with an English (LTR) toggle. Every page calls the real BE BRAND backend
(`/api/v1`) — no mock data.

## Run

```bash
npm install
npm run dev        # http://localhost:5173 (proxies /api to http://localhost:8000)
```

The backend must be running first (see `../backend/README.md` or
`../docs/PHASE3_FOUNDATION.md`): PostgreSQL + `uvicorn app.main:app` on port 8000.

To point at a different backend:

```bash
VITE_API_URL=http://localhost:8000/api/v1 npm run dev
```

## Build / test

```bash
npm run build      # tsc -b && vite build
npm test           # Vitest + React Testing Library (jsdom)
npm run typecheck  # tsc -b --noEmit
```

## Structure

- `src/lib/api.ts` — fetch client: JWT access token, silent refresh on 401,
  backend error envelope, `Idempotency-Key` helper.
- `src/lib/auth.tsx` — auth context: `/auth/me`, org switcher, role helpers.
  Role-based UI only hides what the backend already forbids (RBAC is enforced
  server-side; see `docs/RBAC_MATRIX.md`).
- `src/lib/i18n.tsx` — Arabic (RTL, default) / English (LTR) strings.
- `src/pages/` — Login, Dashboard, Organizations, Students, Groups,
  Attendance, Exams, Finance.
- `src/components/` — Layout (sidebar + header + org switcher) and shared UI.

## Notes

- Money is integer piasters in the API; the UI accepts EGP and converts
  (×100) before sending, and formats responses back to EGP.
- All list/create endpoints take the selected organization as a required
  `?organization_id=` query parameter (a selector, not the authority —
  membership is verified by the backend).
- Finance pages are visible only to ORGANIZATION_OWNER / ADMIN (RBAC rule 4);
  other roles get 403 from the backend and the nav item is hidden.
