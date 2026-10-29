import { and, asc, desc, eq, inArray, like } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../db/schema";
import { DomainError } from "../errors";
import { reconcileListing, type Reconciliation } from "../services/inventory";
import { createListing } from "../services/listings";
import {
  directPurchase,
  expireReservations,
  finalizeOrderPaid,
  type PurchaseOptions,
} from "../services/orders";
import { Tracer, type TraceStep } from "../services/trace";
import { unsafePurchase } from "./unsafe";

type Db = NodePgDatabase<Record<string, unknown>>;

/** Everything the lab creates is named so it can be found and wiped in one click. */
export const LAB_PREFIX = "LAB ";
const LAB_BUYER_DOMAIN = "@lab.local";
const FARMER_EMAIL = "farmer@grainhubb.local";

// ------------------------------------------------------------------ sandbox

async function demoFarmerProfileId(db: Db): Promise<string> {
  const [row] = await db
    .select({ id: s.farmerProfiles.id })
    .from(s.farmerProfiles)
    .innerJoin(s.users, eq(s.farmerProfiles.userId, s.users.id))
    .where(eq(s.users.email, FARMER_EMAIL));
  if (row) return row.id;
  const [any] = await db.select({ id: s.farmerProfiles.id }).from(s.farmerProfiles).limit(1);
  if (!any) throw new DomainError("NO_FARMER", "Run `npm run db:seed` first (no farmer exists)");
  return any.id;
}

export async function createSandboxListing(db: Db, totalBushels: number, price: number) {
  const farmerProfileId = await demoFarmerProfileId(db);
  return createListing(
    db,
    farmerProfileId,
    {
      commodityType: `${LAB_PREFIX}Corn ${new Date().toISOString().slice(11, 19)}`,
      gradeQuality: "Sandbox",
      totalQuantity: totalBushels,
      askingPricePerBushel: price,
      location: "Lab, IA",
      pickupAvailability: "Never (sandbox)",
      notes: "Created by the Inventory Lab. Safe to delete.",
    },
    { requireApproval: false },
  );
}

export async function listSandboxListings(db: Db) {
  return db
    .select({
      id: s.listings.id,
      commodityType: s.listings.commodityType,
      totalQuantity: s.listings.totalQuantity,
      status: s.listings.status,
    })
    .from(s.listings)
    .where(like(s.listings.commodityType, `${LAB_PREFIX}%`))
    .orderBy(desc(s.listings.createdAt))
    .limit(30);
}

async function assertSandbox(db: Db, listingId: string) {
  const [l] = await db.select().from(s.listings).where(eq(s.listings.id, listingId));
  if (!l || !l.commodityType.startsWith(LAB_PREFIX)) {
    throw new DomainError("NOT_SANDBOX", "The lab only operates on its own sandbox listings");
  }
  return l;
}

/** Lab buyers cannot sign in (their password hash is not a valid scrypt string). */
async function labBuyers(db: Db, count: number) {
  const out: { profileId: string; userId: string; label: string }[] = [];
  for (let i = 1; i <= count; i++) {
    const email = `buyer${i}${LAB_BUYER_DOMAIN}`;
    let [user] = await db.select().from(s.users).where(eq(s.users.email, email));
    if (!user) {
      [user] = await db
        .insert(s.users)
        .values({ email, passwordHash: "lab-no-login", role: "BUYER" })
        .returning();
      await db
        .insert(s.buyerProfiles)
        .values({ userId: user.id, fullName: `Lab Buyer ${i}`, phone: "000-000-0000" });
    }
    const [profile] = await db
      .select()
      .from(s.buyerProfiles)
      .where(eq(s.buyerProfiles.userId, user.id));
    out.push({ profileId: profile.id, userId: user.id, label: `Buyer ${i}` });
  }
  return out;
}

// ------------------------------------------------------------------ snapshot

export interface LabSnapshot {
  listing: typeof s.listings.$inferSelect;
  reconciliation: Reconciliation;
  reservations: (typeof s.inventoryReservations.$inferSelect & { buyer: string })[];
  orders: (typeof s.orders.$inferSelect & { buyer: string })[];
  events: {
    id: string;
    orderNumber: number | null;
    type: string;
    createdAt: Date;
    metadata: Record<string, unknown> | null;
  }[];
}

