import type { Metadata } from "next";
import { OrdersView } from "@/features/orders/components/OrdersView";
import { orderListQuerySchema } from "@/features/orders/schemas";
import { firstParams } from "@/features/listings/schemas";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { releaseExpiredReservationsIfDue } from "@/server/jobs/release-expired";
import { getBuyerOrders, getOrderCounts } from "@/server/services/orders";
import { getBuyerProfileId } from "@/server/services/profiles";

export const metadata: Metadata = { title: "My orders" };

export default async function BuyerOrdersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireRole("BUYER");
  const buyerProfileId = await getBuyerProfileId(db, user.id);
  await releaseExpiredReservationsIfDue();
  const query = orderListQuerySchema.parse(firstParams(await searchParams));
  const [result, counts] = await Promise.all([
    getBuyerOrders(db, buyerProfileId, query),
    getOrderCounts(db, { buyerProfileId }),
  ]);
  return (
    <OrdersView
      role="buyer"
      rows={result.rows}
      total={result.total}
      page={result.page}
      pageSize={result.pageSize}
      status={query.status}
      counts={counts}
    />
  );
}
