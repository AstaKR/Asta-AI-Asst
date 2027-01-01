# REST API

Base path `/api/`. JSON in and out. Authentication is a Django **session cookie**; every unsafe request
(POST/PUT/PATCH/DELETE) must send `X-CSRFToken` with the value of the `csrftoken` cookie
(obtain it with `GET /api/auth/csrf/`). The SPA calls the API through the Vite proxy, so it is same-origin.

Errors: `{"detail": "...", "code": "..."}` or DRF field errors `{"field": ["message"]}`.
Unauthenticated requests get `403`. Throttled requests get `429`.

## Public

| Method | Path | Description |
|---|---|---|
| GET | `/health/` | Returns `status`, `database`, `cache`, `livekit_configured`, `translation_enabled` and `video_calls`. HTTP 503 when the database or cache probe fails. |
| GET | `/languages/` | Languages for calls: the 11 with a voice (`ta-IN`, `hi-IN`, …), voices, `translation_enabled` |
| GET | `/auth/csrf/` | Sets the `csrftoken` cookie |
| POST | `/auth/register/` | `{username, password, email, display_name?, want_token?}` → user; logs in and mails a confirmation code to `email`. Throttle: `auth` 20/hour. Django password validators apply. With `want_token: true` (mobile app) the reply also has `token`, used as `Authorization: Token <token>` |
| POST | `/auth/login/` | `{username, password, want_token?}` → user (plus `token` when asked). Throttle: `auth` |
| POST | `/auth/password/reset/request/` | `{email}` → `{sent_to, expires_in, resend_in}`. Mails a code only if the address is confirmed on an account; the reply is the same either way. `503 email_not_configured` when the server has no mail settings. Throttle: `otp` |
| POST | `/auth/password/reset/confirm/` | `{email, code, new_password}` → `204`. Signs the user out of the mobile app; web sessions end because the password hash changes |

## Monitoring

Signed-in apps can POST `{"platform":"web"}` or `{"platform":"mobile"}` to `/monitoring/crash/` after a screen render failure. Only these two payloads are accepted. Limit 6 per user per minute. HTTP 204 acknowledges receipt.

Staff can GET `/admin/monitoring/` for counts and last occurrence times in 12 five-minute buckets including the current partial bucket. Times are Unix seconds. Login rejections (400, 401, 403, 429) are separate from 5xx errors on login, quick text/speech/speak and other API routes. A client report is best effort and excludes native process exits, offline failures and signed-out screens.

## Authenticated

