# Pilot blockers checklist — preparation (no live/paid changes made)

Status Dec 14, 2026: code + scripts prepared; every item below
still needs an owner/dashboard step on the live deployment.
Nothing here was executed against production.

Run first, with production variables exported:

```bash
python3 scripts/pilot_check.py --health-url https://<api>/health
```

Exit 0 = every code-visible blocker closed. The manual items:

## 1. Backups + tested restore (blocker)

- [ ] Railway: enable native Postgres backups on the pilot DB.
- [ ] Take one manual backup: `scripts/backup.sh` with
      `BACKUP_AGE_RECIPIENT` set (age public key). The private key
      lives OFF-server in two places (owner phone + printed/paper
      or password manager) — never in the repo or Railway.
- [ ] Restore drill into a THROWAWAY database (never production):
      `scripts/restore.sh` against the drill DB, then boot the API
      on it and check `/health/db` + one login + row counts
      (orgs/students). Record date + result here.
- [ ] Scheduled encrypted backup (`scripts/backup-scheduled.sh`)
      running somewhere that survives a Railway outage.

## 2. Demo cleanup (blocker)

- [ ] `cd backend && venv/bin/python -m scripts.demo_accounts --check`
      (read-only, masked) against the pilot DB.
- [ ] After a verified backup:
      `DEMO_CLEANUP_CONFIRM=yes venv/bin/python -m scripts.demo_accounts --disable`
      — deactivates `*@bebrand.demo` accounts and strips the demo
      SUPER_ADMIN flag (reversible, no rows deleted).
- [ ] Re-run `--check`: must exit 0. Never seed demo data into a
      DB holding real pilot data.

## 3. Sentry (blocker)

- [ ] Owner creates the free Sentry project, sets `SENTRY_DSN` +
      `SENTRY_ENVIRONMENT=production` on API **and** worker.
- [ ] Verify `/health` reports `integrations.sentry=true` and one
      test error arrives by email. DSN is a secret: env only.

## 4. Redis + worker (blocker)

- [ ] Railway Redis service + `REDIS_URL` on API and worker;
      `RATE_LIMIT_BACKEND=redis`.
- [ ] Worker service running the arq worker (docs/RAILWAY_WORKER_REDIS.md);
      verify a queued job completes (report export or notification
      delivery row leaves `queued`).
- [ ] Without the worker, WhatsApp automation and exports queue
      forever — manual wa.me still works.

## 5. Collection destinations (owner decision pending)

- Platform Vodafone Cash: code default is the owner-approved
  number; `PLATFORM_VODAFONE_CASH_NUMBER` env overrides (empty
  disables). Verify masked tail in Platform → payment readiness.
- InstaPay: NOT explicitly confirmed yet (Vodafone only vs
  +InstaPay). Prepared/configurable via
  `PLATFORM_INSTAPAY_HANDLE` / `PLATFORM_INSTAPAY_LINK`; leave
  unset until the owner confirms.
- WhatsApp add-on activation price: owner sets
  `WHATSAPP_ADDON_PRICE_PIASTERS` (+ period, + optional
  `WHATSAPP_ADDON_INCLUDED_MESSAGES` pack). Included Gold (500) /
  Platinum (2000) messages are usable only while the paid add-on
  is active; manual wa.me is free always.

## 6. WhatsApp consent (implemented, owner/legal review pending)

- Consent recorded at enrollment (guardian consent v2 text),
  teacher/staff activate, student cannot self-disable, parent
  stops messages by explicit request to teacher/staff who record
  it. Guardian data-consent withdrawal stays the parent's right.
- [ ] Owner/legal review of the v2 consent text before real data.
- [ ] Meta: each teacher connects their own number, templates
      approved in their WABA — untested against real Meta.

## 7. Storage honesty (not sellable yet)

- Files live in Postgres `stored_files` today. The 20/100 GB
  Gold/Platinum caps are enforced in code, but must NOT be sold
  as covered until the R2 object-storage move (step 7) lands —
  Postgres storage at that size is neither cheap nor safe.
  The subscription UI says this plainly.

## 8. Pricing (approved Dec 14)

Silver 399 / Gold 699 / Platinum 1299 EGP/month; term 4x,
school year 8x (365-day entitlement, summer not charged — a
pause-the-clock freeze is not built). Extra students billed
(Silver 1 EGP, Gold 0.75 EGP), never hard-blocked.
