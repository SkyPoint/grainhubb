import "server-only";
import { cache } from "react";
import type { MarketplaceSnapshot } from "@/server/services/public-marketplace";
import { getCachedSnapshot, previewEnabled } from "./snapshot-cache";

/**
 * Real marketplace data for the homepage, shared by every section within one request. Returns null
 * when the preview is switched off (MARKETING_LISTING_PREVIEW=off) or the data is unavailable, so
 * callers show clearly labelled example content instead.
 */
export const loadSnapshot = cache(async (): Promise<MarketplaceSnapshot | null> =>
  previewEnabled() ? getCachedSnapshot() : null,
);
