#!/usr/bin/env bash
# Starts the real proxy with sample pages and a stand-in backend, then checks what a visitor gets. Used by CI.
# Usage: deploy/check-proxy.sh deploy/Caddyfile
set -euo pipefail
file=$(realpath "$1"); work=$(mktemp -d); net="proxycheck$$"
trap 'docker rm -f "$net-caddy" "$net-backend" >/dev/null 2>&1; docker network rm "$net" >/dev/null 2>&1; rm -rf "$work"' EXIT
mkdir -p "$work/web/assets" "$work/web/.well-known"
echo "APP PAGE" > "$work/web/index.html"; echo "x" > "$work/web/assets/index-abc.js"
echo "ROBOT" > "$work/web/assets/scene-Ab_1-c.html"; echo "Contact" > "$work/web/.well-known/security.txt"
printf ':8000 {\n header Strict-Transport-Security "max-age=1"\n header X-Frame-Options DENY\n header Content-Type application/json\n respond "BACKEND" 200\n}\n' > "$work/backend"
chmod -R a+rX "$work"
docker network create "$net" >/dev/null
docker run -d --name "$net-backend" --network "$net" --network-alias backend -v "$work/backend:/etc/caddy/Caddyfile:ro" caddy:2.10-alpine >/dev/null
# http:// address: the same rules without asking for a certificate.
docker run -d --name "$net-caddy" --network "$net" -p 127.0.0.1:18080:80 -e APP_DOMAIN=http://localhost -e LIVEKIT_DOMAIN=http://rtc.localhost \
  -v "$file:/etc/caddy/Caddyfile:ro" -v "$work/web:/srv/web:ro" caddy:2.10-alpine >/dev/null
for _ in $(seq 30); do curl -s -o /dev/null http://localhost:18080/ && break; sleep 1; done

fail() { echo "FAIL: $*"; exit 1; }
status() { curl -s --path-as-is -o /dev/null -w '%{http_code}' "http://localhost:18080$1"; }
body() { curl -s "http://localhost:18080$1"; }
headers() { curl -s -D - -o /dev/null "http://localhost:18080$1" | tr -d '\r'; }

for p in / /login /join/ABCD2345 /meetings/3fa85f64-5717-4562-b3fc-2c963f66afa6 /admin /admin/keys; do
  [ "$(body $p)" = "APP PAGE" ] || fail "$p should be the app page"
done
for p in /api/health/ /admin/login/ /api/business/usage.csv; do [ "$(body $p)" = "BACKEND" ] || fail "$p should reach the backend"; done
for p in /.env /.git/config /backup.zip /assets/gone-123.js /wp-login.php; do [ "$(status $p)" = 404 ] || fail "$p should be 404"; done
for p in /assets/index-abc.js /assets/scene-Ab_1-c.html /.well-known/security.txt; do [ "$(status $p)" = 200 ] || fail "$p should exist"; done
for p in / /api/health/ /.env; do
  for h in strict-transport-security x-frame-options content-security-policy x-content-type-options; do
    [ "$(headers $p | grep -ic "^$h:")" = 1 ] || fail "$p should send $h exactly once"
  done
done
headers / | grep -qi "^x-frame-options: DENY" || fail "app pages must not be framed"
headers / | grep -i "^content-security-policy:" | grep -q "script-src 'self';" || fail "app pages need the strict script rule"
headers /assets/scene-Ab_1-c.html | grep -qi "^x-frame-options: SAMEORIGIN" || fail "the robot must be allowed in our own frame"
[ "$(headers /assets/scene-Ab_1-c.html | grep -ic '^content-security-policy:')" = 1 ] || fail "one policy for the robot"
echo "OK: $(basename "$file")"
