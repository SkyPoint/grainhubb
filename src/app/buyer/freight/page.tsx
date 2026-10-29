import type { Metadata } from "next";
import { FreightQuotesView } from "@/features/orders/components/FreightQuotesView";
import { freightQuotesQuerySchema } from "@/features/orders/schemas";
import { firstParams } from "@/features/listings/schemas";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getBuyerProfileId } from "@/server/services/profiles";
import { getBuyerFreightQuotes } from "@/server/services/transport-selection";

export const metadata: Metadata = { title: "Freight quotes" };
export const dynamic = "force-dynamic";

export default async function BuyerFreightPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireRole("BUYER");
  const query = freightQuotesQuerySchema.parse(firstParams(await searchParams));
  const result = await getBuyerFreightQuotes(db, await getBuyerProfileId(db, user.id), query);
  return (
    <FreightQuotesView
      rows={result.rows}
      total={result.total}
      page={result.page}
      pageSize={result.pageSize}
      view={query.view}
      counts={result.counts}
      notRequested={result.notRequested}
    />
  );
}
