import type { Metadata } from "next";
import { getNotifications } from "@/server/services/notifications";
import { notificationHref } from "@/features/notifications/links";
import { RoleDashboard } from "@/components/ui/RoleDashboard";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getOfferCounts } from "@/server/services/offers";
import { getOrderCounts } from "@/server/services/orders";
import { getBuyerProfileId } from "@/server/services/profiles";

export const metadata: Metadata = { title: "Buyer dashboard" };

export default async function BuyerDashboard() {
  const user = await requireRole("BUYER");
  const buyerProfileId = await getBuyerProfileId(db, user.id);
  const [offers, orders] = await Promise.all([
    getOfferCounts(db, { buyerProfileId }),
    getOrderCounts(db, { buyerProfileId }),
  ]);
  const activity = (await getNotifications(db, user.id, 5)).map((n) => ({
    id: n.id,
    title: n.title,
    body: n.body,
    createdAt: n.createdAt,
    href: notificationHref("BUYER", n.entityType, n.entityId),
  }));
  return (
    <RoleDashboard
      title="Buyer dashboard"
      subtitle="Track your offers and orders."
      accountStatus={user.status}
      stats={[
        { label: "Active offers", value: offers.PENDING },
        { label: "Awaiting payment", value: orders.PENDING_PAYMENT },
        { label: "Paid orders", value: orders.PAID },
      ]}
      emptyTitle="No activity yet"
      activity={activity}
    />
  );
}
