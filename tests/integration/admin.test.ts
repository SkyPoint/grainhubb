import { afterAll, describe, expect, it } from "vitest";
import { NO_FEES } from "@/lib/domain/pricing";
import { eq } from "drizzle-orm";
import * as s from "@/server/db/schema";
import {
  adminCancelOffer,
  adminCancelOrderWithNotice,
  adminWithdrawBid,
  approveListing,
  listBids,
  listOffers,
  listOrders,
  adminRemoveListing,
  getAdminStats,
  listAudit,
  listFailedEmails,
  listListings,
  listPaymentIssues,
  listReviews,
  listUsers,
  moderateReview,
  resolvePaymentIssue,
  retryEmail,
  setUserStatus,
} from "@/server/services/admin";
import { createListing } from "@/server/services/listings";
import { placeBid } from "@/server/services/bids";
import { requestFreightQuotes, selectTransport } from "@/server/services/transport-selection";
import { submitOffer } from "@/server/services/offers";
import { directPurchase, finalizeOrderPaid, type PurchaseOptions } from "@/server/services/orders";
import { createReview, getRatingSummary } from "@/server/services/reviews";
import { getUnreadCount } from "@/server/services/notifications";
import { DESTINATION, db, makeBuyer, makeFarmer, makeTransport, pool } from "./helpers";

afterAll(() => pool.end());

const OPTS: PurchaseOptions = { reservationMinutes: 30, fees: NO_FEES };
const asBuyer = (b: Awaited<ReturnType<typeof makeBuyer>>) => ({
  profileId: b.profile.id,
  userId: b.user.id,
});
let n = 0;

async function makeAdmin() {
  const [user] = await db
    .insert(s.users)
    .values({ email: `admin-${Date.now()}-${++n}@test.dev`, passwordHash: "x", role: "ADMIN" })
    .returning();
  return user;
}

async function listing(total = 100) {
  const farmer = await makeFarmer();
  const l = await createListing(
    db,
    farmer.profile.id,
    {
      commodityType: `Adm${Date.now()}x${++n}`,
      gradeQuality: "No. 2",
      totalQuantity: total,
      askingPricePerBushel: 5,
      location: "Ames, IA",
      pickupAvailability: "Weekdays",
    },
    { requireApproval: false },
  );
  return { farmer, l };
}

describe("user suspension", () => {
  it("suspends, invalidates sessions, and can reactivate", async () => {
    const admin = await makeAdmin();
    const { farmer } = await listing();
    const before = farmer.user.sessionVersion;
    await setUserStatus(db, admin, farmer.user.id, "SUSPENDED", "spam");
    const [u] = await db.select().from(s.users).where(eq(s.users.id, farmer.user.id));
    expect(u.status).toBe("SUSPENDED");
    expect(u.sessionVersion).toBe(before + 1);

    await setUserStatus(db, admin, farmer.user.id, "ACTIVE");
    expect((await db.select().from(s.users).where(eq(s.users.id, farmer.user.id)))[0].status).toBe(
      "ACTIVE",
    );
    const audit = await listAudit(db, { action: "admin.user_", page: 1 });
    expect(
      audit.rows.some((r) => r.entityId === farmer.user.id && r.actorEmail === admin.email),
    ).toBe(true);
  });

  it("an admin cannot suspend themselves or another admin", async () => {
    const [a, b] = [await makeAdmin(), await makeAdmin()];
    await expect(setUserStatus(db, a, a.id, "SUSPENDED")).rejects.toMatchObject({
      code: "CANNOT_MODERATE_SELF",
    });
    await expect(setUserStatus(db, a, b.id, "SUSPENDED")).rejects.toMatchObject({
      code: "CANNOT_MODERATE_ADMIN",
    });
  });

  it("is searchable by email and filterable by role/status", async () => {
    const { farmer } = await listing();
    const res = await listUsers(db, {
      search: farmer.user.email.slice(0, 14),
      role: "FARMER",
      page: 1,
    });
    expect(res.rows.map((r) => r.id)).toContain(farmer.user.id);
    expect(res.rows.every((r) => r.role === "FARMER")).toBe(true);
  });
});

