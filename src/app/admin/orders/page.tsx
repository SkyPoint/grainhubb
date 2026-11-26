import type { Metadata } from "next";
import { OrdersAdminView } from "@/features/admin/components/AdminMarketViews";
import { ordersQuery } from "@/features/admin/schemas";
import { firstParams } from "@/features/listings/schemas";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { listOrders } from "@/server/services/admin";

export const metadata: Metadata = { title: "Orders" };
export const dynamic = "force-dynamic";

export default async function AdminOrdersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireRole("ADMIN");
  const q = ordersQuery.parse(firstParams(await searchParams));
  const res = await listOrders(db, q);
  return (
    <OrdersAdminView
      rows={res.rows}
      total={res.total}
      page={res.page}
      pageSize={res.pageSize}
      status={q.status}
      view={q.view}
    />
  );
}
