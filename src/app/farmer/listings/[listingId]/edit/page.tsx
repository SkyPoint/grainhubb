import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { Card } from "antd";
import { PageHeader } from "@/components/ui/PageHeader";
import { ListingForm } from "@/features/listings/components/ListingForm";
import { uuidSchema } from "@/features/listings/schemas";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getFarmerListing, getListingPhotos } from "@/server/services/listings";
import { mediaEnabled } from "@/server/integrations/cloudinary";
import { getFarmerProfileId } from "@/server/services/profiles";

export const metadata: Metadata = { title: "Edit listing" };

export default async function EditListingPage({
  params,
}: {
  params: Promise<{ listingId: string }>;
}) {
  const user = await requireRole("FARMER");
  const { listingId } = await params;
  if (!uuidSchema.safeParse(listingId).success) notFound();

  const listing = await getFarmerListing(db, await getFarmerProfileId(db, user.id), listingId);
  if (!listing) notFound();
  if (listing.status === "CANCELLED" || listing.status === "SOLD") {
    redirect(`/farmer/listings/${listing.id}`);
  }

  const photos = await getListingPhotos(db, listing.id);
  const locked = Number(listing.reservedQuantity) > 0 || Number(listing.soldQuantity) > 0;

  return (
    <>
      <PageHeader
        title="Edit listing"
        subtitle={`${listing.commodityType} - ${listing.gradeQuality}`}
      />
      <Card>
        <ListingForm
          mode="edit"
          listingId={listing.id}
          locked={locked}
          backHref={`/farmer/listings/${listing.id}`}
          mediaEnabled={mediaEnabled()}
          initial={{
            commodityType: listing.commodityType,
            gradeQuality: listing.gradeQuality,
            totalQuantity: Number(listing.totalQuantity),
            askingPricePerBushel: Number(listing.askingPricePerBushel),
            minPurchaseQuantity: listing.minPurchaseQuantity
              ? Number(listing.minPurchaseQuantity)
              : undefined,
            testWeight: listing.testWeight ? Number(listing.testWeight) : undefined,
            moisturePct: listing.moisturePct ? Number(listing.moisturePct) : undefined,
            proteinPct: listing.proteinPct ? Number(listing.proteinPct) : undefined,
            dockagePct: listing.dockagePct ? Number(listing.dockagePct) : undefined,
            hayType: listing.hayType ?? undefined,
            baleType: listing.baleType ?? undefined,
            baleCount: listing.baleCount ?? undefined,
            location: listing.location,
            pickupAvailability: listing.pickupAvailability,
            notes: listing.notes ?? undefined,
            photos: photos.map((p) => ({ publicId: p.publicId, url: p.url })),
          }}
        />
      </Card>
    </>
  );
}
