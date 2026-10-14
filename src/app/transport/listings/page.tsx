import type { Metadata } from "next";
import { MarketplacePage } from "@/features/listings/components/MarketplacePage";
import { requireRole } from "@/server/auth/guards";

export const metadata: Metadata = { title: "Loads" };

export default async function TransportListings({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireRole("TRANSPORT");
  return (
    <MarketplacePage
      title="Available loads"
      subtitle="Active grain listings you can quote transportation for."
      basePath="/transport/listings"
      detailBase="/transport/listings"
      searchParams={searchParams}
    />
  );
}
