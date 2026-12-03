import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getEnv } from "@/env";
import { sendQueuedEmailsSoon } from "@/server/integrations/mailer";
import { releaseExpiredReservations } from "@/server/jobs/release-expired";
import { logger } from "@/server/logging/logger";

export const dynamic = "force-dynamic";

function authorized(request: Request): boolean {
  const expected = Buffer.from(`Bearer ${getEnv().CRON_SECRET}`);
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Safety net: reservations are normally released when people use the app (release-expired.ts).
 * Vercel Cron calls this once a day (vercel.json); any scheduler can call it more often, e.g.
 *   curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://<host>/api/cron/expire-reservations
 * Safe to run overlapping or repeatedly: expiry is idempotent (see expireReservations).
 */
export async function GET(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    // Same job the app also runs lazily when people use it (see release-expired.ts).
    const result = await releaseExpiredReservations();
    sendQueuedEmailsSoon();
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    logger.error({ err }, "expire-reservations cron failed");
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
