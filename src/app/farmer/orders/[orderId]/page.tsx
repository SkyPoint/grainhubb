import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { OrderDetailView } from "@/features/orders/components/OrderDetailView";
import { uuidSchema } from "@/features/listings/schemas";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getFarmerOrder } from "@/server/services/orders";
import { getFarmerProfileId } from "@/server/services/profiles";

export const metadata: Metadata = { title: "Order" };
export const dynamic = "force-dynamic";

export default async function FarmerOrderPage({
  params,
}: {
  params: Promise<{ orderId: string }>;
}) {
  const user = await requireRole("FARMER");
  const { orderId } = await params;
  if (!uuidSchema.safeParse(orderId).success) notFound();
  const data = await getFarmerOrder(db, await getFarmerProfileId(db, user.id), orderId);
  if (!data) notFound();
  return <OrderDetailView role="farmer" data={data} />;
}
