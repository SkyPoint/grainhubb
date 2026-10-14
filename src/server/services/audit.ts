import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { auditEvents } from "../db/schema";
import { logger } from "../logging/logger";

type Db = Pick<NodePgDatabase<Record<string, unknown>>, "insert">;

/** Records a security/business event. Never pass secrets, tokens or passwords in metadata. */
export async function recordAudit(
  db: Db,
  event: {
    actorUserId?: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  try {
    await db.insert(auditEvents).values({
      actorUserId: event.actorUserId ?? null,
      action: event.action,
      entityType: event.entityType,
      entityId: event.entityId ?? null,
      metadata: event.metadata,
    });
  } catch (err) {
    // Auditing must never break the user's request.
    logger.error({ err, action: event.action }, "failed to write audit event");
  }
}
