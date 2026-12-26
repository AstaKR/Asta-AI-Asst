#!/usr/bin/env bash
# The backend image must be built and the db service running.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
exec python3 deploy/backup.py create postgres "$@"