| Method | Path | Description |
|---|---|---|
| POST | `/auth/logout/` | `204` |
| GET | `/auth/me/` | Includes verified `phone_number`, private `unverified_phone` hint and `phone_verification_enabled`. Registration needs no phone. |
| POST | `/auth/phone/request/` | `{number}` sends an SMS and returns `{sent_to}`. Disabled service returns 503. Throttling returns 429. |
| PUT | `/auth/phone/` | `{number, code}` checks the signed-in user's active challenge and returns the updated user. Another verified owner yields 409 after proof. |
| DELETE | `/auth/phone/` | Removes the number and cancels pending verification. Returns the updated user. |
| POST | `/auth/password/change/` | `{old_password, new_password}` → `204` (web) or `{token}` (phone app: use this new token from now on); `400` for a wrong current password or a weak new one. This device stays signed in, all others are signed out |
| POST | `/auth/delete/` | `{password}` → `204`: deletes the account for good. `400` wrong password, `409` administrators and businesses whose subscription still renews |
| POST | `/auth/email/request/` | `{email?}` → `{sent_to, expires_in, resend_in}`. Sends a code for the requested address. The current recovery address stays active until verification succeeds. Authenticated user responses include `email_verification` with `email`, `sent_to`, `expires_in`, and `resend_in` while a code is pending. `409 email_taken` if another account confirmed it |
| POST | `/auth/email/verify/` | `{code}` → user with `email_verified: true` |
| GET / PUT | `/preferences/` | `{display_name, spoken_language, listen_language, voice, show_subtitles, original_voice_volume (0-100)}`; PUT is partial; languages/voices validated |
| GET | `/rooms/` | Your most recent calls (member view). Optional `?limit=5` for Home. Default 20, clamped to 1–20. |
| POST | `/rooms/` | `{spoken_language, listen_language, voice?}` → creates a call, you are host. `429 daily_call_limit` if today's call-time budget is used. `translation_enabled` is false if AI is disabled or today's AI budget is used. Throttle: `room_create` (default 10/hour) |
| GET | `/rooms/{code}/` | Members: full room. Non-members: preview `{code, status, translation_enabled, host_name, participant_count, invite_expires_at}` |
| POST | `/rooms/{code}/join/` | `{spoken_language, listen_language, voice?}`. `409 room_full` (2 participants), `410 room_ended` / `invite_expired`. Re-joining updates your languages |
| POST | `/rooms/{code}/token/` | Members only. Returns `{token, url, identity, expires_in, room}`. Starts the call clock on first use. `410` if ended or over the duration limit; `503` if LiveKit is not configured. Throttle: `token` (30/hour) |
| PATCH | `/rooms/{code}/languages/` | Change your languages mid-call; pushed to LiveKit participant attributes so the worker re-routes. Returns room + `live_update_applied` |
| POST | `/rooms/{code}/leave/` | Marks you as left (`204`) |
| POST | `/rooms/{code}/end/` | Ends the call for everyone (deletes the LiveKit room) |
| GET | `/usage/` | `{today, daily_limits, per_call_limits, max_call_duration_seconds, translation_enabled, mine}` |

### Room object

```json
{
  "code": "K7P2QX9M", "status": "waiting|active|ended", "translation_enabled": true,
  "max_duration_seconds": 600, "invite_expires_at": "…", "created_at": "…", "started_at": "…|null",
  "ended_at": "…|null", "end_reason": "ended_by_participant|max_call_duration|",
  "duration_seconds": 93,
  "participants": [{"identity": "user-1", "display_name": "Anand", "role": "host",
                    "spoken_language": "ta-IN", "listen_language": "ta-IN", "voice": "shubh",
                    "is_you": true, "left_at": null}],
  "usage": {"stt_seconds": 41.2, "translate_chars": 380, "tts_chars": 402, "provider_requests": 31,
            "provider_errors": 0, "utterances": 12, "dropped_utterances": 0, "reconnects": 0,
            "latency": {"end_to_audio_ms": {"count": 12, "avg": 0, "p50": 0, "p95": 0, "max": 0}},
            "finalized": true, "updated_at": "…"}
}
```

### LiveKit token contents

Short-lived JWT (`LIVEKIT_TOKEN_TTL_SECONDS`, default 600 s — only needs to be valid at connect time):

- `roomJoin` for exactly one room, `canPublishSources: ["microphone"]`, `canPublishData: false`,
  `canUpdateOwnMetadata: false` (participants cannot alter their language attributes)
- attributes `{role, display_name, spoken_language, listen_language, voice}` — signed, used by the worker for routing
- `roomConfig`: `max_participants = MAX_PARTICIPANTS + 1`, and (if translation is enabled) an explicit dispatch of
  agent `AGENT_NAME` with metadata `{room_code, max_duration_seconds, per_call_limits, started_at}`

## People and direct calls

