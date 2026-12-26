# Phone verification rollout

> Not merged and not live yet. `main` has its own `accounts` migration 0006 (`0006_robot_assistant`), so joining the branches
> needs a merge migration: `python manage.py makemigrations --merge accounts`. Do not rename either 0006.

Signup and calls by username work without SMS. A verified personal number enables lookup, address-book matching, direct calls and forwarded-number routing. Dedicated SIP lines have their own assignment process.

## Deployment

1. Back up the database. Stop old writers before updating because earlier code treats claims as verified. Run `python manage.py migrate` from the backend directory, then restart all backend processes with the new version.
2. Migration 0006 preserves old phone numbers and their timestamps as unverified claims. No historical timestamp is proof of ownership. A previous claim cannot block another person from verifying the number. Only the owner sees their own hint in Settings. Legacy users must verify again. Review old duplicate claims before considering a schema downgrade.
3. Keep credentials blank for username-only operation on a fresh deployment. To enable SMS, configure a dedicated [Twilio Verify service](https://www.twilio.com/docs/verify/api/verification) for SMS and provide TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_VERIFY_SERVICE_SID through the backend environment. Do not put them in the browser or mobile build. In the supplied Compose stack, limit access to the environment file and prefer backend-only secret injection.
4. Review regional messaging requirements, destination permissions and spend controls before enabling delivery. The project defaults to +91. SMS_ALLOWED_PREFIXES accepts comma-separated international prefixes. Require shared Redis for multi-worker rate limits. The default limit is 100 send attempts per rolling 24-hour cache window starting at the first attempt. A cache reset also resets these counts. Set SMS_DAILY_LIMIT to zero to pause new verifications. Disabling SMS does not remove already verified numbers.
5. Release both updated clients. Old clients cannot link numbers by saving without a code.

## Verification flow

Settings → Profile → Send SMS code. The backend normalizes the destination and sends it to Twilio. The [check](https://www.twilio.com/docs/verify/api/verification-check) must approve the same provider SID and destination for the current account. The backend stores no SMS code. It accepts up to five checks per request for at most ten minutes. A new request replaces the previous challenge. Verify a new number before replacing the existing verified number. Removal also cancels pending verification.

Defaults limit sends per number to one per minute and five per hour, plus per-account throttles of five sends and twenty checks per hour. Provider charges may apply. A verified number already linked elsewhere requires support review. Do not transfer it automatically.

## Staging acceptance

Use two controlled accounts and authorized devices. Confirm an unverified number is absent from sync and cannot receive calls. Verify delivery, wrong code, expiry, resend and account mismatch. Confirm routing only after approval. Replace and remove the number, then confirm the old route no longer works. Check username calls with SMS disabled. Test mobile autofill, keyboard and background/foreground transitions on hardware. No real SMS was sent in the local automated checks.
