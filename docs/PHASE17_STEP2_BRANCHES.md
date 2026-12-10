# Phase 17 Step 2 — Multi-Branch Support

Owner decision Dec 9, ~19:22 EET: "I'm not leaving anything for after
launch — I want everything ready before launch." There was no branch
spec: `DATABASE_SCHEMA.md` said "Branches (Phase 14, Phase 3 scope) —
deferred; no branch endpoints", `DECISION_LOG` D-010 said it "needs an
owner decision + spec", and no `Branch` model and no `branch_id`
existed anywhere. This step designs and builds the minimal version,
consistent with the existing multi-tenant model. It does NOT invent an
enterprise feature set.

Terms, explained at first use:
- **Branch** — one physical location of an organization (a center, e.g.
  Manty and Shubra El Kheima). An organization can have several
  branches; every student and every group belongs to exactly one.
- **Default branch** — the one branch of an organization that new
  students and groups land on when no branch is given. Every org has
  exactly one.
- **Tenant table** — a table whose rows belong to one organization
  (`organization_id` on every row); the app, the composite foreign
  keys and Row-Level Security (RLS) together stop org A ever seeing
  org B's rows.
- **RLS (Row-Level Security)** — a PostgreSQL feature: the database
  itself filters rows by the session's organization, so even a bug in
  the app cannot leak another org's data. `FORCE ROW LEVEL SECURITY`
  makes it apply to the table owner too (the app connects as owner).
- **Composite foreign key** — a foreign key over two columns
  (`branch_id`, `organization_id`); a row can only point at a branch
  of its own organization, never another org's branch.
- **Partial unique index** — a uniqueness rule that only applies to
  rows matching a condition (`WHERE is_default`): at most one default
  branch per organization, while non-default branches are unlimited.

## Design decisions

1. **New `branches` table.** `id` (UUID), `organization_id` (FK to
   organizations), `name`, optional `address` / `phone`, `is_active`
   (default true), `is_default` (default false), `created_at` /
   `updated_at`. `UNIQUE (id, organization_id)` like every other
   tenant table, plus the partial unique index above for one default
   per org. Migration `f05435a18077` (revises `5610a61ce3c7`).
2. **`branch_id` on students and groups only.** A group belongs to one
   branch; a student belongs to one branch. Memberships stay org-level:
   there are no branch-scoped roles in this step, so every member of
   the org sees every branch — a branch is a label/filter, not a
   visibility boundary. Branch-scoped staff visibility (e.g. a teacher
   who only sees their own branch) would need a membership↔branch
   mapping and is a future step, not built here.
3. **Default-branch rule.** The migration creates one default branch
   per existing org, named "Main branch", and assigns all its existing
   students and groups to it — nothing that worked before breaks.
   Org creation creates one too. Creating a student/group without
   `branch_id` uses the org's default branch. If an org somehow has
   no default branch (only possible for orgs created by direct DB
   inserts, e.g. in tests), the service auto-creates "Main branch" on
   the spot rather than failing the request.
4. **Scoping rules.**
   - A `branch_id` from another org is a generic 403; a `branch_id`
     that exists nowhere is a 404 (same `load_org_row` semantics as
     every other cross-org check).
   - A deactivated branch cannot take new students/groups (422), but
     keeps its existing rows.
   - The default branch cannot be deactivated (409) and cannot be
     unset (409) — an org must always have a default. Setting another
     branch as default unsets the old one in the same transaction.
   - Branch moves (PATCH student/group `branch_id`) are OWNER/ADMIN
     only. Sending the row's current branch is a no-op, not a move —
     so a teacher editing a student's details or their own group's
     name is not blocked by the branch field.
   - A student may be enrolled in a group of another branch of the
     same org (e.g. a makeup session at the other center). Enrollment
     does not check branches.
   - Branch writes are blocked when the subscription is suspended or
     cancelled (`require_writes_allowed`, same as other writes).
     There is no plan limit on branches, so `past_due` does NOT freeze
     branch management (branches are org structure, not growth).
5. **RLS.** `branches` gets the same org-scoped policy + `FORCE ROW
   LEVEL SECURITY` as the other tenant tables (Phase 15 pattern) in
   the same migration — not deferred, because the table is a tenant
   table and the pattern is one policy per table. Tenant tables: 20 →
   21 (`tests/test_rls.py` `TENANT_TABLES`).
6. **Import/export.** The CSV/XLSX import has no branch column;
   imported students land on the default branch. The CSV export has
   no branch column either (unchanged). A branch column on either is
   a later step if the owner asks for it.

## API

Base: `/api/v1/organizations/{organization_id}/branches`
(`app/routers/branches.py`, service `app/branches.py`).

| Method | Path | Who | Notes |
|---|---|---|---|
| POST | `/organizations/{org}/branches` | OWNER/ADMIN | First branch of an org with no default becomes the default. 201. |
| GET | `/organizations/{org}/branches` | any member | Paginated; inactive branches included, `is_active` on the row. |
| GET | `/organizations/{org}/branches/{id}` | any member | Cross-org id: 403; missing: 404. |
| PATCH | `/organizations/{org}/branches/{id}` | OWNER/ADMIN | `name` / `address` / `phone` / `is_default` / `is_active`. |
| DELETE | `/organizations/{org}/branches/{id}` | OWNER/ADMIN | Deactivates (soft): `is_active=false`. Default: 409. Already inactive: 409. |

