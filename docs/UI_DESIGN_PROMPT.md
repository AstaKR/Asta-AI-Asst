# Prompt for ChatGPT: UI design of every Asta Talk page

How to use: paste **PART A** first. Wait for ChatGPT to confirm. Then paste **PART B1, B2, B3, B4** one at a time
(each is a batch of pages). If you want pictures, add "Also create a mockup image for each screen" to a batch.

> **Before reusing this prompt (2026-12-26):** section 3 describes the "chai stall" look that is still live from `main`. The branch
> `restyle-rest-of-screens` already moved to a clean blue and white look (tokens in `frontend/src/index.css`). Page B1.5, the
> mobile-number gate, no longer exists there: a number is optional and added in Settings.

---

## PART A: master brief (paste this first)

```
You are a senior product designer. I need complete UI designs for every page of my product, "Asta Talk".
First read this brief and reply only with "Ready" and any questions. I will then send the pages in batches.

## 1. The product
Asta Talk is a live AI voice-translation app. Two people talk in two different languages and each hears the
other in their own language, a sentence at a time. They speak, pause briefly, and the other person hears the
translation in a natural voice, with optional subtitles. It works as a website and as an Android app.
Main languages: Tamil, Hindi, English (plus Bengali, Gujarati, Kannada, Malayalam, Marathi, Odia, Punjabi, Telugu).

What it does:
- Free app-to-app calls: dial a username, a saved contact, or a verified mobile number.
- Invite-code calls: start a call, share a code or link, the other person joins from any browser.
- Instant translate (type or speak), Face to face (one phone shared by two people), Photo translate (menus,
  signs, letters), an AI assistant ("how do I say this?").
- Meetings: record or go live, then get a transcript and notes.
- Business counter: a shared tablet at a shop counter so staff and customers talk in different languages.
- Optional: translate normal phone calls (needs a connected phone line).
- Admin area: users, plans, API keys, usage dashboard.

## 2. The people who use it
- Shop owners, staff, families and friends in India who speak different languages. Many are not technical.
- Many use mid-range Android phones, often on slow mobile data, often outdoors or in noisy places.
- Many read Tamil or Hindi script more easily than English. Text must work in all three scripts.
- Tone: warm, friendly, trustworthy, a little playful. Never corporate or cold.

## 3. Current visual language (the "chai stall" look). Keep it, or improve it while staying recognisable
- Warm paper background (#f5ecdc), cream cards (#fffaf0), near-black ink for text and outlines (#1c1712).
- Primary action colour: saffron (#f5a623) with ink text. Accents: chilli red (#d6402a), indigo (#1f2d6e),
  butter (#fbe2a0), blush (#f6cfc3), mist blue (#cfd6f1), green for success (#0f6b5c), danger (#a8231b),
  warning brown (#8a4b06).
- Thick 2.5px ink outlines on cards, buttons and inputs, with hard offset shadows (4 to 6px, no blur), like
  printed stickers. Rounded corners (14 to 26px cards, pill-shaped buttons and tags).
- Slight playful tilt (about 1 degree) on some cards and "sticker" tags. Subtle paper grain.
- Fonts: Fraunces (soft serif) for big headings, Instrument Sans for body text, Tiro Tamil and Tiro Devanagari
  for Tamil and Hindi, Kalam for a few handwritten notes.
- Motion: small, meaningful (rise-in on scroll, a pulsing ring on the call button, animated sound bars while
  someone speaks). Must respect "reduce motion".

## 4. Design rules
- Mobile first (360 to 412 px wide), then tablet (the shop-counter tablet is 10 inch landscape), then desktop.
- Touch targets at least 44 px. Thumb-friendly: main actions in the bottom half on phones.
- Text contrast at least 4.5:1. Never use colour alone to show meaning. Visible focus rings. Screen reader labels.
- Every screen needs: loading state, empty state, error state, and offline or slow-network state.
- Show real Tamil, Hindi and English text in the designs, not lorem ipsum. Check long Tamil words do not break layouts.
- Plain, short, friendly wording. No jargon like "STT" or "TTS". Say "listening", "translating", "speaking".
- Use simple line icons (no emoji as icons).
- A call must feel safe and simple: a person in a hurry should know in 2 seconds who they are talking to,
  which languages each side uses, whether the translation is working, and how to hang up.

## 5. What I want from you for every page
1. Purpose of the page and who sees it.
2. Layout described top to bottom for phone, and what changes on tablet and desktop.
3. Every component with its exact text (Tamil, Hindi and English where it matters), colours and states
   (default, pressed, disabled, loading, error).
4. The main user flow on that page and where each button leads.
5. Empty, loading, error and offline versions.
6. Small touches: animation, sounds, haptics, accessibility notes.
7. A clean wireframe (ASCII or simple description) and, if you can, a high-fidelity mockup image.
Keep one consistent design system across all pages: colours, type scale, spacing scale (4 px base),
button styles, input styles, card styles, tags, icons. After the last batch, give me the final design system
summary (tokens) and a list of reusable components.
```

