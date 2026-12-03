import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as s from "@/server/db/schema";
import {
  FEATURE_DEFAULTS,
  feeSchedule,
  getFeatureSettings,
  getPricingSettings,
  PRICING_DEFAULTS,
  sampleKitsEnabled,
  setFeatureSettings,
  setPricingSettings,
} from "@/server/services/settings";
import { requestSample } from "@/server/services/samples";
import {
  assertCarrierMayBid,
  enrollFoundingMemberOnSignup,
  getMembership,
  updateMembership,
} from "@/server/services/memberships";
import { confirmOffPlatformPayment, sendInvoice } from "@/server/services/off-platform-payment";
import { directPurchase, getBuyerOrder, getFarmerOrder } from "@/server/services/orders";
import { confirmNoFeeOrder } from "@/server/services/payments";
import { db, makeBuyer, makeFarmer, makeListing, makePaidOrder, makeTransport } from "./helpers";

async function makeAdmin() {
  const [user] = await db
    .insert(s.users)
    .values({
      email: `admin-${Date.now()}-${Math.random()}@test.dev`,
      passwordHash: "x",
      role: "ADMIN",
    })
    .returning();
  return user;
}

const DAY = 86_400_000;
const FEES = { standardPerTon: "1.50", subscriberPerTon: "0.75", foundingPerTon: "0.50" };

describe("feature switches", () => {
  it("sample kits are off by default; an admin can turn them on and off again", async () => {
    await db.delete(s.platformSettings);
    expect(FEATURE_DEFAULTS.sampleKitsEnabled).toBe(false);
    expect(await getFeatureSettings(db)).toEqual({ sampleKitsEnabled: false });

    const admin = await makeAdmin();
    const farmer = await makeFarmer();
    const listing = await makeListing(farmer.profile.id);
    await expect(requestSample(db, farmer.profile.id, listing.id)).rejects.toMatchObject({
      code: "FEATURE_DISABLED",
    });

    await setFeatureSettings(db, admin, { sampleKitsEnabled: true });
    expect(await sampleKitsEnabled(db)).toBe(true);
    const kit = await requestSample(db, farmer.profile.id, listing.id);
    expect(kit.sampleCode).toMatch(/^GHS-/);

    await setFeatureSettings(db, admin, { sampleKitsEnabled: false });
    expect(await sampleKitsEnabled(db)).toBe(false);
    const audit = await db
      .select()
      .from(s.auditEvents)
      .where(eq(s.auditEvents.actorUserId, admin.id));
    expect(audit.filter((a) => a.action === "settings.features_changed")).toHaveLength(2);
  });
});

describe("pricing settings", () => {
  it("uses the client's launch pricing until an admin saves values, then the saved ones", async () => {
    await db.delete(s.platformSettings);
    expect(await getPricingSettings(db)).toMatchObject({ ...PRICING_DEFAULTS, updatedAt: null });
    expect(PRICING_DEFAULTS).toMatchObject({
      standardFeePerTon: "1.50",
      subscriberFeePerTon: "0.75",
      buyerSubscriptionMonthly: "29.00",
      foundingMonths: 3,
    });

    const admin = await makeAdmin();
    await setPricingSettings(db, admin, {
      standardFeePerTon: "2.00",
      transportSubscriptionMonthly: "49.00",
      transportSubscriptionRequired: true,
      foundingProgramOpen: false,
    });
    const saved = await getPricingSettings(db);
    expect(saved).toMatchObject({
      standardFeePerTon: "2.00",
      subscriberFeePerTon: "0.75",
      transportSubscriptionMonthly: "49.00",
      transportSubscriptionRequired: true,
      foundingProgramOpen: false,
    });
    expect(feeSchedule(saved).standardPerTon).toBe("2.00");
    await setPricingSettings(db, admin, { transportSubscriptionMonthly: null });
    expect((await getPricingSettings(db)).transportSubscriptionMonthly).toBeNull();

    const audit = await db.select().from(s.auditEvents);
    expect(audit.filter((a) => a.action === "settings.pricing_changed")).toHaveLength(2);
    await db.delete(s.platformSettings);
  });

  it("rejects negative, too large or over-precise prices and bad founding periods", async () => {
    const admin = await makeAdmin();
    for (const bad of ["-1", "10000.01", "1.555", "abc"]) {
      await expect(setPricingSettings(db, admin, { standardFeePerTon: bad })).rejects.toMatchObject(
        { code: "INVALID_PRICE" },
      );
    }
    for (const bad of [0, 25, 1.5]) {
      await expect(setPricingSettings(db, admin, { foundingMonths: bad })).rejects.toMatchObject({
        code: "INVALID_MONTHS",
      });
    }
  });
});

