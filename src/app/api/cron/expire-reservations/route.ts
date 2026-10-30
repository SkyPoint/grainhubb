import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getEnv } from "@/env";
import { db } from "@/server/db";
import { sendQueuedEmailsSoon } from "@/server/integrations/mailer";
import { getPaymentProvider } from "@/server/integrations/payment";
import { logger } from "@/server/logging/logger";
import { expireReservations } from "@/server/services/orders";
import { reconcileExpiringPayments } from "@/server/services/payments";

export const dynamic = "force-dynamic";

function authorized(request: Request): boolean {
  const expected = Buffer.from(`Bearer ${getEnv().CRON_SECRET}`);
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Called by a cPanel cron job every minute, e.g.
 *   curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://grainhubb.com/api/cron/expire-reservations
 * Safe to run overlapping or repeatedly: expiry is idempotent (see expireReservations).
 */
export async function GET(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    // Before releasing stock, make sure none of those orders was actually paid (missed webhook).
    let paidLate = 0;
    try {
      paidLate = await reconcileExpiringPayments(db, getPaymentProvider());
    } catch (err) {
      logger.error({ err }, "payment lookup before expiry failed");
    }
    const result = await expireReservations(db);
    sendQueuedEmailsSoon();
    if (result.expired > 0) logger.info(result, "expired reservations released");
    return NextResponse.json({ ok: true, ...result, paidLate });
  } catch (err) {
    logger.error({ err }, "expire-reservations cron failed");
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
