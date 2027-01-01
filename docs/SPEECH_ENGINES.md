# Speech to text: Sarvam or TinyASR

TinyASR is free and is tried first. Sarvam (paid) steps in when TinyASR does not know the language, is not sure which
language it hears, is busy for more than 3 seconds, fails, or is not installed. An administrator can choose Sarvam for
everything instead in **Admin → API keys → Speech to text**, once for calls and once for the rest; then TinyASR never
runs. Only what Sarvam heard counts towards the daily speech limit.

| | Sarvam | TinyASR |
|---|---|---|
| Cost | about ₹30 per hour of speech | free ([Apache-2.0](https://github.com/dkaraush/tinyasr), by Telegram) |
| Where | Sarvam's cloud | this server's processor |
| Languages here | English and the 22 official languages of India | 13 of them (below) |

- **First choice:** Translate, Face to face, dictation to the assistant, shop counters. Before anyone chooses:
  `STT_ENGINE` (`tinyasr`). A choice saved earlier on the admin page stays.
- **Calls:** a separate choice, used from the next call. Before anyone chooses: `CALL_STT_ENGINE` (`tinyasr`).
- **Not used in:** meetings (`MEETING_STT_ENGINE`).
- Translation and voice stay with Sarvam, so the Sarvam key is still needed. They are the larger part of the cost.

## Languages

| | Speech to text | Translation | Voice | Where |
|---|---|---|---|---|
| Tamil, Hindi, English, Telugu, Malayalam, Kannada, Bengali, Marathi, Gujarati, Punjabi, Odia | TinyASR, then Sarvam | `mayura:v1`, everyday words | yes | everywhere |
| Urdu, Assamese | TinyASR, then Sarvam | `sarvam-translate:v1`, formal words | no | Translate, recorded meetings |
| Nepali, Konkani, Kashmiri, Sindhi, Sanskrit, Santali, Manipuri, Bodo, Maithili, Dogri | Sarvam | `sarvam-translate:v1`, formal words | no | Translate, recorded meetings |

- The list is `backend/meetings/languages.py`; calls use the part with a voice (`SUPPORTED_LANGUAGES`). The website and
  the app have the same list in `src/lib/languages.ts`. The assistant understands Tamil, Hindi and English only.
- "Auto" never answers Urdu from TinyASR, because spoken Hindi and Urdu are nearly the same. A language TinyASR has no
  model for can be taken for a similar one (Maithili for Hindi), so choose it instead of "Auto".
- Odia is `od` here and in most of Sarvam, `or` in TinyASR and in Sarvam's realtime speech to text.

## Speed

On the Docker server TinyASR runs as a compiled library (`deploy/build-tinyasr.sh`), elsewhere as WebAssembly. Measured
on GitHub's Linux computers with 2 processors (not on the real server), a 5-second sentence:

| | WebAssembly | Compiled |
|---|---|---|
| Tamil | 0.70 to 1.07 s | 0.14 to 0.29 s |
| Hindi | 0.48 to 0.77 s | 0.10 to 0.21 s |
| Memory for each model | 102 to 145 MB | 36 to 69 MB |

The text was the same. Each server process keeps the 3 models used last (`TINYASR_MAX_MODELS`) and loads others again when
they are needed, which takes about a second.

Wrong words per 100 with the compiled library, 12 recordings (FLEURS) each: Tamil 27, Telugu 28, Kannada 13,
Malayalam 25, Hindi 9, Marathi 24, Urdu 16, Bengali 10, Gujarati 18, Punjabi 18, Odia 20, Assamese 19.

## Calls with TinyASR

- It writes a sentence when the speaker pauses for about 0.7 seconds (`TINYASR_SILENCE_MS`). There are no subtitles while
  someone is still speaking. Its own live mode shows them, but kept most of a processor core busy for each speaker.
- When TinyASR fails, or needs more than 3 seconds for two sentences in a row, Sarvam hears the rest of that call.
- **On a slow computer it is slower than Sarvam.** The recognition starts after the pause and runs on your processor. On the Windows laptop
  (busy with other programs) a 5-second sentence needed about 2.5 seconds more, before translation and voice.
- **It limits how many calls fit.** The call worker refuses new calls while the computer's processor is above 70%; such a
  call connects, but without a translator. Watch this on a small server before choosing TinyASR for calls.
- The worker's log says how long each sentence took: `docker compose … logs worker | grep TinyASR`.
- What TinyASR hears counts no speech-to-text seconds, so neither the per-call nor the daily speech limit applies to them. Limits
  on translation, voice and call length still do.
- A shorter pause answers sooner but hears more words wrong. Wrong words per 100 over the same recordings (12 per
  language, silent ones left out), cut at pauses as in a call: Tamil 30 at 0.5 s and 29 at 0.7 s, Hindi 17 and 11,
  English 9 and 8.
- Tested with two connected people on a local LiveKit server and recorded voices. Not yet tested with real phones, or on
  the real server.

## Install

- **Docker server:** nothing to do. Both images (website and call worker) download the files, check them and compile the library while they are built. The first build takes a few minutes longer.
- **Laptop:** `pip install -r backend/requirements.txt`, then `python manage.py fetch_tinyasr` (184 MB into `tools/tinyasr`).

Both use one pinned version with SHA-256 checksums (`backend/integrations/tinyasr_wasm.py`). To update, change the commit and
checksums there and in `deploy/backend.Dockerfile` and `deploy/worker.Dockerfile`; a test compares them.

## Measured on 2027-01-01

15 public human recordings per language (FLEURS), about 10 seconds each, on the Windows laptop. Wrong words / wrong
characters per 100, lower is better:

| | TinyASR | Sarvam | Time, TinyASR / Sarvam |
|---|---|---|---|
| Tamil | 25.0 / 8.4 | 22.7 / 12.2 | 1.9 s / 2.0 s |
| Hindi | 10.3 / 4.9 | 13.0 / 13.1 | 1.6 s / 2.0 s |
| English | 8.1 / 2.9 | 5.1 / 1.8 | 0.7 s / 1.2 s |

Read this with care: it is a small test of clearly read sentences. Sarvam writes English words in English letters, which
this scoring counts as wrong. Noisy rooms, everyday talk and phone microphones have not been tested.

One recording per model is recognised at a time in each process; someone who would wait longer than 3 seconds is served
by Sarvam. The first use of a
language after a restart takes 1 to 3 seconds longer. Not yet measured on the real server.
