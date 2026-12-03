import { and, desc, eq, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { randomInt } from "node:crypto";
import * as s from "../db/schema";
import { DomainError } from "../errors";
import { recordAudit } from "./audit";
import { notify, userIdForProfile } from "./notifications";
import { sampleKitsEnabled } from "./settings";
import type { SampleResultKind, SampleStatus } from "@/lib/constants/enums";

type Db = NodePgDatabase<Record<string, unknown>>;
export type SampleRow = typeof s.sampleSubmissions.$inferSelect;

/** No 0/O/1/I/L so a code read off a bag label is never ambiguous. */
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export function newSampleCode(): string {
  let c = "";
  for (let i = 0; i < 8; i++) c += ALPHABET[randomInt(ALPHABET.length)];
  return `GHS-${c}`;
}

const NEXT: Record<SampleStatus, SampleStatus[]> = {
  REQUESTED: ["SHIPPED", "RECEIVED", "REJECTED"],
  SHIPPED: ["RECEIVED", "REJECTED"],
  RECEIVED: ["TESTED", "REJECTED"],
  TESTED: ["PUBLISHED", "RECEIVED", "REJECTED"],
  PUBLISHED: [],
  REJECTED: [],
};
export const canMoveSample = (from: SampleStatus, to: SampleStatus) => NEXT[from].includes(to);

/** Sample kits can be switched off by an administrator (Settings); off by default. */
async function assertSampleKitsEnabled(db: Db): Promise<void> {
  if (!(await sampleKitsEnabled(db))) {
    throw new DomainError("FEATURE_DISABLED", "Sample kits are not available right now");
  }
}

/** A farmer asks for a kit for one of their own listings. */
export async function requestSample(
  db: Db,
  farmerProfileId: string,
  listingId: string,
): Promise<SampleRow> {
  await assertSampleKitsEnabled(db);
  const [listing] = await db
    .select()
    .from(s.listings)
    .where(and(eq(s.listings.id, listingId), eq(s.listings.farmerProfileId, farmerProfileId)));
  if (!listing) throw new DomainError("NOT_FOUND", "Listing not found");
  if (listing.status === "CANCELLED" || listing.status === "SOLD") {
    throw new DomainError("NOT_ELIGIBLE", "This listing is closed");
  }
  const [open] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(s.sampleSubmissions)
    .where(
      and(
        eq(s.sampleSubmissions.listingId, listingId),
        sql`${s.sampleSubmissions.status} in ('REQUESTED','SHIPPED','RECEIVED','TESTED')`,
      ),
    );
  if (open.n > 0) {
    throw new DomainError("SAMPLE_IN_PROGRESS", "A sample for this listing is already in progress");
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const [row] = await db
        .insert(s.sampleSubmissions)
        .values({
          sampleCode: newSampleCode(),
          farmerProfileId,
          listingId,
          commodityType: listing.commodityType,
        })
        .returning();
      return row;
    } catch (err) {
      const code = (err as { cause?: { code?: string } }).cause?.code;
      if (code !== "23505") throw err;
    }
  }
  throw new DomainError("CODE_COLLISION", "Could not create a sample code, please try again");
}

/** Farmer: records that the kit was posted (with the carrier's tracking number). */
export async function markSampleShipped(
  db: Db,
  farmerProfileId: string,
  sampleId: string,
  trackingNumber?: string,
): Promise<void> {
  await assertSampleKitsEnabled(db);
  const [row] = await db
    .select()
    .from(s.sampleSubmissions)
    .where(
      and(
        eq(s.sampleSubmissions.id, sampleId),
        eq(s.sampleSubmissions.farmerProfileId, farmerProfileId),
      ),
    );
  if (!row) throw new DomainError("NOT_FOUND", "Sample not found");
  if (!canMoveSample(row.status, "SHIPPED")) {
    throw new DomainError("BAD_STATE", "This sample can no longer be marked as shipped");
  }
  await db
    .update(s.sampleSubmissions)
    .set({ status: "SHIPPED", shippedAt: new Date(), trackingNumber: trackingNumber ?? null })
    .where(eq(s.sampleSubmissions.id, sampleId));
}

export async function getFarmerSamples(db: Db, farmerProfileId: string) {
  return db
    .select({
      sample: s.sampleSubmissions,
      location: s.listings.location,
      grade: s.listings.gradeQuality,
    })
    .from(s.sampleSubmissions)
    .innerJoin(s.listings, eq(s.listings.id, s.sampleSubmissions.listingId))
    .where(eq(s.sampleSubmissions.farmerProfileId, farmerProfileId))
    .orderBy(desc(s.sampleSubmissions.createdAt));
}

/** Own sample by code (the QR target for the farmer); null when it is somebody else's. */
export async function getFarmerSampleByCode(db: Db, farmerProfileId: string, code: string) {
  const [row] = await db
    .select({
      sample: s.sampleSubmissions,
      grade: s.listings.gradeQuality,
      location: s.listings.location,
      farmName: s.farmerProfiles.farmName,
      fullName: s.farmerProfiles.fullName,
    })
    .from(s.sampleSubmissions)
    .innerJoin(s.listings, eq(s.listings.id, s.sampleSubmissions.listingId))
    .innerJoin(s.farmerProfiles, eq(s.farmerProfiles.id, s.sampleSubmissions.farmerProfileId))
    .where(
      and(
        eq(s.sampleSubmissions.sampleCode, code),
        eq(s.sampleSubmissions.farmerProfileId, farmerProfileId),
      ),
    );
  return row ?? null;
}

