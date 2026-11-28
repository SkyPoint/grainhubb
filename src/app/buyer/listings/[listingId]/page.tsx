import type { Metadata } from "next";
import { MarketplaceDetailPage } from "@/features/listings/components/MarketplaceDetailPage";
import { PurchasePanel } from "@/features/orders/components/PurchasePanel";
import { purchaseOptions } from "@/server/config/purchase";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getMembership } from "@/server/services/memberships";
import { resolveFeeTier } from "@/lib/domain/pricing";

export const metadata: Metadata = { title: "Listing" };

export default async function BuyerListingPage({
  params,
}: {
  params: Promise<{ listingId: string }>;
}) {
  const user = await requireRole("BUYER");
  const { listingId } = await params;
  // The buyer's own rate, for the preview only: the server works the fee out again at purchase.
  const [opts, membership] = await Promise.all([purchaseOptions(), getMembership(db, user.id)]);
  const fee = resolveFeeTier(opts.fees, membership);
  return (
    <MarketplaceDetailPage
      listingId={listingId}
      backHref="/buyer/marketplace"
      backLabel="Back to marketplace"
      extra={async (listing) => (
        <PurchasePanel
          listingId={listing.id}
          askingPricePerBushel={listing.askingPricePerBushel}
          availableQuantity={listing.availableQuantity}
          commodity={listing.commodityType}
          fee={fee}
          standardRatePerTon={opts.fees.standardPerTon}
          subscriberRatePerTon={opts.fees.subscriberPerTon}
          minPurchaseQuantity={listing.minPurchaseQuantity}
          unit={listing.quantityUnit}
        />
      )}
    />
  );
}
