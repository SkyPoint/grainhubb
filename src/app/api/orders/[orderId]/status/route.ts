import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getPaymentProvider } from "@/server/integrations/payment";
import { sendQueuedEmailsSoon } from "@/server/integrations/mailer";
import { logger } from "@/server/logging/logger";
import { getBuyerProfileId } from "@/server/services/profiles";
import { getPaymentState, reconcilePendingPayment } from "@/server/services/payments";
import { uuidSchema } from "@/features/listings/schemas";

export const dynamic = "force-dynamic";

/**
 * Polled by the checkout return page. Reports OUR database state only, buyer-scoped. While the
 * payment is still pending it also asks the provider directly, so a late or missing webhook can
 * never leave a paid buyer waiting forever.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  const user = await getCurrentUser();
  if (!user || user.role !== "BUYER" || !uuidSchema.safeParse(orderId).success) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  const buyerProfileId = await getBuyerProfileId(db, user.id);
  let state = await getPaymentState(db, buyerProfileId, orderId);
  if (!state) return NextResponse.json({ error: "not_found" }, { status: 404 });

  if (state.paymentStatus === "PENDING" && state.attemptStatus === "PENDING") {
    try {
      if (await reconcilePendingPayment(db, getPaymentProvider(), orderId)) {
        sendQueuedEmailsSoon();
        state = (await getPaymentState(db, buyerProfileId, orderId)) ?? state;
      }
    } catch (err) {
      logger.error({ err, orderId }, "payment lookup failed");
    }
  }
  return NextResponse.json(state, { headers: { "Cache-Control": "no-store" } });
}
