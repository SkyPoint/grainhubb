import type { Metadata } from "next";
import { BidList } from "@/features/bids/components/BidList";
import { MarketplaceDetailPage } from "@/features/listings/components/MarketplaceDetailPage";
import { PurchasePanel } from "@/features/orders/components/PurchasePanel";
import { purchaseOptions } from "@/server/config/purchase";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getPublicBidsForListing } from "@/server/services/bids";

export const metadata: Metadata = { title: "Listing" };

export default async function BuyerListingPage({
  params,
}: {
  params: Promise<{ listingId: string }>;
}) {
  await requireRole("BUYER");
  const { listingId } = await params;
  return (
    <MarketplaceDetailPage
      listingId={listingId}
      backHref="/buyer/marketplace"
      backLabel="Back to marketplace"
      extra={async (listing) => {
        const bids = await getPublicBidsForListing(db, listing.id);
        return (
          <>
            <PurchasePanel
              listingId={listing.id}
              askingPricePerBushel={listing.askingPricePerBushel}
              availableQuantity={listing.availableQuantity}
              platformFeePercent={purchaseOptions().platformFeePercent}
              minPurchaseQuantity={listing.minPurchaseQuantity}
            />
            <BidList
              bids={bids}
              footnote="After you buy, you can choose a transportation company, or use your own carrier. Transportation is paid separately to the provider and is not included in GrainHubb checkout."
            />
          </>
        );
      }}
    />
  );
}
