#!/usr/bin/env bash
# PostgreSQL backup — Phase B (reliability).
#
# Takes a compressed backup (pg_dump custom format) of the BE BRAND
# database and writes it to backups/bebrand-YYYYMMDD-HHMMSS.dump.
#
# Usage:
#   scripts/backup.sh [output-dir]        # default output-dir: backups/
#
# The database connection comes from the DATABASE_URL environment
# variable, or from backend/.env when it is unset. The password is
# passed to pg_dump through the PGPASSWORD environment variable and
# is NEVER printed (this script never runs with `set -x`).
#
# The dump is verified right after it is written: `pg_restore -l`
# lists the archive contents, which proves the file is a valid
# pg_dump archive and not an empty/corrupt file.
#
# Encryption (Phase A security M6): set BACKUP_AGE_RECIPIENT to an
# age public key (age1...) and the verified dump is encrypted to
# bebrand-*.dump.age and the plaintext is deleted. Without it the
# dump stays PLAINTEXT (contains minors' data + password hashes):
# the script warns loudly and chmods it 600, but plaintext must
# never leave the host. See docs/BACKUP_AND_RESTORE.md.
set -euo pipefail
umask 077

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="${1:-$ROOT/backups}"
mkdir -p "$OUT_DIR"

# Read the connection from DATABASE_URL (env) or backend/.env, and
# export PGHOST/PGPORT/PGUSER/PGPASSWORD/PGDATABASE for pg_dump.
DB_ENV="$(python3 - "$ROOT" <<'PYEOF'
import os
import sys
from urllib.parse import unquote, urlparse

root = sys.argv[1]
url = os.environ.get("DATABASE_URL", "")
if not url:
    env_path = os.path.join(root, "backend", ".env")
    if os.path.exists(env_path):
        for line in open(env_path, encoding="utf-8"):
            line = line.strip()
            if line.startswith("DATABASE_URL="):
                url = line.split("=", 1)[1].strip()
                break
if not url:
    print("backup.sh: DATABASE_URL is not set and backend/.env has none",
          file=sys.stderr)
    sys.exit(1)
u = urlparse(url)
if u.scheme not in ("postgresql", "postgresql+asyncpg", "postgres"):
    print(f"backup.sh: unsupported DATABASE_URL scheme: {u.scheme}",
          file=sys.stderr)
    sys.exit(1)


def q(value):
    return "'" + str(value).replace("'", "'\\''") + "'"


print(f"export PGHOST={q(u.hostname or 'localhost')}")
print(f"export PGPORT={q(u.port or 5432)}")
print(f"export PGUSER={q(unquote(u.username or ''))}")
print(f"export PGPASSWORD={q(unquote(u.password or ''))}")
print(f"export PGDATABASE={q((u.path or '/bebrand').lstrip('/'))}")
PYEOF
)" || { echo "backup.sh: could not read the database connection" >&2; exit 1; }
eval "$DB_ENV"

STAMP="$(date +%Y%m%d-%H%M%S)"
OUT="$OUT_DIR/bebrand-$STAMP.dump"

# FORCE ROW LEVEL SECURITY blocks pg_dump for the table owner: pg_dump
# refuses to copy a table whose rows a FORCED policy would filter
# ("query would be affected by row-level security policy"). The owner
# CAN lift FORCE (RLS itself stays enabled) for the duration of the
# dump and restore it immediately after. A trap guarantees FORCE is
# re-enabled even if pg_dump fails or the script is interrupted.
# While FORCE is off, the app layer (Layer 1 scoping + Layer 2
# composite FKs) still enforces tenant isolation — RLS is
# defense-in-depth, not the only layer. Production alternative: a
# dedicated backup role with BYPASSRLS (see docs/PHASE_B_RELIABILITY.md).
FORCED_TABLES="$(psql -d "$PGDATABASE" -tAc \
  "SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace \
   WHERE n.nspname = 'public' AND c.relrowsecurity AND c.relforcerowsecurity \
   ORDER BY c.relname")"
force_on() {
    for table in $FORCED_TABLES; do
        psql -d "$PGDATABASE" -c "ALTER TABLE \"$table\" FORCE ROW LEVEL SECURITY" >/dev/null
    done
}
force_off() {
    for table in $FORCED_TABLES; do
        psql -d "$PGDATABASE" -c "ALTER TABLE \"$table\" NO FORCE ROW LEVEL SECURITY" >/dev/null
    done
}
if [ -n "$FORCED_TABLES" ]; then
    echo "temporarily lifting FORCE RLS on $(echo "$FORCED_TABLES" | wc -l) tables for the dump ..."
    trap force_on EXIT
    force_off
fi

pg_dump -Fc -f "$OUT"
echo "backup written: $OUT ($(du -h "$OUT" | cut -f1))"

if [ -n "$FORCED_TABLES" ]; then
    force_on
    trap - EXIT
    echo "FORCE RLS re-enabled on all tables."
fi

# Verify the archive is a real pg_dump file (lists its contents).
# Capture the listing first: piping pg_restore straight into
# `head -5` kills pg_restore with SIGPIPE (exit 141) once head
# closes the pipe, and with `set -o pipefail` that fails the script
# even though the backup itself succeeded.
echo "verifying archive (first entries):"
LISTING="$(pg_restore -l "$OUT")"
printf '%s\n' "$LISTING" | sed -n '1,5p'  # sed reads all input; head would SIGPIPE printf (141) on large listings
chmod 600 "$OUT"
FINAL="$OUT"
if [ -n "${BACKUP_AGE_RECIPIENT:-}" ]; then
    if ! command -v age >/dev/null 2>&1; then
        echo "backup.sh: BACKUP_AGE_RECIPIENT is set but 'age' is not installed; plaintext dump left at $OUT (chmod 600)" >&2
        exit 1
    fi
    age -r "$BACKUP_AGE_RECIPIENT" -o "$OUT.age" "$OUT"
    chmod 600 "$OUT.age"
    rm -f "$OUT"
    FINAL="$OUT.age"
    echo "backup encrypted: $FINAL"
else
    echo "WARNING: BACKUP_AGE_RECIPIENT not set — backup is PLAINTEXT (chmod 600). Do not copy it off this host unencrypted." >&2
fi
echo "backup OK: $FINAL"

# Retention (opt-in): BACKUP_KEEP_DAYS=N prunes this script's own
# dumps older than N days in the output dir, AFTER the new backup
# verified OK — a failed backup never deletes the last good one.
# Unset = keep everything (manual backups are never auto-deleted).
# Scheduled runs should set it (see docs/BACKUP_AND_RESTORE.md:
# daily dumps, keep 14 days locally; Railway native backups carry
# the longer retention).
if [ -n "${BACKUP_KEEP_DAYS:-}" ]; then
    case "$BACKUP_KEEP_DAYS" in
        *[!0-9]*)
            echo "backup.sh: BACKUP_KEEP_DAYS must be a number, got: $BACKUP_KEEP_DAYS" >&2
            exit 1
            ;;
    esac
    PRUNED="$(find "$OUT_DIR" -maxdepth 1 \
        \( -name 'bebrand-*.dump' -o -name 'bebrand-*.dump.age' \) \
        -mtime +"$BACKUP_KEEP_DAYS" -print -delete | wc -l)"
    echo "retention: pruned $PRUNED dump(s) older than $BACKUP_KEEP_DAYS day(s)"
fi
