# Counter Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a business pair a shared tablet and run staff↔customer translated conversations on it, billed monthly through Razorpay, with usage visible to the owner.

**Architecture:** A new Django app `business` holds Business, members, tablets (devices) and pairing codes. A tablet authenticates with a device token that maps to a hidden per-business "service user", so the existing quick-translate views (and their `QuickUsage` metering) are reused through thin subclasses. Plan limits, grace and lock states live in `business/limits.py`. The web app gets a `/counter` kiosk page and a `/business` owner page.

**Tech Stack:** Django 5 + DRF + pytest (backend), React + TypeScript + Vite + vitest (web), Razorpay REST via `httpx`.

**Spec:** `docs/superpowers/specs/2026-12-20-counter-mode-design.md` (two deliberate refinements: usage is stored as a nullable `device` column on `QuickUsage` instead of a new `CounterUsage` table, and the staff PIN lives on `Business.counter_pin_hash`).

## Global Constraints

- Nothing said at the counter is stored: no text, no audio, only numbers on `QuickUsage`.
- Pairing code: 8 characters, single use, expires in **10 minutes**, at most **5 wrong attempts per IP-and-code window** (throttle scope `counter_pair`, `20/hour`).
- Device token sent as `Authorization: Device <token>`; stored only as a SHA-256 hash; revoking takes effect on the next request.
- Grace period after a failed renewal: **5 days**, then `locked`. Hard cap at **150%** of the plan's monthly minutes; soft cap at 100%.
- Idle auto-reset default **90 seconds** (a 10-second countdown is shown before the reset). Counter text at least **28 px**.
- Counter languages: Tamil `ta`, Hindi `hi`, English `en` (same list as `quick`).
- Razorpay webhook: verify `X-Razorpay-Signature` (HMAC-SHA256 of the raw body with `RAZORPAY_WEBHOOK_SECRET`); idempotent per event id.
- Existing behaviour must keep working: a user with no business, all `quick/*` endpoints, `PLANS_ENFORCED`.
- Run backend tests with `cd backend; ..\.venv\Scripts\python.exe -m pytest -q -p no:cacheprovider`; web with `cd frontend; npx tsc -b; npx vitest run`.

## Review Focus

- A wrong, expired or already-used pairing code → `400` with a plain message; 6th wrong attempt is throttled (Task 3).
- A business that becomes `locked` between two requests → next request returns `402 business_locked`, tablet returns to a locked screen (Tasks 5, 10).
- The previous customer's text staying on screen or in storage → state is memory-only and cleared on idle reset, on unpair and on page hide (Tasks 9, 10).
- A revoked or stolen device token, or a device token used on a normal user API (`/api/me/plan/`) → `401/403` (Tasks 3, 4).
- Razorpay webhook replayed, out of order, or with a bad signature → no state change and `200`/`400` as specified (Task 7).

---

## File structure

| File | Responsibility |
|---|---|
| `backend/business/models.py` | Business, BusinessMember, CounterDevice, PairingCode, WebhookEvent |
| `backend/business/auth.py` | `DeviceAuthentication`, `IsCounterDevice` |
| `backend/business/limits.py` | status refresh, minutes used, caps (`check_business`) |
| `backend/business/views.py` | owner/staff API (create, me, pairing code, devices, usage, CSV, PIN) |
| `backend/business/counter_views.py` | tablet API (pair, config, heartbeat, verify-pin, translate, speech, speak) |
| `backend/business/razorpay.py` | REST client, signature check, event application |
| `backend/business/tests/` | one test module per task area |
| `backend/billing/` | `Plan` gains counter fields + a pilot plan (migration) |
| `backend/quick/` | `QuickUsage.device`, `usage_extra` hook |
| `frontend/src/counterApi.ts` | device-token API client |
| `frontend/src/lib/mic.ts`, `lib/counterIdle.ts` | microphone/turn-loop helpers, idle timer |
| `frontend/src/pages/CounterPage.tsx`, `BusinessPage.tsx` | kiosk and owner screens |

---

### Task 1: `business` app, models and plan fields

**Files:**
- Create: `backend/business/{__init__,apps,models,admin}.py`, `backend/business/migrations/0001_initial.py`, `backend/business/tests/{__init__,test_models}.py`
- Modify: `backend/config/settings.py` (add `"business"` to `INSTALLED_APPS`), `backend/billing/models.py`, new `backend/billing/migrations/000N_counter_plan_fields.py`

