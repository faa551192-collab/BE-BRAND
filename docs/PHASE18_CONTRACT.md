# Phase 18 — Teacher Hub (teacher-page upgrade) — BUILD CONTRACT

Source of truth: workspace/be-brand-platform/POST_PUSH_PLAN.md §1 (14 items)
+ §2 codes/QR, §3 assistants, §5 student file, §9.3 group schedules.
Local build only. NO push until owner says 'ابعت'.

## Migration (revises 5577225bfc3a)
- `students.code` TEXT NULL; partial unique index (organization_id, code) WHERE code IS NOT NULL.
- `organization_memberships.assistant_job` TEXT NULL; CHECK IN ('attendance','grades','fees','all').
- NEW `student_notes`: id, organization_id, student_id (composite FK students), teacher_user_id FK users, note TEXT NOT NULL, BaseMixin timestamps. RLS tenant policy + FORCE.
- NEW `student_invites`: id, organization_id, student_id NULL (composite FK), group_id (composite FK groups), token TEXT UNIQUE, created_by FK users, expires_at NULL, used_at NULL, revoked_at NULL. RLS tenant policy + FORCE.
- NEW `group_schedules`: id, organization_id, group_id (composite FK), weekday INT 0=Sunday..6=Saturday (JS getDay), start_time TIME NOT NULL, end_time TIME NULL, UNIQUE (group_id, weekday, start_time). RLS tenant policy + FORCE.
- Add the 3 new tables to tests/test_rls.py TENANT_TABLES.

## Models
Student.code; OrganizationMembership.assistant_job; StudentNote; StudentInvite; GroupSchedule.

## Core changes (app/core.py)
- list_students: `q` also matches students.code (ilike). StudentOut += code.
- create/update student: optional `code` (strip, 1-20 chars; 409 on per-org conflict).
- _exam_write_scope: ASSISTANT with job grades/all allowed (org-wide, no group link).
- _finance_scope: ASSISTANT with job fees/all allowed (record payment, create fee, reversal).
- Attendance record scope: ASSISTANT only with job attendance/all (was: any assistant).
- create/update group: accept `schedules` [{weekday, start_time, end_time}] (replace on update); group out includes schedules.
- New helper `_assistant_job(session, org_id, user_id) -> str | None`.

## Organizations service (app/organizations.py)
- add_member accepts optional assistant_job (ASSISTANT role only; 422 otherwise).
- list_members returns assistant_job.
- change_member_job(session, user, org, target, job) + PATCH /organizations/{id}/members/{user_id}/job (OWNER/ADMIN; cannot change own job; job must be valid; only for ASSISTANT members — 422 otherwise).

## New service app/teacher.py + router app/routers/teacher.py (prefix /teacher)
All endpoints require org membership; role scoping inside (OWNER/ADMIN full; TEACHER own groups/students; ASSISTANT: no money, no hub money sections; STUDENT/PARENT: 403).
- GET /teacher/hub?organization_id= — one payload:
  - business (OWNER/ADMIN; TEACHER: own-groups subset): expected/collected/remaining piasters, paid/unpaid student counts, per_group [{group_id,name,expected,collected,remaining,paid_count,unpaid_count}], top_unpaid [{student_id,name,code,balance,due_date}]
  - today_sessions: scheduled groups for today's weekday ordered by start_time [{group_id,name,grade_level,start_time,end_time,student_count,recorded}] + unscheduled_groups [{group_id,name,grade_level,student_count,recorded}]
  - alerts: late_payers (top 5, fees past due balance>0) + many_absences (top 5, >=3 absences last 30 days)
  - needs_follow_up (max 20): 3+ consecutive absences in current group OR late payment; [{student_id,name,code,group_name,reason,detail}]
  - pending_homework: {count, items:[{homework_id,title,group_name,due_date,ungraded_count}]}
  - week_summary (Sat-Fri week): {sessions, attendance_rate_pct, collected_piasters}
  - assistants (OWNER/ADMIN): [{user_id,email,full_name,assistant_job}]
- GET /students/{id}/file?organization_id= — student + code + groups + attendance summary + recent attendance + exam results + fees/payments + homework submissions + notes.
- Notes: POST /students/{id}/notes {note} / GET /students/{id}/notes / PATCH /teacher/notes/{note_id} / DELETE /teacher/notes/{note_id} — TEACHER (own students)/OWNER/ADMIN.
- Invites: POST /teacher/invites {group_id, student_id?} -> {id, token, url}; GET /teacher/invites?organization_id=&student_id=; POST /teacher/invites/{id}/revoke.
- Public (no auth, rate-limited): GET /invites/{token} -> {org_name, group_name, grade_level, expires_at}; POST /invites/{token}/redeem {full_name, phone, parent_phone} -> creates student (if no student_id) or enrolls existing; sets used_at; 410 if expired/used/revoked.
- POST /groups/{id}/duplicate {name?} -> new group, same grade/teacher/branch/schedules, NO enrollments.
- POST /exams/{id}/duplicate {title?, exam_date?} -> new exam, no results.
- GET /groups/{id}/print-sheet?organization_id= -> {group, students:[{name,code}], sessions:[dates], attendance:{student_id:{date:status}}, exams:[{title, marks:{student_id:marks}}]}.

## Frontend (delegate after backend lands)
- TeacherHome rewrite: business overview, today's sessions, alerts, needs-follow-up, pending homework, week summary, quick-add student, assistants mgmt, student file view, print sheet, WhatsApp wa.me buttons, invite copy/share.
- lib: wa.me phone normalizer (01... -> +20...).
- i18n ar+en parity; Vitest tests; RTL/LTR checks.
- Student codes visible in attendance + student lists; code search in attendance (via list_students q).

## Tests (backend)
New tests/test_teacher_hub.py: codes (create/set/search/conflict 409/isolation), notes CRUD + scoping, invites create/redeem/expire/revoke, schedules + hub today_sessions ordering, hub math (expected/collected/remaining), alerts + follow-up rules, week summary, duplicate group/exam, print-sheet, assistant job gating (grades assistant CAN grade / attendance assistant CANNOT grade / fees assistant CAN pay / attendance-only assistant CANNOT pay / attendance job required to record attendance), tenant isolation (org B hub sees nothing of org A), RLS tables list extended.

## Docs
docs/PHASE18_TEACHER_HUB.md + PROJECT_STATUS.md row. No push.
