# Asta Talk — full project analysis (2026-12-20)

Scope: a full read of the repository in `E:\KALIRASU PERSONALS\PROJECTS\AI TRANSULATOR` (branch `main`, last commit
`d38d8c1`, plus 49 uncommitted files), automated checks run on that day, and a live check of the running backend.
Nothing here is guessed: items marked *(measured)* were run; items marked *(read)* come from reading code or docs;
items marked *(idea)* are proposals.

---

## 1. What the project is

Asta Talk (formerly "ASTA AI Translator", by LEVELUP SYSTEMS) lets two people talk in different languages
(Tamil / Hindi / English first) with live AI translation.

| Part | Folder | Stack |
|---|---|---|
| API | `backend/` | Django + DRF; apps: accounts, calls, meetings, quick, assistant, billing, integrations, telephony, adminpanel |
| Web app | `frontend/` | React + TypeScript + Vite + Tailwind, LiveKit components, "warm print" theme |
| Android app | `mobile/` | Expo SDK 58 / React Native, expo-router, LiveKit WebRTC |
| Call translator | `translation_worker/` | LiveKit Agents worker: speech-to-text → translate → text-to-speech, per-listener audio tracks |
| Office server | `windows_server/` | One `Setup.exe` that runs website, API, LiveKit, worker and meeting jobs on a Windows PC |
| Deploy | `deploy/` | Docker Compose (Postgres, gunicorn, worker, Caddy HTTPS) |

AI providers: **Sarvam** (speech-to-text, translation, text-to-speech), **Gemini** (meeting notes, live notes, recall,
speaker labels), **Claude** (assistant, optional notes). Calls run on **LiveKit** (local, LiveKit Cloud or bundled).
The earlier local open-source engines (IndicTrans2, Whisper, Parler-TTS, Ollama) were removed on 2026-11-14 because
they were too slow on CPU; AI is now by API key.

### Feature inventory *(read)*

- **Calls:** two-person translated voice/video calls, subtitles, per-listener translated tracks, echo guard,
  mid-call language change, reconnect, call summary with usage and latency, optional recording with consent.
- **Dial:** app-to-app dialer, contacts with per-contact language, phone-style keypad, normal phone-number calling
  from the website (needs a SIP trunk to work for real).
- **Instant translate / Face-to-face:** text and hold-to-talk translation, hands-free two-language conversation.
- **Meetings:** upload or live in-person meetings, timestamped transcript, translation, speaker labels, AI notes,
  action items, search, "ask your meetings", TXT/DOCX/PDF export.
- **Assistant:** chat and photo translate.
- **Accounts:** username/password, email confirmation and password reset by mailed code, sliding sessions,
  login lockout, push-notification device registration (new, uncommitted).
- **Admin:** dashboard, users, API-key management, usage and cost estimates, daily budgets.
- **Operations:** Windows server installer, Docker deploy, GitHub Actions CI (backend, worker, web, mobile).

---

## 2. Health check — measured today

| Check | Result |
|---|---|
| Backend tests (`pytest`, backend/) | **219 passed** (3 min 38 s) |
| Worker tests (`pytest`, repo root) | **72 passed** |
| Web: `tsc -b`, `vitest`, `vite build` | typecheck clean, **33 tests passed**, build OK |
| Mobile: `tsc --noEmit`, `eslint src` | no errors |
| **Login on a fresh checkout of the working tree** | **Failed with HTTP 500** until migrations were applied (see 3.1) |
| Login after `manage.py migrate` | OK (HTTP 200) |
| Text translation en→ta through Sarvam | **0.83 s and 1.21 s** (two calls) |
| Voice (text-to-speech, Tamil) | **0.89 s** |
| Capabilities endpoint | translate, speech-to-text and text-to-speech all `ready: true` on Sarvam |

Interpretation: a typed or spoken-and-transcribed sentence can be translated **and read aloud in about 2 seconds**
through the API. The previous CPU-only local AI took tens of seconds to minutes for the same work. What has *not*
been measured is the full voice path (speech-to-text on a real recording) and a real two-person call.

---

## 3. Drawbacks and risks (ranked)

### 3.1 Critical — fix first