describe("per-ton buyer fee", () => {
  async function buy(buyer: Awaited<ReturnType<typeof makeBuyer>>, fees = FEES) {
    const farmer = await makeFarmer();
    const listing = await makeListing(farmer.profile.id);
    // 500 bu of corn x 56 lb = 28,000 lb = 14 short tons.
    const { order } = await directPurchase(
      db,
      { profileId: buyer.profile.id, userId: buyer.user.id },
      listing.id,
      500,
      { reservationMinutes: 30, fees },
    );
    return order;
  }

  it("charges the standard rate per short ton without a subscription", async () => {
    const order = await buy(await makeBuyer());
    expect(order).toMatchObject({
      feeTons: "14.000",
      feeRatePerTon: "1.5000",
      feeTier: "STANDARD",
      platformFeeAmount: "21.00",
      checkoutTotal: "2521.00",
    });
  });

  it("charges subscribers and founding members their rate, whichever is cheaper", async () => {
    const admin = await makeAdmin();
    const sub = await makeBuyer();
    await updateMembership(db, admin, sub.user.id, {
      subscribedUntil: new Date(Date.now() + 30 * DAY),
    });
    expect(await buy(sub)).toMatchObject({ feeTier: "SUBSCRIBER", platformFeeAmount: "10.50" });

    const founder = await makeBuyer();
    await updateMembership(db, admin, founder.user.id, {
      foundingUntil: new Date(Date.now() + 30 * DAY),
    });
    expect(await buy(founder)).toMatchObject({ feeTier: "FOUNDING", platformFeeAmount: "7.00" });

    const lapsed = await makeBuyer();
    await updateMembership(db, admin, lapsed.user.id, {
      subscribedUntil: new Date(Date.now() - DAY),
    });
    expect(await buy(lapsed)).toMatchObject({ feeTier: "STANDARD" });
  });

  it("confirms an order with a $0 fee without any card payment", async () => {
    const buyer = await makeBuyer();
    const order = await buy(buyer, { ...FEES, standardPerTon: "0.00" });
    expect(order.platformFeeAmount).toBe("0.00");
    const who = { profileId: buyer.profile.id, userId: buyer.user.id };
    expect(await confirmNoFeeOrder(db, who, order.id)).toBe(true);
    const [paid] = await db.select().from(s.orders).where(eq(s.orders.id, order.id));
    expect(paid).toMatchObject({ orderStatus: "PAID", paymentStatus: "SUCCEEDED" });
    const attempts = await db
      .select()
      .from(s.paymentAttempts)
      .where(eq(s.paymentAttempts.orderId, order.id));
    expect(attempts).toHaveLength(0);

    // An order that does have a fee is left alone for the normal checkout.
    const charged = await buy(await makeBuyer());
    const owner = await db
      .select({ userId: s.buyerProfiles.userId })
      .from(s.buyerProfiles)
      .where(eq(s.buyerProfiles.id, charged.buyerProfileId));
    expect(
      await confirmNoFeeOrder(
        db,
        { profileId: charged.buyerProfileId, userId: owner[0].userId },
        charged.id,
      ),
    ).toBe(false);
  });
});

