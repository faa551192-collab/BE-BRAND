# Pilot onboarding — one real teacher, safely (runbook)

Scope: the first real-teacher pilot. Trial is **by application +
owner approval** (`/apply` → SUPER_ADMIN queue), unlimited free
month, phone login, Vodafone Cash / InstaPay only, per-teacher
WhatsApp (not yet activated — manual wa.me fallback), lesson
videos as Drive/YouTube links (upload disabled).

## Before approving the first application (go/no-go)

Run `python3 scripts/pilot_check.py --health-url https://<api>/health`
with the production variables exported — exit 0 required — plus
the manual dashboard items in `PILOT_READINESS.md` (Railway
native backups ON + one manual backup completed, worker service
running, Sentry alert email verified, uptime monitor on
`/health/db`).

## Demo data separation (hard rules)

- The demo org (`be-brand-demo`, `*@bebrand.demo` accounts) is
  throwaway data. **Never** put a real teacher/student in it, and
  never run `deploy/seed_hosted.py` against a database that holds
  real pilot data.
- Demo account passwords are known (they live in the seed script).
  Before real data lands on the same deployment: delete or rotate
  every `*.demo` account — especially the demo SUPER_ADMIN — or
  move the pilot to a clean deployment. A known-password super
  admin next to real minors' data is a launch blocker.
- Pilot orgs are created only by approving a trial application
  (or by the owner); no self-registration.

## Approving a teacher (owner, one at a time)

1. Read the application identity note (where they teach / center /
   page link). If identity is not convincing, reject with a clear
   Arabic reason — they may re-apply.
2. Approve in Platform → trial applications. Org + default branch
   + unlimited free month + owner account are created atomically;
   the teacher logs in with the password they chose at apply time.
3. Send the teacher (WhatsApp, manual): login link, their org
   link, and the 6 first-run steps (the app shows the same
   checklist on TeacherHome until complete): group → student →
   attendance → fee → homework → invite link.
4. Tell them honestly what is NOT live yet: WhatsApp automation
   (manual wa.me only), card payments (Vodafone Cash/InstaPay),
   video upload (Drive/YouTube links), mobile app (web/PWA).

## Parent consent during pilot

- Invite registration requires guardian consent (versioned text);
  parent account and staff-recorded paths exist. Direct student
  creation by staff does **not** force consent capture — pilot
  rule: record staff-attested consent in the student file the
  same day for every directly-created student.
- Withdrawal stops WhatsApp for that guardian and is audited; it
  does not auto-delete history. Pilot rule: owner follows up
  personally within 48h and records the outcome; deletion/retention
  policy is an owner decision still open (legal review of the
  consent text before scale, Egypt PDPL for minors).

## Support & incidents during pilot

- One channel: owner WhatsApp. Log every pilot issue with date,
  org, and whether data was affected.
- API/DB down: uptime monitor + Sentry email are the alerts;
  check `/health/db`, then Railway service logs; rollback =
  redeploy previous build (no schema downgrade without a fresh
  backup first — `docs/BACKUP_AND_RESTORE.md`).
- Suspected data leak / wrong-org visibility: stop approving new
  applications, snapshot a backup, treat as launch-blocking until
  reproduced or cleared with a test.
- Weekly during pilot: restore-drill the latest backup into a
  scratch DB (monthly cadence after pilot), review Sentry issues,
  check onboarding funnel (Platform page) for stuck teachers.

## Pilot exit criteria

Pilot is "done" when one stranger teacher completes the 6
first-run steps unaided, runs a real week (attendance + fees +
homework), and no blocker-severity issue is open. Only then
approve the next batch — a few teachers at a time, same checklist.
