# Known limitations, privacy, costs and production checklist

**Recommendation: hold public launch.** See the [current launch audit](LAUNCH_AUDIT.md) for checks run locally and remaining release gates.

## Known limitations

- Calls inside the app (WebRTC) work. Calls to normal phone numbers are coded but switched off until a SIP trunk, a Linux LiveKit SIP server and a real-line test exist (see TELEPHONY.md). No WhatsApp calls.
- Two participants per call; languages ta-IN, hi-IN, en-IN (the pipeline supports any Sarvam language; the UI and
  backend whitelist three).
- Translation is per completed utterance, not simultaneous: expect a delay of roughly "end of sentence +
  STT finalisation + translation + first TTS audio". Not yet measured with the real provider.
- Long monologues are translated only after the speaker pauses (server VAD). Overlapping speech from both people is
  translated, but the listener may hear translation while talking (barge-in is off by default).
- Echo guard is heuristic; speakers without headphones and without good AEC can still cause occasional echo.
- `SARVAM_STT_API=legacy` and `SARVAM_TTS_MODE=stream` are implemented from docs but have lower confidence.
- Local `livekit-server --dev` is not reachable from other devices without network configuration; use LiveKit Cloud
  or a properly deployed server for real two-device calls.
- Signup requires username, password and email. Email recovery requires confirmation and SMTP. Mobile numbers are optional. Only verified numbers route calls or match contacts. See [SMS verification rollout](PHONE_VERIFICATION.md).
- Deployment-wide budgets and user plan allowances both apply.
- Browser support: tested build targets evergreen browsers; output-device selection works only where
  `setSinkId` exists (Chrome/Edge). Mobile Safari autoplay requires the "Tap to enable call audio" button.

## Security & privacy defaults

- Backend credentials can come from environment variables or encrypted provider settings. Keep environment files and the provider encryption key out of images and version control.
- LiveKit tokens default to 10 minutes and one room. Clients may publish the microphone plus the camera in video rooms. Data publishing and self-metadata changes are disabled.
  Membership is checked server-side before issuing tokens; rooms are capped at 2 humans + 1 agent.
- Agent dispatch is explicit (by agent name, via token room config) — the worker joins only backend-created rooms.
- Translated tracks are permissioned per listener at the SFU.
- Session cookies are HttpOnly + SameSite=Lax; CSRF enforced; production enables Secure cookies, HSTS, SSL redirect.
- Login failures are counted per username and client address. Use the shared cache in multi-process deployments. Check the deployed throttle settings against expected use.
- Internal usage endpoint requires `X-Worker-Secret` (constant-time compare) and is disabled if unset.
- A call can be saved after all participants agree. CALL_RECORDING_ENABLED controls audio capture for consented calls. Already saved text remains after consent is withdrawn.
- Meeting uploads, live sessions and consented calls may produce private audio, transcripts, translations and notes. The database and media volume must both be covered by backup and deletion procedures.

### External AI processing (disclose to users)

While translation is active, each participant's speech audio is streamed to Sarvam AI (India) for recognition,
and the recognised text is sent for translation and speech synthesis. Sarvam's own retention and processing terms
apply — review them (and your organisation's policy, and India's DPDP Act obligations) before real use. The UI shows
an AI-translation notice on the language-selection screens and the call screen shows when translation is active.

### Recording checks before release

Test consent, withdrawal, deletion and playback with two test accounts. Verify the recording indicator on both clients. Document who can access stored material, retention periods, and how deletion affects backups. Review the actual provider and storage configuration before publishing privacy claims.

## Cost control (implemented)

Per-call duration limit · max participants · local silence gate before STT · no TTS/translation for empty, duplicate
or same-language text · per-call STT/translate/TTS caps · global daily caps · backend-confirmed usage every 15 s ·
credit exhaustion stops processing without retries · `TRANSLATION_ENABLED=false` kill switch · usage dashboard
(*Settings → Plan & usage*) and per-call summary. Review individual provider settings and spending limits for calls, quick translation, meetings and the assistant. The call translation switch alone does not establish that every provider is disabled.

## Production checklist

- [ ] Real-credential smoke test and two-device call test pass; latency recorded in TEST_REPORT.md
- [ ] PostgreSQL (`DATABASE_URL=postgres://…`, `pip install "psycopg[binary]"`), migrations in CI/CD
- [ ] `DJANGO_DEBUG=false`, strong `DJANGO_SECRET_KEY`, correct `DJANGO_ALLOWED_HOSTS`, `CORS_ALLOWED_ORIGINS`, `CSRF_TRUSTED_ORIGINS`
- [ ] Serve Django with gunicorn/uvicorn behind HTTPS (reverse proxy sets `X-Forwarded-Proto`); `collectstatic`
- [ ] Build the SPA (`npm run build`) and serve it from the same origin as `/api` (or configure CORS + cookies accordingly)
- [ ] Shared cache (Redis) for DRF throttling across processes (LocMem is per-process)
- [ ] LiveKit Cloud or self-hosted LiveKit with TLS (`wss://`), TURN enabled, real API key/secret
- [ ] Run the worker with `python -m translation_worker.main start` under a process manager; scale horizontally
- [ ] Secret management (not plain `.env` on servers); rotate keys; separate dev/prod Sarvam keys with spending limits
- [ ] Monitoring: worker errors, provider error rates, latency p95, usage vs budget alerts
- [x] Account hardening: login lockout and email-code password reset are built. Open: SMTP account on the server, optional SSO
- [x] Public pages: `/privacy`, `/terms`, `/refund`, `/contact`, `/delete-account`. Users delete their own account in Settings → Security.
- [ ] Fill in Admin → API keys → *Contact details* (the Contact page is empty until then)
- [ ] Privacy review: a lawyer or the owner checks the texts in `frontend/src/pages/LegalPage.tsx`, provider DPA/terms, DPDP compliance
- [ ] Load test concurrency against provider rate limits (STT 20 concurrent sockets, TTS 30/min on starter plan)
- [ ] Counter mode: set `RAZORPAY_*` and the webhook URL, create plans in admin with a `razorpay_plan_id`, shared cache (Redis, `REDIS_URL`) so pairing and PIN lockouts hold across processes, `TRUSTED_PROXIES` set to the number of proxies in front (otherwise the client address is the socket address), customer-facing notice on the counter that voice and text go to the AI provider (nothing is stored here)
- [ ] Accessibility review of the call screen (keyboard, screen reader live regions) and mobile device testing

## Incoming-call push notifications (phone app)

The server sends them through Expo's push service when someone calls a user (`PUSH_ENABLED`, default true). The app
registers its token after sign-in. For Android to deliver them the build needs Firebase Cloud Messaging:

1. Create a Firebase project and add an Android app with package `com.aicalltranslator.app`.
2. Download `google-services.json` into `mobile/` and add `"googleServicesFile": "./google-services.json"` under `android` in `app.json`.
3. Upload the FCM v1 service-account key to EAS (`npx eas-cli credentials`, Android, push notifications).
4. Build a new APK. Until then the app still rings while it is open (polling).
