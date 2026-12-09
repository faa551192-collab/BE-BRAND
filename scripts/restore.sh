#!/usr/bin/env bash
# PostgreSQL restore — Phase B (reliability).
#
# Restores a pg_dump backup (made by scripts/backup.sh) into a
# database, then verifies the restore by comparing the table list and
# row counts with the source database.
#
# Usage:
#   scripts/restore.sh <dump-file> <target-database> [--force]
#
# Safety guard: restoring into the live dev database `bebrand` is
# REFUSED unless --force is passed — restores are meant for a
# separate test database (e.g. bebrand_restore_test), never to
# overwrite the working database by accident.
#
# The connection comes from the DATABASE_URL environment variable, or
# from backend/.env when it is unset. The password is passed through
# the PGPASSWORD environment variable and is NEVER printed (this
# script never runs with `set -x`).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"

DUMP="${1:-}"
TARGET="${2:-}"
FORCE="no"
if [ "${3:-}" = "--force" ]; then
    FORCE="yes"
fi
if [ -z "$DUMP" ] || [ -z "$TARGET" ]; then
    echo "usage: scripts/restore.sh <dump-file> <target-database> [--force]" >&2
    exit 1
fi
if [ ! -f "$DUMP" ]; then
    echo "restore.sh: dump file not found: $DUMP" >&2
    exit 1
fi
# Target names are identifiers: letters, digits and underscores only
# (prevents SQL injection through the argument).
if ! printf '%s' "$TARGET" | grep -Eq '^[A-Za-z0-9_]+$'; then
    echo "restore.sh: invalid target database name: $TARGET" >&2
    exit 1
fi
if [ "$TARGET" = "bebrand" ] && [ "$FORCE" != "yes" ]; then
    echo "restore.sh: refusing to restore into the dev database 'bebrand'." >&2
    echo "Use a separate test database (e.g. bebrand_restore_test), or pass --force." >&2
    exit 1
fi

# Read the connection from DATABASE_URL (env) or backend/.env, and
# export PGHOST/PGPORT/PGUSER/PGPASSWORD/PGDATABASE for psql/pg_restore.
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
    print("restore.sh: DATABASE_URL is not set and backend/.env has none",
          file=sys.stderr)
    sys.exit(1)
u = urlparse(url)
if u.scheme not in ("postgresql", "postgresql+asyncpg", "postgres"):
    print(f"restore.sh: unsupported DATABASE_URL scheme: {u.scheme}",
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
)" || { echo "restore.sh: could not read the database connection" >&2; exit 1; }
eval "$DB_ENV"
SOURCE_DB="$PGDATABASE"

# Create the target database when it does not exist yet. The app
# user (`bebrand`) has no CREATEDB privilege, so creation may fail —
# in that case the operator creates it once as superuser:
#   sudo -u postgres psql -c "CREATE DATABASE <target> OWNER bebrand;"
# and re-runs this script.
if ! psql -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '$TARGET'" | grep -q 1; then
    echo "creating database $TARGET ..."
    if ! createdb "$TARGET" 2>/tmp/createdb.err; then
        echo "restore.sh: could not create database $TARGET:" >&2
        cat /tmp/createdb.err >&2
        echo "Create it once as superuser, then re-run:" >&2
        echo "  sudo -u postgres psql -c \"CREATE DATABASE $TARGET OWNER bebrand;\"" >&2
        exit 1
    fi
fi

echo "restoring $DUMP into $TARGET ..."
# --clean drops existing objects first; --if-exists keeps that quiet
# when the target is empty. --no-owner/--no-privileges keeps the
# restore from failing on ownership commands. A non-zero exit here
# does not end the script: the verification below is the real proof.
set +e
pg_restore --clean --if-exists --no-owner --no-privileges -d "$TARGET" "$DUMP" > /tmp/pg_restore.log 2>&1
RESTORE_EXIT=$?
set -e
echo "pg_restore exit code: $RESTORE_EXIT (errors, if any, are in /tmp/pg_restore.log)"

# Re-enable FORCE ROW LEVEL SECURITY on every table that has RLS.
# The dump was taken while FORCE was lifted (pg_dump cannot copy a
# table whose rows a FORCED policy would filter), so the dump carries
# RLS-enabled but NOT forced — without this step the restored
# database would let the table owner bypass RLS. Verified: after a
# restore without this step the target had 16 RLS tables but 0
# FORCED; with it, all 16 are FORCED again, like the source.
echo "re-enabling FORCE RLS on RLS tables in $TARGET ..."
psql -d "$TARGET" -tAc \
  "SELECT 'ALTER TABLE \"' || c.relname || '\" FORCE ROW LEVEL SECURITY;'
   FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relrowsecurity" \
  | psql -d "$TARGET" -q -v ON_ERROR_STOP=1
FORCED_AFTER="$(psql -d "$TARGET" -tAc \
  "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace \
   WHERE n.nspname = 'public' AND c.relrowsecurity AND c.relforcerowsecurity")"
echo "  tables with FORCE RLS in $TARGET: $FORCED_AFTER"

# Verify: table counts and a few row counts, source vs restored.
# Counts run with the platform sentinel set, so RLS (FORCED on both
# sides now) lets the owner see every org's rows. Without the
# sentinel both sides would read 0 for tenant tables and the
# comparison would prove nothing.
count_with_sentinel() {
    local db="$1" table="$2"
    psql -q -t -A -d "$db" \
        -c "SET app.current_org_id = '00000000-0000-0000-0000-000000000000'" \
        -c "SELECT count(*) FROM $table" 2>/dev/null || echo "?"
}
echo "verification (source $SOURCE_DB vs restored $TARGET):"
SOURCE_TABLES="$(psql -d "$SOURCE_DB" -tAc "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")"
TARGET_TABLES="$(psql -d "$TARGET" -tAc "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")"
echo "  tables: source=$SOURCE_TABLES restored=$TARGET_TABLES"
MISMATCH="no"
for table in users organizations students groups attendance_records exams fees payments; do
    SOURCE_COUNT="$(count_with_sentinel "$SOURCE_DB" "$table")"
    TARGET_COUNT="$(count_with_sentinel "$TARGET" "$table")"
    echo "  $table: source=$SOURCE_COUNT restored=$TARGET_COUNT"
    if [ "$SOURCE_COUNT" != "$TARGET_COUNT" ]; then
        MISMATCH="yes"
    fi
done

if [ "$SOURCE_TABLES" != "$TARGET_TABLES" ] || [ "$TARGET_TABLES" = "0" ] || [ "$MISMATCH" = "yes" ]; then
    echo "restore FAILED: counts do not match" >&2
    exit 1
fi
echo "restore OK: $TARGET matches $SOURCE_DB ($TARGET_TABLES tables, $FORCED_AFTER with FORCE RLS)"