1. **Unapplied migrations break sign-in.** The working tree contains `accounts/migrations/0004_pushdevice.py` and
   `0005_email_verification.py` that were never run on the dev database. `user_payload()` reads the new
   `verified_email` table, so `POST /api/auth/login/` returned **500** for every user. Fixed locally by running
   `migrate` (database backed up first). The same will happen on any server that deploys this code without migrating.
   → Add `migrate` to the start-up scripts (`scripts/dev.ps1`, Windows server supervisor, Docker entrypoint) and add a
   test that logs in against a freshly migrated database.
2. **49 files of work are uncommitted** (login/email/push changes, deploy files, docs, mobile packages) and three
   files are staged for deletion (`accounts/phone.py`, `test_phone_auth.py`). If this PC fails or another session
   overwrites them, the work is lost. → Review, commit in small pieces, push.
3. **Single points of failure with no fallback.** Translation, speech and voice all depend on Sarvam; notes on
   Gemini; calls on LiveKit. If a provider is down, rate-limits, or changes pricing, the product stops. With the local
   engines removed there is no offline or cheaper path.

### 3.2 High

4. **Plain-text login file.** `secrets/local-login.txt` holds an admin password. It is git-ignored, but it sits next to
   the code and the same admin password may be reused. Rotate it before any real deployment.
5. **`.env` is a development file** (`DJANGO_DEBUG=true`, `DJANGO_ALLOWED_HOSTS=*`). Safe only on localhost. The
   production template is correct (`DEBUG=false`, real hosts); make sure the Windows server and Docker paths can never
   start with the dev values.
6. **Email is required for password reset but SMTP is not configured**, so the reset flow only prints codes in the log.
   Users without a confirmed email depend on an administrator.
7. **Plans exist but payments are not connected.** Per-user plans (`Plan`, `Subscription`, daily call minutes,
   monthly meeting minutes, assistant requests, phone calls) are enforced when `PLANS_ENFORCED=true`, on top of global
   daily budgets. But there is no payment: an administrator assigns plans by hand (Razorpay not connected), so there
   is no way to earn money automatically yet. *(Corrected 2026-12-20: an earlier version of this file wrongly said
   limits were global only.)*
8. **Not proven on real devices.** The checklist still lists: real phone for the Android app, two real people on a
   Tamil↔Hindi call, in-call latency p50/p95, real SIP line, push notifications with the app closed.
9. **Throttling is per process** unless Redis is configured (`LocMemCache` default) — with several workers the rate
   limits are weaker than they look.

### 3.3 Medium

10. **SQLite in the Windows server and dev.** Fine for an office, not for many concurrent users; PostgreSQL exists only
    in the Docker path.
11. **Turn-based translation.** The worker waits for a pause, then recognises → translates → speaks. Expect a few
    seconds of delay per turn; overlapping speech is awkward. This is a design limit of the API providers, not a bug.
12. **Documentation drift.** `README.md` says 213 backend and 59 worker tests (now 219 and 72) and still says
    "Real Tamil↔Hindi call … not yet verified"; `PRODUCTION_READINESS.md` says "No recording / no storage" while call
    and meeting recording exist; `PROVIDER_EVALUATION.md` still discusses self-hosted engines. My own memory notes in
    `.claude/…/memory` still describe local AI as the plan.
13. **Large files.** `meetings/views.py` (610 lines), `translation_worker/providers/sarvam.py` (529),
    `session.py` (488) and `pipeline.py` (471) are doing a lot; changes are riskier than they need to be.
14. **Web bundle:** the call page chunk is ~490 kB (131 kB gzip) and the main chunk ~386 kB (119 kB gzip) because of
    LiveKit; fine on Wi-Fi, noticeable on slow mobile data.
15. **Windows installer is 245 MB** (697 MB `dist` folder locally) and bundles a whole Python runtime; every update
    is a full reinstall.
16. **Deprecation warnings** (Django: `EMAIL_HOST` setting replaced by `MAILERS` before Django 2028) — not urgent.
17. **Provider error handling is generic.** When Sarvam rejects input (for example text with no Tamil/Hindi/English
    characters) the API returns `502 provider` and the app shows a generic error; users cannot tell what to fix.