describe("memberships", () => {
  it("enrolls new buyers and carriers as founding members only while the program is open", async () => {
    const buyer = await makeBuyer();
    const farmer = await makeFarmer();
    const later = await makeBuyer();
    const now = new Date("2026-12-15T12:00:00Z");
    await db.transaction(async (tx) => {
      const open = { foundingProgramOpen: true, foundingMonths: 3 };
      await enrollFoundingMemberOnSignup(tx, { id: buyer.user.id, role: "BUYER" }, open, now);
      await enrollFoundingMemberOnSignup(tx, { id: farmer.user.id, role: "FARMER" }, open, now);
      await enrollFoundingMemberOnSignup(
        tx,
        { id: later.user.id, role: "BUYER" },
        { ...open, foundingProgramOpen: false },
        now,
      );
    });
    const m = await getMembership(db, buyer.user.id, now);
    expect(m.foundingUntil?.toISOString()).toBe("2027-03-15T12:00:00.000Z");
    expect(m).toMatchObject({ founding: true, active: true, subscribed: false });
    expect((await getMembership(db, farmer.user.id, now)).foundingUntil).toBeNull();
    expect((await getMembership(db, later.user.id, now)).active).toBe(false);
  });

  it("lets an admin set and clear dates for buyers and carriers only, with an audit trail", async () => {
    const admin = await makeAdmin();
    const carrier = await makeTransport();
    const until = new Date(Date.now() + 10 * DAY);
    await updateMembership(db, admin, carrier.user.id, { subscribedUntil: until });
    expect(await getMembership(db, carrier.user.id)).toMatchObject({ subscribed: true });
    await updateMembership(db, admin, carrier.user.id, { subscribedUntil: null });
    expect(await getMembership(db, carrier.user.id)).toMatchObject({ active: false });

    const farmer = await makeFarmer();
    await expect(
      updateMembership(db, admin, farmer.user.id, { subscribedUntil: until }),
    ).rejects.toMatchObject({ code: "NO_PLAN" });
    const audit = await db
      .select()
      .from(s.auditEvents)
      .where(eq(s.auditEvents.entityId, carrier.user.id));
    expect(audit.filter((a) => a.action === "admin.membership_changed")).toHaveLength(2);
  });

  it("requires a carrier subscription to bid only when an admin turns it on", async () => {
    const admin = await makeAdmin();
    const carrier = await makeTransport();
    await assertCarrierMayBid(db, carrier.profile.id); // off by default: anyone may bid

    await setPricingSettings(db, admin, { transportSubscriptionRequired: true });
    try {
      await expect(assertCarrierMayBid(db, carrier.profile.id)).rejects.toMatchObject({
        code: "SUBSCRIPTION_REQUIRED",
      });
      await updateMembership(db, admin, carrier.user.id, {
        foundingUntil: new Date(Date.now() + DAY),
      });
      await assertCarrierMayBid(db, carrier.profile.id);
    } finally {
      await db.delete(s.platformSettings);
    }
  });
});

