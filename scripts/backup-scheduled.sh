#!/usr/bin/env bash
# Scheduled PostgreSQL backup wrapper — launch prep.
#
# Wraps scripts/backup.sh for cron / systemd-timer use:
#   - lock:      flock, so two scheduled runs never overlap
#                (a second invocation logs and exits 0 — the first
#                run is still protecting us, that is not a failure)
#   - log:       timestamped lines appended to
#                ${BACKUP_LOG:-backups/backup-scheduled.log}
#                and echoed to stdout (cron mail / journald)
#   - retention: BACKUP_KEEP_DAYS, default 14 (passed to
#                backup.sh, which prunes only AFTER the new dump
#                verifies — a failed backup never deletes the
#                last good one)
#   - failure:   exits with backup.sh's non-zero code, so cron /
#                systemd see the failure; optionally POSTs a
#                small JSON alert to $BACKUP_ALERT_WEBHOOK_URL
#                (no secrets, no dump contents — just host, time,
#                exit code). A webhook failure never masks the
#                original backup failure.
#   - heartbeat: optionally GETs $BACKUP_HEARTBEAT_URL on success
#                (dead-man's switch, e.g. healthchecks.io) so a
#                backup that silently stops running also alerts.
#
# Usage:
#   scripts/backup-scheduled.sh [output-dir]   # default: backups/
#
# Connection: DATABASE_URL env, or backend/.env (see backup.sh).
# Scheduling examples (cron + systemd timer) and the Railway
# native-backup steps: docs/BACKUP_AND_RESTORE.md.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="${1:-${BACKUP_DIR:-$ROOT/backups}}"
LOG_FILE="${BACKUP_LOG:-$OUT_DIR/backup-scheduled.log}"
LOCK_FILE="${BACKUP_LOCK_FILE:-$OUT_DIR/.backup-scheduled.lock}"
export BACKUP_KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"

mkdir -p "$OUT_DIR" "$(dirname "$LOG_FILE")"

log() {
    printf '%s %s\n' "$(date '+%Y-%m-%dT%H:%M:%S%z')" "$*" | tee -a "$LOG_FILE"
}

# Lock: hold an flock on fd 9 for the whole run.
exec 9>"$LOCK_FILE"
if ! flock -n 9; then
    log "backup-scheduled: another backup is already running; skipping this run"
    exit 0
fi

log "backup-scheduled: starting (out_dir=$OUT_DIR keep_days=$BACKUP_KEEP_DAYS)"

START_TS="$(date +%s)"
# backup.sh output goes to stdout AND the log; PIPESTATUS keeps
# backup.sh's real exit code (tee succeeding must not hide it).
"$ROOT/scripts/backup.sh" "$OUT_DIR" 2>&1 | tee -a "$LOG_FILE"
STATUS="${PIPESTATUS[0]}"
DURATION="$(( $(date +%s) - START_TS ))s"

if [ "$STATUS" -ne 0 ]; then
    log "backup-scheduled: FAILED exit=$STATUS duration=$DURATION"
    if [ -n "${BACKUP_ALERT_WEBHOOK_URL:-}" ]; then
        # Alert payload: operational metadata only, never secrets.
        if curl -fsS -m 15 -X POST -H 'Content-Type: application/json' \
            --data "{\"event\":\"bebrand_backup_failed\",\"host\":\"$(hostname)\",\"exit_code\":$STATUS,\"time\":\"$(date '+%Y-%m-%dT%H:%M:%S%z')\"}" \
            "$BACKUP_ALERT_WEBHOOK_URL" >/dev/null; then
            log "backup-scheduled: failure alert sent"
        else
            log "backup-scheduled: failure alert webhook ALSO failed (original exit=$STATUS kept)"
        fi
    fi
    exit "$STATUS"
fi

LATEST="$(ls -t "$OUT_DIR"/bebrand-*.dump "$OUT_DIR"/bebrand-*.dump.age 2>/dev/null | head -n 1)"
log "backup-scheduled: OK duration=$DURATION latest=${LATEST:-none} size=$( [ -n "$LATEST" ] && du -h "$LATEST" | cut -f1 || echo '?' )"

if [ -n "${BACKUP_HEARTBEAT_URL:-}" ]; then
    if curl -fsS -m 15 "$BACKUP_HEARTBEAT_URL" >/dev/null; then
        log "backup-scheduled: heartbeat sent"
    else
        # Backup itself succeeded; a dead heartbeat endpoint must
        # not turn a good backup into a failed job.
        log "backup-scheduled: WARNING heartbeat ping failed (backup itself is OK)"
    fi
fi

exit 0