| Method | Path | Notes |
|---|---|---|
| GET / POST | `/contacts/` | Phonebook, favourites first. POST `{name?, target, spoken_language, listen_language, voice?, favorite?}`; `target` is a username or verified number. `409 duplicate`, at most 500 |
| PATCH / DELETE | `/contacts/{id}/` | Change name, languages or star; remove |
| POST | `/contacts/sync/` | `{items: [{name, number}]}`, up to 1000. Saves only people on Asta Talk; other numbers are neither stored nor returned |
| GET / POST | `/direct/calls/` | Recent calls / ring someone: `{to, spoken_language, listen_language, video}` |
| GET | `/direct/calls/{id}/` | State of one call |
| GET | `/direct/incoming/` | Calls ringing for me |
| POST | `/direct/calls/{id}/answer/` | Joins the call. `409 not_ringing` if it already ended or was answered elsewhere |
| POST | `/direct/calls/{id}/decline/` | Decline, or cancel for the caller |
| POST / DELETE | `/push/register/` | `{token}` of the Android app |

Ordinary phone calls (`/phone/...`): [TELEPHONY.md](TELEPHONY.md). Meetings: [MEETINGS.md](MEETINGS.md).

## Instant translate, assistant and plans

| Method | Path | Notes |
|---|---|---|
| POST | `/quick/text/` | `{text, source_language, target_language, speak?, voice?}`. Languages here are `ta`, `hi`, `en` |
| POST | `/quick/speech/` | Multipart `file`, `source_language` (or `auto`), `target_language`, `speak?`, `transcribe_only?`, `pair?`. `422 no_speech` or `unknown_language` |
| POST | `/quick/speak/` | `{text, language, voice?}` → audio |
| GET | `/assistant/config/` | Whether the assistant is on, and its limits |
| POST | `/assistant/chat/` | `{messages: [{role, content}], language}` → `{reply}`. Never stored |
| POST | `/assistant/image/` | Multipart `image` (JPEG, PNG, WebP), `language` → text with its translation |
| POST | `/assistant/command/` | Same body as chat → one action for the mobile app or the website: `call`, `translate`, `open` or `answer`, plus `say` |
| GET | `/me/plan/` | My plan, usage, `expires_at`, and what I can buy (`buyable`, `plan_days`, `payments_test`) |
| POST | `/me/plan/checkout/` | `{plan}` → `{url}` of a Razorpay payment page for 30 days. 503 without keys, 409 for a plan an administrator gave without an end |
| POST | `/me/plan/check/` | Asks Razorpay about my open payments. Answers like `/me/plan/` plus `paid` |
| GET | `/ai/capabilities/` | Which AI functions are ready, and the engine of each |

Provider failures return `502 provider`; a used-up daily budget returns `429 budget`.

## Admin (staff only)

| Method | Path | Notes |
|---|---|---|
| GET | `/admin/overview/` | Costs, budgets, activity |
| GET, then PATCH | `/admin/users/`, `/admin/users/{id}/` | Search; `{is_active?, plan?, note?}` |
| GET | `/admin/payments/` | Plan payments, newest first, with `month_total_inr` (test payments not counted) |
| GET, then PATCH | `/admin/plans/`, `/admin/plans/{code}/` | Plan limits |
| GET | `/admin/keys/` | Source and last 4 characters only, never the key |
| PUT / DELETE | `/admin/keys/{name}/` | `{value}`; stored encrypted |
| POST | `/admin/keys/{name}/test/` | One tiny real request |
| GET, PUT | `/admin/speech-engine/` | `{engine: sarvam or tinyasr, calls?: true for the choice for calls}`. See [SPEECH_ENGINES.md](SPEECH_ENGINES.md) |
| GET | `/site-contact/` | Public: `{business_name, email, phone, address}` for the Contact page. Admins change it with `PUT /admin/site-contact/` |

## Business counters

A business pairs shared tablets that translate between staff and customers. Nothing said at the counter is stored: only usage numbers (minutes, characters) are kept.

**Owner / staff (signed in, session cookie):**

