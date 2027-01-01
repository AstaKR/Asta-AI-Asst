# Speech to text: Sarvam or TinyASR

An administrator picks one in **Admin → API keys → Speech to text**, once for calls and once for everything else. Only
the chosen one runs. If it fails, the user
sees an error; the other one never steps in.

| | Sarvam | TinyASR |
|---|---|---|
| Cost | about ₹30 per hour of speech | free ([Apache-2.0](https://github.com/dkaraush/tinyasr), by Telegram) |
| Where | Sarvam's cloud | this server's processor |
| Languages here | Tamil, Hindi, English | Tamil, Hindi, English |

- **First choice:** Translate, Face to face, dictation to the assistant, shop counters. Before anyone chooses: `STT_ENGINE`.
- **Calls:** a separate choice, used from the next call. Before anyone chooses: `CALL_STT_ENGINE` (Sarvam).
- **Not used in:** meetings (`MEETING_STT_ENGINE`).
- Translation and voice stay with Sarvam, so the Sarvam key is still needed. They are the larger part of the cost.

## Calls with TinyASR

- It writes a sentence when the speaker pauses for about 0.7 seconds (`TINYASR_SILENCE_MS`). There are no subtitles while
  someone is still speaking. Its own live mode shows them, but kept most of a processor core busy for each speaker.
- **It is slower than Sarvam.** The recognition starts after the pause and runs on your processor. On the Windows laptop
  (busy with other programs) a 5-second sentence needed about 2.5 seconds more, before translation and voice.
- **It limits how many calls fit.** The call worker refuses new calls while the computer's processor is above 70%; such a
  call connects, but without a translator. Watch this on a small server before choosing TinyASR for calls.
- The worker's log says how long each sentence took: `docker compose … logs worker | grep TinyASR`.
- Calls then count no speech-to-text seconds, so neither the per-call nor the daily speech limit applies to them. Limits
  on translation, voice and call length still do.
- A shorter pause answers sooner but hears more words wrong. Wrong words per 100 over the same recordings (12 per
  language, silent ones left out), cut at pauses as in a call: Tamil 30 at 0.5 s and 29 at 0.7 s, Hindi 17 and 11,
  English 9 and 8.
- Tested with two connected people on a local LiveKit server and recorded voices. Not yet tested with real phones, or on
  the real server.

## Install

- **Docker server:** nothing to do. Both images (website and call worker) download the files while they are built and check them.
- **Laptop:** `pip install -r backend/requirements.txt`, then `python manage.py fetch_tinyasr` (108 MB into `tools/tinyasr`).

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

Memory: about 200 MB per server process once all three languages are loaded; the Docker server runs three processes.
One recording per language is recognised at a time in each process, so many users at once will wait. The first use of a
language after a restart takes 1 to 3 seconds longer. Not yet measured on the real server.
