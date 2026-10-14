import "server-only";
import { getEnv } from "@/env";
import Stripe from "stripe";
import { MockPaymentProvider } from "./mock";
import { StripePaymentProvider } from "./stripe";
import type { PaymentProvider } from "./types";

export * from "./types";

/**
 * Chooses the configured provider. Adding Stripe (or any processor) means adding a class that
 * implements PaymentProvider and one more case here: nothing else in the app changes.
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
    case "stripe": {
      const key = env.PAYMENT_PROVIDER_SECRET_KEY || env.STRIPE_SECRET_KEY;
      if (!key) throw new Error("PAYMENT_PROVIDER_SECRET_KEY (Stripe secret key) is required");
      if (!env.PAYMENT_PROVIDER_WEBHOOK_SECRET) {
        throw new Error(
          "PAYMENT_PROVIDER_WEBHOOK_SECRET (Stripe whsec_ signing secret) is required",
        );
      }
      if (env.NODE_ENV === "production" && key.startsWith("sk_test_")) {
        // Not fatal (a staging site may legitimately use test mode) but must never go unnoticed.
        console.warn("Stripe is running with a TEST key in production");
      }
      return new StripePaymentProvider(
        new Stripe(key, { maxNetworkRetries: 2, timeout: 20_000 }),
        env.PAYMENT_PROVIDER_WEBHOOK_SECRET,
      );
    }
    default:
      throw new Error(`Payment provider "${env.PAYMENT_PROVIDER}" is not configured yet`);
  }
}
