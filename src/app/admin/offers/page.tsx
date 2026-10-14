import type { Metadata } from "next";
import { OffersAdminView } from "@/features/admin/components/AdminMarketViews";
import { statusQuery } from "@/features/admin/schemas";
import { firstParams } from "@/features/listings/schemas";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { listOffers } from "@/server/services/admin";

export const metadata: Metadata = { title: "Offers" };
export const dynamic = "force-dynamic";

export default async function AdminOffersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireRole("ADMIN");
  const q = statusQuery.parse(firstParams(await searchParams));
  const res = await listOffers(db, q);
  return (
    <OffersAdminView
      rows={res.rows}
      total={res.total}
      page={res.page}
      pageSize={res.pageSize}
      status={q.status}
    />
  );
}
