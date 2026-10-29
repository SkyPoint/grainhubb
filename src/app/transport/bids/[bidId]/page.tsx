import { notFound, redirect } from "next/navigation";
import { uuidSchema } from "@/features/listings/schemas";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getMyBidOrderId } from "@/server/services/bids";
import { getTransportProfileId } from "@/server/services/profiles";

/** Old bid links: a bid now lives on its load's page. */
export default async function BidDetailPage({ params }: { params: Promise<{ bidId: string }> }) {
  const user = await requireRole("TRANSPORT");
  const { bidId } = await params;
  if (!uuidSchema.safeParse(bidId).success) notFound();
  const orderId = await getMyBidOrderId(db, await getTransportProfileId(db, user.id), bidId);
  if (!orderId) notFound();
  redirect(`/transport/freight/${orderId}`);
}
