import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { Button } from "antd";
import { PageHeader } from "@/components/ui/PageHeader";
import { BidPanel } from "@/features/bids/components/BidPanel";
import { FreightLoadSummary } from "@/features/bids/components/FreightViews";
import { uuidSchema } from "@/features/listings/schemas";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getFreightLoad } from "@/server/services/bids";
import { getTransportProfileId } from "@/server/services/profiles";
import { getMembership } from "@/server/services/memberships";
import { getPricingSettings } from "@/server/services/settings";

export const metadata: Metadata = { title: "Load" };
export const dynamic = "force-dynamic";

export default async function FreightLoadPage({
  params,
}: {
  params: Promise<{ orderId: string }>;
}) {
  const user = await requireRole("TRANSPORT");
  const { orderId } = await params;
  if (!uuidSchema.safeParse(orderId).success) notFound();

  const found = await getFreightLoad(db, await getTransportProfileId(db, user.id), orderId);
  if (!found) notFound(); // closed loads this company never bid on look missing
  const { load, myBid } = found;
  // Won it: the awarded-load page has the addresses and contacts.
  if (myBid?.status === "SELECTED") redirect(`/transport/loads/${orderId}`);

  const mineLive = myBid && myBid.status !== "WITHDRAWN";
  const [pricing, membership] = await Promise.all([
    getPricingSettings(db),
    getMembership(db, user.id),
  ]);
  return (
    <>
      <PageHeader
        title={`Load GH-${load.orderNumber}`}
        subtitle={`${load.commodityType} - ${load.gradeQuality}`}
        extra={
          <Link href="/transport/freight">
            <Button>All loads</Button>
          </Link>
        }
      />
      <div style={{ display: "grid", gap: 16, gridTemplateColumns: "minmax(0, 1fr)" }}>
        <FreightLoadSummary load={load} />
        <BidPanel
          orderId={load.orderId}
          loadOpen={load.open}
          bid={myBid}
          basis={{
            commodity: load.commodityType,
            quantity: load.quantity,
            unit: load.quantityUnit,
          }}
          otherBidCount={Math.max(0, load.liveBidCount - (mineLive ? 1 : 0))}
          subscriptionRequired={pricing.transportSubscriptionRequired && !membership.active}
        />
      </div>
    </>
  );
}
