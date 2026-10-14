import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { OrderDetailView } from "@/features/orders/components/OrderDetailView";
import { uuidSchema } from "@/features/listings/schemas";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getBuyerOrder } from "@/server/services/orders";
import { getBuyerProfileId } from "@/server/services/profiles";
import { getCarrierOptions, getSelectedCarrier } from "@/server/services/transport-selection";
import { getOrderReviewState } from "@/server/services/reviews";

export const metadata: Metadata = { title: "Order" };
export const dynamic = "force-dynamic";

export default async function BuyerOrderPage({ params }: { params: Promise<{ orderId: string }> }) {
  const user = await requireRole("BUYER");
  const { orderId } = await params;
  if (!uuidSchema.safeParse(orderId).success) notFound();
  const buyerProfileId = await getBuyerProfileId(db, user.id);
  const data = await getBuyerOrder(db, buyerProfileId, orderId);
  if (!data) notFound(); // another buyer's order looks like a missing one
  const [carrier, carrierInfo, reviews] = await Promise.all([
    getSelectedCarrier(db, buyerProfileId, orderId),
    getCarrierOptions(db, buyerProfileId, orderId),
    getOrderReviewState(db, buyerProfileId, orderId),
  ]);
  const carrierOptions = carrierInfo?.canSelect ? carrierInfo.options : null;
  return <OrderDetailView role="buyer" data={{ ...data, carrier, carrierOptions, reviews }} />;
}
