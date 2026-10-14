import type { Metadata } from "next";
import { OffersView } from "@/features/offers/components/OffersView";
import { offerListQuerySchema } from "@/features/orders/schemas";
import { firstParams } from "@/features/listings/schemas";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getBuyerOffers, getOfferCounts } from "@/server/services/offers";
import { getBuyerProfileId } from "@/server/services/profiles";

export const metadata: Metadata = { title: "My offers" };

export default async function BuyerOffersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireRole("BUYER");
  const buyerProfileId = await getBuyerProfileId(db, user.id);
  const query = offerListQuerySchema.parse(firstParams(await searchParams));
  const [result, counts] = await Promise.all([
    getBuyerOffers(db, buyerProfileId, query),
    getOfferCounts(db, { buyerProfileId }),
  ]);
  return (
    <OffersView
      role="buyer"
      rows={result.rows}
      total={result.total}
      page={result.page}
      pageSize={result.pageSize}
      status={query.status}
      counts={counts}
    />
  );
}