---

## 4. Pros and cons

| Pros | Cons |
|---|---|
| Real, fast AI: ~2 s text→translation→voice measured | Depends on paid third-party APIs, no fallback |
| Very broad feature set for one team: calls, dial, meetings, assistant, admin | Many features are "implemented, not verified" on real devices |
| Strong automated testing: 219 + 72 + 33 tests, CI for backend/web/mobile | No end-to-end browser/phone test in CI |
| Privacy-minded defaults: HttpOnly cookies, CSRF, 10-minute LiveKit tokens, per-listener track permissions, no transcript text in logs | Recording and meeting storage need a legal/retention policy before real use |
| Budget guards: global daily and per-call caps, per-user plans, cost estimates in admin | Plans are assigned by hand; no payments |
| Flexible hosting: Docker, office Windows server, LiveKit Cloud | Windows server uses SQLite, full-reinstall updates |
| Modern, distinctive UI (warm print theme, motion) and a Tamil-first audience | Heavy visual style needs an accessibility pass (contrast, reduced motion, screen readers) |
| Clean separation: API / worker / web / mobile | Worker and meetings modules are large and need splitting |

---

## 5. Features we can add next *(idea)*

Ordered by value for a Tamil/Hindi-first product.

**Quick wins (days)**
1. **Connect payments** (Razorpay) to the existing plans: self-serve upgrade, renewal and invoices.
2. **Phrasebook / favourites / history:** save translations, search, replay audio from cache.
3. **Offline-friendly basics:** cache the last translations and language packs for the UI; queue translations when
   the network drops and send when it returns.
4. **Share and invite:** one-tap WhatsApp/SMS invite link to a call; QR code for face-to-face sessions.
5. **Better errors:** map provider errors to plain messages ("Please speak Tamil, Hindi or English").
6. **Admin health page:** provider status, latency p50/p95, error rate, budget burn, last migration applied.

**Medium (weeks)**
7. **Live captions for any call** (cinema-style subtitles in both languages, adjustable size, export after the call).
8. **Smart reply coach** in face-to-face: suggests a polite reply and explains idioms (Claude/Gemini).
9. **Group calls (3+ people)** with per-listener language.
10. **More languages:** Sarvam supports many Indian languages; the UI and API whitelist only three.
11. **Customer-support mode:** a business shares a link, customers speak their own language, agents answer in theirs;
    transcript and summary go to the CRM.
12. **Push-notification ringing with the app closed** (Android full-screen call UI) — the push code is now in the tree.

**Bigger bets**
13. **Real streaming** (partial translation while the person is still speaking) when providers allow it.
14. **Voice that sounds like the speaker** (voice cloning needs consent design — see `VOICE_CLONE_RESEARCH.md`).
15. **Telephony:** translate ordinary phone calls through a SIP trunk and call-forwarding (code exists, not live).

---

## 6. Performance — how to make it faster and steadier

Measured baseline: translate 0.8–1.2 s, voice 0.9 s.

1. **Text first, voice second** (already in the earlier change): show the translation immediately; fetch and play the
   voice when it arrives. Keep this on web and mobile everywhere.
2. **Sentence streaming for voice:** split long replies and start playback after the first sentence.
3. **Cache** repeated phrases (greetings, numbers) server-side by `(text, source, target, voice)`; reuse the audio.
4. **Reuse HTTP connections** to Sarvam/Gemini (one long-lived `httpx.Client` per worker) and set sane timeouts and
   retries with backoff; today a new client per request is possible in the quick views.
5. **Run the job runner and worker as separate supervised processes** and size them by load; keep meeting jobs off
   the web process.
6. **Redis** for throttling and caching in every multi-process deployment; PostgreSQL once there is more than an
   office of users.
7. **Web:** lazy-load LiveKit (already partly lazy), preload only the page being opened, compress with brotli in Caddy.
8. **Mobile:** keep the recorder warm between turns in hands-free mode; avoid re-preparing audio each turn.
9. **Observability:** log `stt / translate / tts` seconds per request (the `timings` field exists) and chart them in
   the admin page so slowness is seen before users complain.
10. **Load test** against provider rate limits (documented: STT 20 concurrent sockets, TTS 30/min on the starter plan).

