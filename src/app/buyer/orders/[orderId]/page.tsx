import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { OrderDetailView } from "@/features/orders/components/OrderDetailView";
import { uuidSchema } from "@/features/listings/schemas";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getPaymentProvider } from "@/server/integrations/payment";
import { sendQueuedEmailsSoon } from "@/server/integrations/mailer";
import { releaseExpiredReservationsIfDue } from "@/server/jobs/release-expired";
import { logger } from "@/server/logging/logger";
import { getBuyerOrder } from "@/server/services/orders";
import { reconcilePendingPayment } from "@/server/services/payments";
import { getBuyerProfileId, getOwnProfile } from "@/server/services/profiles";
import { getFreightStatus, getSelectedCarrier } from "@/server/services/transport-selection";
import { getOrderReviewState } from "@/server/services/reviews";

export const metadata: Metadata = { title: "Order" };
export const dynamic = "force-dynamic";

export default async function BuyerOrderPage({ params }: { params: Promise<{ orderId: string }> }) {
  const user = await requireRole("BUYER");
  const { orderId } = await params;
  if (!uuidSchema.safeParse(orderId).success) notFound();
  const buyerProfileId = await getBuyerProfileId(db, user.id);
  await releaseExpiredReservationsIfDue(); // an unpaid order past its time shows as cancelled
  let data = await getBuyerOrder(db, buyerProfileId, orderId);
  if (!data) notFound(); // another buyer's order looks like a missing one

  // A buyer who paid but whose webhook is late (or lost) should not see "pending payment" here.
  if (data.order.paymentStatus === "PENDING" && data.order.orderStatus === "PENDING_PAYMENT") {
    try {
      if (await reconcilePendingPayment(db, getPaymentProvider(), orderId)) {
        sendQueuedEmailsSoon();
        data = (await getBuyerOrder(db, buyerProfileId, orderId)) ?? data;
      }
    } catch (err) {
      logger.error({ err, orderId }, "payment lookup failed");
    }
  }

  const [carrier, freight, reviews, profile] = await Promise.all([
    getSelectedCarrier(db, buyerProfileId, orderId),
    getFreightStatus(db, buyerProfileId, orderId),
    getOrderReviewState(db, buyerProfileId, orderId),
    getOwnProfile(db, user.id, "BUYER"),
  ]);
  const buyer = profile.role === "BUYER" ? profile.data : null;
  return (
    <OrderDetailView
      role="buyer"
      data={{
        ...data,
        carrier,
        freight: freight?.canRequest
          ? {
              ...freight,
              suggested: { city: buyer?.city ?? null, state: buyer?.state ?? null },
            }
          : null,
        reviews,
      }}
    />
  );
}
