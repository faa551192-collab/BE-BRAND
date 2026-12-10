# API_SPECIFICATION.md — BE BRAND SaaS

**Status: Phase 2 — design (2026-12-07). Implemented from Phase 3 onward; the OpenAPI document generated from the code is the authoritative spec.**

## 1. Conventions

- Base path: `/api/v1`. All responses are JSON.
- Auth: `Authorization: Bearer <access_token>` (JWT). No auth = `401`.
- Forbidden (valid token, insufficient permission or wrong organization) = `403`
  with a generic message (never reveals whether the resource exists).
- Not found = `404` (only after the ownership check passes — otherwise `403`).
- Validation error = `422` with field-level details.
- Error envelope: `{"error": {"code": "string", "message": "human readable"}}`.
- Lists: `?page=1&per_page=20` (default 20, max 100) →
  `{"items": [...], "total": n, "page": 1, "per_page": 20}`.
- IDs in URLs and bodies are UUIDs. Timestamps are ISO 8601 UTC.
- Versioning: breaking changes go to `/api/v2`; `/api/v1` is never silently changed.

## 2. Endpoints (MVP)

### Auth
| Method | Path | Who |
|---|---|---|
| POST | `/auth/login` | public (rate-limited) |
| POST | `/auth/refresh` | valid refresh token |
| POST | `/auth/logout` | authenticated |
| POST | `/auth/password-reset/request` | public (generic response) |
| POST | `/auth/password-reset/confirm` | valid reset token |
| GET | `/auth/me` | authenticated |

### Organizations & users
| Method | Path | Who |
|---|---|---|
| POST | `/organizations` | SUPER_ADMIN (creates an org + its owner) |
| GET | `/organizations/{id}` | member of the org / SUPER_ADMIN |
| PATCH | `/organizations/{id}` | ORG_OWNER, ADMIN |
| GET | `/organizations/{id}/members` | ORG_OWNER, ADMIN |
| POST | `/organizations/{id}/members` | ORG_OWNER, ADMIN |
| PATCH | `/organizations/{id}/members/{user_id}` | ORG_OWNER, ADMIN (role change) |
| DELETE | `/organizations/{id}/members/{user_id}` | ORG_OWNER, ADMIN |

### Students
| Method | Path | Who |
|---|---|---|
| GET | `/students` (search/filter/paginate) | ORG_OWNER, ADMIN, TEACHER/ASSISTANT (own groups) |
| POST | `/students` | ORG_OWNER, ADMIN, TEACHER (own groups) |
| GET | `/students/{id}` | owner-scope read (see RBAC_MATRIX) |
| PATCH | `/students/{id}` | ORG_OWNER, ADMIN, TEACHER (own groups) |
| DELETE | `/students/{id}` (soft) | ORG_OWNER, ADMIN |
| POST | `/students/import` (Excel/CSV) | ORG_OWNER, ADMIN |
| GET | `/students/export` | ORG_OWNER, ADMIN, TEACHER (own scope) |

### Groups
| Method | Path | Who |
|---|---|---|
| GET | `/groups` | org members (own scope) |
| POST | `/groups` | ORG_OWNER, ADMIN, TEACHER (own) |
| GET | `/groups/{id}` | owner-scope read |
| PATCH | `/groups/{id}` | ORG_OWNER, ADMIN, TEACHER (own) |
| DELETE | `/groups/{id}` (soft; blocked if students enrolled, unless reassigned) | ORG_OWNER, ADMIN |
| POST | `/groups/{id}/enrollments` | ORG_OWNER, ADMIN, TEACHER (own) |
| DELETE | `/groups/{id}/enrollments/{student_id}` | ORG_OWNER, ADMIN, TEACHER (own) |

### Attendance
| Method | Path | Who |
|---|---|---|
| POST | `/attendance` (one session, many students) | ORG_OWNER, ADMIN, TEACHER/ASSISTANT (own groups) |
| GET | `/attendance?group_id=&date=` | owner-scope read |
| PATCH | `/attendance/{id}` | ORG_OWNER, ADMIN, TEACHER (own groups) |

### Exams & grades
| Method | Path | Who |
|---|---|---|
| POST | `/exams` | ORG_OWNER, ADMIN, TEACHER (own groups) |
| GET | `/exams` | owner-scope read |
| GET | `/exams/{id}` | owner-scope read |
| POST | `/exams/{id}/results` (bulk grade entry) | ORG_OWNER, ADMIN, TEACHER (own groups) |
| PATCH | `/exams/{id}/results/{student_id}` | ORG_OWNER, ADMIN, TEACHER (own groups) |
| GET | `/exams/{id}/results` | owner-scope read |
| GET | `/students/{id}/results` | owner-scope read (student/parent: own only) |

### Homework
| Method | Path | Who |
|---|---|---|
| POST | `/homework` | ORG_OWNER, ADMIN, TEACHER/ASSISTANT (own groups) |
| GET | `/homework?group_id=` | owner-scope read |
| GET | `/homework/{id}` | owner-scope read |
| PATCH | `/homework/{id}` | ORG_OWNER, ADMIN, TEACHER (own groups) — added Phase 17 Step 7 (D-06) |
| DELETE | `/homework/{id}` | ORG_OWNER, ADMIN, TEACHER (own groups) — added Phase 17 Step 7 (D-06); deletes its submissions too |
| POST | `/homework/{id}/submissions` | STUDENT (own) |
| GET | `/homework/{id}/submissions` | owner-scope read — added Phase 17 Step 7 (D-06) |
| PATCH | `/homework/{id}/submissions/{student_id}` | TEACHER (own groups) |

