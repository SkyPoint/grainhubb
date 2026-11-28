import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NO_FEES } from "@/lib/domain/pricing";
import { eq } from "drizzle-orm";
import * as s from "@/server/db/schema";
import { cancelListing, createListing } from "@/server/services/listings";
import { placeBid } from "@/server/services/bids";
import { respondToOffer, submitOffer } from "@/server/services/offers";
import {
  directPurchase,
  expireReservations,
  finalizeOrderPaid,
  type PurchaseOptions,
} from "@/server/services/orders";
import { createReview } from "@/server/services/reviews";
import { requestFreightQuotes, selectTransport } from "@/server/services/transport-selection";
import {
  getNotifications,
  getUnreadCount,
  markRead,
  MAX_EMAIL_ATTEMPTS,
  processOutbox,
  type SendMail,
  deleteNotifications,
  getNotification,
} from "@/server/services/notifications";
import { DESTINATION, db, makeBuyer, makeFarmer, makeTransport, pool } from "./helpers";

afterAll(() => pool.end());

const OPTS: PurchaseOptions = { reservationMinutes: 30, fees: NO_FEES };
const asBuyer = (b: Awaited<ReturnType<typeof makeBuyer>>) => ({
  profileId: b.profile.id,
  userId: b.user.id,
});
let n = 0;

async function listing(total = 100) {
  const farmer = await makeFarmer();
  const l = await createListing(
    db,
    farmer.profile.id,
    {
      commodityType: `Note${Date.now()}x${++n}`,
      gradeQuality: "No. 2",
      totalQuantity: total,
      askingPricePerBushel: 5,
      location: "Ames, IA",
      pickupAvailability: "Weekdays",
    },
    { requireApproval: false },
  );
  return { farmer, l, farmerCtx: { profileId: farmer.profile.id, userId: farmer.user.id } };
}

const notesFor = (userId: string) =>
  db.select().from(s.notifications).where(eq(s.notifications.userId, userId));
const outboxFor = (email: string) =>
  db.select().from(s.emailOutbox).where(eq(s.emailOutbox.toEmail, email));
const types = async (userId: string) => (await notesFor(userId)).map((x) => x.type);

