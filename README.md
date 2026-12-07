# BE BRAND SaaS

**Multi-tenant educational platform for teachers and learning centers.**

> Status: **PHASE 0 complete — PHASE 1 (Product Discovery) in progress.**
> See [PROJECT_STATUS.md](PROJECT_STATUS.md) for the verified state of every phase.
> This repository is the single source of truth for the BE BRAND SaaS product.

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
| Backend API | Python · FastAPI · PostgreSQL · SQLAlchemy · Alembic · JWT · Argon2id | Not started |
| Admin Dashboard | React · TypeScript (strict) · Vite · Tailwind CSS · Lucide · RTL/LTR | Not started |
| Mobile app | Flutter · Dart · Arabic RTL (Alexandria / Outfit) | Not started (later phase) |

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

## Build order (phases 0–16)

0. Environment & Capability Audit ✅
1. Product Discovery — in progress (see `PRODUCT_REQUIREMENTS.md`, DRAFT)
2. Architecture & Threat Modeling
3. Foundation (repo structure, DB, migrations, base tests)
4. Authentication & Authorization
5. Organization & Tenant Isolation
6. Core Management (students, groups, import)
7. Attendance
8. Exams & Grades
9. Finance
10. Admin Web
11. Teacher Experience
12. Student & Parent Experience
13. Notifications & Reports
14. Subscription & Commercial Readiness
15. Independent QA & Security Audit
16. Deployment & Launch

No phase starts until the previous one has a gate report (real test results,
real errors, what was NOT verified) and the owner approves it. `APPROVED` is
the owner's call only.

## Security

- No secrets, API keys, or passwords are ever committed to this repository.
  Configuration uses environment variables; see `.env.example` (added in
  Phase 3).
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
