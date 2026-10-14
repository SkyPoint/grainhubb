import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Button, Card } from "antd";
import { PageHeader } from "@/components/ui/PageHeader";
import { BidPanel } from "@/features/bids/components/BidPanel";
import { ListingSummary } from "@/features/listings/components/ListingSummary";
import { uuidSchema } from "@/features/listings/schemas";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { countLiveBids, getMyBid } from "@/server/services/bids";
import { getMarketplaceListing } from "@/server/services/listings";
import { getTransportProfileId } from "@/server/services/profiles";

export const metadata: Metadata = { title: "Bid" };

export default async function BidDetailPage({ params }: { params: Promise<{ bidId: string }> }) {
  const user = await requireRole("TRANSPORT");
  const { bidId } = await params;
  if (!uuidSchema.safeParse(bidId).success) notFound();

  const mine = await getMyBid(db, await getTransportProfileId(db, user.id), bidId);
  if (!mine) notFound();

  const open = await getMarketplaceListing(db, mine.listing.id);
  const count = await countLiveBids(db, mine.listing.id);

  return (
    <>
      <PageHeader
        title={`${mine.listing.commodityType} - ${mine.listing.gradeQuality}`}
        subtitle="Your bid"
        extra={
          <Link href="/transport/bids">
            <Button>All my bids</Button>
          </Link>
        }
      />
      <div style={{ display: "grid", gap: 16, gridTemplateColumns: "minmax(0, 1fr)" }}>
        <BidPanel
          listingId={mine.listing.id}
          listingOpen={open !== null}
          bid={mine.bid}
          otherBidCount={mine.bid.status === "WITHDRAWN" ? count : Math.max(0, count - 1)}
        />
        {open && (
          <Card title="Load details">
            <ListingSummary {...open} />
          </Card>
        )}
      </div>
    </>
  );
}
