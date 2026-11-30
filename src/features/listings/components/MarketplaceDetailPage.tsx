import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button, Card, Result } from "antd";
import { PageHeader } from "@/components/ui/PageHeader";
import { db } from "@/server/db";
import { releaseExpiredReservationsIfDue } from "@/server/jobs/release-expired";
import {
  getListingPhotos,
  getMarketplaceListing,
  type MarketplaceListing,
} from "@/server/services/listings";
import { ListingGallery } from "@/features/media/components/ListingGallery";
import { getRatingSummary } from "@/server/services/reviews";
import { uuidSchema } from "../schemas";
import { ListingSummary } from "./ListingSummary";

interface Props {
  listingId: string;
  backHref: string;
  backLabel: string;
  /** Role-specific panels rendered under the facts (bids, purchase actions...). */
  extra?: (listing: MarketplaceListing) => Promise<ReactNode>;
}

/** Listing page for buyers and transporters; role panels are supplied through `extra`. */
export async function MarketplaceDetailPage({ listingId, backHref, backLabel, extra }: Props) {
  if (!uuidSchema.safeParse(listingId).success) notFound();
  await releaseExpiredReservationsIfDue();
  const listing = await getMarketplaceListing(db, listingId);

  if (!listing) {
    return (
      <Result
        status="warning"
        title="This listing is no longer available"
        subTitle="It may have been sold or withdrawn by the seller."
        extra={
          <Link href={backHref}>
            <Button type="primary">{backLabel}</Button>
          </Link>
        }
      />
    );
  }

  const [sellerRating, photos] = await Promise.all([
    getRatingSummary(db, "FARMER", listing.farmerProfileId),
    getListingPhotos(db, listing.id),
  ]);

  return (
    <>
      <PageHeader
        title={`${listing.commodityType} - ${listing.gradeQuality}`}
        subtitle="Listing details"
        extra={
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Link href={backHref}>
              <Button>{backLabel}</Button>
            </Link>
          </div>
        }
      />
      {photos.length > 0 && (
        <Card style={{ marginBottom: 16 }}>
          <ListingGallery photos={photos} title={listing.commodityType} />
        </Card>
      )}
      <Card style={{ marginBottom: 16 }}>
        <ListingSummary {...listing} sellerRating={sellerRating} />
      </Card>
      {extra ? await extra(listing) : null}
    </>
  );
}
