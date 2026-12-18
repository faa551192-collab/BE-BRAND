# BE BRAND SaaS

**Multi-tenant educational platform for teachers and learning centers.**

> Status: **live trial preview on Railway — NO-GO for real student data
> or real money** until the pilot gate and external engineer re-test pass.
> Local commits ahead of production are **not live** until pushed with the
> owner's explicit go-ahead and verified on the live URLs.
> See [PROJECT_STATUS.md](PROJECT_STATUS.md) for the verified state and
> [docs/RUNBOOK.md](docs/RUNBOOK.md) for operations.

## What this is

BE BRAND SaaS lets a teacher or a learning center run their whole teaching
business from one place: students, groups, attendance, exams, grades,
homework, fees, payments, reports — under their own organization, with their
own subscription.

It is built to be **sold as a subscription product**, not as a demo. Every
feature must work against a real backend and a real database, with real
permissions enforced on the server.

## Product surfaces

| Surface | Stack | Status |
|---|---|---|
| Backend API | Python · FastAPI · PostgreSQL · SQLAlchemy · Alembic · JWT · Argon2id | Live (trial) on Railway |
| Admin Dashboard (PWA) | React · TypeScript (strict) · Vite · Tailwind CSS · Lucide · RTL/LTR | Live (trial) on Railway |
| Mobile app | Flutter · Dart · Arabic RTL (Alexandria / Outfit) | Planned, not built |

## Repository layout

```text
BE-BRAND/
├── backend/            # FastAPI application, SQLAlchemy models, Alembic migrations, tests
├── admin-dashboard/    # React + TypeScript admin web app
├── mobile-app/         # Flutter mobile app
├── docs/               # Mandatory documentation (see docs/README.md)
├── README.md
└── PROJECT_STATUS.md   # Verified state of every phase — read this first
```

## Roles

`SUPER_ADMIN` · `ORGANIZATION_OWNER` · `ADMIN` · `TEACHER` · `ASSISTANT` ·
`STUDENT` · `PARENT`

Permissions are enforced in the **backend**, never by hiding buttons in the UI.
Every organization is isolated from every other organization (multi-tenant);
cross-tenant access is tested explicitly and is a release blocker if it fails.

## Quick start (local)

Prerequisites: Python 3.12, Node 22 (`.nvmrc`), PostgreSQL.

```bash
# Backend
cd backend
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env        # fill locally; never commit .env
alembic upgrade head
uvicorn app.main:app --reload --port 8000

# Frontend (second terminal)
cd admin-dashboard
npm ci
npm run dev
```

Health: `GET /health` (liveness + integration booleans) and
`GET /health/db` (readiness, 503 when the database is unreachable).

## Operations

- [docs/RUNBOOK.md](docs/RUNBOOK.md) — health checks, deploy, backup/restore, incidents, known limits
- [docs/ROLLBACK_PLAN.md](docs/ROLLBACK_PLAN.md) — undoing a bad deploy (code, migration, restore)
- [docs/ENVIRONMENT_VARIABLES.md](docs/ENVIRONMENT_VARIABLES.md) — variable **names only**, never values
- [docs/BACKUP_AND_RESTORE.md](docs/BACKUP_AND_RESTORE.md) — daily age-encrypted backups outside Railway
- [docs/MONITORING.md](docs/MONITORING.md) — Sentry (live in production) and uptime checks
- [docs/REAL_DEVICE_MEASUREMENT_PLAN.md](docs/REAL_DEVICE_MEASUREMENT_PLAN.md) — owner-phone INP/PWA plan (**NOT_MEASURED** yet)

Known limits: payments are Vodafone Cash and/or InstaPay only (card code
dormant); WhatsApp goes from each teacher's own number, targeted, never
bulk; password-recovery delivery is not wired yet (silent, later wave);
web push and real Meta WhatsApp activation are not live.

## Security

- No secrets, API keys, or passwords are ever committed to this repository.
  Configuration uses environment variables; see
  [docs/ENVIRONMENT_VARIABLES.md](docs/ENVIRONMENT_VARIABLES.md) (names only)
  and the `.env.example` templates.
- Passwords are hashed with Argon2id. Sessions use JWT with expiry and
  revocation.
- Security references: OWASP ASVS 5.0.0, OWASP Top 10:2025, OWASP API
  Security Top 10, NIST SSDF. Following them is not a claim of certification.

## Documentation

All mandatory docs live in [`docs/`](docs/README.md) and are updated with
every real change. A document must never describe a function that does not
exist yet — unimplemented items are marked `NOT VERIFIED` / `NOT STARTED`.

## License

Proprietary — © Be Brand. All rights reserved.
