# SECURITY_REQUIREMENTS.md — BE BRAND SaaS

**Status: Phase 2 — design (2026-12-07). Each requirement is verified by a test in Phase 4–5 and re-checked in Phase 15.**

**Phase 15 re-check (2026-12-09):** all requirements re-verified — full backend suite 226/226 + frontend 40/40. New in Phase 15: SEC-API-05 extended (per-user 60/min limiter on import/export/reports/audit/upload, D-02); SEC-AUTH-07 denylist expanded 15 → 38 entries (D-09); SEC-API-07 CSV formula injection fixed (D-01); RLS enabled as Layer 3 (D-07/R1 closed). Open items from the Phase 15 defect register: JWT in localStorage (accepted risk, httpOnly cookies + CSRF is a Phase 16 item), frontend tests not in CI, no burned-in video watermark, no homework router. Full register + checklists A/H0: `docs/PHASE15_QA_SECURITY_AUDIT.md`.
**References (not certifications): OWASP ASVS 5.0.0, OWASP Top 10:2025, OWASP API Security Top 10, NIST SSDF.**

## Authentication (AUTH)

- **SEC-AUTH-01** Passwords are hashed with Argon2id (memory-hard parameters
  set in config, never hard-coded weak values). Plain-text passwords are never
  stored, logged, or returned.
- **SEC-AUTH-02** Access tokens are JWT, short-lived (≤ 15 minutes), signed
  with a secret from the environment (never in git).
- **SEC-AUTH-03** Refresh tokens rotate on every use, are stored hashed
  (SHA-256), expire, and can be revoked. Logout revokes; password change
  revokes all sessions.
- **SEC-AUTH-04** Login is rate-limited (per IP + per account). After repeated
  failures the account is temporarily locked.
- **SEC-AUTH-05** Login and password-reset responses are identical whether the
  account exists or not (no enumeration).
- **SEC-AUTH-06** Password reset uses a single-use, short-lived (≤ 1 hour),
  hashed token sent to the registered contact only.
- **SEC-AUTH-07** A minimum password policy is enforced (length ≥ 10) and
  commonly breached passwords are rejected (checked against a denylist).
- **SEC-AUTH-08** Refresh-token reuse detection: presenting an already-rotated
  refresh token revokes the whole token family for that user and logs a
  security event.

## Authorization (AUTHZ)

- **SEC-AUTHZ-01** Every endpoint enforces authorization in the backend.
  The UI never decides permissions.
- **SEC-AUTHZ-02** Every single-resource operation verifies ownership
  (resource.organization_id == caller's organization) before acting.
- **SEC-AUTHZ-03** The organization is derived from the authenticated user's
  membership, never from client-supplied `organization_id`.
- **SEC-AUTHZ-04** Roles are assigned server-side only; role changes require
  ORGANIZATION_OWNER or ADMIN; a user cannot raise their own role.
- **SEC-AUTHZ-05** Financial data is visible only to ORGANIZATION_OWNER and
  ADMIN (see RBAC_MATRIX.md).
- **SEC-AUTHZ-06** Students see only their own data; parents see only their
  own children's data (via `guardian_links`).

## Input validation & API (API)

- **SEC-API-01** All input is validated by Pydantic schemas (explicit fields
  only — no mass assignment).
- **SEC-API-02** All database access uses SQLAlchemy parameterized queries;
  no string-built SQL.
- **SEC-API-03** Every list endpoint paginates (default 20, max 100) and
  every query has a timeout.
- **SEC-API-04** Error responses are generic (no stack traces, no SQL, no
  internal paths). Details go to server logs only.
- **SEC-API-05** Rate limits apply to auth endpoints and to expensive
  operations (import, export, reports).
- **SEC-API-06** Uploaded files (import) are validated by type and size,
  parsed with a safe library, and never executed or served back raw.
- **SEC-API-07** Exported CSV/Excel cells are sanitized against formula
  injection (leading `= + - @`, tab, CR).

## Data protection (DATA)

- **SEC-DATA-01** HTTPS in production (TLS 1.2+); HSTS enabled.
- **SEC-DATA-02** Secrets live in environment variables or a secret manager;
  never in git, never in logs, never in error messages. `.env.example`
  contains placeholders only.
- **SEC-DATA-03** Only the minimum personal data is collected. Student data
  is never used for marketing and never exposed publicly by default.
- **SEC-DATA-04** Backups are encrypted and restore is tested (Phase 16).
- **SEC-DATA-05** Audit log is append-only; the application has no code path
  that updates or deletes audit rows.
- **SEC-DATA-06** Money is stored as integer minor units (piasters for EGP);
  never floats, never NUMERIC for money.
- **SEC-DATA-07** Payments are append-only: no UPDATE or DELETE on payment
  rows; a correction is a new row with a negative amount and `reversal_of`.
- **SEC-DATA-08** Composite foreign keys include `organization_id`, so a row
  cannot reference another organization's row.

## Logging & monitoring (LOG)

- **SEC-LOG-01** Structured logs for auth events, role changes, payments,
  exports, and failed authorization attempts.
- **SEC-LOG-02** Logs never contain passwords, tokens, or secrets.
- **SEC-LOG-03** Production errors are monitored and alerted (Phase 16).

## Configuration (CONF)

- **SEC-CONF-01** Production runs with debug off, docs endpoints restricted,
  and secure headers (CSP, X-Content-Type-Options, Referrer-Policy,
  X-Frame-Options).
- **SEC-CONF-02** Dependencies are pinned and scanned for known
  vulnerabilities in CI (Phase 3).
- **SEC-CONF-03** CORS allows only the known admin-dashboard origin(s).