**Interfaces:**
- Produces: `Business` (fields `name`, `plan` FK→`billing.Plan` null, `status` in `trial|active|grace|locked`, `trial_ends_at`, `period_end` null, `grace_until` null, `counter_pin_hash`, `razorpay_subscription_id`, `service_user` OneToOne→User), `Business.create_for(owner: User, name: str) -> Business`, `BusinessMember(business, user OneToOne, role owner|staff)`, `CounterDevice(business, name, staff_language, token_hash, paired_at, last_seen_at, revoked_at)`, `PairingCode(business, device_name, code_hash, expires_at, used_at)`, `WebhookEvent(event_id unique)`. `Plan` gains `counter_monthly_minutes: int = 0`, `counter_devices: int = 1`, `razorpay_plan_id: str = ""`; a data migration adds plan `counter-pilot` (300 minutes, 2 devices, price 0).

- [ ] **Step 1: Write failing tests** in `test_models.py`: `test_create_for_makes_owner_service_user_and_trial` (owner member exists, `service_user.has_usable_password()` is False, status `trial`, `trial_ends_at` about 14 days ahead, plan code `counter-pilot`); `test_user_can_belong_to_one_business_only` (second `create_for` for the same owner raises `IntegrityError`).
- [ ] **Step 2: Run** `pytest business/tests/test_models.py -q` → FAIL (no app).
- [ ] **Step 3: Implement** models and `create_for` (trial length `settings.BUSINESS_TRIAL_DAYS = 14`, service user username `biz-<id>`, unusable password), migrations, admin registration.
- [ ] **Step 4: Run** the new tests and the whole `billing` + `quick` suites → PASS.
- [ ] **Step 5: Commit** `git add backend/business backend/billing backend/config/settings.py && git commit -m "Add business app and counter plan fields"`.

### Task 2: Business owner API

**Files:**
- Create: `backend/business/{serializers,views,urls}.py`, `backend/business/tests/test_api.py`
- Modify: `backend/config/urls.py` (`path("api/", include("business.urls"))`)

**Interfaces:**
- Consumes: `Business.create_for`, `BusinessMember`.
- Produces: `POST /api/business/` `{name}` → `201 {id,name,status,...}` (409 if the user already has a business); `GET /api/business/me/` → business, `role`, `plan`, `minutes_used`, `minutes_cap`, `devices[]`; `PUT /api/business/pin/` `{pin: "4-6 digits"}` (owner only; stores `make_password`); permission helper `get_membership(user) -> BusinessMember | None`.

- [ ] **Step 1: Write failing tests**: `test_create_business_returns_201_and_owner`, `test_second_business_is_409`, `test_me_requires_membership` (404 for a user with none), `test_staff_cannot_set_pin` (403), `test_pin_must_be_4_to_6_digits` (400 for `"12"`, `"abcd"`).
- [ ] **Step 2: Run** `pytest business/tests/test_api.py -q` → FAIL.
- [ ] **Step 3: Implement** the three views with `IsAuthenticated`; PIN validated by regex `^\d{4,6}$`.
- [ ] **Step 4: Run** → PASS. **Step 5: Commit** "Business owner API".

### Task 3: Pairing and device authentication

**Files:**
- Create: `backend/business/auth.py`, `backend/business/tests/test_pairing.py`
- Modify: `backend/business/views.py` (pairing-code, devices list/revoke), `backend/business/counter_views.py` (new: `PairView`), `backend/business/urls.py`, settings throttle rates `counter_pair: "20/hour"`

**Interfaces:**
- Produces: `POST /api/business/devices/pairing-code/` `{device_name, staff_language}` (owner) → `{code, expires_at}`; `POST /api/counter/pair/` `{code}` (no login) → `{token, device:{id,name}}` shown once; `DELETE /api/business/devices/<id>/` (owner); `DeviceAuthentication.authenticate(request) -> (User, CounterDevice) | None` (user is `business.service_user`; rejects revoked); `IsCounterDevice` permission; codes are 8 chars from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, only a hash stored.

- [ ] **Step 1: Write failing tests**: `test_pair_with_valid_code_returns_token`, `test_code_is_single_use`, `test_expired_code_rejected` (freeze time +11 min), `test_wrong_code_400_and_sixth_attempt_throttled`, `test_device_token_authenticates_counter_config_stub` (a protected stub endpoint returns 200), `test_revoked_device_token_rejected_401`, `test_device_limit_enforced` (plan `counter_devices` reached → `409`), `test_device_token_rejected_on_user_api` (`GET /api/me/plan/` with the device token → 403).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** `generate_code()` with `secrets.choice`, SHA-256 hashing, token via `secrets.token_urlsafe(32)`; the user API stays on `SessionAuthentication`/`TokenAuthentication` only, so device tokens cannot reach it.
- [ ] **Step 4: Run** → PASS. **Step 5: Commit** "Tablet pairing and device authentication".

