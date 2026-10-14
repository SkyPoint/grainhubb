import type { Metadata } from "next";
import { BidsAdminView } from "@/features/admin/components/AdminMarketViews";
import { statusQuery } from "@/features/admin/schemas";
import { firstParams } from "@/features/listings/schemas";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { listBids } from "@/server/services/admin";

export const metadata: Metadata = { title: "Transportation bids" };
export const dynamic = "force-dynamic";

export default async function AdminBidsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireRole("ADMIN");
  const q = statusQuery.parse(firstParams(await searchParams));
  const res = await listBids(db, q);
  return (
    <BidsAdminView
      rows={res.rows}
      total={res.total}
      page={res.page}
      pageSize={res.pageSize}
      status={q.status}
    />
  );
}