describe("listing removal", () => {
  it("removes an untouched listing, closes offers, and tells the seller why", async () => {
    const admin = await makeAdmin();
    const { farmer, l } = await listing();
    const buyer = await makeBuyer();
    const offer = await submitOffer(db, buyer.profile.id, l.id, {
      pricePerBushel: 4,
      quantity: 10,
    });
    const kind = await adminRemoveListing(db, admin, l.id, "Prohibited product");
    expect(kind).toBe("FULL");
    expect((await db.select().from(s.listings).where(eq(s.listings.id, l.id)))[0].status).toBe(
      "CANCELLED",
    );
    expect((await db.select().from(s.offers).where(eq(s.offers.id, offer.id)))[0].status).toBe(
      "CANCELLED",
    );
    const mail = (
      await db.select().from(s.emailOutbox).where(eq(s.emailOutbox.toEmail, farmer.user.email))
    ).find((e) => e.template === "LISTING_REMOVED");
    expect(mail?.payload).toMatchObject({ reason: "Prohibited product" });
    expect(await getUnreadCount(db, farmer.user.id)).toBeGreaterThan(0);
  });

  it("never touches bushels that are already paid for", async () => {
    const admin = await makeAdmin();
    const { l } = await listing();
    const buyer = await makeBuyer();
    const { order } = await directPurchase(db, asBuyer(buyer), l.id, 40, OPTS);
    await finalizeOrderPaid(db, order.id);
    expect(await adminRemoveListing(db, admin, l.id, "Policy")).toBe("REMAINDER");
    const [o] = await db.select().from(s.orders).where(eq(s.orders.id, order.id));
    expect(o.orderStatus).toBe("PAID");
    const [row] = await db.select().from(s.listings).where(eq(s.listings.id, l.id));
    expect(row).toMatchObject({ soldQuantity: "40.000", totalQuantity: "40.000", status: "SOLD" });
  });

  it("is filterable in the admin listing table", async () => {
    const { l } = await listing();
    const res = await listListings(db, { search: l.commodityType, page: 1 });
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].farmerName).toBe("Test Farmer");
  });
});