describe("events create in-app notifications and queued emails", () => {
  it("offer received -> farmer; accepted -> buyer", async () => {
    const { farmer, l, farmerCtx } = await listing();
    const buyer = await makeBuyer();
    const offer = await submitOffer(db, buyer.profile.id, l.id, {
      pricePerBushel: 4,
      quantity: 10,
    });
    expect(await types(farmer.user.id)).toContain("OFFER_RECEIVED");
    expect((await outboxFor(farmer.user.email))[0]).toMatchObject({
      template: "OFFER_RECEIVED",
      status: "PENDING",
    });

    await respondToOffer(db, farmerCtx, offer.id, "ACCEPT", OPTS);
    expect(await types(buyer.user.id)).toContain("OFFER_ACCEPTED");
    expect((await outboxFor(buyer.user.email)).map((e) => e.template)).toContain("OFFER_ACCEPTED");
  });

  it("activity emails: one 'who did what' email per event, not copies of the users' emails", async () => {
    const tester = `activity-${Date.now()}@test.dev`;
    const before = process.env.NOTIFICATION_COPY_EMAILS;
    process.env.NOTIFICATION_COPY_EMAILS = tester;
    try {
      const { l } = await listing();
      const buyer = await makeBuyer();
      const carrier = await makeTransport();
      const rival = await makeTransport();
      const { order } = await directPurchase(db, asBuyer(buyer), l.id, 10, OPTS);
      await finalizeOrderPaid(db, order.id);
      await requestFreightQuotes(db, asBuyer(buyer), order.id, DESTINATION);
      const bid = await placeBid(db, carrier.profile.id, order.id, {
        quotedAmount: 500,
        notes: undefined,
      });
      await placeBid(db, rival.profile.id, order.id, { quotedAmount: 600, notes: undefined });
      await selectTransport(db, asBuyer(buyer), order.id, bid.id);

      const mails = await outboxFor(tester);
      expect(new Set(mails.map((e) => e.template))).toEqual(new Set(["ACTIVITY"]));
      const summaries = mails.map((e) => (e.payload as { summary: string }).summary);
      const n = order.orderNumber;
      expect(summaries).toEqual(
        expect.arrayContaining([
          // No platform fee in this test ($0/ton), so the order is confirmed; the grain is settled off platform.
          `Buyer Test Buyer confirmed (no platform fee) order GH-${n} (grain $50.00, settled off platform)`,
          `Buyer Test Buyer asked carriers to quote order GH-${n}`,
          `Carrier Test Haulers quoted $500.00 to haul order GH-${n}`,
          `Carrier Test Haulers quoted $600.00 to haul order GH-${n}`,
          `Buyer Test Buyer chose Carrier Test Haulers to haul order GH-${n} for $500.00`,
        ]),
      );
      // One email per event: paying is one activity even though buyer and farmer are both told.
      expect(summaries).toHaveLength(5);
      const chosen = mails.find((e) =>
        (e.payload as { summary: string }).summary.includes("chose"),
      );
      expect((chosen?.payload as { details: string[] }).details).toEqual(
        expect.arrayContaining([
          `Buyer: Test Buyer <${buyer.user.email}>`,
          `Carrier: Test Haulers <${carrier.user.email}>`,
          "1 other carrier quote was not selected",
        ]),
      );
      // The real recipients still get exactly their own email.
      expect((await outboxFor(buyer.user.email)).map((e) => e.template)).toContain("NEW_BID");
    } finally {
      process.env.NOTIFICATION_COPY_EMAILS = before;
    }
  });

  it("declined offer -> buyer", async () => {
    const { l, farmerCtx } = await listing();
    const buyer = await makeBuyer();
    const offer = await submitOffer(db, buyer.profile.id, l.id, {
      pricePerBushel: 4,
      quantity: 10,
    });
    await respondToOffer(db, farmerCtx, offer.id, "DECLINE", OPTS);
    expect(await types(buyer.user.id)).toContain("OFFER_DECLINED");
  });

  it("payment confirmed tells buyer and farmer; expiry tells the buyer", async () => {
    const { farmer, l } = await listing();
    const [a, b] = [await makeBuyer(), await makeBuyer()];
    const t0 = new Date("2026-02-01T00:00:00Z");
    const paid = await directPurchase(db, asBuyer(a), l.id, 10, { ...OPTS, now: t0 });
    await finalizeOrderPaid(db, paid.order.id);
    expect(await types(a.user.id)).toContain("PAYMENT_CONFIRMED");
    expect(await types(farmer.user.id)).toContain("ORDER_PAID");

    await directPurchase(db, asBuyer(b), l.id, 10, { ...OPTS, now: t0 });
    await expireReservations(db, { now: new Date(t0.getTime() + 31 * 60_000), listingId: l.id });
    expect(await types(b.user.id)).toContain("RESERVATION_EXPIRED");
  });

  it("repeating payment finalisation does not announce twice", async () => {
    const { l } = await listing();
    const buyer = await makeBuyer();
    const { order } = await directPurchase(db, asBuyer(buyer), l.id, 10, OPTS);
    await finalizeOrderPaid(db, order.id);
    await finalizeOrderPaid(db, order.id);
    const paid = (await types(buyer.user.id)).filter((x) => x === "PAYMENT_CONFIRMED");
    expect(paid).toHaveLength(1);
  });

  it("selecting a carrier emails only that carrier, with the buyer name, phone and destination", async () => {
    const { l } = await listing();
    const buyer = await makeBuyer();
    const chosen = await makeTransport();
    const rival = await makeTransport();
    const { order } = await directPurchase(db, asBuyer(buyer), l.id, 10, OPTS);
    await finalizeOrderPaid(db, order.id);
    await requestFreightQuotes(db, asBuyer(buyer), order.id, DESTINATION);
    const bid = await placeBid(db, chosen.profile.id, order.id, {
      quotedAmount: 500,
      notes: undefined,
    });
    await placeBid(db, rival.profile.id, order.id, { quotedAmount: 600, notes: undefined });
    const selected = (email: string) =>
      outboxFor(email).then((r) => r.filter((e) => e.template === "TRANSPORT_SELECTED"));
    expect(await selected(chosen.user.email)).toHaveLength(0);

    await selectTransport(db, asBuyer(buyer), order.id, bid.id);
    const [mail] = await selected(chosen.user.email);
    expect(mail.payload).toMatchObject({
      buyerName: "Test Buyer",
      buyerPhone: "555-0200",
      destination: "88 Elevator Rd, Omaha, NE, 68102",
    });
    expect(await selected(rival.user.email)).toHaveLength(0);
    expect(JSON.stringify(mail.payload)).not.toContain(buyer.user.email);
  });

  it("freight request -> carriers; new bid -> buyer; review -> reviewed party; cancel -> buyers with open offers", async () => {
    const { farmer, l } = await listing();
    const carrier = await makeTransport();
    const buyer = await makeBuyer();
    const { order } = await directPurchase(db, asBuyer(buyer), l.id, 10, OPTS);
    await finalizeOrderPaid(db, order.id);
    await requestFreightQuotes(db, asBuyer(buyer), order.id, DESTINATION);
    expect(await types(carrier.user.id)).toContain("FREIGHT_LOAD_POSTED");
    const posted = (await outboxFor(carrier.user.email)).find(
      (e) => e.template === "FREIGHT_LOAD_POSTED" && e.relatedEntityId === order.id,
    );
    expect(posted?.payload).toMatchObject({ destination: "Omaha, NE, 68102" });
    expect(JSON.stringify(posted?.payload)).not.toMatch(/Elevator Rd|Test Buyer|555-0200/);

    await placeBid(db, carrier.profile.id, order.id, { quotedAmount: 300, notes: undefined });
    expect(await types(buyer.user.id)).toContain("NEW_BID");
    expect(await types(farmer.user.id)).not.toContain("NEW_BID");

    await createReview(db, buyer.profile.id, {
      orderId: order.id,
      targetType: "FARMER",
      rating: 5,
    });
    expect(await types(farmer.user.id)).toContain("NEW_REVIEW");

    const offerer = await makeBuyer();
    await submitOffer(db, offerer.profile.id, l.id, { pricePerBushel: 4, quantity: 10 });
    await cancelListing(db, farmer.profile.id, l.id);
    expect(await types(offerer.user.id)).toContain("OFFER_CLOSED");
  });

  it("a rolled-back event leaves no notification behind", async () => {
    const { farmer, l } = await listing(10);
    const buyer = await makeBuyer();
    await expect(
      submitOffer(db, buyer.profile.id, l.id, { pricePerBushel: 99, quantity: 10 }),
    ).rejects.toThrow();
    expect(await types(farmer.user.id)).not.toContain("OFFER_RECEIVED");
  });

  it("suspended accounts get the in-app item but no email", async () => {
    const { farmer, l } = await listing();
    await db.update(s.users).set({ status: "SUSPENDED" }).where(eq(s.users.id, farmer.user.id));
    const buyer = await makeBuyer();
    await submitOffer(db, buyer.profile.id, l.id, { pricePerBushel: 4, quantity: 10 });
    expect(await notesFor(farmer.user.id)).toHaveLength(1);
    expect(await outboxFor(farmer.user.email)).toHaveLength(0);
  });
});

