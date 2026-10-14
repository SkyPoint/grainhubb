import type { Metadata } from "next";
import { MyBidsView } from "@/features/bids/components/MyBidsView";
import { myBidsQuerySchema } from "@/features/bids/schemas";
import { firstParams } from "@/features/listings/schemas";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getMyBids, getTransportBidCounts } from "@/server/services/bids";
import { getTransportProfileId } from "@/server/services/profiles";

export const metadata: Metadata = { title: "My bids" };

export default async function MyBidsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireRole("TRANSPORT");
  const companyId = await getTransportProfileId(db, user.id);
  const query = myBidsQuerySchema.parse(firstParams(await searchParams));
  const [result, counts] = await Promise.all([
    getMyBids(db, companyId, query),
    getTransportBidCounts(db, companyId),
  ]);
  return (
    <MyBidsView
      rows={result.rows}
      total={result.total}
      page={result.page}
      pageSize={result.pageSize}
      status={query.status}
      counts={counts}
    />
  );
}
