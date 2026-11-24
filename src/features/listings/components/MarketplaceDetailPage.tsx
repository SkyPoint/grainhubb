import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button, Card, Result } from "antd";
import { PageHeader } from "@/components/ui/PageHeader";
import { db } from "@/server/db";
import { getMarketplaceListing, type MarketplaceListing } from "@/server/services/listings";
import { getRatingSummary } from "@/server/services/reviews";
import { getCurrentUser } from "@/server/auth/guards";
import { userIdForProfile } from "@/server/services/notifications";
import { MessageMemberButton } from "@/features/community/components/MessageMemberButton";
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

  const [sellerRating, sellerUserId, viewer] = await Promise.all([
    getRatingSummary(db, "FARMER", listing.farmerProfileId),
    userIdForProfile(db, "FARMER", listing.farmerProfileId),
    getCurrentUser(),
  ]);

  return (
    <>
      <PageHeader
        title={`${listing.commodityType} - ${listing.gradeQuality}`}
        subtitle="Listing details"
        extra={
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {sellerUserId && viewer && sellerUserId !== viewer.id && (
              <MessageMemberButton userId={sellerUserId} label="Message seller" />
            )}
            <Link href={backHref}>
              <Button>{backLabel}</Button>
            </Link>
          </div>
        }
      />
      <Card style={{ marginBottom: 16 }}>
        <ListingSummary {...listing} sellerRating={sellerRating} />
      </Card>
      {extra ? await extra(listing) : null}
    </>
  );
}
