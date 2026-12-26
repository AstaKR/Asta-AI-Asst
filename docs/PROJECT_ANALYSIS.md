# Asta Talk: project analysis (2026-12-26)

Replaces the 2026-12-20 analysis (kept in git history). *(measured)* = run on this date; *(read)* = from the code.
Sections 5 to 8 are ideas carried over from 2026-12-20.

---

## 1. Two versions of the project

Both start from pull request 10 (`2f2abc8`) and then went separate ways.

| | `main` (live on astatalk.live) | `restyle-rest-of-screens` (this branch) |
|---|---|---|
| State | Merged up to PR 12, `e7c60dd` | `c65f833` pushed, plus 89 changed or new files **not committed** |
| Look | "Chai stall": cream paper, thick ink outlines, saffron | Clean blue and white, soft shadows, plain sans font |
| Assistant | Mobile 3D robot that **acts** (calls, translates, opens screens) through `/api/assistant/command/` | "Asta" companion that **chats**, with voice in and out, web and mobile. No command endpoint |
| AI for the assistant | Claude or Groq | Claude only |
| Receiving a call (mobile) | Choose "I speak", "I hear" and original-voice level before answering | Not there |
| Mobile numbers | Saved without proof | Optional; only SMS-verified numbers can be found or called |
| Recovery email | Simple | Old address stays active until the new one is confirmed |
| Admin | Costs, users, plans, keys | The same plus a service monitor (errors and crashes, last hour) |
| Backups | Database only | Database and media together, with a tested restore |

### Joining them *(measured in a throwaway copy, nothing was merged)*

- **Backend:** joins without text conflicts. Both sides added an `accounts` migration 0006 (`0006_robot_assistant`,
  `0006_phone_ownership`), so Django refuses to migrate until `manage.py makemigrations --merge accounts` adds a merge
  migration. **Do not rename either one:** the first is applied on the server, the second on the local database.
  With the merge migration all **359** combined backend tests pass.
- **Web and mobile:** 11 files conflict and need decisions, not just editing: `frontend/src/index.css`, and in
  `mobile/src`: `(tabs)/assistant`, `(tabs)/home`, `(tabs)/settings`, `call/[code]`, `dial`, `login`, `translate`,
  `CallStage`, `IncomingCalls`, `useQuickTranslate`.
- **To decide first:** which look stays, and whether the assistant is the acting robot, the chat companion or both.
- **On release:** every number saved so far becomes unverified, so calling by mobile number stops until Twilio is set up
  and each person verifies again. Calling by username keeps working. Release the web and mobile apps together with it.

---

## 2. What the project is

Two people talk in different languages (Tamil, Hindi, English) and each hears the other in their own.

| Part | Folder | Stack |
|---|---|---|
| API | `backend/` | Django + DRF: accounts, calls, meetings, quick, assistant, telephony, billing, business, integrations, adminpanel |
| Web app | `frontend/` | React 19, TypeScript, Vite, Tailwind, LiveKit |
| Android app | `mobile/` | Expo SDK 58, React Native, expo-router, LiveKit WebRTC |
| Call translator | `translation_worker/` | LiveKit Agents: speech to text → translate → voice, one audio track per listener |
| Servers | `deploy/`, `windows_server/` | Docker Compose with Postgres, Redis and Caddy (live on AWS EC2); a Windows installer for offices |

AI: **Sarvam** (speech, translation, voice), **Gemini** (meeting transcription, notes, recall), **Claude** (assistant,
photos; **Groq** instead on `main`). Calls run on **LiveKit**.

Features *(read)*: translated voice and video calls by username, contact, number or invite code; subtitles; recording when
everyone agrees; instant translate; face to face; photo translate; meetings with speaker labels, notes, search and
exports; assistant; shop counters with paired tablets and Razorpay billing; plans and daily budgets; admin area with
encrypted API keys.

---

## 3. Checks *(measured on this branch, uncommitted work included)*

| Check | Result |
|---|---|
| Backend tests | **326 passed** (calls 111, meetings and telephony 66, the rest 149) |
| Worker tests | **86 passed** |
| Backup tool tests | passed |
| Missing migrations | none |
| Web type check, tests, build | clean, **78 passed**, built |
| Mobile type check, lint | clean |

Not checked: a real call, real SMS, real push, the screens themselves, Docker on this branch.

---

## 4. Risks, most serious first

1. **Uncommitted work.** 89 changed or new files exist only on one PC. Commit and push them before anything else.
2. **The two versions drift apart.** Every change made on one side adds conflicts. Join them before new features.
3. **Phone numbers stop routing on release** (section 1). Plan Twilio and tell users first.
4. **No recorded real two-person call.** Delay, echo and accuracy with human voices are unknown.
5. **Sarvam is a single point of failure** for calls and instant translate. Only the assistant has a second provider.
6. **Closed-app ringing is not ready.** The push code exists, but the Android build has no Firebase file
   (`mobile/google-services.json`), so the phone rings only while the app is open.
7. **User plans have no payment.** An administrator assigns them. Razorpay covers counters only, untested with real money.
8. **Privacy.** Recordings and transcripts are stored: a retention policy and a provider review are still needed.
9. **Rate limits need Redis** when more than one process runs. The Docker stack has it; the Windows server does not.
10. **`secrets/local-login.txt`** holds a plain-text login (git-ignored). Never reuse that password on the server.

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
6. **Admin health page:** a first version (errors, crashes, database, cache) is on this branch; still missing: provider
   status, latency p50/p95, budget burn.

**Medium (weeks)**
7. **Live captions for any call** (cinema-style subtitles in both languages, adjustable size, export after the call).
8. **Smart reply coach** in face-to-face: suggests a polite reply and explains idioms (Claude/Gemini).
9. **Group calls (3+ people)** with per-listener language.
10. **More languages:** Sarvam supports many Indian languages; the UI and API whitelist only three.
11. **Customer-support mode:** a business shares a link, customers speak their own language, agents answer in theirs;
    transcript and summary go to the CRM.
12. **Push-notification ringing with the app closed** (Android full-screen call UI) — the push code exists, Firebase is missing.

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

1. Commit and push the uncommitted work.
2. Choose the look and the assistant, then join the two versions with a merge migration.
3. Run every check again, build a new APK, and make a real two-phone call. Record the result in TEST_REPORT.md.
4. Set up Twilio (if number calling matters), Firebase and SMTP. Then release server, web and app together.
5. Work through the gates in [LAUNCH_AUDIT.md](LAUNCH_AUDIT.md) before inviting the public.

## 10. Run and test

See [README](../README.md#run). Checks:

```powershell
cd backend;  ..\.venv\Scripts\python.exe -m pytest -q -p no:cacheprovider; cd ..
.\.venv\Scripts\python.exe -m pytest -q                 # worker
.\.venv\Scripts\python.exe -m unittest discover -s deploy -p test_backup.py
cd frontend; npx tsc -b; npx vitest run; npx vite build; cd ..
cd mobile;   npx tsc --noEmit; npx eslint src; cd ..
```
