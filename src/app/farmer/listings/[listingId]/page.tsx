import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Alert, Button, Card, Space } from "antd";
import { PageHeader } from "@/components/ui/PageHeader";
import { CancelListingButton } from "@/features/listings/components/CancelListingButton";
import { InventoryBreakdown } from "@/features/listings/components/InventoryBreakdown";
import { ListingSummary } from "@/features/listings/components/ListingSummary";
import { uuidSchema } from "@/features/listings/schemas";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getFarmerListing, getListingPhotos } from "@/server/services/listings";
import { ListingGallery } from "@/features/media/components/ListingGallery";
import { getFarmerProfileId } from "@/server/services/profiles";

export const metadata: Metadata = { title: "Listing" };

export default async function FarmerListingDetail({
  params,
}: {
  params: Promise<{ listingId: string }>;
}) {
  const user = await requireRole("FARMER");
  const { listingId } = await params;
  if (!uuidSchema.safeParse(listingId).success) notFound();

  const farmerProfileId = await getFarmerProfileId(db, user.id);
  const listing = await getFarmerListing(db, farmerProfileId, listingId);
  if (!listing) notFound(); // someone else's listing is indistinguishable from a missing one

  const photos = await getListingPhotos(db, listing.id);
  const editable = listing.status !== "CANCELLED" && listing.status !== "SOLD";
  const hasActivity = Number(listing.reservedQuantity) > 0 || Number(listing.soldQuantity) > 0;
  const canCancelAll = editable && !hasActivity && !listing.salesClosed;
  const canCancelRemainder =
    editable && hasActivity && !listing.salesClosed && Number(listing.availableQuantity) > 0;

  return (
    <>
      <PageHeader
        title={`${listing.commodityType} - ${listing.gradeQuality}`}
        subtitle="Listing details and inventory"
        extra={
          <Space wrap>
            <Link href="/farmer/listings">
              <Button>All listings</Button>
            </Link>
            <Link href={`/farmer/offers?listingId=${listing.id}`}>
              <Button>Offers</Button>
            </Link>
            {editable && (
              <Link href={`/farmer/listings/${listing.id}/edit`}>
                <Button type="primary">Edit</Button>
              </Link>
            )}
            {canCancelAll && <CancelListingButton listingId={listing.id} />}
            {canCancelRemainder && <CancelListingButton listingId={listing.id} mode="REMAINDER" />}
          </Space>
        }
      />
      {listing.status === "PENDING" && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          title="Awaiting approval. This listing is not visible to buyers yet."
        />
      )}
      {listing.salesClosed && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          title="You cancelled the unpurchased portion. Existing purchases are unaffected; nothing more can be bought."
        />
      )}
      <Card title="Photos" style={{ marginBottom: 16 }} data-testid="farmer-listing-photos">
        {photos.length ? (
          <ListingGallery photos={photos} title={listing.commodityType} />
        ) : (
          <span style={{ color: "var(--gh-text-2)" }}>
            No photos yet. Listings with photos get more attention from buyers.
            {editable && (
              <>
                {" "}
                <Link href={`/farmer/listings/${listing.id}/edit`}>Add photos</Link>
              </>
            )}
          </span>
        )}
      </Card>
      <Card title="Inventory" style={{ marginBottom: 16 }}>
        <InventoryBreakdown
          total={listing.totalQuantity}
          available={listing.availableQuantity}
          reserved={listing.reservedQuantity}
          sold={listing.soldQuantity}
          unit={listing.quantityUnit}
        />
      </Card>
      <Card title="Details">
        <ListingSummary
          commodityType={listing.commodityType}
          gradeQuality={listing.gradeQuality}
          askingPricePerBushel={listing.askingPricePerBushel}
          location={listing.location}
          pickupAvailability={listing.pickupAvailability}
          notes={listing.notes}
          status={listing.status}
          createdAt={listing.createdAt}
          quantityUnit={listing.quantityUnit}
          testWeight={listing.testWeight}
          moisturePct={listing.moisturePct}
          proteinPct={listing.proteinPct}
          dockagePct={listing.dockagePct}
          specStatus={listing.specStatus}
          specVerifiedAt={listing.specVerifiedAt}
          specVerificationNote={listing.specVerificationNote}
          hayType={listing.hayType}
          baleType={listing.baleType}
          baleCount={listing.baleCount}
        />
      </Card>
    </>
  );
}
