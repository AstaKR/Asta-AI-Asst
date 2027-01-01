# Counter pilot guide: one tablet, one counter, 30 days

Goal: prove that staff and customers at one real counter can talk through a shared tablet, and learn what it costs and where it breaks. Nothing here needs Razorpay: the pilot business uses the free 14-day trial plan (300 minutes a month, 2 tablets) that every new business gets.

Do these steps in order. Tick them off as you go; the last section is the test script to run at the counter.

## 0. What you need

- The app running on a **public HTTPS address** (a tablet browser needs HTTPS to use the microphone). Local `http://localhost` only works on the same PC. Follow [deploy/README.md](../deploy/README.md) or [deploy/SELF_HOSTED.md](../deploy/SELF_HOSTED.md).
- An **Android tablet** (8 inch or larger) with Chrome, plus a **stand** and a charger that stays plugged in.
- The **Sarvam key** set on the server (Admin → API keys), because every counter translation uses it.
- A **pilot business** that agrees to try it (a clinic, shop or hotel desk). Tell them the voice and text go to an AI provider and are not stored here.

## 1. Server settings (once)

In the server `.env` (see `deploy/production.env.example`):

```ini
BUSINESS_TRIAL_DAYS=14
REDIS_URL=redis://redis:6379/0     # so wrong-code and wrong-PIN lockouts work across processes
TRUSTED_PROXIES=1                  # one proxy (Caddy) in front of Django
```

Leave the `RAZORPAY_*` values empty for the pilot. Restart the backend, then check `/api/ai/capabilities/` shows the engines ready.

For a longer pilot, raise the free minutes in Admin → Plans (plan `counter-pilot`: monthly minutes and tablets).

## 2. Create the business (owner, on your phone or PC)

1. Sign in to the web app, open **Business** in the menu.
2. Enter the business name and press **Start 14-day trial**.
3. Under **Staff PIN** save a 4 to 6 digit PIN. Staff use it to open the tablet's settings.
4. Under **Tablets** enter a name (for example "Front desk"), choose the staff language, press **Add tablet**. An 8-letter code appears. It works once and expires in 10 minutes, so do step 3 straight away.

## 3. Pair the tablet

1. On the tablet open Chrome and go to `https://YOUR-DOMAIN/counter`.
2. Type the 8-letter code and press **Pair tablet**. The language tiles appear.
3. In Chrome menu choose **Add to Home screen**, so it opens full screen from an icon.
4. Allow the microphone when Chrome asks (choose "While using the app"/"Allow").

If it says the code is invalid or expired, make a new one. After 5 wrong codes pairing locks for an hour.

## 4. Lock the tablet to the counter screen

Customers must not wander into other apps.

- **Android screen pinning:** Settings → Security → Screen pinning (name varies) → on. Open the counter page, open Recents, tap the app icon → **Pin**. To leave, hold Back and Overview together.
- Turn off auto-rotate, set the screen timeout to 30 minutes or "never" while charging, and set volume to about 70%.
- In the counter's **⚙ settings** (needs the staff PIN) choose text size (start with 40 px) and the idle reset (90 seconds is the default).

## 5. Test script (run it with the owner before opening the counter)

Mark each line pass or fail and write down anything odd.

| # | Try this | Expect |
|---|---|---|
| 1 | Customer taps their language tile | A split conversation screen opens |
| 2 | Staff holds the Staff button and says a short sentence | The sentence and its translation show within 2 to 3 seconds; the voice plays after |
| 3 | Customer holds their button and answers | Same, the other way |
| 4 | Type a sentence in the box and press **As staff** | Translation appears |
| 5 | Switch on **Hands-free** and talk normally with a pause between turns | Each turn is translated; the tablet does not translate its own voice |
| 6 | Do nothing for 90 seconds | A "Starting over in 10…" bar, then the screen clears and shows the language tiles |
| 7 | Touch the screen during the countdown | The countdown cancels |
| 8 | Press **New customer** | Previous text is gone |
| 9 | Open ⚙ and enter a wrong PIN, then the right one | Wrong PIN refused; right PIN opens settings |
| 10 | Switch Chrome to another app and back | Previous conversation is gone |
| 11 | Turn the tablet's Wi-Fi off, speak, turn it on | A plain "No connection" message, then it works again |
| 12 | Say a sentence in a language that was not chosen | A plain message that it could not be understood |
| 13 | On the owner's phone open Business | The tablet shows a green online dot; minutes used goes up |

Also try: a noisy room for hands-free (fans, traffic), gloved or wet fingers on the hold buttons, and two staff passing the tablet back and forth.

## 6. During the 30 days

- Each week open **Business → Last 30 days** and download the CSV. Note minutes per day and the busiest hours.
- Keep a short list from staff: wrong translations (write the sentence), slow moments, anything customers found confusing.
- Watch the plan bar. At 100% of the minutes a warning shows; at 150% the counter stops with a clear message. Raise the minutes in Admin → Plans if the pilot is going well.
- If a tablet is lost or stolen: Business → **Remove** next to it. It stops working at once.

## 7. After the pilot: decide

Use the real numbers, not guesses.

- **Cost:** speech minutes used × the speech provider's rate (see the Sarvam price list) plus translation and voice. The CSV gives minutes; Admin dashboard shows the daily cost estimate.
- **Price:** set it above cost with room for support. Typical tiers are per tablet per month with a minutes allowance.
- **Value:** ask the business: how many customers did you serve that you could not before? Would you pay, and how much?
- If yes: create the paid plan in Razorpay (test mode first), put its plan id on the plan in Admin → Plans, set the `RAZORPAY_*` keys and the webhook `https://YOUR-DOMAIN/api/billing/razorpay/webhook/`, and follow the Counter mode section of [CHECKLIST.md](CHECKLIST.md).

## Known limits to tell the business

- 11 languages: Tamil, Hindi, English, Telugu, Malayalam, Kannada, Bengali, Marathi, Gujarati, Punjabi and Odia.
- Needs internet at the counter all the time.
- Speech minutes count toward the monthly allowance; typed text and voice playback do not.
- Nothing said at the counter is saved here; only the number of minutes is.