describe("in-app inbox", () => {
  it("counts unread, marks read, and is private to the owner", async () => {
    const { farmer, l } = await listing();
    const buyer = await makeBuyer();
    await submitOffer(db, buyer.profile.id, l.id, { pricePerBushel: 4, quantity: 10 });
    await submitOffer(db, buyer.profile.id, l.id, { pricePerBushel: 4.1, quantity: 10 });
    expect(await getUnreadCount(db, farmer.user.id)).toBe(2);
    await markRead(db, buyer.user.id); // another user's mark-all must not touch the farmer
    expect(await getUnreadCount(db, farmer.user.id)).toBe(2);
    await markRead(db, farmer.user.id);
    expect(await getUnreadCount(db, farmer.user.id)).toBe(0);
    expect((await getNotifications(db, farmer.user.id)).every((x) => x.read)).toBe(true);
  });

  it("marks a single notification read, leaving the others unread", async () => {
    const { farmer, l } = await listing();
    const buyer = await makeBuyer();
    await submitOffer(db, buyer.profile.id, l.id, { pricePerBushel: 4, quantity: 10 });
    await submitOffer(db, buyer.profile.id, l.id, { pricePerBushel: 4.1, quantity: 10 });
    const [first, second] = await getNotifications(db, farmer.user.id);
    await markRead(db, farmer.user.id, [first.id]);
    expect((await getNotification(db, farmer.user.id, first.id))?.read).toBe(true);
    expect((await getNotification(db, farmer.user.id, second.id))?.read).toBe(false);
    expect(await getUnreadCount(db, farmer.user.id)).toBe(1);
  });

  it("deletes only the owner's notifications, and 'delete read' keeps unread ones", async () => {
    const { farmer, l } = await listing();
    const buyer = await makeBuyer();
    await submitOffer(db, buyer.profile.id, l.id, { pricePerBushel: 4, quantity: 10 });
    await submitOffer(db, buyer.profile.id, l.id, { pricePerBushel: 4.1, quantity: 10 });
    await submitOffer(db, buyer.profile.id, l.id, { pricePerBushel: 4.2, quantity: 10 });
    const [a, b, c] = await getNotifications(db, farmer.user.id);

    // someone else cannot delete (or even see) the farmer's notification
    await deleteNotifications(db, buyer.user.id, { ids: [a.id] });
    expect(await getNotification(db, buyer.user.id, a.id)).toBeNull();
    expect(await getNotification(db, farmer.user.id, a.id)).not.toBeNull();

    await deleteNotifications(db, farmer.user.id, { ids: [a.id] });
    expect(await getNotification(db, farmer.user.id, a.id)).toBeNull();

    await markRead(db, farmer.user.id, [b.id]);
    await deleteNotifications(db, farmer.user.id, { onlyRead: true });
    const left = (await getNotifications(db, farmer.user.id)).map((n) => n.id);
    expect(left).toEqual([c.id]); // the unread one stays

    // an empty request deletes nothing
    await deleteNotifications(db, farmer.user.id, {});
    expect(await getNotifications(db, farmer.user.id)).toHaveLength(1);
  });
});

