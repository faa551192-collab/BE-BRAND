# Rollback plan — BE BRAND

How to undo a bad deploy safely. Principle: **prefer rolling the code
back; touch the database only when there is no other way**, and never
force-push or rewrite shared history.

## Decide first (2 minutes)

1. What exactly is broken, for whom, since which deploy? Check
   `/health`, `/health/db`, Sentry (first-seen time), and
   `scripts/live_smoke.py` against the expected build marker.
2. Is data being corrupted right now? If yes, stop writes first
   (scale/stop the API service on Railway) and then roll back.
3. Did the bad deploy include an Alembic migration? That decides
   whether a pure code rollback is safe (below).

## Case A — code-only deploy (no migration)

1. On Railway, redeploy the **previous known-good deployment** of the
   affected service(s) (frontend and/or API). This is the fastest path
   and needs no git operation.
2. In git, record the rollback as a **revert commit** on top of the bad
   commit (`git revert <bad-sha>`), pushed only with the owner's
   go-ahead, so the next deploy does not silently re-ship the bug.
   Never `git push --force`.
3. Verify: `/health` (version/environment), `/health/db`,
   `live_smoke.py` with the **old** build marker, first-click check of
   the affected role(s) on the live URL.
4. Watch Sentry until the error rate returns to baseline.

## Case B — deploy included a database migration

1. Check whether the migration is backward-compatible (added
   tables/columns with defaults usually are; dropped/renamed columns
   usually are not).
   - **Compatible:** roll the code back as in Case A and leave the
     schema in place. Fix forward with a new migration later.
   - **Not compatible:** do **not** run `alembic downgrade` blindly on
     production. Prefer a forward-fix migration. Downgrade only if the
     migration's `downgrade()` was tested and no data written since the
     deploy would be destroyed.
2. Take a fresh backup **before** any schema operation on production
   (`docs/BACKUP_AND_RESTORE.md`), even a broken one — it is the only
   record of data written during the incident.
3. Verify as in Case A, plus row-count sanity on the tables the
   migration touched.

## Case C — data corruption / restore from backup (last resort)

1. Stop writes (stop the API/worker services) so the target stops
   moving.
2. Pick the newest **encrypted** daily backup from outside Railway
   that predates the corruption. Decrypt with the age private key on a
   trusted machine — the key never goes on the backup host or in chat.
3. Restore into a **scratch database first**
   (`scripts/restore.sh <dump> <scratch-db>`), verify tables, row
   counts, and Alembic head. Only then restore into production
   (`--force` path) or point `DATABASE_URL` at the restored database.
4. Expect to lose writes made after the backup timestamp; list them
   from logs/Sentry where possible and tell the owner exactly what was
   lost. No silent data loss.
5. Re-run health + smoke + first-click verification before reopening.

## Service worker / stale shell

Known failure mode: users keep seeing the old UI because the PWA
service worker serves a cached shell.

- `live_smoke.py` detects it (build marker + `/sw.js` checks).
- The shell is served with no-cache headers and `/api` responses are
  never cached, so a correct new deploy replaces the shell on next
  load. If a bad shell shipped, rolling the frontend back (Case A)
  plus the marker check is the proof users are back on the good shell.
- Never "fix" staleness by caching `/api` — student data must not be
  stored in the service-worker cache.

## Feature-flag kill switches (no deploy needed)

Set on Railway, redeploy the API service, confirm via `/health` where
applicable:

- `VIDEO_UPLOAD_ENABLED` off — lesson-video upload (already off).
- `CARD_PAYMENTS_ENABLED` off — card payments (already off; Vodafone
  Cash/InstaPay only).

## After any rollback

- Write down: bad deploy identifier, symptom, decision (A/B/C), what
  was rolled back, verification results, data lost (if any).
- The bug gets a reproducing test before the fix ships again.
- Re-deploy of the fix follows the normal owner gate in
  `docs/RUNBOOK.md` — a rollback does not pre-approve the next push.

## NOT_MEASURED

- A timed rollback drill on Railway has not been performed; the steps
  above are the documented procedure, and backup/restore itself is
  drill-proven locally (see `docs/BACKUP_AND_RESTORE.md`). Time the
  first real or rehearsed rollback and record it here.
