import type { Metadata } from "next";
import { ListingsAdminView } from "@/features/admin/components/AdminViews";
import { listingsQuery } from "@/features/admin/schemas";
import { firstParams } from "@/features/listings/schemas";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { listListings } from "@/server/services/admin";

export const metadata: Metadata = { title: "Listings" };
export const dynamic = "force-dynamic";

export default async function AdminListingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireRole("ADMIN");
  const q = listingsQuery.parse(firstParams(await searchParams));
  const res = await listListings(db, q);
  return (
    <ListingsAdminView
      rows={res.rows}
      total={res.total}
      page={res.page}
      pageSize={res.pageSize}
      filters={{ search: q.search, status: q.status }}
    />
  );
}