export async function getLabSnapshot(db: Db, listingId: string): Promise<LabSnapshot> {
  const listing = await assertSandbox(db, listingId);
  const [reconciliation, reservations, orders, events] = await Promise.all([
    reconcileListing(db, listingId),
    db
      .select({ r: s.inventoryReservations, buyer: s.buyerProfiles.fullName })
      .from(s.inventoryReservations)
      .innerJoin(s.buyerProfiles, eq(s.inventoryReservations.buyerProfileId, s.buyerProfiles.id))
      .where(eq(s.inventoryReservations.listingId, listingId))
      .orderBy(asc(s.inventoryReservations.createdAt))
      .limit(60),
    db
      .select({ o: s.orders, buyer: s.buyerProfiles.fullName })
      .from(s.orders)
      .innerJoin(s.buyerProfiles, eq(s.orders.buyerProfileId, s.buyerProfiles.id))
      .where(eq(s.orders.listingId, listingId))
      .orderBy(asc(s.orders.createdAt))
      .limit(60),
    db
      .select({
        id: s.orderEvents.id,
        orderNumber: s.orders.orderNumber,
        type: s.orderEvents.type,
        createdAt: s.orderEvents.createdAt,
        metadata: s.orderEvents.metadata,
      })
      .from(s.orderEvents)
      .innerJoin(s.orders, eq(s.orderEvents.orderId, s.orders.id))
      .where(eq(s.orders.listingId, listingId))
      .orderBy(desc(s.orderEvents.createdAt), desc(s.orderEvents.id))
      .limit(40),
  ]);
  return {
    listing,
    reconciliation,
    reservations: reservations.map((x) => ({ ...x.r, buyer: x.buyer })),
    orders: orders.map((x) => ({ ...x.o, buyer: x.buyer })),
    events,
  };
}

// ------------------------------------------------------------------ experiments

export interface RaceAttempt {
  buyer: string;
  ok: boolean;
  ms: number;
  code?: string;
}

export interface RaceResult {
  mode: "SAFE" | "UNSAFE";
  attempts: RaceAttempt[];
  wins: number;
  losses: number;
  /** Trace of one winning attempt (shows lock + commit). */
  winTrace: TraceStep[];
  /** Trace of one rejected attempt (SAFE mode: waited on the lock, then saw fresh stock). */
  lossTrace: TraceStep[];
  totalMs: number;
}

/** Fires `buyers` purchases of `quantityEach` at the same instant against one listing. */
export async function runRace(
  db: Db,
  input: {
    listingId: string;
    buyers: number;
    quantityEach: number;
    mode: "SAFE" | "UNSAFE";
    delayMs: number;
  },
  opts: PurchaseOptions,
): Promise<RaceResult> {
  await assertSandbox(db, input.listingId);
  const buyers = await labBuyers(db, input.buyers);
  const started = performance.now();

  const runs = await Promise.all(
    buyers.map(async (b) => {
      const tracer = new Tracer();
      const t0 = performance.now();
      try {
        if (input.mode === "SAFE") {
          await directPurchase(db, b, input.listingId, input.quantityEach, opts, tracer);
        } else {
          await unsafePurchase(
            db,
            b,
            input.listingId,
            input.quantityEach,
            opts,
            input.delayMs,
            tracer,
          );
        }
        return {
          buyer: b.label,
          ok: true,
          ms: Math.round(performance.now() - t0),
          tracer,
        } as const;
      } catch (err) {
        const code = err instanceof DomainError ? err.code : "ERROR";
        return {
          buyer: b.label,
          ok: false,
          ms: Math.round(performance.now() - t0),
          code,
          tracer,
        } as const;
      }
    }),
  );

  const win = runs.find((r) => r.ok);
  const loss = runs.find((r) => !r.ok);
  return {
    mode: input.mode,
    attempts: runs.map(({ buyer, ok, ms, ...rest }) => ({
      buyer,
      ok,
      ms,
      code: "code" in rest ? (rest as { code?: string }).code : undefined,
    })),
    wins: runs.filter((r) => r.ok).length,
    losses: runs.filter((r) => !r.ok).length,
    winTrace: win?.tracer.steps ?? [],
    lossTrace: loss?.tracer.steps ?? [],
    totalMs: Math.round(performance.now() - started),
  };
}

