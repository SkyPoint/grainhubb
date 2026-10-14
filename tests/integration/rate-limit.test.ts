import { afterAll, describe, expect, it } from "vitest";
import { RateLimiterPostgres, RateLimiterRes } from "rate-limiter-flexible";
import { pool } from "./helpers";

afterAll(() => pool.end());

describe("postgres-backed rate limiting", () => {
  it("works against the migrated rate_limits table and blocks after the budget", async () => {
    const limiter = new RateLimiterPostgres({
      storeClient: pool,
      tableName: "rate_limits",
      tableCreated: true,
      keyPrefix: "test",
      points: 3,
      duration: 60,
    });
    const key = `ip:${Date.now()}`;
    await limiter.consume(key);
    await limiter.consume(key);
    await limiter.consume(key);
    await expect(limiter.consume(key)).rejects.toBeInstanceOf(RateLimiterRes);
  });

  it("shares counters across separate limiter instances (multi-process safe)", async () => {
    const make = () =>
      new RateLimiterPostgres({
        storeClient: pool,
        tableName: "rate_limits",
        tableCreated: true,
        keyPrefix: "shared",
        points: 2,
        duration: 60,
      });
    const key = `u:${Date.now()}`;
    await make().consume(key);
    await make().consume(key);
    await expect(make().consume(key)).rejects.toBeInstanceOf(RateLimiterRes);
  });
});
