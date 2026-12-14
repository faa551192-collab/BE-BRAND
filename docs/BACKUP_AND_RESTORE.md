# Backup & restore — runbook (gap-audit wave)

Status: scripts exist and are proven, including the scheduled
wrapper (`scripts/backup-scheduled.sh`: lock, log, 14-day
retention, failure alert/heartbeat). **Enabling scheduling on
Railway is an owner step** (below) — nothing here can click the
Railway dashboard; cron/systemd examples for a durable-disk host
are in "Scheduling the script" below.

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

Re-proven 2026-12-13 (launch-blocker drill, local Postgres 16,
role `bebrand`, schema at Alembic head `gapret000001`):
`backup.sh` → 228K dump, 550 TOC entries, FORCE RLS lifted on 45
tables and re-enabled; `restore.sh` into scratch
`bebrand_restore_drill` → **52/52 tables**, row counts match
(users/organizations/students/groups/attendance/exams/fees/
payments), `stored_files` bytes byte-identical, 45 FORCE-RLS
tables re-enabled, scratch dropped after. Source DB untouched.

Re-proven again 2026-12-13 (launch prep, local Postgres 16, role
`bebrand`, Alembic head `launch000001`; local DB had been wiped
with the VM, so it was recreated via `demo/setup_db.py` +
`alembic upgrade head` + demo seed — 1 org, 1 group, 3 students,
6 attendance, 1 exam, 1 fee, 1 payment):
`backup.sh` → `backups/bebrand-20261213-025357.dump`, 240K,
565 TOC entries, FORCE RLS lifted on 46 tables and re-enabled
(source verified back at 46 FORCED after); `restore.sh` into
`bebrand_restore_test` → pg_restore exit 0, **53/53 tables**,
row counts match (users 2, organizations 1, students 3, groups
1, attendance_records 6, exams 1, fees 1, payments 1; 56 rows
total across all tables on both sides), 46 FORCE-RLS tables
re-enabled, Alembic `launch000001` on both sides,
"restore OK". Scheduled wrapper (below) also run for real:
second 240K dump, retention pruned a 20-day-old fixture and kept
a 1-day-old one; failure path (bad credentials) exited 2 with
the alert webhook attempted; lock contention skipped cleanly.

## Manual backup (before a risky deploy / migration)

```bash
DATABASE_URL='<production DATABASE_PUBLIC_URL>' scripts/backup.sh
# writes backups/bebrand-YYYYMMDD-HHMMSS.dump and verifies it
```

The script lifts FORCE RLS for the dump duration and re-enables it
(trap-guaranteed). The dump file contains real student data —
never commit it (`backups/` is git-ignored), never share the link.

## Encryption (Phase A security M6)

