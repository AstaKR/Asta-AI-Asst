# Deploying to a cloud server

> Own server (cloud AI by API key)? Follow [SELF_HOSTED.md](SELF_HOSTED.md) instead.

Run the [launch checks](../docs/LAUNCH_AUDIT.md) in staging first. Local browser tests do not cover Docker, the public domain, or the production database.

## What you need (your accounts)

1. **A Linux server** (Ubuntu 24.04, 2 vCPU / 4 GB RAM is plenty to start), with a public IP.
2. **A domain name**, with an `A` record such as `call.yourdomain.com → <server IP>`.
3. **LiveKit Cloud** project (<https://cloud.livekit.io>): copy the project URL (`wss://…livekit.cloud`), API key and secret.
4. Your **Sarvam** API key.

## Steps (on the server)

```bash
# 1. Install Docker
curl -fsSL https://get.docker.com | sh

# 2. Get the code onto the server (git clone from your repository, or copy the folder)
cd ai-call-translator

# 3. Create the production .env
cp .env.example .env
nano .env
```

Production values to set in `.env`:

```ini
APP_DOMAIN=call.yourdomain.com
POSTGRES_PASSWORD=<long random string>
DJANGO_DEBUG=false
# One trusted proxy for this Compose stack. Adjust for the actual deployment.
TRUSTED_PROXIES=1
DJANGO_SECRET_KEY=<long random string>
DJANGO_ALLOWED_HOSTS=call.yourdomain.com,backend
CORS_ALLOWED_ORIGINS=https://call.yourdomain.com
CSRF_TRUSTED_ORIGINS=https://call.yourdomain.com
LIVEKIT_URL=wss://<project>.livekit.cloud
LIVEKIT_API_KEY=<from LiveKit Cloud>
LIVEKIT_API_SECRET=<from LiveKit Cloud>
WORKER_SHARED_SECRET=<long random string>
SARVAM_API_KEY=<your key>
EMAIL_HOST=smtp.example.com    # any SMTP account: needed for email codes and password reset
EMAIL_HOST_USER=<smtp user>
EMAIL_HOST_PASSWORD=<smtp password>
DEFAULT_FROM_EMAIL=Asta Talk <no-reply@yourdomain>
```

Use URL-safe values for credentials embedded in connection URLs. Generate the PostgreSQL password with `openssl rand -hex 32`. Keep the provider encryption key separate from database backups. See `production.env.example` for additional settings.

```bash
# 4. Start everything (Postgres, Django, translation worker, web app + HTTPS)
docker compose -f deploy/docker-compose.yml --env-file .env up -d --build

# 5. Check
curl https://call.yourdomain.com/api/health/
docker compose -f deploy/docker-compose.yml logs -f worker    # should show "registered worker"
```

Open `https://call.yourdomain.com` — the web app works from any phone or PC browser. For the Android app, set
`EXPO_PUBLIC_API_URL=https://call.yourdomain.com` in `mobile/eas.json` and build (see `mobile/README.md`).

## Updating

```bash
git pull
docker compose -f deploy/docker-compose.yml --env-file .env up -d --build
```

## Notes

- Only ports 80/443 need to be open; LiveKit media goes through LiveKit Cloud.
- Use the [paired database and media backup and recovery guide](RECOVERY.md). Validate an isolated restore, playback, access controls and deletion before launch.
- The translation switch controls calls. Check assistant, quick translation and meeting jobs separately when limiting provider costs.

## Service monitoring

Open the staff dashboard at /admin. It checks the database and cache and refreshes recent failure counts every minute. Configure REDIS_URL across all API workers for shared counters. Local memory is per process. Counts cover the current and previous 11 five-minute intervals and can reset after eviction or a cache restart. Use the displayed time range when investigating.

Use an independent uptime monitor for /api/health/ and alert operators on repeated timeouts or HTTP 503. The dashboard cannot alert during an outage. The probe checks database connectivity and cache read/write. It does not test LiveKit, telephony, email or AI providers. In backend logs, look for api_failure and monitoring_write_failed. These events contain category and optionally HTTP status. Keep general server logs private and apply retention separately.
