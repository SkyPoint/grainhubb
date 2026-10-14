import type { Metadata } from "next";
import { LoadsView } from "@/features/bids/components/LoadsView";
import { firstParams } from "@/features/listings/schemas";
import { z } from "zod";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getTransportProfileId } from "@/server/services/profiles";
import { getTransportLoads } from "@/server/services/transport-selection";

export const metadata: Metadata = { title: "Awarded loads" };
export const dynamic = "force-dynamic";

const query = z.object({ page: z.coerce.number().int().min(1).max(10_000).catch(1) });

export default async function LoadsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireRole("TRANSPORT");
  const { page } = query.parse(firstParams(await searchParams));
  const result = await getTransportLoads(db, await getTransportProfileId(db, user.id), {
    page,
    pageSize: 10,
  });
  return (
    <LoadsView
      rows={result.rows}
      total={result.total}
      page={result.page}
      pageSize={result.pageSize}
    />
  );
}
