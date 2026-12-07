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
| Read financial data | — | ✓ | ✓ | — | — | — | — |
| Export (students/grades/payments) | — | ✓ | ✓ | ✓ own scope | ✓ own scope | — | — |
| View reports | — | ✓ | ✓ | ✓ own groups | ✓ own groups | own | own children |
| View audit log (own org) | — | ✓ | ✓ | — | — | — | — |

## Hard rules (tested, not just documented)

1. **A TEACHER can never read another teacher's groups, students, grades, or
   payments** — ownership is checked per resource in the backend.
2. **A PARENT sees only their own children** — enforced by `guardian_links`
   (parent_user_id, student_id), never by a client-supplied student ID.
3. **A STUDENT sees only their own record, grades, homework, and attendance.**
4. **Financial data (fees, payments, arrears) is visible only to
   ORGANIZATION_OWNER and ADMIN** — never to teachers, assistants, students,
   or parents.
5. **SUPER_ADMIN has no access to an organization's teaching data by default.**
   Platform administration (organizations, subscriptions, platform stats) is a
   separate scope. Support access is a separate, time-limited, explicitly
   granted mode, recorded in `audit_logs` with a start and end time, expiring
   automatically; it is never open-ended.
6. **Role escalation is impossible via the API:** only ORGANIZATION_OWNER and
   ADMIN can change roles, and nobody can raise their own role.
