import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as s from "@/server/db/schema";
import { getPlatformFee, setPlatformFee } from "@/server/services/settings";
import { confirmOffPlatformPayment, sendInvoice } from "@/server/services/off-platform-payment";
import { getBuyerOrder, getFarmerOrder } from "@/server/services/orders";
import { db, makeBuyer, makeFarmer, makePaidOrder } from "./helpers";

async function makeAdmin() {
  const [user] = await db
    .insert(s.users)
    .values({ email: `admin-${Date.now()}@test.dev`, passwordHash: "x", role: "ADMIN" })
    .returning();
  return user;
}

describe("platform fee setting", () => {
  it("falls back to the default until an admin sets it, then uses the saved value", async () => {
    await db.delete(s.platformSettings);
    expect(await getPlatformFee(db, 3)).toMatchObject({ percent: 3, isSet: false });

    const admin = await makeAdmin();
    await setPlatformFee(db, admin, 7.5);
    expect(await getPlatformFee(db, 3)).toMatchObject({ percent: 7.5, isSet: true });

    await setPlatformFee(db, admin, 5);
    expect((await getPlatformFee(db, 3)).percent).toBe(5);
    const audit = await db.select().from(s.auditEvents);
    expect(audit.filter((a) => a.action === "settings.platform_fee_changed")).toHaveLength(2);
  });

  it("rejects a zero, negative, too large or over-precise fee", async () => {
    const admin = await makeAdmin();
    for (const bad of [0, -1, 100.5, 2.555, Number.NaN]) {
      await expect(setPlatformFee(db, admin, bad)).rejects.toMatchObject({ code: "INVALID_FEE" });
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