describe("review moderation", () => {
  it("hiding removes a review from public ratings; restoring brings it back", async () => {
    const admin = await makeAdmin();
    const { farmer, l } = await listing();
    const buyer = await makeBuyer();
    const { order } = await directPurchase(db, asBuyer(buyer), l.id, 10, OPTS);
    await finalizeOrderPaid(db, order.id);
    const review = await createReview(db, buyer.profile.id, {
      orderId: order.id,
      targetType: "FARMER",
      rating: 1,
      comment: "rude",
    });
    expect(await getRatingSummary(db, "FARMER", farmer.profile.id)).toEqual({
      average: "1.00",
      count: 1,
    });

    await moderateReview(db, admin, review.id, "HIDDEN", "abusive");
    expect(await getRatingSummary(db, "FARMER", farmer.profile.id)).toEqual({
      average: null,
      count: 0,
    });
    const hidden = await listReviews(db, { status: "HIDDEN", page: 1 });
    expect(hidden.rows.find((r) => r.id === review.id)).toMatchObject({
      targetName: "Test Farmer",
      buyerName: "Test Buyer",
    });

    await moderateReview(db, admin, review.id, "VISIBLE");
    expect(await getRatingSummary(db, "FARMER", farmer.profile.id)).toEqual({
      average: "1.00",
      count: 1,
    });
    await expect(
      moderateReview(db, admin, "00000000-0000-4000-8000-000000000000", "HIDDEN"),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});

describe("payment issues and failed emails", () => {
  it("lists a refund-required event with its order, and lets an admin resolve it once", async () => {
    const admin = await makeAdmin();
    const { l } = await listing();
    const buyer = await makeBuyer();
    const { order } = await directPurchase(db, asBuyer(buyer), l.id, 10, OPTS);
    const eventId = `evt_admin_${Date.now()}`;
    const [ev] = await db
      .insert(s.paymentWebhookEvents)
      .values({
        provider: "mock",
        providerEventId: eventId,
        type: "payment.succeeded",
        payload: {},
        error: "REFUND_REQUIRED: RESERVATION_LOST",
        processedAt: new Date(),
      })
      .returning();
    await db.insert(s.auditEvents).values({
      action: "payment.refund_required",
      entityType: "order",
      entityId: order.id,
      metadata: { eventId, amount: "50.00", reason: "RESERVATION_LOST" },
    });

    const open = await listPaymentIssues(db);
    expect(open.find((i) => i.id === ev.id)).toMatchObject({
      kind: "REFUND_REQUIRED",
      orderId: order.id,
      amount: "50.00",
    });
    expect((await getAdminStats(db)).refundsNeeded).toBeGreaterThan(0);

    await resolvePaymentIssue(db, admin, ev.id, "Refunded in provider dashboard");
    expect((await listPaymentIssues(db)).some((i) => i.id === ev.id)).toBe(false);
    expect(
      (await listPaymentIssues(db, { includeResolved: true })).find((i) => i.id === ev.id),
    ).toMatchObject({ resolutionNote: "Refunded in provider dashboard" });
    await expect(resolvePaymentIssue(db, admin, ev.id, "again")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("failed emails can be re-queued", async () => {
    const admin = await makeAdmin();
    const [row] = await db
      .insert(s.emailOutbox)
      .values({
        toEmail: `failed-${Date.now()}@test.dev`,
        template: "OFFER_CLOSED",
        payload: { commodity: "Corn", link: "x" },
        status: "FAILED",
        attempts: 5,
        lastError: "smtp down",
      })
      .returning();
    expect((await listFailedEmails(db)).some((e) => e.id === row.id)).toBe(true);
    await retryEmail(db, admin, row.id);
    const [after] = await db.select().from(s.emailOutbox).where(eq(s.emailOutbox.id, row.id));
    expect(after).toMatchObject({ status: "PENDING", attempts: 0, lastError: null });
    await expect(retryEmail(db, admin, row.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("orders, offers, bids and approvals", () => {
  it("cancelling an unpaid order releases its bushels and tells the buyer; paid orders are refused", async () => {
    const admin = await makeAdmin();
    const { l } = await listing();
    const [a, b] = [await makeBuyer(), await makeBuyer()];
    const unpaid = await directPurchase(db, asBuyer(a), l.id, 30, OPTS);
    const paid = await directPurchase(db, asBuyer(b), l.id, 20, OPTS);
    await finalizeOrderPaid(db, paid.order.id);

    await adminCancelOrderWithNotice(db, admin, unpaid.order.id, "Buyer asked by phone");
    const [row] = await db.select().from(s.listings).where(eq(s.listings.id, l.id));
    expect(row).toMatchObject({ availableQuantity: "80.000", reservedQuantity: "0.000" });
    const notes = await db
      .select()
      .from(s.notifications)
      .where(eq(s.notifications.userId, a.user.id));
    expect(
      notes.some((n) => n.type === "ORDER_CANCELLED_BY_ADMIN" && n.body === "Buyer asked by phone"),
    ).toBe(true);
    await expect(adminCancelOrderWithNotice(db, admin, paid.order.id, "no")).rejects.toMatchObject({
      code: "NOT_CANCELLABLE",
    });
    const orders = await listOrders(db, { status: "PAID", page: 1 });
    expect(orders.rows.some((o) => o.id === paid.order.id)).toBe(true);
  });

  it("closes an open offer, but not one that was already handled", async () => {
    const admin = await makeAdmin();
    const { l } = await listing();
    const buyer = await makeBuyer();
    const offer = await submitOffer(db, buyer.profile.id, l.id, { pricePerBushel: 4, quantity: 5 });
    await adminCancelOffer(db, admin, offer.id, "Spam");
    expect((await db.select().from(s.offers).where(eq(s.offers.id, offer.id)))[0].status).toBe(
      "CANCELLED",
    );
    await expect(adminCancelOffer(db, admin, offer.id, "again")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(
      (await listOffers(db, { status: "CANCELLED", page: 1 })).rows.some((o) => o.id === offer.id),
    ).toBe(true);
  });

  it("withdraws an active bid but never a selected one", async () => {
    const admin = await makeAdmin();
    const { l } = await listing();
    const [c1, c2] = [await makeTransport(), await makeTransport()];
    const buyer = await makeBuyer();
    const { order } = await directPurchase(db, asBuyer(buyer), l.id, 10, OPTS);
    await finalizeOrderPaid(db, order.id);
    await requestFreightQuotes(db, asBuyer(buyer), order.id, DESTINATION);
    const free = await placeBid(db, c1.profile.id, order.id, {
      quotedAmount: 100,
      notes: undefined,
    });
    const chosen = await placeBid(db, c2.profile.id, order.id, {
      quotedAmount: 200,
      notes: undefined,
    });

    await adminWithdrawBid(db, admin, free.id, "Fake company");
    await selectTransport(db, asBuyer(buyer), order.id, chosen.id);
    await expect(adminWithdrawBid(db, admin, chosen.id, "x")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    const bids = await listBids(db, { page: 1 });
    expect(bids.rows.find((b) => b.id === free.id)?.status).toBe("WITHDRAWN");
    expect(bids.rows.find((b) => b.id === chosen.id)?.status).toBe("SELECTED");
  });

  it("approves a pending listing exactly once and tells the seller", async () => {
    const admin = await makeAdmin();
    const farmer = await makeFarmer();
    const l = await createListing(
      db,
      farmer.profile.id,
      {
        commodityType: `Pend${Date.now()}x${++n}`,
        gradeQuality: "No. 2",
        totalQuantity: 50,
        askingPricePerBushel: 5,
        location: "Ames, IA",
        pickupAvailability: "Weekdays",
      },
      { requireApproval: true },
    );
    expect(l.status).toBe("PENDING");
    await approveListing(db, admin, l.id);
    expect((await db.select().from(s.listings).where(eq(s.listings.id, l.id)))[0].status).toBe(
      "ACTIVE",
    );
    expect(await getUnreadCount(db, farmer.user.id)).toBe(1);
    await expect(approveListing(db, admin, l.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
