import { describe, it, expect, beforeEach, vi } from "vitest";

describe("getEnv", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("accepts a valid configuration and applies defaults", async () => {
    vi.stubEnv("AUTH_SECRET", "a-sufficiently-long-secret");
    vi.stubEnv("DATABASE_URL", "postgres://u:p@localhost:5432/db");
    vi.stubEnv("CRON_SECRET", "cron-secret-123");
    const { getEnv } = await import("@/env");
    const env = getEnv();
    expect(env.RESERVATION_EXPIRY_MINUTES).toBe(30);
    expect(env.PLATFORM_FEE_PERCENT).toBe(0);
  });

  it("lists every invalid variable", async () => {
    vi.stubEnv("AUTH_SECRET", "short");
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("CRON_SECRET", "x");
    const { getEnv } = await import("@/env");
    expect(() => getEnv()).toThrowError(/AUTH_SECRET[\s\S]*DATABASE_URL/);
  });
});