// ------------------------------------------------------------------ administrator

export interface AdminSampleRow {
  sample: SampleRow;
  farmerName: string;
  location: string;
}

export async function listSamples(db: Db, status?: SampleStatus): Promise<AdminSampleRow[]> {
  const rows = await db
    .select({
      sample: s.sampleSubmissions,
      farmName: s.farmerProfiles.farmName,
      fullName: s.farmerProfiles.fullName,
      location: s.listings.location,
    })
    .from(s.sampleSubmissions)
    .innerJoin(s.farmerProfiles, eq(s.farmerProfiles.id, s.sampleSubmissions.farmerProfileId))
    .innerJoin(s.listings, eq(s.listings.id, s.sampleSubmissions.listingId))
    .where(status ? eq(s.sampleSubmissions.status, status) : undefined)
    .orderBy(desc(s.sampleSubmissions.createdAt))
    .limit(200);
  return rows.map((r) => ({
    sample: r.sample,
    farmerName: r.farmName || r.fullName,
    location: r.location,
  }));
}

export async function getSampleByCode(db: Db, code: string) {
  const [row] = await db
    .select({
      sample: s.sampleSubmissions,
      farmName: s.farmerProfiles.farmName,
      fullName: s.farmerProfiles.fullName,
    })
    .from(s.sampleSubmissions)
    .innerJoin(s.farmerProfiles, eq(s.farmerProfiles.id, s.sampleSubmissions.farmerProfileId))
    .where(eq(s.sampleSubmissions.sampleCode, code));
  return row ?? null;
}

export interface SampleResultInput {
  kind: SampleResultKind;
  laboratory?: string;
  testWeight?: number;
  moisturePct?: number;
  proteinPct?: number;
  dockagePct?: number;
  note?: string;
}

const n2 = (v: number | undefined) => (v === undefined ? null : v.toFixed(2));

/** Moves a sample forward; RECEIVED -> TESTED records the lab results (not yet public). */
export async function advanceSample(
  db: Db,
  admin: { id: string },
  sampleId: string,
  to: SampleStatus,
  result?: SampleResultInput,
): Promise<void> {
  await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(s.sampleSubmissions)
      .where(eq(s.sampleSubmissions.id, sampleId))
      .for("update");
    if (!row) throw new DomainError("NOT_FOUND", "Sample not found");
    if (!canMoveSample(row.status, to)) {
      throw new DomainError(
        "BAD_STATE",
        `A ${row.status.toLowerCase()} sample cannot become ${to.toLowerCase()}`,
      );
    }
    const now = new Date();
    const patch: Partial<typeof s.sampleSubmissions.$inferInsert> = {
      status: to,
      handledByUserId: admin.id,
    };
    if (to === "RECEIVED") patch.receivedAt = now;
    if (to === "TESTED") {
      if (!result) throw new DomainError("RESULTS_REQUIRED", "Enter the test results");
      const any = [
        result.testWeight,
        result.moisturePct,
        result.proteinPct,
        result.dockagePct,
      ].some((v) => v !== undefined);
      if (!any) throw new DomainError("RESULTS_REQUIRED", "Enter at least one result");
      Object.assign(patch, {
        testedAt: now,
        resultKind: result.kind,
        laboratory: result.laboratory ?? null,
        testWeight: n2(result.testWeight),
        moisturePct: n2(result.moisturePct),
        proteinPct: n2(result.proteinPct),
        dockagePct: n2(result.dockagePct),
        resultNote: result.note ?? null,
      });
    }
    if (to === "PUBLISHED") {
      // Reviewed and approved: the results become the listing's specs with their confirmed status.
      patch.publishedAt = now;
      await tx
        .update(s.listings)
        .set({
          testWeight: row.testWeight,
          moisturePct: row.moisturePct,
          proteinPct: row.proteinPct,
          dockagePct: row.dockagePct,
          specStatus:
            row.resultKind === "OFFICIALLY_INSPECTED" ? "OFFICIALLY_INSPECTED" : "SAMPLE_TESTED",
          specVerifiedAt: now,
          specVerificationNote: [row.laboratory, row.resultNote, `Sample ${row.sampleCode}`]
            .filter(Boolean)
            .join(" - "),
        })
        .where(eq(s.listings.id, row.listingId));
    }
    await tx.update(s.sampleSubmissions).set(patch).where(eq(s.sampleSubmissions.id, sampleId));
    await recordAudit(tx, {
      actorUserId: admin.id,
      action: `admin.sample_${to.toLowerCase()}`,
      entityType: "sample",
      entityId: sampleId,
      metadata: { code: row.sampleCode },
    });
    if (to === "RECEIVED" || to === "PUBLISHED" || to === "REJECTED") {
      const userId = await userIdForProfile(tx, "FARMER", row.farmerProfileId);
      if (userId) {
        await notify(tx, {
          userId,
          type: `SAMPLE_${to}`,
          title:
            to === "RECEIVED"
              ? `Sample ${row.sampleCode} received`
              : to === "PUBLISHED"
                ? `Results posted for sample ${row.sampleCode}`
                : `Sample ${row.sampleCode} could not be used`,
          body: to === "PUBLISHED" ? "The results are now on your listing." : undefined,
          entityType: "sample",
          entityId: sampleId,
        });
      }
    }
  });
}
