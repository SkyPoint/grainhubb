import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { LoadDetail } from "@/features/bids/components/LoadsView";
import { uuidSchema } from "@/features/listings/schemas";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getTransportProfileId } from "@/server/services/profiles";
import { getTransportLoad } from "@/server/services/transport-selection";

export const metadata: Metadata = { title: "Load" };
export const dynamic = "force-dynamic";

export default async function LoadPage({ params }: { params: Promise<{ orderId: string }> }) {
  const user = await requireRole("TRANSPORT");
  const { orderId } = await params;
  if (!uuidSchema.safeParse(orderId).success) notFound();
  const load = await getTransportLoad(db, await getTransportProfileId(db, user.id), orderId);
  if (!load) notFound(); // another carrier's load looks like a missing one
  return <LoadDetail load={load} />;
}
