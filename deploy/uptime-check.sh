#!/usr/bin/env bash
# Checks the public health URL and tries to restart the stack if it is down.
# Usage: bash deploy/uptime-check.sh https://astatalk.live
set -uo pipefail
url="${1:?give the site URL, e.g. https://astatalk.live}"
if curl -fsS --max-time 15 "$url/api/health/" | grep -q '"status":"ok"'; then exit 0; fi
echo "$(date -Is) health check failed for $url, restarting services" >&2
cd "$(dirname "$0")/.."
docker compose -f deploy/docker-compose.yml --env-file .env up -d
