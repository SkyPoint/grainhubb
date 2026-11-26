import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../db/schema";
import { DomainError } from "../errors";
import { recordAudit } from "./audit";

type Db = NodePgDatabase<Record<string, unknown>>;

const FEE_KEY = "platform_fee_percent";

export interface PlatformFee {
  percent: number;
  /** False while no admin has set a fee: the built-in default applies. */
  isSet: boolean;
  updatedAt: Date | null;
}

/**
 * The platform fee (percent of the grain total) charged at checkout. Edited by an administrator.
 * `fallbackPercent` is only used until an admin saves a value for the first time.
 */
export async function getPlatformFee(db: Db, fallbackPercent: number): Promise<PlatformFee> {
  const [row] = await db
    .select()
    .from(s.platformSettings)
    .where(eq(s.platformSettings.key, FEE_KEY));
  const parsed = row ? Number(row.value) : NaN;
  if (!row || !Number.isFinite(parsed)) {
    return { percent: fallbackPercent, isSet: false, updatedAt: null };
  }
  return { percent: parsed, isSet: true, updatedAt: row.updatedAt };
}

/**
 * Changes the fee for orders created from now on. Orders already created keep the fee they were
 * created with (it is stored on the order), so a change never alters what a buyer was shown.
 */
export async function setPlatformFee(
  db: Db,
  admin: { id: string },
  percent: number,
): Promise<void> {
  if (!Number.isFinite(percent) || percent <= 0 || percent > 100) {
    throw new DomainError("INVALID_FEE", "The fee must be above 0% and at most 100%");
  }
  if (Math.round(percent * 100) / 100 !== percent) {
    throw new DomainError("INVALID_FEE", "Use at most 2 decimal places");
  }
  const [before] = await db
    .select()
    .from(s.platformSettings)
    .where(eq(s.platformSettings.key, FEE_KEY));
  await db
    .insert(s.platformSettings)
    .values({ key: FEE_KEY, value: String(percent), updatedByUserId: admin.id })
    .onConflictDoUpdate({
      target: s.platformSettings.key,
      set: { value: String(percent), updatedAt: new Date(), updatedByUserId: admin.id },
    });
  await recordAudit(db, {
    actorUserId: admin.id,
    action: "settings.platform_fee_changed",
    entityType: "settings",
    entityId: null,
    metadata: { from: before?.value ?? null, to: String(percent) },
  });
}
