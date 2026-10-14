import { afterEach, describe, expect, it, vi } from "vitest";

describe("logger level", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("falls back instead of crashing when LOG_LEVEL is not a real level", async () => {
    vi.stubEnv("LOG_LEVEL", "prod");
    const { logger } = await import("@/server/logging/logger");
    expect(["info", "debug"]).toContain(logger.level);
  });

  it("honours a valid level, case-insensitively", async () => {
    vi.stubEnv("LOG_LEVEL", "WARN");
    const { logger } = await import("@/server/logging/logger");
    expect(logger.level).toBe("warn");
  });
});