A dump contains minors' data and password hashes. `backup.sh`
always writes it `chmod 600` (`umask 077`), but **plaintext must
never leave the host**. For any off-host copy, encrypt with
[age](https://age-encryption.org):

Generate the key pair with the guarded helper (it refuses to
overwrite an existing key, refuses to write inside the repo, chmods
600, and prints only the public recipient — the private key is never
printed):

```bash
# Once, on the owner's machine (NOT only on the server). Requires
# the `age` binary (brew/apt install age); without it the helper
# fails loudly and generates nothing.
python3 backend/scripts/backup_age_key.py generate
# -> private key at ~/.config/be-brand/backup-age-key.txt
# -> prints: BACKUP_AGE_RECIPIENT=age1...

# Prove the pair round-trips before trusting any backup to it:
python3 backend/scripts/backup_age_key.py verify

# On the backup host, in the backup env file (public key only):
BACKUP_AGE_RECIPIENT=age1...
python3 backend/scripts/backup_age_key.py check-recipient age1...
```

Key custody rules (the whole point — read once, carefully):

- **The private key never goes in the repo, an env file, chat, or
  the backup host.** The backup host only ever holds the public
  recipient; it can encrypt but never decrypt. (Repo `.gitignore`
  does not cover age key files — another reason the helper refuses
  in-repo paths.)
- **Escrow:** keep TWO copies of the private key, separate from the
  backups and from each other — e.g. the owner's machine plus a
  password manager / printed copy in a safe. One copy on one laptop
  is a single point of total loss.
- **Losing the private key = every encrypted dump is permanently
  unrecoverable.** There is no reset, no support ticket. That is
  what the encryption is for.
- **Anyone with the private key can read every dump** (minors' data,
  password hashes). Treat it like the database itself.
- **Rotation** (key suspected exposed, or yearly): generate a new
  pair to a new path, `verify` it, update `BACKUP_AGE_RECIPIENT`,
  take a fresh backup, and KEEP the old private key until every
  dump encrypted to it has aged out of retention — deleting it
  early orphans those dumps.

With `BACKUP_AGE_RECIPIENT` set, `backup.sh` verifies the dump,
encrypts it to `bebrand-*.dump.age`, and deletes the plaintext.
If `age` is not installed it fails loudly instead of silently
leaving plaintext. Without the variable it warns on every run.

Restore an encrypted dump by decrypting first, then following
"Restore" below:

```bash
age -d -i bebrand-backup-key.txt -o bebrand-YYYYMMDD-HHMMSS.dump \
  bebrand-YYYYMMDD-HHMMSS.dump.age
chmod 600 bebrand-YYYYMMDD-HHMMSS.dump
# ... restore, then delete the plaintext dump again.
```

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
schedule `backup.sh` alone and call it a backup. Note the API
image cannot run the script either: `backend/Dockerfile` installs
ffmpeg only, no `postgresql-client` (no `pg_dump`/`psql`).

**Why not an arq job?** The worker (`backend/worker.py`, arq cron
in `app/jobs.py`) runs in the same image (no `pg_dump`) on the
same ephemeral disk. An arq "backup" job would produce a dump
that vanishes with the container — worse than no job, because it
looks like protection. Revisit only with object storage (step 7):
then a daily arq cron (03:00 Cairo) shelling to `backup.sh` +
upload, or a Railway cron service from a `postgres:16` image with
the same upload step, becomes the off-Railway copy. Until then
Option A is THE schedule; do not build a fake one.

## Scheduling the script (self-hosted / local / VPS)

`scripts/backup-scheduled.sh` is the cron/systemd entry point. It
wraps `backup.sh` with an flock (overlapping runs skip cleanly),
a timestamped log (`backups/backup-scheduled.log`), retention
(`BACKUP_KEEP_DAYS`, **default 14**), and a non-zero exit on
failure. **Schedule: daily at 03:00 Africa/Cairo** (after the
teaching day, before morning). This is for a host with a durable
disk — on Railway use Option A above (ephemeral disk warning
still applies; a scheduled dump that vanishes is not a backup).

Secrets go in an env file outside the repo, never in the unit /
crontab itself:

```bash
# /etc/be-brand/backup.env  (chmod 600, owned by the backup user)
DATABASE_URL=<production connection string>
BACKUP_KEEP_DAYS=14
# Alert on failure: POSTed a small JSON {event, host, exit_code,
# time} — no secrets, no dump contents.
BACKUP_ALERT_WEBHOOK_URL=<https webhook, e.g. a chat/healthcheck hook>
# Dead-man's switch: pinged on SUCCESS, so a backup that stops
# running at all also alerts (e.g. healthchecks.io check URL).
BACKUP_HEARTBEAT_URL=<https heartbeat URL>
```

**Option C — cron:**

```cron
# crontab -e   (replace <repo> with the real checkout path)
CRON_TZ=Africa/Cairo
MAILTO=<owner email>
0 3 * * *  set -a; . /etc/be-brand/backup.env; set +a; <repo>/scripts/backup-scheduled.sh
```

Cron mails any output (the wrapper always logs start/OK/FAILED),
and a failure exits non-zero; with the webhook set, the alert
does not depend on local mail working.

**Option D — systemd timer (preferred on a VPS):**

```ini
# /etc/systemd/system/be-brand-backup.service
[Unit]
Description=BE BRAND PostgreSQL backup
After=network-online.target postgresql.service

[Service]
Type=oneshot
User=<backup user>
EnvironmentFile=/etc/be-brand/backup.env
ExecStart=<repo>/scripts/backup-scheduled.sh
# Optional extra alert path if the webhook itself is down:
# OnFailure=be-brand-backup-alert.service  (a unit that notifies
# the owner, e.g. via the same webhook or mail)
```

```ini
# /etc/systemd/system/be-brand-backup.timer
[Unit]
Description=Daily BE BRAND backup, 03:00 Cairo

[Timer]
OnCalendar=*-*-* 03:00:00 Africa/Cairo
Persistent=true
RandomizedDelaySec=10m

[Install]
WantedBy=timers.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now be-brand-backup.timer
systemctl list-timers be-brand-backup.timer   # next run shown
sudo systemctl start be-brand-backup.service  # test run now
journalctl -u be-brand-backup.service -n 50   # start/OK/FAILED
```

`Persistent=true` runs a missed backup at next boot instead of
silently skipping that day. Verify the alert path once on
purpose (temporarily break `DATABASE_URL`, run the service,
confirm the alert arrives and the unit shows `failed`), then
restore the real value and run it green.

## Retention policy

Target (before real student data):
- **Railway native:** daily, longest retention the plan allows
  (aim ≥ 7 days; Hobby plans allow more — take the max offered).
- **Manual/script dumps:** keep **14 days** where they are
  scheduled/stored; `scripts/backup-scheduled.sh` defaults
  `BACKUP_KEEP_DAYS=14`, and `BACKUP_KEEP_DAYS=14
  scripts/backup.sh` does the same manually. Pruning happens
  only after the new dump verifies (a failed backup never
  deletes the last good one). Unset in `backup.sh` = keep
  everything, so one-off manual backups are never auto-deleted.
- **Pre-migration dumps** (before a risky deploy): keep until the
  deploy is verified live + 7 days, then delete — they contain
  real student data and must not accumulate.
- One **monthly** dump copied off Railway (owner's machine/drive)
  once real data exists, kept 3 months. Until object storage
  exists this is a manual owner step; it is the only copy that
  survives losing the Railway account itself.

## Drill cadence

Monthly: restore the latest backup into a scratch database with
`scripts/restore.sh`, check the "restore OK" line, drop the
scratch. An untested backup is a hope, not a backup.
