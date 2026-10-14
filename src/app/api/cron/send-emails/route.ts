import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getEnv } from "@/env";
import { db } from "@/server/db";
import { sendMail } from "@/server/integrations/mailer";
import { logger } from "@/server/logging/logger";
import { processOutbox } from "@/server/services/notifications";

export const dynamic = "force-dynamic";

function authorized(request: Request): boolean {
  const expected = Buffer.from(`Bearer ${getEnv().CRON_SECRET}`);
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * cPanel cron, every minute:
 *   curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://grainhubb.com/api/cron/send-emails
 * Overlapping runs are safe: rows are claimed with SKIP LOCKED.
 */
export async function GET(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const result = await processOutbox(db, sendMail);
    if (result.sent + result.failed + result.retried > 0)
      logger.info(result, "email outbox processed");
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    logger.error({ err }, "send-emails cron failed");
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
