# Counter Mode for businesses — design

Date: 2026-12-20 · Status: draft for review · Owner: LEVELUP SYSTEMS

## 1. Goal

Earn money from **businesses with a counter** (clinics, hospitals, shops, hotels, bank branches) where staff and
walk-in customers speak different languages (Tamil, Hindi, English first). A business signs up, pays monthly, pairs a
**shared tablet**, and staff and customer talk through the tablet within minutes.

Success criteria
- A new business is set up and its first translated conversation happens in **under 10 minutes**, without our help.
- A counter conversation shows the translation within about **2 seconds** of the speaker finishing (measured today:
  text 0.8–1.2 s, voice 0.9 s).
- Payment renews automatically; a lapsed business is locked after a grace period, not before.
- No conversation text or audio is stored (unchanged privacy promise).
- Cost per paying business is known from real usage after the pilot, before public prices are set.

## 2. Scope

In scope (phase 1): Business accounts and staff, tablet pairing, the counter screen, Razorpay subscription billing,
owner dashboard (usage only).

Out of scope (later): customer's own phone via QR/guest join, glossaries, multi-branch, API access for other apps,
white-label branding beyond a logo and name, phone-line calls.

## 3. What exists today (reused)

| Existing | Used for |
|---|---|
| Face-to-face page (web `FaceToFacePage.tsx`, mobile `face.tsx`) | Split two-sided conversation, hold-to-talk and hands-free |
| `POST /api/quick/text|speech/` and `/api/quick/speak/` | Translate, then voice on demand; per-step `timings` |
| `billing.Plan`, `billing.Subscription`, `billing.limits` | Plan limits and usage; today a plan belongs to a **user** and an admin assigns it |
| Daily global budgets (`calls.usage`) | Spending protection on top of plans |
| Sign-in with sliding sessions, token auth for mobile | Staff accounts |

Gap: no business entity, no device pairing, no kiosk screen, no payments, no usage-by-business.

## 4. Design

### 4.1 Data model (new app `business`)

| Model | Fields | Notes |
|---|---|---|
| `Business` | name, logo (optional), `plan` → `billing.Plan`, `status` (trial / active / grace / locked), `trial_ends_at`, `period_end`, `grace_until`, `razorpay_customer_id`, `razorpay_subscription_id` | One plan per business |
| `BusinessMember` | business, user, `role` (owner / staff) | A user belongs to at most one business in phase 1. The counter's staff PIN is stored on `Business.counter_pin_hash` |
| `CounterDevice` | business, name, `staff_language`, `token_hash`, `paired_at`, `last_seen_at`, `revoked_at` | A tablet; no personal login on it |
| `PairingCode` | business, device name, code hash, `expires_at` (10 min), `used_at` | 8-character one-time code shown to the owner |
| usage | existing `QuickUsage` gains a nullable `device` column; the business's hidden service user owns the rows | Numbers only; never text. Replaces a separate `CounterUsage` table so the quick-translate code is reused |

Migration is additive. Existing user-level subscriptions keep working; a user with no business behaves as today.

### 4.2 Limits

`billing.limits` gains a check for `request.counter_device → business → plan`: monthly **conversation minutes**
(soft cap with overage message, hard cap at 150%), allowed devices, voice on/off. The global daily budgets still apply.
`PLANS_ENFORCED` keeps working. A business in `locked` status returns `402 business_locked` with a plain message.

### 4.3 API (all under `/api/`)

| Endpoint | Who | Purpose |
|---|---|---|
| `POST business/` | signed-in user | Create business, become owner, start trial |
| `GET business/me/` | member | Business, plan, status, usage this period |
| `POST business/devices/pairing-code/` | owner | Create a pairing code for a new tablet |
| `POST counter/pair/` | tablet (no login) | Exchange code → device token (shown once; stored hashed) |
| `GET counter/config/` | device | Business name/logo, staff language, plan flags |
| `POST counter/translate/`, `counter/speech/`, `counter/speak/` | device | Same behaviour as `quick/*`, but authenticated by device token and metered to the business |
| `POST counter/heartbeat/` | device | Updates `last_seen_at`; returns lock/grace state |
| `DELETE business/devices/<id>/` | owner | Revoke a tablet |
| `GET business/usage/?from&to` and `.csv` | owner | Usage numbers |
| `POST billing/razorpay/subscribe/` | owner | Create a Razorpay subscription, return checkout data |
| `POST billing/razorpay/webhook/` | Razorpay | Verified by signature; updates status and `period_end` |

