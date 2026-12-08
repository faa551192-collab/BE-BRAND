# PHASE5_ORG_TENANCY.md — Phase 5: Organization & Tenant Isolation

**Status: COMPLETE (2026-12-08). Tests: 80 passed, 0 failed (40 Phase 3+4 + 40 new Phase 5). No Alembic migration needed (organizations + organization_memberships tables existed from Phase 3).**

## 1) What was implemented

### Reusable tenancy layer — `backend/app/tenancy.py`
The single place where isolation rules live, so every later phase inherits
them instead of re-implementing scoping per endpoint:
- `require_org_member(session, user_id, organization_id)` — any-role
  membership, else generic 403 (no existence leak).
- `scoped_select(model, organization_id, include_deleted=False)` — every
  query against a tenant table carries the `organization_id` filter (plus
  the soft-delete filter where the model has one).
- `load_org_row(session, model, row_id, organization_id)` — 404 when the
  row does not exist anywhere; generic 403 when it exists in another
  organization (the caller must not learn it exists); the row when it
  belongs to this organization.

### Organization service — `backend/app/organizations.py`
- `create_organization` — SUPER_ADMIN only; slug validated
  (`^[a-z0-9]+(?:-[a-z0-9]+)*$`, normalized to lowercase) and unique
  (409 on duplicate); creates the org + its owner user + the
  ORGANIZATION_OWNER membership in ONE transaction — any failure rolls
  the whole thing back (no orphan org; tested).
- `get_organization` — any member (any role) may read their org;
  SUPER_ADMIN reads any org (platform scope). Non-member gets a generic
  403 whether the org exists or not; SUPER_ADMIN asking for a missing
  org gets 404.
- `update_organization` — ORG_OWNER / ADMIN only. Only name / phone /
  address / settings change; `slug` and `subscription_status` are
  immutable here (slug is the stable URL identifier; subscription_status
  is billing, Phase 14).
- `list_members` — ORG_OWNER / ADMIN, or SUPER_ADMIN with an active
  support grant. Paginated (`?page=&per_page=`, default 20, max 100).
  Never returns a password hash.
- `add_member` — ORG_OWNER / ADMIN. Existing user (by email) or a brand
  new user (email + password + full_name). 409 if already a member.
  Only ORGANIZATION_OWNER may grant the ORGANIZATION_OWNER role.
- `change_member_role` — ORG_OWNER / ADMIN. Nobody may change their own
  role (RBAC rule 6); only ORGANIZATION_OWNER may grant ORGANIZATION_OWNER;
  the last owner cannot be demoted (409).
- `remove_member` — ORG_OWNER / ADMIN. Nobody may remove themselves;
  the last owner cannot be removed (409). Only the membership row is
  deleted — the user account survives (it may belong to other orgs).
- Every mutation writes an audit row (`org.created`, `org.updated`,
  `org.member_added`, `org.member_role_changed`, `org.member_removed`).