describe("outbox worker", () => {
  // Earlier tests leave many emails queued (every load is announced to every carrier); mark them
  // sent so each case below only sees its own email.
  beforeAll(async () => {
    await db
      .update(s.emailOutbox)
      .set({ status: "SENT" })
      .where(eq(s.emailOutbox.status, "PENDING"));
  });

  async function queue(email: string) {
    const [row] = await db
      .insert(s.emailOutbox)
      .values({
        toEmail: email,
        template: "OFFER_CLOSED",
        payload: { commodity: "Corn", link: "https://x.test" },
      })
      .returning();
    return row;
  }
  const rowOf = async (id: string) =>
    (await db.select().from(s.emailOutbox).where(eq(s.emailOutbox.id, id)))[0];

  it("sends a due email once and marks it SENT", async () => {
    const email = `ok-${Date.now()}@test.dev`;
    const row = await queue(email);
    const sent: string[] = [];
    await processOutbox(
      db,
      async (m) => {
        sent.push(m.to);
      },
      { batchSize: 1000 },
    );
    expect(sent.filter((t) => t === email)).toHaveLength(1);
    expect(await rowOf(row.id)).toMatchObject({ status: "SENT", attempts: 1 });
    await processOutbox(db, async () => {});
    expect(await rowOf(row.id)).toMatchObject({ status: "SENT", attempts: 1 });
  });

  it("retries with backoff, then gives up as FAILED", async () => {
    const email = `bad-${Date.now()}@test.dev`;
    const row = await queue(email);
    const failing: SendMail = async (m) => {
      if (m.to === email) throw new Error("smtp down");
    };
    await processOutbox(db, failing, { batchSize: 1000 });
    let r = await rowOf(row.id);
    expect(r).toMatchObject({ status: "PENDING", attempts: 1, lastError: "smtp down" });
    expect(r.nextAttemptAt.getTime()).toBeGreaterThan(Date.now() - 5_000);

    await processOutbox(db, failing, { batchSize: 1000 }); // not due yet: untouched
    expect((await rowOf(row.id)).attempts).toBe(1);

    let now = new Date();

    for (let i = 1; i < MAX_EMAIL_ATTEMPTS; i++) {
      now = new Date(now.getTime() + 60 * 60_000);
      await processOutbox(db, failing, { now, batchSize: 1000 });
    }
    r = await rowOf(row.id);
    expect(r).toMatchObject({ status: "FAILED", attempts: MAX_EMAIL_ATTEMPTS });
  });

  it("overlapping workers never send the same email twice", async () => {
    const email = `race-${Date.now()}@test.dev`;
    await queue(email);
    let count = 0;
    const send: SendMail = async (m) => {
      if (m.to === email) {
        count++;
        await new Promise((r) => setTimeout(r, 50));
      }
    };
    await Promise.all([
      processOutbox(db, send, { batchSize: 1000 }),
      processOutbox(db, send, { batchSize: 1000 }),
      processOutbox(db, send, { batchSize: 1000 }),
    ]);
    expect(count).toBe(1);
  });
});