### Task 4: Counter translate endpoints reuse the quick path

**Files:**
- Modify: `backend/quick/models.py` (+migration: `device = FK("business.CounterDevice", null=True, on_delete=SET_NULL, related_name="usage")`), `backend/quick/views.py` (`_QuickView.usage_extra(self, request) -> dict` returning `{}` and passed as `**self.usage_extra(request)` to every `QuickUsage.objects.create`)
- Modify: `backend/business/counter_views.py`, `backend/business/urls.py`
- Test: `backend/business/tests/test_counter_translate.py` (reuse the `sarvam` fixture pattern from `quick/tests/test_quick.py`)

**Interfaces:**
- Produces: `POST /api/counter/translate/`, `/api/counter/speech/`, `/api/counter/speak/` with the same bodies and responses as `quick/text|speech|speak`; classes `CounterTextView(QuickTextView)`, `CounterSpeechView(QuickSpeechView)`, `CounterSpeakView(QuickSpeakView)` with `authentication_classes=[DeviceAuthentication]`, `permission_classes=[IsCounterDevice]`, `throttle_scope="counter"` (`600/hour`), and `usage_extra` returning `{"device": request.auth}`.

- [ ] **Step 1: Write failing tests**: `test_translate_with_device_token_records_usage_for_device` (one `QuickUsage` with `device` set and `user == business.service_user`), `test_speak_records_tts_chars`, `test_normal_user_session_cannot_call_counter_endpoints` (403), `test_quick_endpoints_still_record_without_device` (existing behaviour, `device is None`).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** the hook, migration and subclasses.
- [ ] **Step 4: Run** the new tests plus `pytest quick -q` → PASS. **Step 5: Commit** "Counter translate endpoints".

### Task 5: Limits, status and tablet config

**Files:**
- Create: `backend/business/limits.py`, `backend/business/tests/test_limits.py`
- Modify: `backend/business/counter_views.py` (config, heartbeat, verify-pin; call `check_business` in `initial()` of the counter translate views), `backend/business/urls.py`