---

## PART B1: public and sign-in pages

```
Design these pages using the brief above.

1. Landing page (public website, "/"):
   Hero with the promise "Say it in your language. They hear theirs." with Tamil, Hindi and English
   stickers, an animated sound-bar visual, and two buttons (Start a call, Sign in). Sections: three-step
   "how it works" (You speak, It translates, They hear it), features grid (calls, translate, face to face,
   meetings, business counter), privacy section (calls are recorded only if everyone agrees; stored
   privately), pricing teaser, footer. Sticky header with logo, "How it works", Sign in, Start a call.

2. How it works page ("/how-it-works", public):
   An animated demo of one sentence going through four steps: Listening, Writing it down, Translating,
   Speaking (a Tamil sentence in, a Hindi sentence out). Then "Your first call in four steps" (save your
   mobile number, pick languages, dial a name or number, talk then pause), a tips grid (pause after each
   sentence, use earphones, quiet place, turn original voice off, one person at a time, check the delay
   badge) and a FAQ accordion.

3. Sign in and Sign up (one page with a switch):
   Sign in: username or email, password, forgot-password link. Sign up: display name, username, email,
   password and preferred languages. Optional SMS verification belongs in Settings.
   Friendly error messages, show/hide password, rate-limit message.

4. Join by invite link ("/join/CODE"):
   Shows who invited you ("Priya invited you to a call"), the languages, a name field for guests, a
   language picker (what I speak, what I hear), microphone permission explanation, and a big Join button.
   Also the "call is full / ended / invalid code" states.

5. Add your mobile number (gate screen):
   Shown to a signed-in person who has no number yet. They cannot continue until they save one. One field,
   one button, a Sign out link, and a short reason why.
```

---

## PART B2: everyday app pages (signed-in)

```
Design these pages using the brief above.

1. Home / Start ("/start" on web, the "Calls" tab on the phone app):
   A friendly greeting, a banner if the mobile number is missing, an incoming-call ring card, and big
   tiles: Start a call, Dial, Translate, Face to face, Meetings. Recent calls list, quick redial.
   Phone app has a bottom tab bar: Calls, Translate, Assistant, Meetings, Settings.

2. Set up a call ("/new"):
   "Set the table": language I speak, language I hear, voice choice (male, female, preview button),
   video on/off, record call on/off (everyone must agree), then create. Shows the invite code and share
   buttons (WhatsApp, copy link, QR code).

3. Dial ("/dial"):
   Two modes switch: "Asta Talk" (free app-to-app) and "Normal phone" (rings real numbers when a line is
   connected). Tabs: Keypad, Contacts, Recent. Keypad with smart matching (typing "pri" suggests Priya),
   language chips per contact showing "தமிழ் → हिन्दी", a language knob to swap what I speak and what I hear,
   Call and Video buttons. Contacts: search, add contact, import phone contacts (.vcf or .csv on web,
   phone and SIM contacts in the app), "Friends already on Asta Talk" list. Recent: missed, answered,
   declined calls with call-back buttons.

4. During a call ("/call/CODE"), the most important screen:
   - Top: who I am talking to, the two languages, call timer, connection quality.
   - Live subtitles: original text and translated text, my lines on one side and theirs on the other,
     partial (grey, still being heard) and final lines.
   - A live progress strip: Listening, Writing it down, Translating, Speaking, plus "Last sentence took
     2.1 s" with a Fast, Normal or Slow badge and the split (understanding, translating, voicing).
   - Animated sound bars for who is speaking.
   - Controls: mute, speaker or earphones, video on/off, subtitles on/off, original-voice volume slider,
     change languages, record consent, hang up (big red, easy to reach).
   - States: ringing (calling Priya...), waiting for the other person, connecting, reconnecting banner,
     translator unavailable, daily limit reached, other person speaks the same language (no translation
     needed), call ended / you were disconnected.
   - Incoming call full-screen overlay with Answer and Decline.

5. Call summary ("/call/CODE/summary"):
   Duration, who was on the call, the transcript (original and translated), an AI summary and action points,
   copy, share, delete buttons. Empty state when nothing was saved.

6. Translate ("/translate"):
   Two language selectors with a swap button, a big text box, a mic button (hold to talk), the translated
   result card with Play again, Copy, Share. History list.

7. Face to face ("/face"):
   One phone shared by two people. Screen split in two halves, one upside-down for the person opposite.
   Each half shows their language, a big hold-to-talk button (or hands-free mode), and both texts.
```

