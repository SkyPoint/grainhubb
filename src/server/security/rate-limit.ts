import { RateLimiterPostgres, RateLimiterRes } from "rate-limiter-flexible";
import { headers } from "next/headers";
import { pool } from "../db";
import { RateLimitError } from "../errors";

/**
 * Postgres-backed limiter: counters are shared across every Passenger worker process
 * (an in-memory limiter would be bypassed by multi-process hosting).
 */
const POLICIES = {
  login: { points: 10, duration: 15 * 60 },
  register: { points: 8, duration: 60 * 60 },
  /** Reset-link requests and attempts: stops mail flooding and token guessing. */
  passwordReset: { points: 5, duration: 15 * 60 },
  /** Sending and checking sign-in codes. */
  otp: { points: 10, duration: 15 * 60 },
  /** Generic authenticated mutation guard. */
  mutation: { points: 120, duration: 60 },
  /** Offers / bids / checkout style actions. */
  sensitive: { points: 30, duration: 60 },
  webhook: { points: 300, duration: 60 },
} as const;

export type RateLimitPolicy = keyof typeof POLICIES;

const globalForLimiters = globalThis as unknown as {
  __limiters?: Partial<Record<RateLimitPolicy, RateLimiterPostgres>>;
};

function limiterFor(policy: RateLimitPolicy): RateLimiterPostgres {
  const cache = (globalForLimiters.__limiters ??= {});
  return (cache[policy] ??= new RateLimiterPostgres({
    storeClient: pool,
    tableName: "rate_limits",
    tableCreated: true,
    keyPrefix: policy,
    ...POLICIES[policy],
  }));
}

export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
}

/** Throws RateLimitError when the key exceeded its policy. Disabled by RATE_LIMIT_DISABLED=1. */
export async function enforceRateLimit(policy: RateLimitPolicy, key: string): Promise<void> {
  if (process.env.RATE_LIMIT_DISABLED === "1") return;
  try {
    await limiterFor(policy).consume(key);
  } catch (err) {
    if (err instanceof RateLimiterRes) throw new RateLimitError(Math.ceil(err.msBeforeNext / 1000));
    throw err;
  }
}

/** Test/maintenance helper: clears counters for a key. */
export async function resetRateLimit(policy: RateLimitPolicy, key: string): Promise<void> {
  await limiterFor(policy).delete(key);
}
