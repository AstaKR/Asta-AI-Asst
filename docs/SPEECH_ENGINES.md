# Speech to text: Sarvam or TinyASR

An administrator picks one in **Admin → API keys → Speech to text**. Only the chosen one runs. If it fails, the user
sees an error; the other one never steps in.

| | Sarvam | TinyASR |
|---|---|---|
| Cost | about ₹30 per hour of speech | free ([Apache-2.0](https://github.com/dkaraush/tinyasr), by Telegram) |
| Where | Sarvam's cloud | this server's processor |
| Languages here | Tamil, Hindi, English | Tamil, Hindi, English |

- **Used in:** Translate, Face to face, dictation to the assistant, shop counters.
- **Not used in:** calls (always Sarvam, live streaming) and meetings (`MEETING_STT_ENGINE`).
- Translation and voice stay with Sarvam, so the Sarvam key is still needed. They are the larger part of the cost.

## Install

- **Docker server:** nothing to do. The image downloads the files while it is built and checks them.
- **Laptop:** `pip install -r backend/requirements.txt`, then `python manage.py fetch_tinyasr` (108 MB into `tools/tinyasr`).

Both use one pinned version with SHA-256 checksums (`backend/integrations/tinyasr.py`). To update, change the commit and
checksums there and in `deploy/backend.Dockerfile`; a test compares the two.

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
