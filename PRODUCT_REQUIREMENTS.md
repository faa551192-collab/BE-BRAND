# PRODUCT_REQUIREMENTS.md — BE BRAND SaaS

**Status: DRAFT — Phase 1, pending owner review (2026-12-07)**
**Source:** owner brief + Master Execution Prompt. Nothing here is implemented yet.

## 1. Product vision

A multi-tenant SaaS platform that lets a teacher or a learning center run
their teaching business from one place, and lets Be Brand sell that platform
as a subscription to other teachers and centers.

## 2. Target customers

- Independent teachers.
- Learning centers (سناتر) and multi-branch institutions.
- Teachers with assistants or a team.
- Students and parents as platform users.

## 3. Users and roles

| Role | Meaning |
|---|---|
| SUPER_ADMIN | Be Brand platform owner — manages the whole SaaS |
| ORGANIZATION_OWNER | Owner of one teacher/center organization |
| ADMIN | Organization administrator |
| TEACHER | Teacher inside an organization |
| ASSISTANT | Teacher's assistant |
| STUDENT | Student |
| PARENT | Parent of a student |

Permissions are defined per role and per operation (read / create / update /
delete / export / manage users / reports / financial data / org settings) in
`RBAC_MATRIX.md` (Phase 2) and enforced in the backend.

## 4. MVP scope (Phase 1 — first sellable version)

The MVP must include, working against a real backend and database:

1. Organization account creation + organization setup.
2. Users and roles management.
3. Student management.
4. Groups / classes management + adding students to groups.
5. Student import from Excel / CSV with data validation.
6. Attendance: present / absent / late.
7. Exam creation.
8. Grade entry + result calculation.
9. Homework creation + follow-up.
10. Manual fees and payments.
11. Arrears view + collection history.
12. Student and group reports.
13. Search, filter, export.
14. Organization settings.
15. Audit log of important operations.

## 5. Phase 2 scope (after MVP sells)

- Full Teacher Studio.
- Student interface.
- Parent interface.
- Notifications.
- Homework files / learning materials.
- Student progress tracking.
- Deeper reports.

## 6. Phase 3 scope

- Subscriptions and automated billing.
- Branch management.
- Advanced analytics.
- External integrations.
- Mobile apps when needed.
- Scaling and automation.

## 7. Non-goals for MVP

- No payment-gateway billing in the MVP (manual fees/payments only).
- No mobile app in the MVP (web admin first; Flutter in a later phase).
- No social features exposing student data by default.

## 8. Hard requirements (apply from Phase 1, never deferred)

- **Multi-tenant isolation:** every record belongs to an organization; every
  API request verifies ownership; changing an ID in a URL/request must never
  expose another organization's data. Cross-tenant tests are mandatory and a
  release blocker.
- **Security:** Argon2id passwords, JWT with expiry + revocation, login
  rate-limiting, no account-enumeration leaks, no secrets in git, OWASP ASVS
  5.0 as the verification reference.
- **Data integrity:** constraints, foreign keys, transactions, rollback on
  failure, no inconsistent financial/educational data after a failed operation.
- **Minors' data:** collect the minimum, never expose a student to an
  unauthorized user, separate student/parent permissions.
- **No fake data:** no mock data presented as real, no decorative buttons, no
  unconnected pages in the final product.

## 9. Success criteria for the MVP

- An organization owner can complete the full loop (create org → add students
  → group → attendance → exam → grades → payment → report) with no mock data.
- Every role's permissions are tested through the backend, including denial cases.
- Cross-tenant access is proven impossible by explicit tests.
- Backup + restore is proven by an actual restore test (Phase 16).

## 10. Open questions for the owner

1. Hosting: local/cloud decision for the first deployment (Phase 16).
2. Payment provider for subscriptions (Phase 14).
3. Pricing plans (Phase 14).
4. Is the first paying customer Be Brand itself (dogfooding) or an external teacher/center?
