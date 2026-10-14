import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { CheckoutView } from "@/features/checkout/components/CheckoutView";
import { uuidSchema } from "@/features/listings/schemas";
import { getEnv } from "@/env";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getBuyerOrder } from "@/server/services/orders";
import { getBuyerProfileId } from "@/server/services/profiles";
import { getCarrierOptions } from "@/server/services/transport-selection";

export const metadata: Metadata = { title: "Checkout" };
export const dynamic = "force-dynamic";

export default async function CheckoutPage({ params }: { params: Promise<{ orderId: string }> }) {
  const user = await requireRole("BUYER");
  const { orderId } = await params;
  if (!uuidSchema.safeParse(orderId).success) notFound();

  const buyerProfileId = await getBuyerProfileId(db, user.id);
  const detail = await getBuyerOrder(db, buyerProfileId, orderId);
  if (!detail) notFound();
  const carrierOptions = await getCarrierOptions(db, buyerProfileId, orderId);

  const { order, listing, reservation } = detail;
  const payable =
    order.orderStatus === "PENDING_PAYMENT" &&
    order.paymentStatus === "PENDING" &&
    reservation?.status === "ACTIVE" &&
    reservation.expiresAt > new Date();

  return (
    <CheckoutView
      data={{
        orderId: order.id,
        orderNumber: order.orderNumber,
        commodity: listing.commodityType,
        grade: listing.gradeQuality,
        quantity: order.purchasedQuantity,
        pricePerBushel: order.agreedPricePerBushel,
        commodityTotal: order.commodityTotal,
        platformFeeAmount: order.platformFeeAmount,
        checkoutTotal: order.checkoutTotal,
        currency: getEnv().PAYMENT_CURRENCY,
        options: carrierOptions?.options ?? [],
        payable,
      }}
    />
  );
}