### Endpoints — `backend/app/routers/organizations.py` (`/api/v1/organizations`)
POST `` (SUPER_ADMIN, 201) · GET `/{id}` · PATCH `/{id}` (OWNER/ADMIN) ·
GET `/{id}/members` · POST `/{id}/members` (201) ·
PATCH `/{id}/members/{user_id}` · DELETE `/{id}/members/{user_id}`.
All per API_SPECIFICATION.md §2/§3 (auth first, then authorize; org from
the caller's membership; generic 403; error envelope).

### Hardening decisions (documented, consistent with RBAC rule 6)
- A caller may not grant a role above their own level: an ADMIN cannot
  grant ORGANIZATION_OWNER (403).
- The last ORGANIZATION_OWNER cannot be demoted or removed (409) — an
  organization must never be left ownerless.
- SUPER_ADMIN reads org metadata (platform scope) but manages members
  only with an active, time-limited support grant (RBAC rule 5).

## 2) What was tested

`pytest -v` on real PostgreSQL (bebrand_test), 80 passed, 0 failed
(40 Phase 3+4 + 40 new: 28 in `test_organizations.py`, 12 in
`test_tenancy.py`).
- Org CRUD: create (SUPER_ADMIN 201, owner can log in), forbidden for
  org members (403), duplicate slug (409), bad slugs (422), slug
  normalization to lowercase, failed owner creation rolls the org back
  (same slug works again), get as member/SUPER_ADMIN (200), non-member
  (403, generic message), SUPER_ADMIN missing org (404), patch by
  owner/admin (200, slug + subscription_status unchanged even when
  sent), patch by teacher / cross-org (403).
- Members: list (pagination shape, no password hash), teacher list
  (403), SUPER_ADMIN list without support (403) / with support (200),
  add existing user (201), add new user (201, can log in), duplicate
  (409), unknown email without password (422), ADMIN granting OWNER
  (403), change role (200), self-change (403), ADMIN granting OWNER
  (403), demote last owner (409), non-member target (404), remove
  (200, membership gone, user account survives and can log in),
  self-removal (403), remove last owner (409).
- Tenancy proofs (`test_tenancy.py`): org A owner GET/PATCH org B,
  list/add/change/remove members in org B, and create an org — all 403,
  and org B's members/students/org name are byte-for-byte unchanged
  afterwards (snapshot comparison). SUPER_ADMIN member access needs an
  active support grant. Same person TEACHER in A / PARENT in B: each
  token opens both orgs for reading but grants no management in either.
  Service level: `load_org_row` returns own-org rows, 403s cross-org
  (generic message), 404s missing rows; `scoped_select` never returns
  another org's rows; an UPDATE scoped to org A touches 0 rows of org B.

## 3) Test result

**80 passed, 0 failed** (58s, real PostgreSQL). Full command:
`cd backend && venv/bin/python -m pytest -q` → `80 passed`.
Uvicorn smoke test on real HTTP: health 200; anon org read/create 401;
bootstrap register 201; login 200; create org 201; get org as
SUPER_ADMIN 200; SA list members without support 403; duplicate slug 409.

## 4) Bugs found and fixed during this phase (not hidden)

1. **conftest ran tests against the DEV database and wiped it.**
   `tests/conftest.py` imported `app.config.settings` BEFORE overriding
   `DATABASE_URL` to the test DB. Settings reads the environment at
   instantiation, so the app stayed pointed at `bebrand`; the teardown
   then dropped the dev DB's tables. Symptom: the smoke test 500'd with
   `relation "users" does not exist` after pytest. Fix: load `.env` and
   override `DATABASE_URL` BEFORE importing `app.config`. Verified: after
   the fix, pytest still passes 80/80 AND the dev DB keeps its 18 tables.
2. **Test expectation vs. design on slug case:** `validate_slug`
   normalizes to lowercase by design, so "UPPER" is a valid slug that
   becomes "upper". The test was corrected to assert the normalization
   instead of expecting 422.
3. **Environment:** the VM was replaced again (3rd time) — PostgreSQL
   was gone entirely. Reinstalled PostgreSQL 16.16, started cluster
   16/main on 5432, recreated role `bebrand` + databases `bebrand` /
   `bebrand_test` (citext), re-applied migration `de01f7c135e7`. An
   `apt-get update` from the VM's own os-intent replay held the apt lock
   for ~7 minutes; the install was retried after it finished.

## 5) Files changed

- New: `backend/app/tenancy.py`, `backend/app/organizations.py`,
  `backend/app/routers/organizations.py`,
  `backend/tests/test_organizations.py`, `backend/tests/test_tenancy.py`,
  `docs/PHASE5_ORG_TENANCY.md`.
- Modified: `backend/app/main.py` (org router registered),
  `backend/tests/conftest.py` (test-DB ordering fix),
  `PROJECT_STATUS.md`.
- No migration: no model changed; head stays `de01f7c135e7`.
- Dev-DB residue: the smoke test left one org ("Smoke Center",
  slug `smoke-center`) + two users in the dev DB `bebrand`; it cannot
  be deleted without deleting append-only audit rows, so it stays as
  clearly-labeled dev scratch data.

## 6) Next step

Phase 6 (Core Management: students, groups, enrollments, import/export)
builds on the tenancy layer — every Phase 6 endpoint must use
`load_org_row` / `scoped_select` / `require_org_role`, and its tests
must extend the cross-org proofs to students and groups.