Device tokens are long random strings sent as `Authorization: Device <token>`, rate-limited per device. The counter
endpoints reuse the quick-translate code path; no duplicate translation logic.

### 4.4 Counter screen (`/counter`, web; later the mobile app)

1. **Locked until paired:** shows a field for the 8-character code.
2. **Idle screen:** business name and logo, a grid of large language tiles (script + name, e.g. தமிழ், हिन्दी,
   English). Staff language is fixed from the device settings.
3. **Conversation:** split screen; the customer side faces the customer, upside-down option; text size at least 28 px;
   hold-to-talk and a hands-free toggle; **text first**, a speaker button on each line plays the voice on demand;
   a "repeat" button; the original and translated text shown together.
4. **Auto-reset:** after N seconds of silence (default 90) a countdown appears; at zero the conversation is cleared
   and the idle screen returns, so the next customer never sees the last one's text.
5. **Staff settings** behind a PIN: staff language, voice on/off, text size, idle timeout, unpair.
6. **Kiosk help:** screen kept awake; full-screen request; a note on setting the tablet to single-app mode.

### 4.5 Billing flow

- Owner picks a plan → Razorpay checkout → webhook marks `active`, sets `period_end`.
- Failed renewal → `grace` for 5 days (banner on the counter for staff, email to the owner) → then `locked`.
- Cancelled → stays `active` until `period_end`, then `locked`.
- Webhook handling is idempotent and verifies the signature; unknown events are ignored and logged.
- Prices are **not** fixed in this spec: set after the pilot (section 7). Plan rows are data, editable in admin.

### 4.6 Owner dashboard (web)

Minutes used vs plan, conversations per day, language pairs requested, busiest hours, devices with last-seen and
online state, invoices (links from Razorpay), CSV export. No transcripts, no audio, no customer identifiers.

### 4.7 Privacy and security

- Nothing said at the counter is stored; only the numbers in `CounterUsage`.
- A device token cannot reach any other API; revoking a device takes effect on the next request.
- The idle auto-reset and the PIN protect customers' text from the next person.
- Tell the business (and show a notice on the counter) that speech is processed by Sarvam and, if enabled, other
  providers; get the business's agreement in the sign-up terms.
- Rate limits per device; pairing codes expire in 10 minutes, are single-use, and are attempt-limited.

### 4.8 Errors

| Situation | Behaviour |
|---|---|
| AI provider down or slow | Friendly "Please try again" panel; staff can type text and retry; usage not charged |
| Provider rejects text | Plain message ("please speak Tamil, Hindi or English") instead of a generic error |
| Plan exhausted | Soft cap: staff banner; hard cap: clear lock message and owner email |
| Offline tablet | "No connection" screen; nothing queued (text could be stale) |
| Locked / revoked device | Returns to the pairing screen with an explanation |

## 5. Testing

Backend (pytest): pairing (expiry, reuse, attempts), device-token auth and revocation, metering per business, plan
caps and locked status, webhook signature and idempotency, CSV export, a regression test that **login works on a
freshly migrated database**. Web (vitest): idle reset, language picker, text-first rendering, PIN gate. Manual
tablet pass at the end, per the build-first-test-last preference: one real Android tablet and one browser, Tamil
↔ Hindi/English, with the real Razorpay test mode.

## 6. Build order (for the plan)

1. `business` app: models, migration, create/me endpoints, owner dashboard shell.
2. Pairing and device auth; `counter/*` endpoints sharing the quick-translate path; metering.
3. Counter screen on web (reusing Face-to-face pieces), idle reset, PIN settings.
4. Plan limits for businesses and locked/grace states.
5. Razorpay subscription and webhook (test mode first).
6. Dashboard usage and CSV; friendly provider errors.
7. Tablet pass; fix; pilot.

## 7. Pilot and pricing

Run 3–5 businesses at a discounted fixed price for a month. Record real cost per conversation from `CounterUsage`
and the provider cost settings (current estimate: about ₹4–5 per minute with voice, about half with text only —
unverified for counter use). Decide public prices from that, with voice-on-demand as the default to keep cost low.

## 8. Open questions

1. Final plan tiers and prices (after the pilot).
2. Which languages beyond Tamil, Hindi and English the first customers need.
3. Does the first customer want the logo/name only, or also their own legal text on the counter screen?
4. Mobile app counter mode in phase 1 or web tablet only? (Default: web only.)
