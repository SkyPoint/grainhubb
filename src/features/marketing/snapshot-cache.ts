import { db } from "@/server/db";
import { logger } from "@/server/logging/logger";
import {
  getMarketplaceSnapshot,
  type MarketplaceSnapshot,
} from "@/server/services/public-marketplace";

/** How long a snapshot is served before a background refresh is started. */
const TTL_MS = 60_000;
/** The first request on a cold server may wait this long for the database before falling back. */
const FIRST_LOAD_TIMEOUT_MS = 4000;

let cached: { at: number; value: MarketplaceSnapshot } | null = null;
let inflight: Promise<MarketplaceSnapshot | null> | null = null;

/** One query at a time per server; failures are logged and never thrown. */
function refresh(): Promise<MarketplaceSnapshot | null> {
  inflight ??= getMarketplaceSnapshot(db)
    .then((value) => {
      cached = { at: Date.now(), value };
      return value;
    })
    .catch((err: unknown) => {
      logger.warn({ err }, "marketing snapshot unavailable; showing example content");
      return null;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

export const previewEnabled = () => process.env.MARKETING_LISTING_PREVIEW !== "off";

/**
 * Served from memory (refreshed in the background) so the homepage never waits on the database
 * after the first load. Returns null when the data is unavailable.
 */
export async function getCachedSnapshot(): Promise<MarketplaceSnapshot | null> {
  if (cached) {
    if (Date.now() - cached.at > TTL_MS) void refresh();
    return cached.value;
  }
  return withTimeout(refresh(), FIRST_LOAD_TIMEOUT_MS);
}

/** Fire-and-forget: fills the cache at server start so the first visitor usually sees real data. */
export function warmSnapshot(): void {
  if (previewEnabled()) void refresh();
}