Students/groups (`app/routers/students.py`, `app/routers/groups.py`,
service `app/core.py`):
- `branch_id` accepted on create (omitted = default branch) and on
  update (omitted = no change); returned on every student/group
  object (`branch_id`, never null).
- `?branch_id=` filter on `GET /students` and `GET /groups`
  (cross-org branch: 403).

Audit events (append-only, `audit_logs`): `branch.created`,
`branch.updated`, `branch.deactivated` — all with `target_type`
`"branch"`.

## Frontend

- `Organizations` page: a "الفروع" (Branches) section under the org
  card — list with default/inactive badges, create form, "تعيين
  افتراضيًا" (set as default) and "إلغاء التفعيل" (deactivate) buttons
  for OWNER/ADMIN. (`admin-dashboard/src/pages/Organizations.tsx`)
- `Groups` page: branch selector on the create form (default = the
  org's default branch), branch selector on the edit dialog, branch
  filter above the list, branch column in the table.
  (`admin-dashboard/src/pages/Groups.tsx`)
- `Students` page: branch selector in the shared create/edit form
  (`lib/studentForm.ts`: `branch_id`, `''` = default), branch filter
  in the search card, branch column in the table.
  (`admin-dashboard/src/pages/Students.tsx`)
- Shared: `Branch` type + `branch_id` on `Student`/`Group`
  (`lib/types.ts`); `useBranches` + `useInvalidateBranches` and
  `branch_id` on `StudentsParams` (`lib/queries.ts`).
- RTL default + LTR toggle: all new UI uses the same logical
  properties (`text-start`, `ms-`, `ps-`) and shared components as
  the rest of the dashboard, so it flips with the direction toggle;
  verified by the existing `rtl-h2.test.tsx` suite (both directions)
  plus the new branch tests.

## Tests

Backend (`backend/tests/test_branches_phase17.py`, 12 tests):
branch CRUD + RBAC (teacher 403, cross-org 403, missing 404),
default-branch switching + guards (409s), deactivate/reactivate,
student/group defaulting to the default branch, explicit branch,
cross-org/missing/deactivated branch on create (403/404/422),
branch filters on both lists, OWNER-only branch moves, audit
events, first-branch-becomes-default vs. org-with-default.
`tests/test_rls.py`: `branches` added to `TENANT_TABLES` (RLS
enabled + FORCED + policy asserted) and a direct-SQL visibility
test through the non-superuser role. Existing tests that build
`Student`/`Group` rows directly (`test_money.py`,
`test_performance_phase_g.py`, `test_rls.py`, `test_tenancy.py`,
`test_tenant_isolation.py`) now create a branch first via the new
`tests/helpers.py::make_branch` helper — `branch_id` is NOT NULL.

Frontend (`admin-dashboard/src/__tests__/branches.test.tsx`,
5 tests, fetch mocked with real API shapes): branches list with
default badge, create, set-as-default, deactivate, students branch
filter + branch column, groups create selector + branch filter.

## Verification

- Backend: full suite `venv/bin/python -m pytest -q` — **304 passed,
  2 skipped, 0 failed** in 538.77s on real PostgreSQL (baseline before
  this step: 286 passed / 7 skipped = 293 total; +13 new tests — 12 in
  `test_branches_phase17.py`, 1 RLS branch test — and +5 passed from
  skips, because the non-superuser `bebrand_rls_test` role was created
  on this VM so the RLS visibility tests run instead of skipping. The
  2 remaining skips are the pre-existing environmental ones: the Redis
  live test (no Redis in this VM) and the backup/restore test (needs a
  superuser-created `bebrand_restore_test` DB — created afterwards,
  `test_reliability.py` then 8/8, so the only remaining skip is Redis).
  One real bug was found by the full suite and fixed in-phase: the
  default-switch flushed the old-default-unset and the new-default-set
  in one batched statement, tripping the partial unique index — the
  unset is now flushed first (see `app/branches.py`).
- Frontend: `npm test` — **79 passed, 0 failed, 11 files** (73
  pre-existing — the parallel student-redesign work added 1 test since
  Step 1's 72 — + 6 new branch tests); `npx tsc -b --noEmit` clean;
  `npm run build` passes (built in 21.21s; PWA precache 25 entries,
  955.85 KiB). One earlier concurrent run showed timing flakes
  (branches + unrelated old tests) while tsc/build/pytest ran at the
  same time on 1.5 shared CPUs; the clean re-run is 79/79.
- Migration verified on the real dev DB: `alembic upgrade head`
  applies `f05435a18077`, `branches` has RLS enabled + FORCED with
  policy `branches_tenant_isolation`; `alembic downgrade 5610a61ce3c7`
  + re-upgrade also verified.

## Open items / assumptions (flagged, not silent)

- Branches are NOT a visibility boundary (decision 2 above). If the
  owner wants branch-scoped staff, that is a new step.
- No branch column on student import/export (decision 6).
- No plan limit on the number of branches (decision 4).
- The default branch is named "Main branch" (English, like the
  seeded plan names); the owner can rename it from the Organizations
  page.
- Cross-branch enrollment is allowed (decision 4).
