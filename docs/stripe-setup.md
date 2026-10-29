# Stripe setup (test mode first, then live)

The Stripe adapter (`src/server/integrations/payment/stripe.ts`) is built and tested. It is switched on by environment variables only; no code change is needed.

## How it works
1. Buyer clicks Pay -> we create a **Stripe Checkout Session** for exactly the order's commodity total (+ platform fee). No transportation line exists in the request.
2. Buyer is redirected to Stripe's hosted page and pays there.
3. Stripe calls `POST /api/payments/webhook` (signed). That verified webhook marks the order paid. As a safety net, while a payment is still pending the return page (via `/api/orders/[id]/status`), the buyer's order page and the expiry cron also ask Stripe's API directly for the Checkout Session and apply a paid result through the same idempotent code. The browser's return itself is never trusted. A log line "payment applied from a provider lookup: check webhook delivery" means the webhook is not arriving.
4. Events handled: `checkout.session.completed` (when paid), `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`. Anything else is acknowledged and ignored.
5. Safety nets already in place: signature + 5-minute timestamp tolerance, unique event id (replays are harmless), amount/currency must match what we asked for, a payment that lands after the reservation expired is flagged "refund required" and the seller is emailed.
6. **Refunds:** the seller asks, an admin presses "Refund buyer" on Admin > Payments. This calls Stripe's Refund API (idempotent per event) and records the refund id.

## Steps to go live with test keys
1. Stripe Dashboard (test mode) > Developers > API keys: copy the **secret key** (`sk_test_...`).
2. In `.env` (never committed):
   ```
   PAYMENT_PROVIDER=stripe
   PAYMENT_PROVIDER_SECRET_KEY=sk_test_...
   PAYMENT_CURRENCY=USD
   ```
3. Webhook secret:
   - **Local:** install the Stripe CLI, run `stripe listen --forward-to localhost:3000/api/payments/webhook`; it prints a `whsec_...` secret. Put it in `PAYMENT_PROVIDER_WEBHOOK_SECRET`.
   - **Deployed:** Dashboard > Developers > Webhooks > Add endpoint `https://grainhubb.com/api/payments/webhook`, select the four events above, copy its `whsec_...` signing secret.
4. Restart the app. Pay with test card `4242 4242 4242 4242` (any future date, any CVC). Failure card: `4000 0000 0000 0002`.
5. Verify: order turns Paid, seller gets the "paid" email, Admin > Payments shows the attempt.
6. For live: swap to the client's `sk_live_...` key and a webhook endpoint created in **live** mode. The app logs a warning if a test key is used in production.

## If payments stay "pending" after paying
The safety net above keeps buyers moving, but fix the webhook too (it is what reports late bank payments and expiries):
1. Stripe Dashboard > Developers > Webhooks > your endpoint > recent deliveries. No deliveries: the endpoint is not registered in the same mode (test/live) as the key. Failed with 400: `PAYMENT_PROVIDER_WEBHOOK_SECRET` is not this endpoint's `whsec_` (each endpoint, and `stripe listen`, has its own). Failed with 3xx: the URL redirects (http->https or bare domain->www); register the final URL. Failed with 503: the payment env vars are missing on the server.
2. The endpoint must send the four `checkout.session.*` events listed above.
3. After changing env vars, restart the app.

## Client account notes
- Money settles to whichever Stripe account owns the secret key, so it must be the **client's** account (or a Connect setup if sellers should be paid directly - not built, out of MVP scope).
- Refunds come out of that account's balance; Stripe does not return its processing fee on refunds.
- Stripe Checkout sessions last at least 30 minutes; our reservation is 30 minutes, so a buyer who pays in the last seconds may trigger the "refund required" path - by design.