/** One purchase with a full step-by-step trace ("what exactly does the backend do?"). */
export async function explainPurchase(
  db: Db,
  listingId: string,
  quantity: number,
  opts: PurchaseOptions,
) {
  await assertSandbox(db, listingId);
  const [buyer] = await labBuyers(db, 1);
  const tracer = new Tracer();
  try {
    await directPurchase(db, buyer, listingId, quantity, opts, tracer);
  } catch (err) {
    tracer.step("result", `Rejected: ${err instanceof Error ? err.message : "error"}`);
  }
  return tracer.steps;
}

/** Time-travel: backdate every ACTIVE reservation, then run the real expiry job with a trace. */
export async function expireNow(db: Db, listingId: string) {
  await assertSandbox(db, listingId);
  const past = new Date(Date.now() - 60_000);
  await db
    .update(s.inventoryReservations)
    .set({ expiresAt: past })
    .where(
      and(
        eq(s.inventoryReservations.listingId, listingId),
        eq(s.inventoryReservations.status, "ACTIVE"),
      ),
    );
  const tracer = new Tracer();
  tracer.step(
    "rule",
    "Backdated all ACTIVE reservations of this listing to 1 minute ago (time travel)",
  );
  const result = await expireReservations(db, { listingId }, tracer);
  tracer.step("result", `Job finished: ${result.expired} released, ${result.skipped} skipped`);
  return tracer.steps;
}

/**
 * DEV ONLY stand-in for the payment webhook: runs the real finalizeOrderPaid twice in a row to
 * demonstrate idempotency (the second call must change nothing). Phase 6 wires the real webhook.
 */
export async function simulatePaymentTwice(db: Db, orderId: string) {
  const [order] = await db.select().from(s.orders).where(eq(s.orders.id, orderId));
  if (!order) throw new DomainError("NOT_FOUND", "Order not found");
  await assertSandbox(db, order.listingId);
  const tracer = new Tracer();
  tracer.step("rule", "=== Webhook delivery #1 ===");
  const first = await finalizeOrderPaid(
    db,
    orderId,
    { providerReference: "lab_demo_evt_1" },
    tracer,
  );
  tracer.step("result", `delivery #1 applied = ${first.applied}`);
  tracer.step("rule", "=== Webhook delivery #2 (provider retries the same event) ===");
  const second = await finalizeOrderPaid(
    db,
    orderId,
    { providerReference: "lab_demo_evt_1" },
    tracer,
  );
  tracer.step("result", `delivery #2 applied = ${second.applied}  (stock must not change twice)`);
  return tracer.steps;
}

/** Deletes every lab listing and everything hanging off it, plus the lab buyers. */
export async function cleanupLab(db: Db) {
  const listings = await db
    .select({ id: s.listings.id })
    .from(s.listings)
    .where(like(s.listings.commodityType, `${LAB_PREFIX}%`));
  const ids = listings.map((l) => l.id);
  if (ids.length) {
    await db.transaction(async (tx) => {
      await tx
        .delete(s.inventoryReservations)
        .where(inArray(s.inventoryReservations.listingId, ids));
      await tx
        .delete(s.paymentAttempts)
        .where(
          inArray(
            s.paymentAttempts.orderId,
            tx.select({ id: s.orders.id }).from(s.orders).where(inArray(s.orders.listingId, ids)),
          ),
        );
      // orders and bids reference each other: unlink, then bids, then orders
      await tx
        .update(s.orders)
        .set({ selectedTransportationBidId: null })
        .where(inArray(s.orders.listingId, ids));
      await tx.delete(s.transportationBids).where(inArray(s.transportationBids.listingId, ids));
      await tx.delete(s.orders).where(inArray(s.orders.listingId, ids)); // events cascade
      await tx.delete(s.offers).where(inArray(s.offers.listingId, ids));
      await tx.delete(s.listings).where(inArray(s.listings.id, ids));
    });
  }
  const removed = await db
    .delete(s.users)
    .where(like(s.users.email, `%${LAB_BUYER_DOMAIN}`))
    .returning({ id: s.users.id })
    .catch(() => []);
  return { listings: ids.length, buyers: removed.length };
}