describe("off-platform payment confirmation", () => {
  it("lets each side confirm once, records it, and tells the other side", async () => {
    const { buyer, farmer, order } = await makePaidOrder({ freight: false });
    await db.update(s.orders).set({ paymentStatus: "SUCCEEDED" }).where(eq(s.orders.id, order.id));
    const buyerWho = {
      party: "BUYER" as const,
      profileId: buyer.profile.id,
      userId: buyer.user.id,
    };
    const sellerWho = {
      party: "SELLER" as const,
      profileId: farmer.profile.id,
      userId: farmer.user.id,
    };

    expect(await confirmOffPlatformPayment(db, buyerWho, order.id)).toEqual({
      alreadyConfirmed: false,
    });
    expect(await confirmOffPlatformPayment(db, buyerWho, order.id)).toEqual({
      alreadyConfirmed: true,
    });
    const [afterBuyer] = await db.select().from(s.orders).where(eq(s.orders.id, order.id));
    expect(afterBuyer.buyerConfirmedPaidAt).not.toBeNull();
    expect(afterBuyer.sellerConfirmedPaidAt).toBeNull();
    // The order status is untouched by a confirmation: this is only an acknowledgement.
    // (`order` was captured before payment, so compare with the status makePaidOrder left it in.)
    expect(afterBuyer.orderStatus).toBe("PAID");

    await confirmOffPlatformPayment(db, sellerWho, order.id);
    const [both] = await db.select().from(s.orders).where(eq(s.orders.id, order.id));
    expect(both.sellerConfirmedPaidAt).not.toBeNull();

    const events = await db.select().from(s.orderEvents).where(eq(s.orderEvents.orderId, order.id));
    expect(events.map((e) => e.type)).toEqual(
      expect.arrayContaining(["BUYER_CONFIRMED_PAID", "SELLER_CONFIRMED_PAID"]),
    );
    const toSeller = await db
      .select()
      .from(s.notifications)
      .where(eq(s.notifications.userId, farmer.user.id));
    expect(toSeller.map((n) => n.type)).toContain("BUYER_CONFIRMED_PAID");
  });

  it("refuses strangers and orders whose platform fee is unpaid", async () => {
    const { order } = await makePaidOrder({ freight: false });
    const stranger = await makeBuyer();
    await expect(
      confirmOffPlatformPayment(
        db,
        { party: "BUYER", profileId: stranger.profile.id, userId: stranger.user.id },
        order.id,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    const { buyer, order: unpaid } = await makePaidOrder({ freight: false });
    await db.update(s.orders).set({ paymentStatus: "PENDING" }).where(eq(s.orders.id, unpaid.id));
    await expect(
      confirmOffPlatformPayment(
        db,
        { party: "BUYER", profileId: buyer.profile.id, userId: buyer.user.id },
        unpaid.id,
      ),
    ).rejects.toMatchObject({ code: "NOT_PAID" });
  });

  it("shows each side the other's contact details only once the fee is paid", async () => {
    const { buyer, farmer, order } = await makePaidOrder({ freight: false });
    await db.update(s.orders).set({ paymentStatus: "SUCCEEDED" }).where(eq(s.orders.id, order.id));
    const asSeller = await getFarmerOrder(db, farmer.profile.id, order.id);
    expect(asSeller?.buyerContact).toMatchObject({ phone: "555-0200", email: buyer.user.email });
    const asBuyer = await getBuyerOrder(db, buyer.profile.id, order.id);
    expect(asBuyer?.sellerContact).toMatchObject({ phone: "555-0100", email: farmer.user.email });
  });
});

describe("seller invoice", () => {
  it("emails the buyer the grain total from the database, records it, and can be re-sent", async () => {
    const { buyer, farmer, order } = await makePaidOrder({ freight: false });
    await db.update(s.orders).set({ paymentStatus: "SUCCEEDED" }).where(eq(s.orders.id, order.id));
    const seller = { profileId: farmer.profile.id, userId: farmer.user.id };

    const first = await sendInvoice(db, seller, order.id, {
      paymentInstructions: "Bank: Test Bank\nAccount: 12345678",
      dueDate: "2030-01-31",
    });
    expect(first).toEqual({ resent: false });
    const [row] = await db.select().from(s.orders).where(eq(s.orders.id, order.id));
    expect(row.invoiceSentAt).not.toBeNull();
    expect(row.invoicePaymentInstructions).toContain("12345678");
    expect(row.invoiceDueDate).toBe("2030-01-31");

    const mails = await db
      .select()
      .from(s.emailOutbox)
      .where(eq(s.emailOutbox.toEmail, buyer.user.email));
    const invoice = mails.find((m) => m.template === "INVOICE_FROM_SELLER");
    expect(invoice?.payload).toMatchObject({
      amount: expect.stringContaining("1,500"), // 300 x $5: the order's grain total
      sellerEmail: farmer.user.email,
    });

    expect(
      await sendInvoice(db, seller, order.id, {
        paymentInstructions: "Cheque to Test Farm",
        dueDate: null,
      }),
    ).toEqual({ resent: true });
    const events = await db.select().from(s.orderEvents).where(eq(s.orderEvents.orderId, order.id));
    expect(events.map((e) => e.type)).toEqual(
      expect.arrayContaining(["INVOICE_SENT", "INVOICE_RESENT"]),
    );
  });

  it("refuses another seller, and an order whose platform fee is unpaid", async () => {
    const { farmer, order } = await makePaidOrder({ freight: false });
    const stranger = await makeFarmer();
    await db.update(s.orders).set({ paymentStatus: "SUCCEEDED" }).where(eq(s.orders.id, order.id));
    await expect(
      sendInvoice(db, { profileId: stranger.profile.id, userId: stranger.user.id }, order.id, {
        paymentInstructions: "Bank details here",
        dueDate: null,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    await db.update(s.orders).set({ paymentStatus: "PENDING" }).where(eq(s.orders.id, order.id));
    await expect(
      sendInvoice(db, { profileId: farmer.profile.id, userId: farmer.user.id }, order.id, {
        paymentInstructions: "Bank details here",
        dueDate: null,
      }),
    ).rejects.toMatchObject({ code: "NOT_PAID" });
  });
});
