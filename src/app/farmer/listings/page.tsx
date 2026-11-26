import type { Metadata } from "next";
import { FarmerListingsView } from "@/features/listings/components/FarmerListingsView";
import { farmerListQuerySchema, firstParams } from "@/features/listings/schemas";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { releaseExpiredReservationsIfDue } from "@/server/jobs/release-expired";
import { getFarmerListingCounts, getFarmerListings } from "@/server/services/listings";
import { getFarmerProfileId } from "@/server/services/profiles";

export const metadata: Metadata = { title: "My listings" };

export default async function FarmerListingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireRole("FARMER");
  const farmerProfileId = await getFarmerProfileId(db, user.id);
  await releaseExpiredReservationsIfDue();
  const query = farmerListQuerySchema.parse(firstParams(await searchParams));
  const [result, counts] = await Promise.all([
    getFarmerListings(db, farmerProfileId, query),
    getFarmerListingCounts(db, farmerProfileId),
  ]);
  return (
    <FarmerListingsView
      rows={result.rows}
      total={result.total}
      page={result.page}
      pageSize={result.pageSize}
      status={query.status}
      counts={counts}
    />
  );
}
