import { NextResponse } from "next/server";
import { pool } from "@/server/db";
import { logger } from "@/server/logging/logger";

export const dynamic = "force-dynamic";

/** Liveness + DB connectivity check, used by uptime monitor and deploy smoke test. */
export async function GET() {
  try {
    await pool.query("select 1");
    return NextResponse.json({ status: "ok", db: "up", time: new Date().toISOString() });
  } catch (err) {
    logger.error({ err }, "health check: database unreachable");
    return NextResponse.json({ status: "degraded", db: "down" }, { status: 503 });
  }
}
