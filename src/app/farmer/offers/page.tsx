import type { Metadata } from "next";
import { OffersView } from "@/features/offers/components/OffersView";
import { offerListQuerySchema } from "@/features/orders/schemas";
import { firstParams } from "@/features/listings/schemas";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getFarmerOffers, getOfferCounts } from "@/server/services/offers";
import { getFarmerProfileId } from "@/server/services/profiles";

export const metadata: Metadata = { title: "Offers" };

export default async function FarmerOffersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireRole("FARMER");
  const farmerProfileId = await getFarmerProfileId(db, user.id);
  const query = offerListQuerySchema.parse(firstParams(await searchParams));
  const [result, counts] = await Promise.all([
    getFarmerOffers(db, farmerProfileId, query),
    getOfferCounts(db, { farmerProfileId }),
  ]);
  return (
    <OffersView
      role="farmer"
      rows={result.rows}
      total={result.total}
      page={result.page}
      pageSize={result.pageSize}
      status={query.status}
      counts={counts}
    />
  );
}