---

## PART B3: meetings, business counter and settings

```
Design these pages using the brief above.

1. Meetings list ("/meetings"): cards for each meeting with title, date, languages, duration, "has notes"
   ribbon, search and filter, new meeting button, empty state.

2. New meeting ("/meetings/new"): "How shall we capture it?" with three choices: Record now, Go live
   (live transcript with translation), Upload an audio file. Language and title fields, consent note.

3. Live meeting (phone app screen): big live transcript, translated line under each sentence, speaker
   labels, timer, pause, stop. A level meter and a "listening" pulse.

4. Meeting detail ("/meetings/ID"): title, audio player, tabs: Summary, Transcript, Translation, Actions.
   Share, export to PDF, delete. A print layout page for A4 ("/meetings/ID/print").

5. Settings ("/settings"): mobile number verification (send SMS, verify, change or remove), name, languages (what I speak, what I hear), voice and preview, original-voice volume (Off, 15,
   50, 100), show subtitles, sound on keypad, plan and usage card (minutes used, limit, upgrade), sign out,
   server address (phone app only), delete account.

6. Business counter, setup page ("/business"): "Pair a shared tablet at your counter". Create a counter,
   show a pairing code and QR, list paired tablets with last seen and a pause button, staff language,
   greeting message, opening hours.

7. Counter tablet kiosk ("/counter"), tablet landscape, used by customers at a shop:
   - Setup: enter pairing code.
   - Idle: big welcome in three languages with a "Touch to start" call to action, shop name and logo.
   - Choose your language (large buttons: தமிழ், हिन्दी, English, and more).
   - Conversation: two big halves, staff on one side and customer on the other, large subtitles readable
     from 1 metre, big hold-to-talk or hands-free toggle.
   - Paused ("This counter is paused"), offline, and "ask the staff for help" states.
   - Auto-returns to idle after a quiet minute with a gentle countdown.
```

---

## PART B4: phone-app-only and admin pages

```
Design these pages using the brief above.

Phone app only:
1. Server settings (the address of the Asta Talk server, test connection button, for advanced users).
2. Photo translate: camera view with a capture button, then the photo with translated text over it and a
   list view; works for signs, menus, letters, screenshots.
3. Assistant tab: chat with the AI helper ("How do I say 'where is the bus stand' in Hindi?"), suggested
   questions, play pronunciation buttons, Tamil and Hindi script bubbles.
4. Translate my phone calls (call forwarding setup): step-by-step wizard with the number to forward to,
   copy button, a "Dial now" button and a test, plus the warning that a connected phone line is required.
5. Translate tab with tiles: Face to face, Instant, Photo, Assistant, then a Dial row and the forwarding row.
6. Sync contacts card in Dial: permission explanation, progress, result summary ("12 friends found, 3
   added").

Admin (web, desktop first, for the owner):
7. Dashboard: today's calls, minutes, active users, estimated AI cost, daily limit gauges for listening,
   translating and speaking, a 30-day chart, system health (translator online or not, last error).
8. Users: searchable table (name, username, plan, last active, usage), change plan, deactivate, export CSV.
9. Plans: plan cards (free, pro, business) with minutes, price in rupees, features; edit and publish.
10. API keys: provider cards (speech provider, AI provider) showing "Ready" or "Missing", last 4 characters
    only, save and test buttons, never show a full key.

Finally, give me:
- The full design system: colour tokens (light, and an optional dark "night" theme), type scale, spacing,
  radii, shadows, motion timings, and every reusable component with its variants.
- A short list of the 10 screens that matter most for a first impression, in the order I should build them.
```

---

## Tips for the best results

- Paste one part per message. If ChatGPT cuts the answer short, reply "continue".
- To get pictures, end a batch with: "Now create a mockup image for each screen in this batch."
- Ask for variants: "Give me two directions: A) keep the chai-stall look, B) a calmer, cleaner look."
- When a design is good, ask: "Write the React and Tailwind code for this page." (Our web app uses React,
  Tailwind CSS and Vite; the phone app uses React Native with Expo.)