---

## 7. Making it more interactive for users *(idea)*

- **Live waveform and "listening" orb** while speaking; haptic tap on mobile when translation arrives.
- **Tap any translated line** to replay it, copy it, save it, or ask "explain this" (meaning, politeness level).
- **Quick reactions and typed replies during a call** that get translated and shown as subtitles.
- **Practice mode:** learn Tamil/Hindi/English phrases with spoken feedback and a daily streak.
- **Shared whiteboard / photo share** with auto-translated captions in a call.
- **Meeting recall as a chat:** "what did we decide about the budget?" with a link to the exact audio moment (the
  recall feature exists; surface it on the home screen).
- **Personalisation:** preferred voice, speaking speed, formal/casual tone, favourite contacts and languages.
- **Accessibility:** big-text mode, high-contrast theme, full screen-reader labels on the call controls.

---

## 8. How far can the AI go? *(idea, with cost and risk)*

| Level | What it does | Notes |
|---|---|---|
| Now | Speech-to-text, translation, voice; meeting notes and recall | Working and fast |
| Next | Smart replies, tone control, idiom explanations, call summaries with action items in the user's language | Gemini/Claude prompts; cheap; start here |
| Next | Voice assistant: speak a question, get a spoken answer | Reuses speech-to-text, chat and voice; needs streaming to feel instant |
| Later | Domain modes (medical, legal, shop, government forms) with glossaries so terms are translated consistently | Needs a glossary store and testing with experts |
| Later | Real-time streaming translation with partial results | Depends on provider support |
| Later | Agentic helpers: "book this", "fill this form from the call" | Needs permissions design and clear user confirmation |
| Careful | Voice cloning, emotion transfer | Consent, abuse and legal review first |
| Careful | Medical or legal advice | Always label as translation, never advice |

Rules to keep: AI output is a *suggestion*; show confidence and original text; log what was sent to which provider;
get consent before recording; disclose third-party processing (Sarvam, Gemini, Anthropic).

---

## 9. Recommended order of work

1. **Today:** commit the uncommitted work in reviewed pieces; add `migrate` to every start-up path; rotate the admin
   password; fix the stale docs (section 3.3 #12).
2. **This week:** real-device test (phone + web) using the checklist; configure SMTP; add the admin health page and
   friendly provider errors.
3. **Next:** payments on the existing plans, phrasebook/history, smart reply coach, voice assistant.
4. **Then:** PostgreSQL + Redis for any shared deployment, push-notification ringing, more languages.
5. **Later:** group calls, telephony, domain glossaries.

---

## 10. Run and test (local, this laptop)

Start (two terminals; LiveKit is only needed for real calls: `tools\livekit\livekit-server.exe --dev`):

```powershell
cd "E:\KALIRASU PERSONALS\PROJECTS\AI TRANSULATOR"
.\.venv\Scripts\python.exe backend\manage.py migrate          # always, after pulling new code
.\.venv\Scripts\python.exe backend\manage.py runserver 0.0.0.0:8010
cd frontend; npm run dev                                       # http://localhost:5173
```

Sign in at `http://localhost:5173/login`. The local admin login is in `secrets/local-login.txt` (git-ignored; not
copied here on purpose). Admin pages are at `/admin` in the web app and `http://127.0.0.1:8010/admin/` for Django.

Checks:

```powershell
cd backend;  ..\.venv\Scripts\python.exe -m pytest -q -p no:cacheprovider   # 219
cd ..;       .\.venv\Scripts\python.exe -m pytest -q                         # 72 (worker)
cd frontend; npx tsc -b; npx vitest run; npm run build                       # 33 tests
cd ..\mobile; npx tsc --noEmit; npx eslint src
```

Manual test script (matches the checklist):
1. Sign in on two browsers (or browser + phone) as two users; start a call, join with the code.
2. Pick Tamil on one side, Hindi on the other; speak a sentence each way; check subtitles and voice.
3. Try Instant translate and Face-to-face; confirm the translation shows before the voice plays.
4. Upload a short recording in Meetings; check transcript, translation and notes.
5. Admin → Usage: confirm counters moved and no budget warning.
