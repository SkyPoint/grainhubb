import type { Metadata } from "next";
import { OrdersView } from "@/features/orders/components/OrdersView";
import { orderListQuerySchema } from "@/features/orders/schemas";
import { firstParams } from "@/features/listings/schemas";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getFarmerOrders, getOrderCounts } from "@/server/services/orders";
import { getFarmerProfileId } from "@/server/services/profiles";

export const metadata: Metadata = { title: "Orders" };

export default async function FarmerOrdersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireRole("FARMER");
  const farmerProfileId = await getFarmerProfileId(db, user.id);
  const query = orderListQuerySchema.parse(firstParams(await searchParams));
  const [result, counts] = await Promise.all([
    getFarmerOrders(db, farmerProfileId, query),
    getOrderCounts(db, { farmerProfileId }),
  ]);
  return (
    <OrdersView
      role="farmer"
      rows={result.rows}
      total={result.total}
      page={result.page}
      pageSize={result.pageSize}
      status={query.status}
      counts={counts}
    />
  );
}
