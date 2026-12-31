# Asta Talk (AI Call Translator)

Two-person internet voice calls with live, two-way AI speech translation. First target: **Tamil ↔ Hindi** (English supported by the same pipeline).

```
Person A speaks Tamil ─► STT (ta) ─► translate ta→hi ─► TTS (hi) ─► "translation-for-B" track ─► Person B
Person B speaks Hindi ─► STT (hi) ─► translate hi→ta ─► TTS (ta) ─► "translation-for-A" track ─► Person A
                                    + live subtitles to both participants
```

> **Scope:** calls happen *inside this app* (browser, WebRTC via LiveKit). It does **not** translate ordinary
> SIM/cellular calls or WhatsApp calls — those need separate telephony integration and feasibility work.

> Exception: the optional telephony bridge can carry ordinary calls, but it needs a paid SIP line and is not live
> ([docs/TELEPHONY.md](docs/TELEPHONY.md)).

## Status at a glance (2026-12-26)

The branch `join-blue-design` joins the live version (3D robot, Groq, "I speak / I hear") with the blue design,
SMS-verified numbers, monitoring and paired backups. It is **not live yet**: <https://astatalk.live> runs `main`.
What differs: [docs/PROJECT_ANALYSIS.md](docs/PROJECT_ANALYSIS.md).

| Area | State |
|---|---|
| Backend API | 397 tests pass |
| Translation worker | 86 tests pass (mocked provider) |
| Web app | 87 tests pass; type check and build clean |
| Android app | Type check and lint clean; no automated tests |
| Calls, routing and per-listener audio on a real LiveKit server | Verified in October ([docs/TEST_REPORT.md](docs/TEST_REPORT.md)) |
| Sarvam speech, translation and voice | Verified with a real key: speech end to first translated audio 2.3 s (ta→hi), 3.4 s (hi→ta), synthetic speech |
| Meetings (upload and live) | Verified with real Sarvam in October; Gemini transcription and notes are the default now ([docs/MEETINGS.md](docs/MEETINGS.md)) |
| Real call between two people on two phones, with measured delay | **No recorded result yet** |
| SMS verification, push ringing with the app closed, calls to phone numbers, Razorpay | Coded, **not verified for real**; each needs an outside account |

Release gates: [docs/LAUNCH_AUDIT.md](docs/LAUNCH_AUDIT.md). Checklist: [docs/CHECKLIST.md](docs/CHECKLIST.md).

## Repository layout

```
backend/              Django + DRF API. Apps: accounts, calls (rooms, direct calls, contacts), meetings, quick,
                      assistant, telephony, billing, business (counters), integrations (API keys), adminpanel
frontend/             React + TypeScript + Vite + Tailwind + LiveKit components
mobile/               Android app: Expo SDK 58 / React Native (see mobile/README.md)
translation_worker/   LiveKit Agents worker: routing, pipeline, providers/ (sarvam.py), tests/
deploy/               Docker Compose, Caddy, backups and recovery
windows_server/       one-installer office server for a Windows PC
scripts/              setup.ps1, dev.ps1, integration tests, Sarvam smoke test
docs/                 see Documentation below
tools/livekit/        local LiveKit server binary (git-ignored, downloaded separately)
```

## Prerequisites

