#!/usr/bin/env bash
# Nightly database backup. Keeps the last 14 compressed dumps in ~/backups.
# Usage (from the repo root on the server):  bash deploy/backup.sh
set -euo pipefail
cd "$(dirname "$0")/.."
dir="${BACKUP_DIR:-$HOME/backups}"
mkdir -p "$dir"
file="$dir/asta-$(date +%F-%H%M).sql.gz"
docker compose -f deploy/docker-compose.yml --env-file .env exec -T db pg_dump -U translator translator | gzip > "$file"
# A dump under 1 KB means pg_dump failed: do not keep it or rotate real backups out.
if [ "$(stat -c %s "$file")" -lt 1024 ]; then rm -f "$file"; echo "backup failed" >&2; exit 1; fi
ls -1t "$dir"/asta-*.sql.gz | tail -n +15 | xargs -r rm -f
echo "saved $file"