**Interfaces:**
- Produces: `class BusinessLimit(Exception)` with `.code` and `.message`; `refresh_status(business: Business, now: datetime | None = None) -> str` (trial past `trial_ends_at` → `locked`; `active` past `period_end` → `grace` until `grace_until = period_end + 5 days`, then `locked`; saves changes); `minutes_used(business: Business, start: datetime, end: datetime) -> float` (sum of `QuickUsage.stt_seconds` for the business's devices, divided by 60); `check_business(business: Business, now: datetime | None = None) -> dict` returning `{"status", "soft_cap_reached"}` or raising `BusinessLimit("business_locked")` (HTTP `402`) or `BusinessLimit("business_cap")` at 150%; `GET /api/counter/config/` → `{business:{name,logo_url}, staff_language, plan:{voice:bool}, status, soft_cap_reached}`; `POST /api/counter/heartbeat/` → `{status, soft_cap_reached}` and updates `last_seen_at`; `POST /api/counter/verify-pin/` `{pin}` → `{ok:true}` or `400`.

- [ ] **Step 1: Write failing tests**: `test_trial_expiry_locks`, `test_active_past_period_enters_grace_then_locks_after_5_days`, `test_soft_cap_flag_at_100_percent_and_block_at_150`, `test_locked_business_translate_returns_402_business_locked`, `test_heartbeat_updates_last_seen`, `test_verify_pin_ok_and_wrong`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS. **Step 5: Commit** "Business limits, status and counter config".

### Task 6: Usage report and CSV

**Files:** Modify `backend/business/views.py`, `urls.py`; Test `backend/business/tests/test_usage.py`.

**Interfaces:** Produces `GET /api/business/usage/?from=YYYY-MM-DD&to=YYYY-MM-DD` (members) → `{days:[{date, minutes, conversations}], languages:[{pair, count}], hours:[{hour, count}], devices:[{id,name,last_seen_at,online}]}`; `GET /api/business/usage.csv` same range, header `date,minutes,conversations`. `online` = last seen within 3 minutes. `conversations` = number of `QuickUsage` rows of kind speech; no text anywhere.

- [ ] **Step 1: Write failing tests**: `test_usage_groups_by_day`, `test_usage_scoped_to_own_business` (another business's rows excluded), `test_csv_has_header_and_rows`, `test_staff_can_read_usage`.
- [ ] **Step 2–4: Run → implement → PASS.** **Step 5: Commit** "Usage report and CSV".

### Task 7: Razorpay subscription and webhook

**Files:**
- Create: `backend/business/razorpay.py`, `backend/business/tests/test_razorpay.py`
- Modify: `backend/business/views.py`, `urls.py`, `config/settings.py` (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` from env, default empty)

**Interfaces:**
- Produces: `create_subscription(plan: Plan, business: Business) -> dict` (`{"subscription_id","short_url"}`; POST `https://api.razorpay.com/v1/subscriptions` with basic auth, `plan_id=plan.razorpay_plan_id`, `total_count=120`, `customer_notify=1`; raises `ProviderError` on non-2xx); `verify_signature(body: bytes, signature: str, secret: str) -> bool` (constant-time); `apply_event(event: dict) -> bool` (False if already seen); `POST /api/business/billing/subscribe/` `{plan_code}` (owner) → `{short_url}`; `POST /api/billing/razorpay/webhook/` (no login, no CSRF).
- Event mapping: `subscription.activated|charged` → `status=active`, `period_end` from `current_end`, clear `grace_until`; `subscription.halted|pending` → `grace` with `grace_until = now + 5 days`; `subscription.cancelled|completed` → keep `active` until `period_end`; unknown events ignored.

- [ ] **Step 1: Write failing tests**: `test_bad_signature_returns_400_and_changes_nothing`, `test_activated_sets_active_and_period_end`, `test_replayed_event_is_ignored` (same `event_id` header/body id twice → second `apply_event` is False), `test_halted_enters_grace`, `test_out_of_order_old_charged_does_not_shrink_period_end`, `test_subscribe_calls_razorpay_with_plan_id` (use `httpx.MockTransport`), `test_unknown_plan_code_400`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS. **Step 5: Commit** "Razorpay subscription and webhook".

### Task 8: Friendly counter errors

**Files:** Modify `backend/business/counter_views.py`; Test `backend/business/tests/test_counter_errors.py`.

**Interfaces:** Counter views map provider failures to `{"detail": <plain sentence>, "code": "provider"|"unsupported_text"|"no_speech"|"business_locked"|"business_cap"}`; no `QuickUsage` row is created on failure.

- [ ] **Step 1: Write failing tests**: `test_sarvam_400_for_unsupported_text_returns_unsupported_text_message` ("Please speak or type Tamil, Hindi or English."), `test_provider_timeout_returns_try_again_and_no_usage_row`, `test_silent_audio_returns_no_speech`.
- [ ] **Step 2–4: Run → implement → PASS.** **Step 5: Commit** "Friendly counter errors".

### Task 9: Web client, mic helpers, idle timer

**Files:**
- Create: `frontend/src/counterApi.ts`, `frontend/src/lib/mic.ts`, `frontend/src/lib/counterIdle.ts`, `frontend/src/lib/counterIdle.test.ts`

**Interfaces:**
- Produces: `counterApi.{pair(code), config(), heartbeat(), verifyPin(pin), translate(body), speech(blob, name, fields), speak(body)}` (token from `localStorage["asta.counter.token"]`; `counterApi.token.set/clear/get`; errors are `ApiError` with `code`); `createIdleTimer(opts: {idleMs: number; countdownMs: number; onCountdown: (secondsLeft: number | null) => void; onReset: () => void}): {poke(): void; stop(): void}`; `openMic(): Promise<MediaStream>`, `recordClip(stream: MediaStream, mime: string): {done: Promise<Blob | null>; stop(): void}`, `startTurnLoop(stream: MediaStream, mime: string, onTurn: (clip: Blob) => Promise<void>): {stop(): void}` (the hands-free loop, same logic as `FaceToFacePage` using `createTurnDetector`/`levelDb`; `FaceToFacePage` is left untouched).

- [ ] **Step 1: Write failing tests** (`counterIdle.test.ts`, fake timers): `test_countdown_starts_after_idle_and_reset_fires_at_zero`, `test_poke_during_countdown_cancels_it`, `test_stop_prevents_reset`.
- [ ] **Step 2: Run** `npx vitest run lib/counterIdle.test.ts` → FAIL. **Step 3: Implement** the three modules. **Step 4: Run** `npx tsc -b; npx vitest run` → PASS. **Step 5: Commit** "Counter web client, mic helpers, idle timer".

### Task 10: Counter page (kiosk)

**Files:**
- Create: `frontend/src/pages/CounterPage.tsx`, `frontend/src/lib/counterState.ts`, `frontend/src/lib/counterState.test.ts`
- Modify: `frontend/src/main.tsx` (`<Route path="/counter" element={<CounterPage />} />`, lazy, no login guard)

**Interfaces:**
- Produces: `counterReducer(state: CounterState, action: CounterAction): CounterState` with states `unpaired | idle | conversation | locked`; actions `paired`, `pickLanguage(code)`, `addLine(line)`, `reset`, `locked`, `unpaired`. Lines are `{id, side: "staff"|"customer", original, translated}` kept **only in memory**. The page: pairing screen; idle tiles (`ta`,`hi`,`en` with native script); split conversation at least 28 px; hold-to-talk and a hands-free switch (`startTurnLoop`); text shown first, speaker button on each line calls `counterApi.speak`; text-entry fallback; idle timer (90 s + 10 s countdown) calls `reset`; PIN-gated settings (staff language, voice on/off, text size, idle timeout, unpair) via `verifyPin`; heartbeat every 60 s; `402 business_locked` → `locked` screen; `document.visibilitychange` to hidden → `reset`.

- [ ] **Step 1: Write failing tests** (`counterState.test.ts`): `test_reset_clears_lines_and_language`, `test_locked_blocks_pick_language`, `test_unpaired_clears_everything`, `test_lines_are_never_serialised_to_storage` (reducer module has no `localStorage` access; assert via a spy on `Storage.prototype.setItem` across a full action sequence).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** reducer and page. **Step 4: Run** `npx tsc -b; npx vitest run; npm run build` → PASS. **Step 5: Commit** "Counter kiosk page".

### Task 11: Owner page and navigation

**Files:**
- Create: `frontend/src/pages/BusinessPage.tsx`
- Modify: `frontend/src/api.ts` (`businessApi.{create, me, setPin, pairingCode, revokeDevice, usage, subscribe}`), `frontend/src/types.ts`, `frontend/src/main.tsx` (`/business` guarded), `frontend/src/components/Layout.tsx` (nav entry "Business")

**Interfaces:** Consumes the Task 2/3/6/7 endpoints. The page: create-business form; plan, status banner (trial/grace/locked with dates); usage this period vs cap with a simple bar; device list with online dot, "Add tablet" (shows the pairing code and its expiry), revoke; PIN form; "Subscribe" button opening `short_url`; usage table and "Download CSV".

- [ ] **Step 1:** add a `businessApi` unit test in `frontend/src/lib/business.test.ts` for `minutesBar(used, cap): {percent: number; tone: "ok"|"soft"|"hard"}` (100% → `soft`, 150% → `hard`).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** helper and page. **Step 4: Run** `npx tsc -b; npx vitest run; npm run build` → PASS. **Step 5: Commit** "Business owner page".

### Task 12: Docs, full regression, pilot checklist

**Files:** Modify `docs/API.md`, `docs/CHECKLIST.md`, `docs/PRODUCTION_READINESS.md`, `deploy/production.env.example` (Razorpay variables).

- [ ] **Step 1:** Document all new endpoints and the new env vars (`RAZORPAY_*`, `BUSINESS_TRIAL_DAYS`); add a "Counter mode" section to the checklist with the untested-on-device items (Android tablet kiosk, Razorpay test mode end to end, Tamil↔Hindi/English pass).
- [ ] **Step 2: Run** the full suites: backend `pytest -q -p no:cacheprovider` (expect all prior 219 plus the new tests), worker `pytest -q`, web `npx tsc -b; npx vitest run; npm run build`, mobile `npx tsc --noEmit`.
- [ ] **Step 3: Verify** a fresh database: delete a copy of `db.sqlite3`, run `manage.py migrate`, then sign in (regression for the missing-migration login failure).
- [ ] **Step 4: Commit** "Counter mode docs and checks".

## Self-review notes

- Spec coverage: data model (T1), API (T2–T7), counter screen (T10), billing flow (T7, T5), dashboard (T6, T11), privacy (global constraints, T10 tests), errors (T8, T10), testing (every task + T12), pilot (T12 checklist). Out-of-scope items (QR/guest join, glossary, multi-branch, mobile counter) have no tasks.
- Type consistency: `check_business(business, now) -> dict` is used by Task 5 views and Task 11 status banner; `get_membership` (T2) is used by T3 and T6; `usage_extra` (T4) is the only change to `quick`.