| Method | Path | Notes |
|---|---|---|
| POST | `/api/business/` | `{name}` creates the business, a 14-day trial and the owner. 409 if you already have one |
| GET | `/api/business/me/` | Business, role, plan, `status`, `minutes_used` / `minutes_cap` (calendar month), devices |
| PUT | `/api/business/pin/` | Owner only. `{pin}` 4-6 digits; stored hashed; unlocks tablet settings |
| POST | `/api/business/devices/pairing-code/` | Owner only. `{device_name, staff_language}` returns `{code, expires_at}`: 8 characters, single use, 10 minutes. 409 when the plan's tablet count is reached |
| DELETE | `/api/business/devices/<id>/` | Owner only. Revokes the tablet's token at once |
| GET | `/api/business/usage/?from=&to=` | Days, language pairs, busy hours, device online state (online = seen in the last 3 minutes) |
| GET | `/api/business/usage.csv?from=&to=` | `date,minutes,conversations` |
| GET | `/api/business/plans/` | Counter plans that can be bought |
| POST | `/api/business/billing/subscribe/` | Owner only. `{plan_code}` returns `{short_url}` (Razorpay checkout) |

**Tablet (header `Authorization: Device <token>`, no cookies):**

| Method | Path | Notes |
|---|---|---|
| POST | `/api/counter/pair/` | No auth. `{code}` returns `{token, device}` (shown once). 5 wrong codes per IP lock pairing for an hour |
| GET | `/api/counter/config/` | Business name, staff language, `status`, `soft_cap_reached`. Answers even when locked |
| POST | `/api/counter/heartbeat/` | Every 60 s; returns `{ok, status, soft_cap_reached}` |
| POST | `/api/counter/verify-pin/` | `{pin}`; 5 wrong tries lock it for 10 minutes |
| POST | `/api/counter/translate/`, `/speech/`, `/speak/` | Same bodies and replies as `/api/quick/text|speech|speak/` |

Status: `trial` (14 days) → `active` (paid) → `grace` (5 days after a failed renewal) → `locked`. A locked business gets `402 {code: "business_locked"}`; at 150% of the plan's minutes `429 {code: "business_cap"}` (a warning shows at 100%). Counter errors are plain sentences with a `code`: `provider`, `unsupported_text`, `no_speech`, `unknown_language`.

**Razorpay webhook:** `POST /api/billing/razorpay/webhook/` (no login). The `X-Razorpay-Signature` header must be the HMAC-SHA256 of the raw body with `RAZORPAY_WEBHOOK_SECRET`, otherwise 400. Events are applied once per `X-Razorpay-Event-Id`. `payment_link.paid` → starts or extends a user's plan (see [PAYMENTS.md](PAYMENTS.md)). `subscription.activated|charged` → active and sets the plan and period end; `halted|pending` → grace; `cancelled|completed` → access runs to the period end.

## Internal (worker → backend)

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/internal/usage/` | header `X-Worker-Secret: $WORKER_SHARED_SECRET` (disabled if unset) | Body: cumulative `{room_name, stt_seconds, translate_chars, tts_chars, provider_requests, provider_errors, utterances, dropped_utterances, reconnects, latency, final}`. Totals never decrease. Response `{"allowed": bool, "reason": "…"}`; when `allowed` is false the worker stops all paid processing for that call. Reasons: `per_call_*_limit`, `daily_*_limit`, `max_call_duration`, `room_ended` |

| GET | `/internal/provider-keys/` | same header | The Sarvam key for the worker |

## Data channel (worker → participants)

Topic `translator`, reliable, addressed only to the call's participants. JSON messages:

- `{"type":"status","state":"ready|disabled|listening|transcribing|translating|speaking|idle|interrupted|reconnecting|error|limit|warning","speaker?","listener?","message?"}`
- `{"type":"subtitle","stage":"partial|final|translation|skipped","utterance_id","speaker","listener","language","text","original?"}`
- `{"type":"metrics","utterance_id","speaker","end_to_audio_ms","first_transcript_ms","translation_ms","tts_first_chunk_ms","utterance_total_ms"}`

The client ignores `translator` messages not sent by an agent participant.
