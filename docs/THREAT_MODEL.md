# THREAT_MODEL.md — BE BRAND SaaS

**Status: Phase 2 — design (2026-12-07). Reviewed again in Phase 15 (Independent QA & Security Audit).**

## 1. Scope

- **In scope (MVP):** FastAPI backend, PostgreSQL, React admin dashboard,
  authentication, organizations, students, groups, attendance, exams, grades,
  homework, fees/payments, reports, audit log, Excel/CSV import and export.
- **Out of scope for this model:** Flutter mobile app (later phase),
  subscription billing (Phase 14), external integrations (Phase 3 scope).

## 2. Assets (what an attacker wants)

| Asset | Why it matters |
|---|---|
| Student personal data (many are minors) | Privacy harm, legal exposure; the most sensitive asset |
| Grades and exam results | Academic integrity, parent trust |
| Financial records (fees, payments, arrears) | Money, fraud, disputes |
| Credentials (passwords, tokens) | Keys to every other asset |
| Organization data (rosters, groups, schedules) | Business confidentiality |
| Audit logs | Evidence; tampering hides wrongdoing |
| Platform admin access | Keys to all organizations at once |

## 3. Threat actors

- **Anonymous internet attacker** — credential stuffing, token guessing, scanning.
- **Authenticated low-privilege user** (student, parent, teacher) — tries to
  reach data beyond their scope by changing IDs in URLs/requests.
- **Malicious or compromised organization member** — insider abuse inside
  their own organization.
- **Automated bots** — login brute force, scraping, resource exhaustion.

## 4. Attack surfaces

Login, JWT access/refresh, every API endpoint (especially single-resource
reads/updates), password reset, organization onboarding, Excel/CSV import,
data export (CSV/Excel download), audit log reads.

## 5. Threats and mitigations

| # | Threat | Mitigation (where it is enforced) |
|---|---|---|
| T1 | Credential stuffing / brute force on login | Rate limiting, Argon2id (slow by design), generic error, optional lockout after repeated failures |
| T2 | Stolen access token | Short-lived JWT (minutes), refresh rotation, revocation list |
| T3 | Stolen refresh token | Stored hashed, single-use rotation, reuse detection revokes the whole token family, revoke all on password change |
| T4 | Cross-tenant access (IDOR/BOLA) | Ownership check per resource + org scoping on every query + composite FKs (organization_id) + RLS as defense-in-depth (Phase 15) + explicit cross-tenant tests (Phase 5) |
| T5 | Privilege escalation (role tampering) | Roles assigned server-side only; role changes require ORG_OWNER/ADMIN; nobody can raise their own role |
| T6 | SQL injection | SQLAlchemy ORM, parameterized queries only; no string-built SQL in handlers |
| T7 | XSS (stored/reflected) | React auto-escaping, Content-Security-Policy, no raw HTML from user data |
| T8 | Mass assignment (client sets fields like `role` or `organization_id`) | Pydantic request schemas with explicit fields only; server sets ownership fields |
| T9 | Account enumeration (login / password reset) | Identical generic responses whether the account exists or not |
| T10 | Malicious import file (Excel/CSV) | Type + size validation, safe parser, row-level validation, reject-or-quarantine bad rows, never execute embedded content |
| T11 | CSV injection in exports | Sanitize cell values starting with `=`, `+`, `-`, `@`, tab, CR |
| T12 | Audit log tampering | Append-only table; app code has no UPDATE/DELETE path for it |
| T13 | Resource exhaustion / DoS | Rate limits, pagination caps, upload size limits, query timeouts |
| T14 | Sensitive data in logs / errors | No passwords/tokens in logs; generic error messages; structured logging with redaction |
| T15 | Session fixation / CSRF | JWT in Authorization header (not cookies) for the MVP, so CSRF does not apply; re-evaluate if cookies are ever introduced |
| T16 | Insecure direct file access | Files (later phase) always served through an authorized endpoint with an ownership check, never a public path |
| T17 | Duplicate payment / concurrent modification | Idempotency key + transaction + `SELECT ... FOR UPDATE` on the fee row; payments append-only |
| T18 | Support-mode abuse (SUPER_ADMIN) | Support access is time-limited, explicitly granted, recorded in audit_log with start/end, and expires automatically |

## 6. Residual risks (accepted for the MVP, tracked)

- **R1 — Row-Level Security is not yet enabled in the MVP.** ~~Isolation relies on
  app-level checks + composite FKs + tests. RLS is planned as an additional
  layer in Phase 15; it is never the only layer.~~ **CLOSED in Phase 15
  (2026-12-09):** RLS is now enabled and FORCED on all 16 tenant tables
  (migration `c4d8f2a91b63`, `backend/app/rls.py`); see
  `docs/PHASE15_QA_SECURITY_AUDIT.md` §2. Two implementation bugs were
  found and fixed in-phase (pooled-connection context leak; INSERT ...
  RETURNING also checks USING).
- **R2 — Single-server deployment.** No WAF, no separate DB host in the first
  deployment. Accepted for the MVP; hardened in Phase 16.
- **R3 — No automated secret-scanning in CI yet.** Added in Phase 3 (CI) with
  a pre-commit hook; until then, code review is the control.
