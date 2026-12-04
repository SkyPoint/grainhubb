# PayPal setup (sandbox first, then live)

The PayPal adapter is in `src/server/integrations/payment/paypal.ts`. You switch it on with environment variables. No code change is needed.

## How it works
1. The buyer clicks Pay. The app creates a **PayPal order** (intent `CAPTURE`) for the order's platform fee only. Grain and transportation are settled off the platform and are never charged.
2. The buyer is sent to PayPal's approval page and approves the payment there.
3. **The server captures the payment.** With PayPal, an approved order is not paid until it is captured. The capture runs when:
   - PayPal sends the `CHECKOUT.ORDER.APPROVED` webhook (this works even if the buyer closes the tab);
   - the buyer comes back to the return page, or opens their order page;
   - the expiry job runs, which checks before it releases the reserved stock.

   A capture only runs while our payment attempt is still pending. PayPal receives a fixed `PayPal-Request-Id` for it, so the order cannot be captured twice.
4. The order is marked paid through the same idempotent code whether the result comes from a capture or from the `PAYMENT.CAPTURE.COMPLETED` webhook. The browser's return to the site is never trusted on its own.
5. Events handled:
   - `CHECKOUT.ORDER.APPROVED` triggers the capture.
   - `PAYMENT.CAPTURE.COMPLETED` means paid.
   - `PAYMENT.CAPTURE.DENIED` and `PAYMENT.CAPTURE.DECLINED` mean failed. The buyer can try again.
   - `CHECKOUT.ORDER.VOIDED` means cancelled.

   Any other event is acknowledged and ignored.
6. Safety checks:
   - Every webhook is checked with PayPal's verify-webhook-signature API against `PAYPAL_WEBHOOK_ID`.
   - A unique event id makes replayed webhooks harmless.
   - The amount and currency must match what we asked for.
   - A payment that arrives after the reservation expired is flagged "refund required", and the seller gets an email.
7. **Refunds:** the seller asks for a refund, then an admin clicks "Refund buyer" under Admin > Payments. This refunds the PayPal capture. The refund is idempotent per issue, and the refund id is recorded.

## Steps (sandbox)
1. Sign in at https://developer.paypal.com and go to **Apps & Credentials** with **Sandbox** selected. Create an app (type "Merchant") and copy its **Client ID** and **Secret**.
2. In the same app, open **Webhooks** and click **Add webhook**:
   - URL: `https://<your-domain>/api/payments/webhook`. Use the final URL, with no redirect (http→https or bare domain→www).
   - Events: `Checkout order approved`, `Checkout order voided`, `Payment capture completed`, `Payment capture denied`, `Payment capture declined`.
   - Copy the **Webhook ID** it shows.
3. Set these variables in Vercel (Project > Settings > Environment Variables), or in `.env` for local use:
   ```
   PAYMENT_PROVIDER=paypal
   PAYMENT_CURRENCY=USD
   PAYPAL_ENVIRONMENT=sandbox
   PAYPAL_CLIENT_ID=...
   PAYPAL_CLIENT_SECRET=...
   PAYPAL_WEBHOOK_ID=...
   ```
4. Redeploy. Pay with a **sandbox personal account** (Developer Dashboard > Testing Tools > Sandbox Accounts).
5. Check the result: the order shows Paid, the seller gets the "paid" email, and Admin > Payments shows the attempt.

PayPal cannot call `localhost`, so webhooks do not reach a local machine. Locally, the return page still captures and confirms the payment. To test webhooks locally, expose port 3000 with a tunnel such as ngrok and register that URL.

## Going live
1. On developer.paypal.com, switch to **Live**. Create a live app under the client's **PayPal Business** account, and register the same webhook (URL and events) on it.
2. Set `PAYPAL_ENVIRONMENT=live` and use the live Client ID, Secret and Webhook ID. Sandbox and live credentials cannot be mixed.
3. Redeploy and make one small real payment. Refund it from Admin > Payments.

If production runs against the sandbox, the app logs a warning.

## If payments stay "pending" after paying
Open developer.paypal.com > your app > Webhooks > **Webhook events** (sandbox or live) and look at the recent deliveries:
- **No deliveries:** the webhook is registered on a different app or environment than the credentials.
- **400:** `PAYPAL_WEBHOOK_ID` is not the id of this webhook.
- **503:** a PayPal variable is missing on the server.
- **500:** the app could not reach PayPal. PayPal retries the delivery by itself.

The log line "payment applied from a provider lookup: check webhook delivery" means the return page captured and confirmed the payment, but no webhook did it first. After you change any variable, redeploy.

## Client account notes
- Money settles to the PayPal Business account that owns the app credentials, so this must be the **client's** account.
- Refunds come out of that account's balance. PayPal does not return its fixed processing fee on refunds.
- An approved PayPal order stays capturable for a few hours, but our reservation lasts 30 minutes. If a buyer approves just as the reservation expires, the payment can end up on the "refund required" path. This is intended.
