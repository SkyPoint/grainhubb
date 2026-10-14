import type { Metadata } from "next";
import { BidPanel } from "@/features/bids/components/BidPanel";
import { MarketplaceDetailPage } from "@/features/listings/components/MarketplaceDetailPage";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { countLiveBids, getLiveBid } from "@/server/services/bids";
import { getTransportProfileId } from "@/server/services/profiles";

export const metadata: Metadata = { title: "Load" };

export default async function TransportListingPage({
  params,
}: {
  params: Promise<{ listingId: string }>;
}) {
  const user = await requireRole("TRANSPORT");
  const { listingId } = await params;
  const companyId = await getTransportProfileId(db, user.id);

  return (
    <MarketplaceDetailPage
      listingId={listingId}
      backHref="/transport/listings"
      backLabel="Back to loads"
      extra={async (listing) => {
        const [bid, count] = await Promise.all([
          getLiveBid(db, companyId, listing.id),
          countLiveBids(db, listing.id),
        ]);
        return (
          <BidPanel
            listingId={listing.id}
            listingOpen
            bid={bid}
            otherBidCount={bid ? count - 1 : count}
          />
        );
      }}
    />
  );
}
