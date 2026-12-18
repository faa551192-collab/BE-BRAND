# Runbook — BE BRAND operations

Day-to-day operation of the live system. Companion docs:
`docs/ENVIRONMENT_VARIABLES.md` (names only), `docs/BACKUP_AND_RESTORE.md`,
`docs/MONITORING.md`, `docs/ROLLBACK_PLAN.md`,
`docs/REAL_DEVICE_MEASUREMENT_PLAN.md`.

## Current state (honest, Dec 16 2026)

- Production runs on **Railway** (frontend + API services). It is a
  **trial preview**: **NO-GO for real student data or real money** until
  the pilot gate and the external engineer re-test pass.
- Local release-candidate work may exist ahead of production. **Local
  commits are not live** until they are pushed with the owner's explicit
  go-ahead and verified on the live URLs (see "Deploy").
- **Sentry is live in production** (errors only, no PII by default).
- **Daily encrypted backup** runs outside Railway: `age`-encrypted dumps.
  The age **private key currently exists only on one VM** — the owner
  still needs **two copies stored outside that machine** (see
  `docs/BACKUP_AND_RESTORE.md`, key custody). Losing it makes every
  encrypted dump permanently unrecoverable.
- Payments: **Vodafone Cash and/or InstaPay only**, per teacher. Card
  code is dormant (`CARD_PAYMENTS_ENABLED` off).
- WhatsApp messages go **from each teacher's own number**, targeted per
  student, never bulk. Manual `wa.me` links are free; automation is a
  paid add-on and only activates after payment.
- Password recovery is **silent with no delivery channel yet**
  (deferred to a later wave): a reset request does not reach the user.
  Do not promise self-service recovery until that wave ships.

## Health checks

| Check | URL / command | Healthy means |
|---|---|---|
| Liveness | `GET /health` on the API service | `200`, `status: ok`, correct `environment`, integration booleans as expected (`sentry: true` in production) |
| Readiness | `GET /health/db` on the API service | `200` only when the database answers; `503 degraded` otherwise (5s probe cap). This is the URL an uptime monitor should poll |
| Post-deploy smoke | `python3 scripts/live_smoke.py --frontend <frontend-url> --api <api-url> --marker <expected-build-marker>` | Exit 0: served shell carries the expected build marker, service worker is the current shell, no-cache headers present, API `/health` ok |
| Pilot readiness | `scripts/pilot_check.py` | See the script header; run before any pilot decision |

After changing any environment variable on Railway, redeploy and open
`/health`: it proves the variable landed on the right service
(booleans only, never values).

## Local development

Prerequisites: Python 3.12, Node 22 (`.nvmrc`), PostgreSQL, Redis (only
for the worker), `age` (only for encrypted backups).

Backend:

```bash
cd backend
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env        # fill locally; never commit .env
alembic upgrade head        # database changes only via Alembic
uvicorn app.main:app --reload --port 8000
python -m worker            # optional: background jobs (needs Redis)
pytest                      # uses TEST_DATABASE_URL, never production
```

Frontend:

```bash
cd admin-dashboard
npm ci
npm run dev                 # Vite dev server
npm run typecheck && npm run lint && npm test
npm run build               # production build (tsc + vite)
npm run test:e2e            # Playwright journeys
```

## Deploy

1. **Owner gate first.** Nothing is pushed or deployed until the owner
   explicitly says to send it. Local PASS ≠ live.
2. Before a risky deploy/migration, take a manual backup
   (`docs/BACKUP_AND_RESTORE.md`) and confirm the latest daily encrypted
   backup exists.
3. Push the approved batch as one unit (no one-by-one pushes; CI minutes
   are finite). Note: `.github/workflows/` changes may need the owner's
   browser route — the integration cannot edit workflow files.
4. Railway builds/deploys the frontend and API services. The backend
   container runs `alembic upgrade head` before starting uvicorn
   (`backend/Dockerfile`).
5. Verify live, in order: `/health` → `/health/db` →
   `scripts/live_smoke.py` with the new build marker → first-click check
   of each affected role on the live URL (login, landing screen, the
   changed flow). A green CI run alone is not proof the owner sees it.
6. Watch Sentry for new issues after the deploy.

If verification fails, follow `docs/ROLLBACK_PLAN.md` — do not stack
fix-on-fix on production under time pressure.

## Backup & restore (summary)

Full procedure and proven drill history: `docs/BACKUP_AND_RESTORE.md`.

- `scripts/backup.sh` — verified `pg_dump` (custom format); with
  `BACKUP_AGE_RECIPIENT` set it encrypts to `*.dump.age` and deletes the
  plaintext. Plaintext must never leave the host.
- `scripts/backup-scheduled.sh` — scheduled wrapper (lock, log, 14-day
  retention, failure alert). Daily encrypted copy is kept **outside
  Railway**.
- `scripts/restore.sh <dump> <target-db>` — restores into a **separate**
  database and verifies tables/row counts; restoring over the live dev
  database is refused without `--force`. Decrypt first with the age
  private key (`age -d -i <key-file> ...`).
- Run a **monthly restore drill** into a scratch database; backup
  freshness is not monitored by the app itself.
- Open risk until closed: age private key escrow (two owner copies
  outside the VM).

## Incidents — first moves

| Symptom | First moves |
|---|---|
| `/health/db` 503 | Check Railway Postgres status; check API logs (exception type only, no credentials); Sentry for the first error; do not restart blindly in a loop |
| `/health` shows `sentry: false` in production | `SENTRY_DSN` missing or set on the wrong service; fix variable, redeploy, re-check `/health` |
| Users see the old UI after deploy | Run `live_smoke.py` with the expected marker; stale service-worker shell is the known failure mode — see rollback plan, "service worker" section |
| Login failures spike | Check rate-limit/lockout settings and Redis if `RATE_LIMIT_BACKEND` uses it; check Sentry |
| Backup failure alert | Check disk/retention and `BACKUP_AGE_RECIPIENT`; a plaintext dump left behind must be encrypted or deleted, never shared |

## Known limits / NOT_MEASURED

- Real-device INP and PWA install on the owner's phone:
  **NOT_MEASURED** — plan in `docs/REAL_DEVICE_MEASUREMENT_PLAN.md`.
  Headless numbers are a baseline, not a device measurement.
- GitHub Actions execution of the newest CI budget/e2e gates:
  NOT_MEASURED until the batch is pushed (local runs pass).
- Flutter mobile app: planned, not built. The web app is a PWA.
- Web push: not live. Real Meta WhatsApp activation: not live.
- Password-recovery delivery: not wired (silent), later wave.
- Files still stored in PostgreSQL; do not sell large storage tiers
  before the object-storage move.
- English (LTR) coverage is complete for login/shell/role homes;
  deeper screens are still Arabic-first.
