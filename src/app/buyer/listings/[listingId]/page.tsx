import type { Metadata } from "next";
import { MarketplaceDetailPage } from "@/features/listings/components/MarketplaceDetailPage";
import { PurchasePanel } from "@/features/orders/components/PurchasePanel";
import { purchaseOptions } from "@/server/config/purchase";
import { requireRole } from "@/server/auth/guards";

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
      extra={async (listing) => (
        <PurchasePanel
          listingId={listing.id}
          askingPricePerBushel={listing.askingPricePerBushel}
          availableQuantity={listing.availableQuantity}
          platformFeePercent={(await purchaseOptions()).platformFeePercent}
          minPurchaseQuantity={listing.minPurchaseQuantity}
          unit={listing.quantityUnit}
        />
      )}
    />
  );
}
