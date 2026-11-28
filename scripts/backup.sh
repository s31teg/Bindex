#!/bin/sh
# Nightly backup, run by the `backup` service in docker-compose.yml.
#
# Each run writes a pg_dump custom-format file (db-<stamp>.dump) and a tar.gz of
# the media volume (media-<stamp>.tar.gz) into BACKUP_DIR, then keeps only the
# newest BACKUP_KEEP of each. Restore a dump with pg_restore.
#
# Why every step ends in `|| return 1` instead of relying on `set -e`: POSIX
# turns `set -e` off for the whole body of a function that is called on the
# left of `||`, `&&` or an `if`. The loop below calls backup() exactly that way,
# so a failing pg_dump would otherwise be ignored and a truncated dump promoted
# to a good one. Do not remove the explicit checks. test/backup.test.ts guards
# this with a pg_dump stub that fails.
#
# Environment: BACKUP_DIR (default /backups), MEDIA_DIR (default /data/media),
# BACKUP_KEEP (default 14), BACKUP_ONCE=1 (run one backup, exit with its status
# instead of looping), plus the usual PG* variables for pg_dump.

set -u

# Dumps hold password hashes and hashed API tokens, so everything this script
# creates (the files, and the tar and pg_dump output inside them) is readable by
# its owner only. Keep this before the first write; test/backup.test.ts guards it.
umask 077

BACKUP_DIR="${BACKUP_DIR:-/backups}"
MEDIA_DIR="${MEDIA_DIR:-/data/media}"
BACKUP_KEEP="${BACKUP_KEEP:-14}"

case "$BACKUP_KEEP" in
  '' | *[!0-9]* | 0)
    echo "BACKUP_KEEP must be a positive integer, got '$BACKUP_KEEP'" >&2
    exit 2
    ;;
esac

# Keep the newest BACKUP_KEEP files matching $2 in directory $1 and delete the
# rest. Called only after both artefacts of a run exist.
rotate() {
  dir=$1
  pattern=$2
  # shellcheck disable=SC2012
  ls -1t "$dir"/$pattern | tail -n +"$((BACKUP_KEEP + 1))" | while IFS= read -r old; do
    rm -f -- "$old" || return 1
  done
}

# Dumps and archives written before this script set umask 077 were readable by
# everyone. Make every one in the folder owner-only at the start of a run, so
# the documents' "every file is mode 600" is true of the old ones too. Only the
# names this script writes are touched; a failure is reported but does not stop
# the backup.
protect_existing() {
  for file in "$BACKUP_DIR"/db-*.dump "$BACKUP_DIR"/media-*.tar.gz; do
    [ -f "$file" ] || continue
    chmod 600 "$file" || echo "could not make $file private" >&2
  done
}

backup() {
  protect_existing
  stamp=$(date -u +%Y%m%dT%H%M%SZ) || return 1
  db_final="$BACKUP_DIR/db-$stamp.dump"
  media_final="$BACKUP_DIR/media-$stamp.tar.gz"
  db_tmp="$db_final.tmp"
  media_tmp="$media_final.tmp"

  # Nothing is promoted until it is complete, and a failed run leaves nothing
  # behind that could be mistaken for a backup.
  if ! pg_dump -Fc -f "$db_tmp" ||
    ! mv "$db_tmp" "$db_final" ||
    ! tar -czf "$media_tmp" -C "$MEDIA_DIR" . ||
    ! mv "$media_tmp" "$media_final"; then
    rm -f "$db_tmp" "$media_tmp" "$db_final" "$media_final"
    return 1
  fi

  # Rotate only now that both artefacts of this run exist.
  rotate "$BACKUP_DIR" 'db-*.dump' || return 1
  rotate "$BACKUP_DIR" 'media-*.tar.gz' || return 1
  echo "backup $stamp done"
}

# Leftovers of a run that was killed half-way.
rm -f "$BACKUP_DIR"/*.tmp

if [ "${BACKUP_ONCE:-}" = "1" ]; then
  if backup; then
    exit 0
  fi
  echo "backup FAILED" >&2
  exit 1
fi

# One backup at start-up, then one every night at 02:00 UTC.
while true; do
  backup || echo "backup FAILED" >&2
  now=$(($(date -u +%s) % 86400))
  sleep $(((7200 - now + 86400) % 86400 + 1))
done