- Windows 10/11 (PowerShell) — Linux/macOS work the same with POSIX paths
- Python 3.11+ (tested on 3.14.7), Node.js 20+ (tested on 24.21), Git
- LiveKit server: either the local binary (`livekit_<ver>_windows_amd64.zip` from
  <https://github.com/livekit/livekit/releases>, extract `livekit-server.exe` to `tools\livekit\`; tested with v1.13.10)
  or a free LiveKit Cloud project
- For translation: a Sarvam AI API key (<https://dashboard.sarvam.ai>; new accounts get a small free credit)

## Setup (Windows PowerShell)

```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup.ps1
```

This creates `.venv`, installs Python and npm dependencies, creates `.env` from `.env.example` with generated
secrets, and runs database migrations. Then edit `.env`:

```ini
SARVAM_API_KEY=your-key-here        # leave empty to run calls without AI (original voices only)
BACKEND_INTERNAL_URL=http://127.0.0.1:8000   # change the port if 8000 is taken (e.g. 8010)
```

Manual equivalent:

```powershell
python -m venv .venv
.\.venv\Scripts\pip install -r requirements.txt
npm --prefix frontend install
Copy-Item .env.example .env      # then fill in the values
.\.venv\Scripts\python backend\manage.py migrate
```

## Run

Shortest way: `.\scripts\dev.ps1` updates the database and starts the API on 8010 and the website on 5173. It expects
`BACKEND_INTERNAL_URL=http://127.0.0.1:8010` in `.env`. Add `-WithTranslationWorker` for translated calls (LiveKit must
be running or be a cloud project). Meetings also need the job runner (5 below).

By hand, five terminals from the repo root. After pulling new code run `manage.py migrate` first.

```powershell
# 1. LiveKit server (local dev mode; API key "devkey", secret "secret")
tools\livekit\livekit-server.exe --dev --bind 127.0.0.1

# 2. Django API
.\.venv\Scripts\python backend\manage.py runserver 127.0.0.1:8000

# 3. Translation worker
.\.venv\Scripts\python -m translation_worker.main start

# 4. Frontend
npm --prefix frontend run dev

# 5. Meeting job runner (transcription, translation, AI notes for recordings/uploads)
.\.venv\Scripts\python backend\manage.py process_meetings
```

Meeting transcription and notes use Gemini by default (`GEMINI_API_KEY`). The assistant and photo translate use Claude
(`ANTHROPIC_API_KEY`) or Groq (`GROQ_API_KEY`). Keys can also be set in Admin → API keys.

Open <http://localhost:5173>. The port in terminal 2 must match `BACKEND_INTERNAL_URL` in `.env`
(the Vite dev server proxies `/api` there, and the worker reports usage there).

`translation_worker.main dev` also works (readable debug logs; the LiveKit Agents CLI marks it deprecated in favour of
`lk agent dev`). Note: `start` is production mode and declines new calls while machine CPU load is above 70 %;
on a busy development machine use `dev`.

### Linux / macOS

Same commands with `.venv/bin/python`, `./livekit-server --dev` (or `brew install livekit`), and
`cp .env.example .env`. With Docker you can run the server as
`docker run --rm -p 7880:7880 -p 7881:7881 -p 7882:7882/udp livekit/livekit-server --dev --bind 0.0.0.0`.

## Using it

1. Person A registers, clicks **Start a call**, picks *Tamil*, and gets an 8-character invite code / link.
2. Person B registers, opens the link (or enters the code), picks *Hindi*, and joins.
3. Each person hears the other's translated voice; the original voice plays quietly underneath (adjustable, 0–100 %).
   Subtitles show each sentence with its translation. Use headphones for best results.
4. **End call** ends it for both and shows a summary with usage and measured latency.

**Meetings** (top menu): *New meeting* → **Live translate** (speak; see the live transcript and translation, optional
spoken translation), **Record** (microphone, pause/resume) or **Upload file**. Open a meeting to play it, click any line
to jump there, correct text, translate, generate AI notes, and export TXT / Word / PDF. During a call, **Save transcript**
(pressed by both people) saves the call's transcript to Meetings.

Calls between two people on different machines need the LiveKit server reachable by both (LiveKit Cloud, or a
self-hosted server with a public IP/TLS). The local `--dev` server is for same-machine/LAN testing.

## Tests

```powershell
# Backend (from backend/)
cd backend; ..\.venv\Scripts\python -m pytest -q; cd ..
# Worker (repo root)
.\.venv\Scripts\python -m pytest -q
# Frontend
npm --prefix frontend run typecheck; npm --prefix frontend test; npm --prefix frontend run build
```

All automated tests mock third-party APIs and spend no credits.

### Integration tests (real servers)

| Script | Needs | Verifies |
|---|---|---|
| `scripts\integration_call_test.py --backend http://127.0.0.1:8000` | LiveKit + backend | Register → create/join → tokens → two WebRTC clients hear each other; token refuses non-mic publishing; end call disconnects both |
| `scripts\integration_routing_test.py` | LiveKit | Worker session routing; each listener gets only its own translated track; cross-subscription refused; subtitles delivered |
| `scripts\sarvam_smoke_test.py [--save out]` | `SARVAM_API_KEY` | Real Sarvam STT → translate → TTS in both directions, with per-stage timings (spends < ₹1) |
| `scripts\integration_meeting_test.py --backend http://127.0.0.1:8000` | all services + job runner + `SARVAM_API_KEY` | Upload of a Tamil + Hindi recording → timestamped, translated transcript + TXT export; live meeting through LiveKit → segments saved with offsets (spends < ₹2) |

### Manual two-browser test (real translation — required before claiming it works)

1. Start the first four processes with `SARVAM_API_KEY` set; run `scripts\sarvam_smoke_test.py` first.
2. Browser 1 (e.g. Chrome): register user A, start a call in Tamil. Browser 2 (Edge or a Chrome incognito window):
   register user B, join with the code in Hindi. Use **headphones** on at least one side, or two devices.
3. A says a Tamil sentence and stops. Check: B hears Hindi speech; B's subtitles show Tamil original + Hindi; A's
   subtitles show what B heard. Repeat B → A in Hindi.
4. Check *Settings → Original voice volume*, mute/unmute, changing language mid-call, and End call → summary
   (the summary table shows measured latency per stage).
5. Record results in [docs/TEST_REPORT.md](docs/TEST_REPORT.md).

## Configuration

All settings are environment variables — see [.env.example](.env.example) for the full list with comments. Key ones:

| Variable | Purpose |
|---|---|
| `TRANSLATION_ENABLED` | `false` disables **all** paid AI calls; calls still work with original voices |
| `SARVAM_API_KEY` | Sarvam credential (server-side only, never sent to browsers) |
| `SARVAM_STT_API` | `realtime` (default, partial transcripts) or `legacy` (older WebSocket) |
| `SARVAM_TTS_MODE` | `rest` (default, one request per sentence, pipelined) or `stream` (WebSocket, MP3 decoded locally) |
| `MAX_CALL_DURATION_SECONDS` | Hard per-call limit (worker ends the room, backend refuses new tokens) |
| `DAILY_*_LIMIT`, `PER_CALL_*_LIMIT` | Usage caps; when hit, translation stops and calls fall back to original voices |
| `LOCAL_SPEECH_GATE` | Don't stream silence to the (per-second billed) STT API |
| `MEETING_STT_ENGINE` | `gemini` (default, speaker labels) or `sarvam` (paid per audio second) |
| `GEMINI_API_KEY`, `SUMMARY_PROVIDER` | Meeting transcription and notes. `SUMMARY_PROVIDER` is `gemini` (default), `anthropic` or `none` |
| `ANTHROPIC_API_KEY`, `ASSISTANT_MODEL` | Assistant and photo translate with Claude |
| `GROQ_API_KEY`, `GROQ_MODEL`, `GROQ_VISION_MODEL` | Assistant and photos with Groq, used when there is no Anthropic key |
| `TWILIO_*`, `SMS_*` | SMS check of mobile numbers. Blank = calling by username only ([docs/PHONE_VERIFICATION.md](docs/PHONE_VERIFICATION.md)) |
| `MEETING_MAX_UPLOAD_MB`, `MEETING_MAX_DURATION_SECONDS` | Upload limits (default 200 MB, 2 h) |
| `INTERRUPT_ON_LISTENER_SPEECH` | Stop playing a translation to someone when they start speaking (default off: no content loss) |

## Documentation

- [docs/PROJECT_ANALYSIS.md](docs/PROJECT_ANALYSIS.md) — **start here**: what exists, what is live, risks, next steps
- [docs/LAUNCH_AUDIT.md](docs/LAUNCH_AUDIT.md) — what must pass before a public launch
- [docs/PAYMENTS.md](docs/PAYMENTS.md) — plan payments with Razorpay: setup, rules, limits
- [docs/SPEECH_ENGINES.md](docs/SPEECH_ENGINES.md) — speech to text: Sarvam or the free TinyASR, chosen in Admin
- [docs/API.md](docs/API.md) — REST API reference
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — components, audio routing, feedback-loop prevention, latency design
- [docs/PROVIDER_EVALUATION.md](docs/PROVIDER_EVALUATION.md) — Sarvam API research, trade-offs, alternatives
- [docs/PRODUCTION_READINESS.md](docs/PRODUCTION_READINESS.md) — known limitations, security/privacy, costs, production checklist
- [docs/TEST_REPORT.md](docs/TEST_REPORT.md) — what was tested, measured results, what remains unverified
- [docs/MEETINGS.md](docs/MEETINGS.md) — Meeting Assistant: features, audio sources, architecture, AI-notes safety, costs, API
- [docs/DIALER_RECORDING.md](docs/DIALER_RECORDING.md) — app-to-app calls, call recording, face to face
- [docs/PHONE_VERIFICATION.md](docs/PHONE_VERIFICATION.md) — SMS-verified mobile numbers
- [docs/TELEPHONY.md](docs/TELEPHONY.md) — ordinary phone calls through a SIP line
- [docs/COUNTER_PILOT_GUIDE.md](docs/COUNTER_PILOT_GUIDE.md) — shop-counter tablet pilot
- [docs/AWS_DEPLOY.md](docs/AWS_DEPLOY.md), [deploy/README.md](deploy/README.md), [deploy/RECOVERY.md](deploy/RECOVERY.md) — server set-up, updates, backups
- [mobile/README.md](mobile/README.md) — Android app
