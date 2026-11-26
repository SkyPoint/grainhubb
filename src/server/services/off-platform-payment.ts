import { and, eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../db/schema";
import { DomainError } from "../errors";
import { invoiceSent } from "./events";
import { notify, userIdForProfile } from "./notifications";

type Db = NodePgDatabase<Record<string, unknown>>;

export type ConfirmingParty = "BUYER" | "SELLER";

/**
 * The grain is paid for directly between buyer and seller, outside GrainHubb. This only records
 * each side's acknowledgement ("I paid" / "I received payment") so both can see where things stand.
 * It moves no money and changes no order status. Idempotent: confirming twice keeps the first time.
 */
export async function confirmOffPlatformPayment(
  db: Db,
  who: { party: ConfirmingParty; profileId: string; userId: string },
  orderId: string,
): Promise<{ alreadyConfirmed: boolean }> {
  return db.transaction(async (tx) => {
    const ownerColumn = who.party === "BUYER" ? s.orders.buyerProfileId : s.orders.farmerProfileId;
    const [order] = await tx
      .select()
      .from(s.orders)
      .where(and(eq(s.orders.id, orderId), eq(ownerColumn, who.profileId)))
      .for("update");
    if (!order) throw new DomainError("NOT_FOUND", "Order not found");
    if (order.paymentStatus !== "SUCCEEDED") {
      throw new DomainError("NOT_PAID", "The platform fee has not been paid for this order yet");
    }
    const already =
      who.party === "BUYER" ? order.buyerConfirmedPaidAt : order.sellerConfirmedPaidAt;
    if (already) return { alreadyConfirmed: true };

    const now = new Date();
    await tx
      .update(s.orders)
      .set(who.party === "BUYER" ? { buyerConfirmedPaidAt: now } : { sellerConfirmedPaidAt: now })
      .where(eq(s.orders.id, orderId));
    await tx.insert(s.orderEvents).values({
      orderId,
      type: who.party === "BUYER" ? "BUYER_CONFIRMED_PAID" : "SELLER_CONFIRMED_PAID",
      actorUserId: who.userId,
    });

    // Tell the other side, in-app only (no email for a simple acknowledgement).
    const otherUser = await userIdForProfile(
      tx,
      who.party === "BUYER" ? "FARMER" : "BUYER",
      who.party === "BUYER" ? order.farmerProfileId : order.buyerProfileId,
    );
    if (otherUser) {
      await notify(tx, {
        userId: otherUser,
        type: who.party === "BUYER" ? "BUYER_CONFIRMED_PAID" : "SELLER_CONFIRMED_PAID",
        title:
          who.party === "BUYER"
            ? `Buyer says they paid you: order GH-${order.orderNumber}`
            : `Seller confirmed your payment: order GH-${order.orderNumber}`,
        body:
          who.party === "BUYER"
            ? "Confirm on the order once you have received the payment"
            : "Thank you. This order is settled",
        entityType: "order",
        entityId: order.id,
      });
    }
    return { alreadyConfirmed: false };
  });
}

export interface InvoiceInput {
  paymentInstructions: string;
  /** ISO date (YYYY-MM-DD) or null for "no due date". */
  dueDate: string | null;
}

/**
 * The seller invoices the buyer for the grain through GrainHubb: the buyer gets an email (replies go
 * to the seller) and the invoice is shown on both order pages. GrainHubb never touches the money.
 * The amount is always the order's grain total, taken from the database, never from the browser.
 * Sending again updates the invoice and re-sends the email.
 */
export async function sendInvoice(
  db: Db,
  seller: { profileId: string; userId: string },
  orderId: string,
  input: InvoiceInput,
): Promise<{ resent: boolean }> {
  return db.transaction(async (tx) => {
    const [order] = await tx
      .select()
      .from(s.orders)
      .where(and(eq(s.orders.id, orderId), eq(s.orders.farmerProfileId, seller.profileId)))
      .for("update");
    if (!order) throw new DomainError("NOT_FOUND", "Order not found");
    if (order.paymentStatus !== "SUCCEEDED") {
      throw new DomainError("NOT_PAID", "The buyer has not paid the platform fee yet");
    }
    if (order.sellerConfirmedPaidAt) {
      throw new DomainError("ALREADY_SETTLED", "You already confirmed you received this payment");
    }
    const resent = order.invoiceSentAt !== null;
    const [updated] = await tx
      .update(s.orders)
      .set({
        invoiceSentAt: new Date(),
        invoicePaymentInstructions: input.paymentInstructions,
        invoiceDueDate: input.dueDate,
      })
      .where(eq(s.orders.id, orderId))
      .returning();
    await tx.insert(s.orderEvents).values({
      orderId,
      type: resent ? "INVOICE_RESENT" : "INVOICE_SENT",
      actorUserId: seller.userId,
      metadata: { dueDate: input.dueDate },
    });
    await invoiceSent(tx, updated, resent);
    return { resent };
  });
}
