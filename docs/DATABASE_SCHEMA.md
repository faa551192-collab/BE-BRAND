# DATABASE_SCHEMA.md — BE BRAND SaaS

**Status: Phase 2 — design (2026-12-07). No tables created yet; implemented in Phase 3 via Alembic.**

## Conventions

- Primary keys: `UUID` (`gen_random_uuid()`), never sequential integers.
- Every table: `id UUID PK`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`,
  `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`.
- Every tenant-owned table: `organization_id UUID NOT NULL REFERENCES organizations(id)`,
  with an index on `organization_id`. No tenant row exists without an organization.
- Composite foreign keys include `organization_id`: a child row references its
  parent by `(parent_id, organization_id)`, so a row can never point at another
  organization's row. Each tenant table therefore also carries
  `UNIQUE (id, organization_id)` (in addition to its PK) so the composite
  reference is legal.
- Soft delete (`deleted_at TIMESTAMPTZ NULL`) only for `students` and `groups`.
  Everything else: foreign keys with `ON DELETE RESTRICT` unless stated.
- Money: integer minor units (piasters for EGP; e.g. `15000` = 150.00 EGP). Never floats, never NUMERIC for money. Currency stored as `currency CHAR(3)` (default `EGP`). Marks/grades keep `NUMERIC(8,2)` (e.g. 7.5/10) — marks are not money.
- All timestamps are UTC in the database; display converts to Africa/Cairo.

## Tables

### organizations
| column | type | notes |
|---|---|---|
| id | UUID PK | |
| name | TEXT NOT NULL | center/teacher display name |
| slug | TEXT NOT NULL UNIQUE | URL-safe identifier |
| phone | TEXT | |
| address | TEXT | |
| subscription_status | TEXT NOT NULL DEFAULT 'trial' | `trial` / `active` / `past_due` / `suspended` (billing in Phase 14) |
| settings | JSONB NOT NULL DEFAULT '{}' | org settings (Phase 6+) |

### users
| column | type | notes |
|---|---|---|
| id | UUID PK | |
| email | CITEXT UNIQUE | nullable only if phone-only login is added later; for now required |
| phone | TEXT UNIQUE | nullable |
| full_name | TEXT NOT NULL | |
| password_hash | TEXT NOT NULL | Argon2id; never log, never return |
| is_active | BOOLEAN NOT NULL DEFAULT true | |
| is_super_admin | BOOLEAN NOT NULL DEFAULT false | platform-level flag, separate from org roles |

### organization_memberships
One row = one user's role inside one organization. A user may belong to several orgs.
| column | type | notes |
|---|---|---|
| id | UUID PK | |
| organization_id | UUID NOT NULL FK → organizations, index | |
| user_id | UUID NOT NULL FK → users, index | |
| role | TEXT NOT NULL | `ORGANIZATION_OWNER` / `ADMIN` / `TEACHER` / `ASSISTANT` / `STUDENT` / `PARENT` |
| UNIQUE (organization_id, user_id) | | one role per user per org |

### students
| column | type | notes |
|---|---|---|
| id | UUID PK | |
| organization_id | UUID NOT NULL FK, index | |
| full_name | TEXT NOT NULL | |
| phone | TEXT | student phone (nullable for minors) |
| parent_phone | TEXT | |
| grade_level | TEXT NOT NULL | `prep1` / `prep2` / `prep3` (+ later stages) |
| notes | TEXT | |
| deleted_at | TIMESTAMPTZ NULL | soft delete |

### guardian_links
| column | type | notes |
|---|---|---|
| id | UUID PK | |
| organization_id | UUID NOT NULL FK, index | |
| parent_user_id | UUID NOT NULL FK → users, index | |
| student_id | UUID NOT NULL FK → students, index | |
| UNIQUE (parent_user_id, student_id) | | one parent linked once per student |

### groups
| column | type | notes |
|---|---|---|
| id | UUID PK | |
| organization_id | UUID NOT NULL FK, index | |
| teacher_user_id | UUID NULL FK → users | owning teacher |
| name | TEXT NOT NULL | e.g. "Prep 3 — Saturday 4pm" |
| grade_level | TEXT NOT NULL | |
| schedule_note | TEXT | |
| deleted_at | TIMESTAMPTZ NULL | soft delete |

### group_enrollments
| column | type | notes |
|---|---|---|
| id | UUID PK | |
| organization_id | UUID NOT NULL FK, index | denormalized for scoping |
| group_id | UUID NOT NULL FK → groups | |
| student_id | UUID NOT NULL FK → students | |
| UNIQUE (group_id, student_id) | | a student joins a group once |
| enrolled_at | TIMESTAMPTZ NOT NULL DEFAULT now() | |

### attendance_records
| column | type | notes |
|---|---|---|
| id | UUID PK | |
| organization_id | UUID NOT NULL FK, index | |
| group_id | UUID NOT NULL FK → groups, index | |
| student_id | UUID NOT NULL FK → students, index | |
| session_date | DATE NOT NULL | |
| status | TEXT NOT NULL | `present` / `absent` / `late` |
| recorded_by | UUID NOT NULL FK → users | |
| UNIQUE (group_id, student_id, session_date) | | no double attendance for one session |

### exams
| column | type | notes |
|---|---|---|
| id | UUID PK | |
| organization_id | UUID NOT NULL FK, index | |
| group_id | UUID NULL FK → groups | null = organization-wide exam |
| title | TEXT NOT NULL | |
| total_marks | NUMERIC(8,2) NOT NULL CHECK (total_marks > 0) | |
| exam_date | DATE | |

### exam_results
| column | type | notes |
|---|---|---|
| id | UUID PK | |
| organization_id | UUID NOT NULL FK, index | |
| exam_id | UUID NOT NULL FK → exams, index | |
| student_id | UUID NOT NULL FK → students, index | |
| marks | NUMERIC(8,2) NOT NULL CHECK (marks >= 0) | app enforces marks <= exam.total_marks |
| UNIQUE (exam_id, student_id) | | one result per student per exam |

### homework
| column | type | notes |
|---|---|---|
| id | UUID PK | |
| organization_id | UUID NOT NULL FK, index | |
| group_id | UUID NOT NULL FK → groups, index | |
| title | TEXT NOT NULL | |
| description | TEXT | |
| due_date | DATE | |
| created_by | UUID NOT NULL FK → users | |

### homework_submissions
| column | type | notes |
|---|---|---|
| id | UUID PK | |
| organization_id | UUID NOT NULL FK, index | |
| homework_id | UUID NOT NULL FK → homework, index | |
| student_id | UUID NOT NULL FK → students, index | |
| status | TEXT NOT NULL DEFAULT 'pending' | `pending` / `submitted` / `graded` |
| UNIQUE (homework_id, student_id) | | |

### fees
| column | type | notes |
|---|---|---|
| id | UUID PK | |
| organization_id | UUID NOT NULL FK, index | |
| student_id | UUID NOT NULL FK → students, index | |
| amount | INTEGER NOT NULL CHECK (amount > 0) | piasters (minor units) |
| currency | CHAR(3) NOT NULL DEFAULT 'EGP' | |
| due_date | DATE | |
| status | TEXT NOT NULL DEFAULT 'unpaid' | `unpaid` / `partial` / `paid` |
| description | TEXT | |

### payments
| column | type | notes |
|---|---|---|
| id | UUID PK | |
| organization_id | UUID NOT NULL FK, index | |
| fee_id | UUID NOT NULL FK → fees, index | |
| student_id | UUID NOT NULL FK → students, index | |
| amount | INTEGER NOT NULL CHECK (amount <> 0) | piasters; positive = received, negative = reversal/refund |
| currency | CHAR(3) NOT NULL DEFAULT 'EGP' | |
| method | TEXT NOT NULL | `cash` / `transfer` / `other` (MVP: manual) |
| received_by | UUID NOT NULL FK → users | |
| idempotency_key | TEXT UNIQUE | prevents double-charging on retry |
| received_at | TIMESTAMPTZ NOT NULL DEFAULT now() | |
| reversal_of | UUID NULL FK → payments | set when this row reverses another payment |

**Append-only:** the app never UPDATEs or DELETEs a payment row; a correction is a new row with a negative amount and `reversal_of` set. A fee's status is derived from the sum of its payments.

### audit_logs (append-only)
| column | type | notes |
|---|---|---|
| id | UUID PK | |
| organization_id | UUID NULL FK, index | null = platform-level action |
| actor_user_id | UUID NULL FK → users | null = system |
| action | TEXT NOT NULL | e.g. `student.create`, `payment.record`, `role.change` |
| target_type | TEXT | e.g. `student`, `payment` |
| target_id | UUID | |
| details | JSONB NOT NULL DEFAULT '{}' | never contains passwords or tokens |
| created_at | TIMESTAMPTZ NOT NULL DEFAULT now() | no UPDATE/DELETE allowed by app code |

### refresh_tokens
| column | type | notes |
|---|---|---|
| id | UUID PK | |
| user_id | UUID NOT NULL FK → users, index | |
| token_hash | TEXT NOT NULL UNIQUE | SHA-256 of the token; the raw token is never stored |
| expires_at | TIMESTAMPTZ NOT NULL | |
| revoked_at | TIMESTAMPTZ NULL | |
| replaced_by | UUID NULL FK → refresh_tokens | set when this token is rotated |
| rotated_at | TIMESTAMPTZ NULL | when it was rotated |
| created_at | TIMESTAMPTZ NOT NULL DEFAULT now() | |

**Reuse detection:** presenting a token whose row already has `rotated_at` set (already used) revokes the whole token family for that user and logs a security event.

### password_resets
| column | type | notes |
|---|---|---|
| id | UUID PK | |
| user_id | UUID NOT NULL FK → users, index | |
| token_hash | TEXT NOT NULL UNIQUE | |
| expires_at | TIMESTAMPTZ NOT NULL | short-lived (≤ 1 hour) |
| used_at | TIMESTAMPTZ NULL | single-use |

## Indexes (besides PKs and the organization_id indexes above)

- `users(email)`, `users(phone)` — unique, for login lookup.
- `students(organization_id, grade_level)` — grade lists.
- `attendance_records(group_id, session_date)` — session reports.
- `exam_results(exam_id)` and `(student_id)` — results by exam / by student.
- `payments(fee_id)` — collection history per fee.
- `audit_logs(organization_id, created_at)` — org audit trail.

## What this schema deliberately does NOT include yet

- Subscriptions/billing tables (Phase 14).
- File attachments (Phase 13) — added with their own tables, always with
  `organization_id` and an owner check.
- Notifications (Phase 13).
- Branches (Phase 14, Phase 3 scope).
