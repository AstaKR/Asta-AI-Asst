# Plan payments with Razorpay

A user pays once and gets 30 days of a plan. Nothing renews by itself. Payment happens on Razorpay's own page, so card and UPI details never reach Asta Talk.

## Set it up

1. In the [Razorpay dashboard](https://dashboard.razorpay.com) switch to **Test mode**, then Account & Settings → API keys → generate a key. Razorpay shows the secret once.
2. On the website, as administrator: **Admin → API keys**. Save **Razorpay key ID** and **Razorpay key secret**, then press **Test** on either one. Never send keys by chat or email.
3. Make up a webhook secret of at least 20 characters. In Razorpay → Webhooks add
   `https://YOUR.DOMAIN/api/billing/razorpay/webhook/` with that secret and the event `payment_link.paid`. Save the same secret as **Razorpay webhook secret** in Admin → API keys.
4. Check the prices in **Admin → Plans**. They are charged as shown; nothing is added for GST.
5. As administrator open Settings → Plan & usage, buy a plan and pay with one of [Razorpay's test methods](https://razorpay.com/docs/payments/payments/test-card-details/). It appears in Admin → Plans → Payments marked *Test*.
6. After Razorpay has approved the account (KYC), repeat steps 1 to 3 in **Live mode**. Make one small real payment and refund it.

Razorpay allows 30 payment links in test mode.

With a test key, a live server shows the buy buttons to administrators only: Razorpay's test cards are public, so anyone could otherwise get a plan for nothing.

## How it behaves

- The paid plans are always shown under Plans & upgrade. While they cannot be bought the buttons are off and a note says why (missing keys, or a plan given by an administrator).
- The plan changes only after Razorpay itself says the link was paid in full, in rupees. This comes from the signed webhook, or from the server asking Razorpay when the user returns. Both together still count once.
- Without a webhook it works for people who come back to the site or app after paying. The webhook covers those who close the browser.
- Paying early adds 30 days to the days left. Buying a different plan starts it at once and converts the days left by price (15 days of a ₹499 plan are about 5 days of a ₹1499 plan).
- When the days end, the user is on the default plan again. No reminder is sent; Settings shows the date and warns in the last five days.
- The price at the time of purchase counts, even if the plan's price changes before the payment.
- A plan given by an administrator has no end date and cannot be bought over. Set the user to Free first.
- **Refund:** refund in the Razorpay dashboard, then set the user's plan back in Admin → Users. A refund does not change the plan by itself.
- Payment records stay after an account is deleted, without the user.

## Limits to know

- **Raise the server's own daily limits before selling.** `DAILY_*_LIMIT` in `.env` is shared by all users and still applies to paid plans. The example file allows 1800 seconds of speech recognition a day for everyone together, while one Pro user is promised 180 call minutes.
- No GST invoice is made. Ask an accountant whether one is needed.
- The app opens the payment page in the browser. That suits an APK you hand out; Google Play has its own billing rules for plans sold inside an app, so check them before publishing there.
- Counter subscriptions use the same keys and webhook address, but are a separate, recurring flow with no buying screen yet.

Code: `backend/billing/payments.py`, tests in `backend/billing/tests/test_payments.py`.
