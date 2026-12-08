# RBAC_MATRIX.md — BE BRAND SaaS

**Status: Phase 2 — design (2026-12-07). Enforced in the backend in Phase 4; tested in Phase 4–5.**

## Roles

| Code | Meaning |
|---|---|
| SUPER_ADMIN | Be Brand platform owner (not an organization member) |
| ORGANIZATION_OWNER | Owner of one organization |
| ADMIN | Organization administrator |
| TEACHER | Teacher inside the organization |
| ASSISTANT | Teacher's assistant |
| STUDENT | Student (own data only) |
| PARENT | Parent (own children's data only) |

A user's role is per organization (`organization_memberships.role`). The same
person can be a TEACHER in one organization and a PARENT in another.

## Legend

- **✓** allowed (within the caller's own organization, unless noted)
- **own** only the rows the user owns / teaches / is enrolled in / is parent of
- **—** not allowed
- **platform** platform-level scope (all organizations, SUPER_ADMIN only)

## Matrix

| Capability | SUPER_ADMIN | ORG_OWNER | ADMIN | TEACHER | ASSISTANT | STUDENT | PARENT |
|---|---|---|---|---|---|---|---|
| Manage organizations (create/suspend) | ✓ platform | — | — | — | — | — | — |
| View platform stats / all orgs | ✓ platform | — | — | — | — | — | — |
| Manage org settings | — | ✓ | ✓ | — | — | — | — |
| Manage org users & roles | — | ✓ | ✓ | — | — | — | — |
| Invite / remove members | — | ✓ | ✓ | — | — | — | — |
| Create students | — | ✓ | ✓ | ✓ own groups | ✓ own groups | — | — |
| Read students | — | ✓ | ✓ | ✓ own groups | ✓ own groups | own | own children |
| Update students | — | ✓ | ✓ | ✓ own groups | — | — | — |
| Delete students (soft) | — | ✓ | ✓ | — | — | — | — |
| Import students (Excel/CSV) | — | ✓ | ✓ | — | — | — | — |
| Manage groups | — | ✓ | ✓ | ✓ own | — | — | — |
| Add/remove students in groups | — | ✓ | ✓ | ✓ own | ✓ own | — | — |
| Record attendance | — | ✓ | ✓ | ✓ own groups | ✓ own groups | — | — |
| Read attendance | — | ✓ | ✓ | ✓ own groups | ✓ own groups | own | own children |
| Create exams | — | ✓ | ✓ | ✓ own groups | — | — | — |
| Enter / edit grades | — | ✓ | ✓ | ✓ own groups | — | — | — |
| Read grades | — | ✓ | ✓ | ✓ own groups | ✓ own groups | own | own children |
| Create homework | — | ✓ | ✓ | ✓ own groups | ✓ own groups | — | — |
| Submit / view homework | — | ✓ | ✓ | ✓ own groups | ✓ own groups | own | own children |
| Record fees | — | ✓ | ✓ | — | — | — | — |
| Record payments | — | ✓ | ✓ | — | — | — | — |
| Read financial data | — | ✓ | ✓ | — | — | — | ✓ own only | ✓ own children only |
| Export (students/grades/payments) | — | ✓ | ✓ | ✓ own scope | ✓ own scope | — | — |
| View reports | — | ✓ | ✓ | ✓ own groups | ✓ own groups | own | own children |
| View audit log (own org) | — | ✓ | ✓ | — | — | — | — |

## Hard rules (tested, not just documented)

1. **A TEACHER can never read another teacher's groups, students, grades, or
   payments** — ownership is checked per resource in the backend.
2. **A PARENT sees only their own children** — enforced by `guardian_links`
   (parent_user_id, student_id), never by a client-supplied student ID.
3. **A STUDENT sees only their own record, grades, homework, and attendance.**
4. **Financial data — read vs write (changed Phase 13, owner-approved
   Dec 8, 2026):** finance **writes** (create fee, record payment) stay
   ORGANIZATION_OWNER and ADMIN only. Finance **reads** are now open to
   the person the money belongs to: a STUDENT reads ONLY their own fees
   (amount, due date, balance, payment history) and a PARENT reads ONLY
   their linked children's fees. Teachers and assistants still see no
   finance at all. The scope is enforced in the backend (`_finance_read_scope`
   in `core.py`); an explicit `student_id` outside the caller's scope is
   403, and an unlinked student gets empty lists (200 + total 0), never
   another student's money.
5. **SUPER_ADMIN has no access to an organization's teaching data by default.**
   Platform administration (organizations, subscriptions, platform stats) is a
   separate scope. Support access is a separate, time-limited, explicitly
   granted mode, recorded in `audit_logs` with a start and end time, expiring
   automatically; it is never open-ended.
6. **Role escalation is impossible via the API:** only ORGANIZATION_OWNER and
   ADMIN can change roles, and nobody can raise their own role.
7. **Subscription state gates writes (Phase 14, backend-enforced):**
   trial / active = full writes within the plan's limits; past_due =
   growth frozen (no new students, groups, teachers, lessons, members
   — 422 `subscription_past_due`) but the org can still operate and
   pay; suspended / cancelled = every write 403
   (`subscription_suspended`), reads still work. Plan limits are
   checked on creation (students, groups, teachers, video lessons,
   import) with 422 `plan_limit_reached`. An expired trial is
   effectively past_due (computed live from `trial_ends_at`). A
   SUPER_ADMIN with an active support grant is still blocked by the
   org's subscription — support never bypasses billing state.
