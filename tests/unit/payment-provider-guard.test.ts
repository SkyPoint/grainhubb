import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const base = {
  AUTH_SECRET: "a-sufficiently-long-secret",
  DATABASE_URL: "postgres://u:p@localhost:5432/db",
  CRON_SECRET: "cron-secret-123",
  APP_URL: "http://localhost:3000",
  PAYMENT_PROVIDER: "mock",
  PAYMENT_PROVIDER_WEBHOOK_SECRET: "whsec_test",
};

function setEnv(extra: Record<string, string>) {
  for (const [k, v] of Object.entries({ ...base, ...extra })) vi.stubEnv(k, v);
}

describe("getPaymentProvider", () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.unstubAllEnvs());

  it("returns the mock provider in development", async () => {
    setEnv({ NODE_ENV: "development" });
    const { getPaymentProvider } = await import("@/server/integrations/payment");
    expect(getPaymentProvider().name).toBe("mock");
  });

  it("REFUSES the mock provider in production unless explicitly allowed", async () => {
    setEnv({ NODE_ENV: "production" });
    const { getPaymentProvider } = await import("@/server/integrations/payment");
    expect(() => getPaymentProvider()).toThrowError(/disabled in production/);
  });

  it("allows the mock in production only with the explicit latch", async () => {
    setEnv({ NODE_ENV: "production", PAYMENT_ALLOW_MOCK_IN_PRODUCTION: "1" });
    const { getPaymentProvider } = await import("@/server/integrations/payment");
    expect(getPaymentProvider().name).toBe("mock");
  });

  it("requires a webhook secret", async () => {
    setEnv({ NODE_ENV: "development", PAYMENT_PROVIDER_WEBHOOK_SECRET: "" });
    const { getPaymentProvider } = await import("@/server/integrations/payment");
    expect(() => getPaymentProvider()).toThrowError(/WEBHOOK_SECRET/);
  });

  it("fails loudly for an unknown provider", async () => {
    setEnv({ NODE_ENV: "development", PAYMENT_PROVIDER: "stripe" });
    const { getPaymentProvider } = await import("@/server/integrations/payment");
    expect(() => getPaymentProvider()).toThrowError(/not configured/);
  });

  it("paypal names every missing credential", async () => {
    setEnv({ NODE_ENV: "development", PAYMENT_PROVIDER: "paypal" });
    const { getPaymentProvider } = await import("@/server/integrations/payment");
    expect(() => getPaymentProvider()).toThrowError(
      /PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET, PAYPAL_WEBHOOK_ID/,
    );
  });

  it("paypal is built once its credentials and webhook id are present", async () => {
    setEnv({
      NODE_ENV: "development",
      PAYMENT_PROVIDER: "paypal",
      PAYPAL_CLIENT_ID: "client",
      PAYPAL_CLIENT_SECRET: "secret",
      PAYPAL_WEBHOOK_ID: "WH-1",
    });
    const { getPaymentProvider } = await import("@/server/integrations/payment");
    expect(getPaymentProvider().name).toBe("paypal");
    // one instance per process, so the access token is reused
    expect(getPaymentProvider()).toBe(getPaymentProvider());
  });
});
