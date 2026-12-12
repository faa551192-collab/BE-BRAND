# Backup & restore — runbook (gap-audit wave)

Status: scripts exist and are proven; **scheduling on Railway is an
owner step** (below) — nothing here can click the Railway dashboard.

## What a backup contains now

`scripts/backup.sh` dumps the whole Postgres database (custom
format, verified with `pg_restore -l`). Since the gap-audit wave
that includes uploaded logo/signature/student-photo/homework bytes
(`stored_files`) and TOTP enrollments (`user_totp`) — a restored
database brings the files back too. Lesson **videos** are NOT in
the database (disk/link sources) and are not in the backup.

Proven 2026-12-12 on a scratch DB: backup → restore into a second
database → 49/49 tables match, 42 FORCE-RLS tables re-enabled,
`stored_files` + `user_totp` present.

## Manual backup (before a risky deploy / migration)

```bash
DATABASE_URL='<production DATABASE_PUBLIC_URL>' scripts/backup.sh
# writes backups/bebrand-YYYYMMDD-HHMMSS.dump and verifies it
```

The script lifts FORCE RLS for the dump duration and re-enables it
(trap-guaranteed). The dump file contains real student data —
never commit it (`backups/` is git-ignored), never share the link.

## Restore (disaster / drill)

```bash
# 1. Create a NEW empty database first (never restore over live
#    data blind). On Railway: add a second Postgres service, or
#    locally: createdb bebrand_restore_test
DATABASE_URL='<connection to the SOURCE db>' \
  scripts/restore.sh backups/bebrand-YYYYMMDD-HHMMSS.dump <target-db>
# 2. The script verifies table counts + row counts and re-enables
#    FORCE RLS. "restore OK" is the proof line.
# 3. Point a staging API at the restored DB and log in before
#    trusting it. Only then swap production DATABASE_URL.
```

Restoring into the live database requires `--force` and should be
the last resort, with a fresh backup of the current state first.

## Scheduling on Railway — exact owner steps

Pick ONE; do it **before real student data** (free launch):

**Option A — Railway native backups (recommended, zero code):**
1. Railway dashboard → project `hopeful-abundance` → the Postgres
   service (`be-brand-db`).
2. Open the **Backups** tab. If scheduled backups are offered on
   the current plan, enable daily backups with the longest
   retention the plan allows.
3. If the tab says backups need a paid plan, that is the same
   Hobby-plan upgrade already queued for after the trial — enable
   backups in the same sitting.
4. Take one manual backup from that tab now and confirm it lists
   as completed.

**Option B — cron service running the script (only with upload):**
A Railway cron container's disk is ephemeral: a dump written there
vanishes. This option only works if the script also uploads the
dump to durable storage (object storage account, step 7) — do not
schedule `backup.sh` alone and call it a backup.

## Drill cadence

Monthly: restore the latest backup into a scratch database with
`scripts/restore.sh`, check the "restore OK" line, drop the
scratch. An untested backup is a hope, not a backup.
