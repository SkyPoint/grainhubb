import "server-only";
import { getEnv } from "@/env";
import { MockPaymentProvider } from "./mock";
import { PayPalPaymentProvider } from "./paypal";
import type { PaymentProvider } from "./types";

export * from "./types";

/** One instance per server process, so PayPal's access token is reused between requests. */
let paypal: { key: string; provider: PayPalPaymentProvider } | null = null;

/**
 * Chooses the configured provider. Adding another processor means adding a class that implements
 * PaymentProvider and one more case here: nothing else in the app changes.
 */
export function getPaymentProvider(): PaymentProvider {
  const env = getEnv();
  switch (env.PAYMENT_PROVIDER) {
    case "mock": {
      if (env.NODE_ENV === "production" && env.PAYMENT_ALLOW_MOCK_IN_PRODUCTION !== "1") {
        throw new Error("The mock payment provider is disabled in production");
      }
      if (!env.PAYMENT_PROVIDER_WEBHOOK_SECRET) {
        throw new Error("PAYMENT_PROVIDER_WEBHOOK_SECRET is required");
      }
      return new MockPaymentProvider(env.APP_URL, env.PAYMENT_PROVIDER_WEBHOOK_SECRET);
    }
    case "paypal": {
      const missing = (
        [
          ["PAYPAL_CLIENT_ID", env.PAYPAL_CLIENT_ID],
          ["PAYPAL_CLIENT_SECRET", env.PAYPAL_CLIENT_SECRET],
          ["PAYPAL_WEBHOOK_ID", env.PAYPAL_WEBHOOK_ID],
        ] as const
      )
        .filter(([, v]) => !v)
        .map(([k]) => k);
      if (missing.length) throw new Error(`${missing.join(", ")} required for PayPal`);
      if (env.NODE_ENV === "production" && env.PAYPAL_ENVIRONMENT === "sandbox") {
        // Not fatal (a staging site may legitimately use the sandbox) but must never go unnoticed.
        console.warn("PayPal is running against the SANDBOX in production");
      }
      const config = {
        clientId: env.PAYPAL_CLIENT_ID!,
        clientSecret: env.PAYPAL_CLIENT_SECRET!,
        webhookId: env.PAYPAL_WEBHOOK_ID!,
        environment: env.PAYPAL_ENVIRONMENT,
      };
      const key = JSON.stringify(config);
      if (paypal?.key !== key) paypal = { key, provider: new PayPalPaymentProvider(config) };
      return paypal.provider;
    }
    default:
      throw new Error(`Payment provider "${env.PAYMENT_PROVIDER}" is not configured yet`);
  }
}
