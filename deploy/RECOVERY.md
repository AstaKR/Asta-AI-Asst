# Back up and recover Asta Talk

Use Python 3.11 or newer from the repository root. Each timestamped folder pairs a database snapshot with private media and a SHA-256 manifest. File checksums detect accidental changes. Only restore backups from a trusted location. Contents include sensitive data and are **unencrypted**. Use restricted, encrypted storage and a separate off-host copy. Store configuration and provider encryption keys separately.

## Capture

Pause uploads, deletions, calls and background jobs for a consistent recovery point. Database and media capture run sequentially. For the Compose stack, drain active work, stop the writer services and keep db running. Resume writers even if the backup fails. The script does not manage application availability.

For Linux Compose, build the backend image first. The wrapper reads the root .env and prints the completed folder path.

```bash
folder=$(bash deploy/backup.sh --dir "$HOME/backups") || exit 1
python3 deploy/backup.py verify "$folder"
```

For the default Windows SQLite workspace, use PowerShell.

```powershell
$folder = .venv/Scripts/python.exe deploy/backup.py create sqlite --dir secrets/recovery
if ($LASTEXITCODE -eq 0) { .venv/Scripts/python.exe deploy/backup.py verify $folder }
```

For custom paths supply both `--database PATH` and `--media PATH` for SQLite. The CLI does not load Django configuration. Supply an existing media directory even if empty. Store backups outside media and web roots. To change retention pass `--keep N` to create. The default keeps 14 completed sets per engine per directory. Keep one writer per backup directory. Legacy SQL files and drill folders need separate retention. Schedule only after reviewing data deletion policy. Monitor exit codes, storage capacity, age and off-host transfer. A nightly schedule alone can lose a day of changes.

## Recovery drill

Pick an unused destination on a private isolated host. The tool refuses existing destinations. If interrupted discard the incomplete output. Never launch a recovered app with production messaging, worker or AI credentials during drills.

```powershell
.venv/Scripts/python.exe deploy/backup.py restore $folder secrets/recovery/check-001
```

SQLite recovery produces db.sqlite3 and media_private. Point a separate app instance at those paths with the corresponding application version. PostgreSQL recovery stages database.dump and media_private. Import into a fresh PostgreSQL 17 database. For example on an isolated Linux host with Docker, use a new container with no published ports and no network. Run the following as a script with the chosen folder as its first argument.

```bash
set -euo pipefail
umask 077
out=$(mktemp -d)/recovered
python3 deploy/backup.py restore "$1" "$out"
db=$(docker run -d --network none -e POSTGRES_USER=translator \
  -e POSTGRES_PASSWORD="$(openssl rand -hex 32)" postgres:17-alpine)
trap 'docker rm -fv "$db" >/dev/null' EXIT
for attempt in {1..60}; do
  docker exec "$db" pg_isready -h 127.0.0.1 -U translator && break
  sleep 1
done
docker exec -i "$db" pg_restore -U translator -d translator --exit-on-error --single-transaction < "$out/database.dump"
docker exec "$db" psql -U translator -v ON_ERROR_STOP=1 -c 'SELECT count(*) FROM django_migrations'
echo "Review recovered files in $out"
```

The disposable container is removed on exit. For old .sql.gz files use gzip -dc piped to psql with ON_ERROR_STOP=1 in a fresh isolated instance. Retrieve media separately for those backups.

Before a real cutover, compare account and meeting counts, check permissions and playback with authorized test accounts, reapply deletions since capture and invalidate restored sessions and tokens. Restore media with app-readable ownership. Keep the original database and media available for rollback. Switch both paths together only after approval. Record recovery time and remove drill copies under the same privacy policy as backups.
