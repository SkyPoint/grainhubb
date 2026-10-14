import type { Metadata } from "next";
import { MarketplacePage } from "@/features/listings/components/MarketplacePage";
import { requireRole } from "@/server/auth/guards";

export const metadata: Metadata = { title: "Marketplace" };

export default async function BuyerMarketplace({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireRole("BUYER");
  return (
    <MarketplacePage
      title="Marketplace"
      subtitle="Find grain for sale from farmers across the network."
      basePath="/buyer/marketplace"
      detailBase="/buyer/listings"
      searchParams={searchParams}
    />
  );
}
