import type { Metadata } from "next";
import { FreightLoadsView } from "@/features/bids/components/FreightViews";
import { freightLoadsQuerySchema } from "@/features/bids/schemas";
import { firstParams } from "@/features/listings/schemas";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getOpenFreightLoads } from "@/server/services/bids";
import { getTransportProfileId } from "@/server/services/profiles";

export const metadata: Metadata = { title: "Available loads" };
export const dynamic = "force-dynamic";

export default async function FreightLoadsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireRole("TRANSPORT");
  const query = freightLoadsQuerySchema.parse(firstParams(await searchParams));
  const result = await getOpenFreightLoads(db, await getTransportProfileId(db, user.id), query);
  return (
    <FreightLoadsView
      rows={result.rows}
      total={result.total}
      page={result.page}
      pageSize={result.pageSize}
    />
  );
}