> **Phase 17 Step 7 (D-06) implementation notes:** a homework always
> belongs to exactly one group (`group_id` NOT NULL) and carries
> `total_marks` (NUMERIC(8,2), > 0) — a submission's grade is
> validated 0 ≤ grade ≤ `total_marks`, following the exam-marks
> pattern. `due_date`, when given, must be today or later. A student
> re-submits while ungraded; a graded submission is final (422).
> Grading a student who never submitted is 404, not an upsert.
> Homework creation notifies the group's students + parents
> (`homework_created`); grading notifies that student + parents
> (`homework_graded`). Audit events: `homework.created`,
> `homework.updated`, `homework.deleted`, `homework.submitted`,
> `homework.graded`. Branch scoping needs no extra logic: the group
> carries `branch_id` (Phase 17 Step 2), so the group-scope check is
> the branch check.

### Finance
| Method | Path | Who |
|---|---|---|
| POST | `/fees` | ORG_OWNER, ADMIN |
| GET | `/fees?student_id=&status=` | ORG_OWNER, ADMIN; STUDENT (own only); PARENT (own children only) |
| POST | `/fees/{id}/payments` (idempotency-key header; append-only — corrections are a new payment with `reversal_of`) | ORG_OWNER, ADMIN |
| GET | `/fees/{id}/payments` | ORG_OWNER, ADMIN; STUDENT (own fee only); PARENT (own children's fees only) |
| GET | `/finance/arrears` | ORG_OWNER, ADMIN; STUDENT (own only); PARENT (own children only) |
| GET | `/finance/collection-history` | ORG_OWNER, ADMIN; STUDENT (own only); PARENT (own children only) |

> **Phase 13 change (owner-approved Dec 8, 2026):** finance *reads* are
> open to the person the money belongs to — a student reads only their
> own fees/balance/payment history, a parent only their linked
> children's. Finance *writes* stay OWNER/ADMIN only; teachers and
> assistants still see no finance. An explicit `student_id` outside the
> caller's scope returns 403; an unlinked student gets empty lists
> (200 + total 0).

### Notifications & reports (Phase 13)
| Method | Path | Who |
|---|---|---|
| GET | `/notifications?unread_only=&page=&per_page=` | the caller's own notifications only |
| GET | `/notifications/unread-count` | the caller (own count) |
| PATCH | `/notifications/{id}/read` | the notification's recipient only (other users get 404) |
| POST | `/notifications/read-all` | the caller (their own notifications) |
| GET | `/reports/students/{id}` | owner-scope read (student: own; parent: own children) |
| GET | `/reports/groups/{id}` | owner-scope read (student/parent: own/linked rows only; finance totals OWNER/ADMIN only) |
| GET | `/audit-logs` | ORG_OWNER, ADMIN (own org); SUPER_ADMIN (platform) |

### Subscriptions & platform (Phase 14)
| Method | Path | Who |
|---|---|---|
| GET | `/platform/plans` | SUPER_ADMIN |
| POST | `/platform/plans` | SUPER_ADMIN |
| PATCH | `/platform/plans/{id}` | SUPER_ADMIN |
| GET | `/platform/stats` | SUPER_ADMIN |
| GET | `/platform/organizations?status=&q=&page=&per_page=` | SUPER_ADMIN |
| GET | `/platform/organizations/{id}/subscription` | SUPER_ADMIN |
| PATCH | `/platform/organizations/{id}/subscription` | SUPER_ADMIN |
| GET | `/organizations/{id}/subscription` | ORG_OWNER, ADMIN (own org) |

> **Phase 14 notes:** plans are configurable data (SUPER_ADMIN
> manages them); the seeded plans are configurable defaults, not
> owner-approved prices. Billing is `manual` by default; Stripe ids
> are stored for a future test-mode wiring — no live Stripe call is
> made. Status gates are backend-enforced (RBAC rule 7): trial/active
> full writes within limits; past_due freezes growth (422) but
> operate + pay still work; suspended/cancelled block every write
> (403) while reads work. An expired trial is effectively past_due
> (computed live). Every new org starts on a trial subscription
> (default plan); pre-Phase-14 orgs get one lazily on first read.

### Reports & audit
| Method | Path | Who |
|---|---|---|
| GET | `/reports/students/{id}` | owner-scope read |
| GET | `/reports/groups/{id}` | owner-scope read |
| GET | `/audit-logs` | ORG_OWNER, ADMIN (own org); SUPER_ADMIN (platform) |

## 3. Rules every endpoint follows

1. Authenticate first, then authorize (role + ownership), then validate input.
2. The organization is taken from the caller's membership, never from the request.
3. A failed authorization returns the same generic `403` whether the resource
   exists or not.
4. Writes run inside a transaction; a failure rolls everything back.
5. Sensitive operations (grades, payments, attendance) lock the affected rows
   (`SELECT ... FOR UPDATE`) before changing them.
6. Payments are append-only: no PATCH or DELETE endpoint exists for a payment;
   a correction is a new payment row with `reversal_of` pointing at the original.
