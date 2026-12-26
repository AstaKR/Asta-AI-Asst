# Asta Talk launch audit

**Recommendation** Hold public release. Use synthetic accounts and audio in a controlled staging environment until the release gates below pass. This review did not change live user data or deploy anything.

> **Scope (added 2026-12-26):** this audit covers the branch `restyle-rest-of-screens`, not the live site. `main` already
> runs on AWS with Docker and Caddy; those gates are about this branch's changed images and proxy rules. The branch must
> also be joined with `main` first ([PROJECT_ANALYSIS.md](PROJECT_ANALYSIS.md)). A repeat run on 2026-12-26 gave 326
> backend, 78 web and 86 worker tests passing.

## Release gates

| Priority | Finding | Evidence needed to close it |
| --- | --- | --- |
| P0 for number discovery | SMS verification is implemented with Twilio Verify. Local tests used a simulated provider. Old claims no longer route calls. | Verify real delivery, removal, replacement and cross-device routing on staging. Keep SMS disabled until ready. Username calling remains available. |
| P0 | Live voice and call delivery are unverified on real devices. | With approval for provider costs, run Tamil, Hindi and English calls on two devices across Wi-Fi and cellular. Record time to first translated audio, interruptions, reconnects, declined permissions and failure handling. Verify both parties see recording state and that withdrawal stops collection. |
| P0 | Docker and Caddy have not been exercised locally. | Build all three images from a clean checkout, run the production stack with staging settings, apply migrations, and verify PostgreSQL, Redis, job runner, worker registration, HTTPS login and session renewal. Refresh the React staff routes directly and check the Django admin separately. Confirm no local state is packaged. |
| P0 | The [backup tool](../deploy/RECOVERY.md) pairs the database and media. Production recovery still needs a rehearsal. | Define retention and access for both stores. Restore a matching database dump and media snapshot in isolation, then test playback, access boundaries and deletion. Complete the privacy and provider review before collecting user recordings. |
| P1 | Email recovery and background mobile delivery need external configuration. | Deliver a staging verification and reset email, confirm expiration, and test incoming calls with signed mobile builds in foreground and background. Confirm release builds target the intended server. |
| P1 | Throughput, cost and recovery under load are unmeasured. | Measure concurrent calls and job queues against the chosen provider limits. Set alerts for error rate, latency and spending. Rehearse rollback before opening registration. |

See [SMS verification rollout](PHONE_VERIFICATION.md). No third-party numbers were used. See [production readiness](PRODUCTION_READINESS.md) and [deployment instructions](../deploy/README.md).

## What changed

- The call consent endpoint requires an explicit JSON boolean. Missing, numeric, string and null values are rejected. Both app clients already send booleans.
- The Docker context excludes local credentials, SQLite files, private media, dependency trees and build output. Both proxy configurations leave the three React paths /admin/users, /admin/plans and /admin/keys to the SPA. Django continues to handle /admin/ and its remaining subpaths. CI now checks migrations and validates both Caddyfiles.
- Standard web API requests reject unexpected HTML or null bodies while preserving 204 responses. Feature routes load on demand. The initial JavaScript entry decreased from 407,785 to about 311,270 bytes, roughly 126 to 100 kB gzip. This is a bundle measurement, not a network latency test.
- Django now preserves the SQLite in-memory URL used for isolated checks.

## Local evidence

- Chrome used the built web client and a disposable Django server with a fresh in-memory database. Opening Translate while signed out, signing in, reloading, navigating to Face to face, Meetings, New meeting, Dial, New call, Home and Settings, persisting a name change and signing out passed. The server was local HTTP. A separate Django test exercised HTTPS proxy headers, secure session cookies and CSRF-aware writes.
- The full backend run passed 316 tests with 91 warnings, including Django email-setting deprecations. The new HTTPS login test passed separately. Both recording and consent checks were rerun after tightening the consent endpoint and passed. Migrate legacy email settings before the framework removes them.
- The client build, 78 web tests and 86 worker tests passed. Mobile typecheck and lint passed in the preceding UI check.
- The production-settings simulation with a disposable key found no missing migrations. Django reported security.W021 for HSTS preload. Review domain readiness before opting in. This check did not inspect production secrets or public infrastructure.
- Docker and Caddy were unavailable on this machine. Remote CI, SMTP, push delivery, LiveKit and paid AI tests remain unverified. No public launch is implied.

## Verification references

[Docker build context exclusions](https://docs.docker.com/build/concepts/context/#dockerignore-files), [Caddy request matchers](https://caddyserver.com/docs/caddyfile/matchers), [Caddy handle routing](https://caddyserver.com/docs/caddyfile/directives/handle) and [Django deployment checks](https://docs.djangoproject.com/en/6.0/howto/deployment/checklist/).
