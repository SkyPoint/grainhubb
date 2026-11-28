import { afterAll, describe, expect, it } from "vitest";
import { NO_FEES } from "@/lib/domain/pricing";
import { eq } from "drizzle-orm";
import * as s from "@/server/db/schema";
import {
  cleanupLab,
  createSandboxListing,
  expireNow,
  explainPurchase,
  getLabSnapshot,
  runRace,
  simulatePaymentTwice,
} from "@/server/lab/lab";
import type { PurchaseOptions } from "@/server/services/orders";
import { db, makeFarmer, pool } from "./helpers";

afterAll(async () => {
  await cleanupLab(db);
  await pool.end();
});

const OPTS: PurchaseOptions = { reservationMinutes: 30, fees: NO_FEES };

describe("Inventory Lab", () => {
  it("SAFE race: 20 buyers x 100 bu on 1000 bu -> exactly 10 win and the ledger reconciles", async () => {
    await makeFarmer();
    const l = await createSandboxListing(db, 1000, 5);
    const race = await runRace(
      db,
      { listingId: l.id, buyers: 20, quantityEach: 100, mode: "SAFE", delayMs: 0 },
      OPTS,
    );
    expect(race.wins).toBe(10);
    expect(race.losses).toBe(10);
    const snap = await getLabSnapshot(db, l.id);
    expect(snap.reconciliation.ok).toBe(true);
    expect(snap.listing.availableQuantity).toBe("0.000");
    // Traces exist for teaching: the winner locked the row, the loser waited and saw fresh stock.
    expect(race.winTrace.some((x) => x.message.includes("FOR UPDATE"))).toBe(true);
    expect(race.lossTrace.length).toBeGreaterThan(0);
    expect(
      race.attempts
        .filter((a) => !a.ok)
        .every((a) => a.code === "INSUFFICIENT_QUANTITY" || a.code === "LISTING_UNAVAILABLE"),
    ).toBe(true);
  });

  it("UNSAFE race really oversells: orders exceed stock and the reconciliation report catches it", async () => {
    const l = await createSandboxListing(db, 100, 5);
    const race = await runRace(
      db,
      { listingId: l.id, buyers: 10, quantityEach: 50, mode: "UNSAFE", delayMs: 60 },
      OPTS,
    );
    // 100 bushels exist, each buyer wants 50: only 2 can be legitimate. The bug lets (almost) all through.
    expect(race.wins).toBeGreaterThan(2);
    const snap = await getLabSnapshot(db, l.id);
    expect(snap.reconciliation.ok).toBe(false);
    expect(snap.reconciliation.reservedMatchesLedger).toBe(false);
    const orderedBushels = snap.orders.reduce((n, o) => n + Number(o.purchasedQuantity), 0);
    expect(orderedBushels).toBeGreaterThan(100); // sold more grain than exists
  });

  it("the same scenario with SAFE mode never oversells", async () => {
    const l = await createSandboxListing(db, 100, 5);
    const race = await runRace(
      db,
      { listingId: l.id, buyers: 10, quantityEach: 50, mode: "SAFE", delayMs: 60 },
      OPTS,
    );
    expect(race.wins).toBe(2);
    const snap = await getLabSnapshot(db, l.id);
    expect(snap.reconciliation.ok).toBe(true);
    expect(snap.orders.reduce((n, o) => n + Number(o.purchasedQuantity), 0)).toBe(100);
  });

  it("explain mode returns an ordered transaction trace", async () => {
    const l = await createSandboxListing(db, 100, 5);
    const steps = await explainPurchase(db, l.id, 10, OPTS);
    const msgs = steps.map((x) => x.message);
    expect(msgs[0]).toBe("BEGIN");
    expect(msgs.findIndex((m) => m.includes("FOR UPDATE"))).toBeLessThan(
      msgs.findIndex((m) => m.includes("UPDATE listings")),
    );
    expect(msgs.at(-1)).toContain("COMMIT");
    expect(steps.map((x) => x.at)).toEqual([...steps.map((x) => x.at)].sort((a, b) => a - b));
  });

  it("expireNow time-travels and releases the stock", async () => {
    const l = await createSandboxListing(db, 100, 5);
    await runRace(
      db,
      { listingId: l.id, buyers: 2, quantityEach: 30, mode: "SAFE", delayMs: 0 },
      OPTS,
    );
    const steps = await expireNow(db, l.id);
    expect(steps.at(-1)?.message).toContain("2 released");
    const snap = await getLabSnapshot(db, l.id);
    expect(snap.listing.availableQuantity).toBe("100.000");
    expect(snap.reconciliation.ok).toBe(true);
  });

  it("simulated payment delivered twice applies once", async () => {
    const l = await createSandboxListing(db, 100, 5);
    await runRace(
      db,
      { listingId: l.id, buyers: 2, quantityEach: 10, mode: "SAFE", delayMs: 0 },
      OPTS,
    );
    const snap = await getLabSnapshot(db, l.id);
    const steps = await simulatePaymentTwice(db, snap.orders[0].id);
    const text = steps.map((x) => x.message).join("\n");
    expect(text).toContain("delivery #1 applied = true");
    expect(text).toContain("delivery #2 applied = false");
    const after = await getLabSnapshot(db, l.id);
    expect(after.listing.soldQuantity).toBe("10.000");
  });

  it("refuses to touch non-sandbox listings", async () => {
    const { profile } = await makeFarmer();
    const [real] = await db
      .insert(s.listings)
      .values({
        farmerProfileId: profile.id,
        commodityType: "Real Corn",
        gradeQuality: "A",
        totalQuantity: "100",
        availableQuantity: "100",
        askingPricePerBushel: "5",
        location: "X",
        pickupAvailability: "Y",
        status: "ACTIVE",
      })
      .returning();
    await expect(
      runRace(
        db,
        { listingId: real.id, buyers: 2, quantityEach: 1, mode: "SAFE", delayMs: 0 },
        OPTS,
      ),
    ).rejects.toMatchObject({ code: "NOT_SANDBOX" });
    await expect(getLabSnapshot(db, real.id)).rejects.toMatchObject({ code: "NOT_SANDBOX" });
    const [still] = await db.select().from(s.listings).where(eq(s.listings.id, real.id));
    expect(still.availableQuantity).toBe("100.000");
  });

  it("cleanup removes sandbox listings with their orders, and leaves real listings alone", async () => {
    const { profile } = await makeFarmer();
    const [real] = await db
      .insert(s.listings)
      .values({
        farmerProfileId: profile.id,
        commodityType: "Keep Me Corn",
        gradeQuality: "A",
        totalQuantity: "100",
        availableQuantity: "100",
        askingPricePerBushel: "5",
        location: "X",
        pickupAvailability: "Y",
        status: "ACTIVE",
      })
      .returning();
    const l = await createSandboxListing(db, 100, 5);
    await runRace(
      db,
      { listingId: l.id, buyers: 2, quantityEach: 10, mode: "SAFE", delayMs: 0 },
      OPTS,
    );

    const res = await cleanupLab(db);
    expect(res.listings).toBeGreaterThanOrEqual(1);
    expect(await db.select().from(s.listings).where(eq(s.listings.id, l.id))).toHaveLength(0);
    expect(await db.select().from(s.listings).where(eq(s.listings.id, real.id))).toHaveLength(1);
  });
});
