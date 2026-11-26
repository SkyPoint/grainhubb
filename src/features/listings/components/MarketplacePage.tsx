import { db } from "@/server/db";
import { releaseExpiredReservationsIfDue } from "@/server/jobs/release-expired";
import { getOpenCommodities, searchMarketplace } from "@/server/services/listings";
import { firstParams, marketplaceQuerySchema } from "../schemas";
import { MarketplaceView } from "./MarketplaceView";

interface Props {
  title: string;
  subtitle: string;
  basePath: string;
  detailBase: string;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** Server component: parses the URL, queries Postgres (paginated) and renders the shared view. */
export async function MarketplacePage({ searchParams, ...view }: Props) {
  const query = marketplaceQuerySchema.parse(firstParams(await searchParams));
  await releaseExpiredReservationsIfDue(); // stock held by an expired reservation goes back on sale
  const [result, commodities] = await Promise.all([
    searchMarketplace(db, query),
    getOpenCommodities(db),
  ]);
  return (
    <MarketplaceView
      {...view}
      rows={result.rows}
      total={result.total}
      query={query}
      commodities={commodities}
    />
  );
}
