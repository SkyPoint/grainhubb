import type { Metadata } from "next";
import { getNotifications } from "@/server/services/notifications";
import { notificationHref } from "@/features/notifications/links";
import { RoleDashboard } from "@/components/ui/RoleDashboard";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getFarmerListingCounts } from "@/server/services/listings";
import { getOfferCounts } from "@/server/services/offers";
import { getOrderCounts } from "@/server/services/orders";
import { getFarmerProfileId } from "@/server/services/profiles";

export const metadata: Metadata = { title: "Farmer dashboard" };

export default async function FarmerDashboard() {
  const user = await requireRole("FARMER");
  const farmerProfileId = await getFarmerProfileId(db, user.id);
  const [counts, offers, orders] = await Promise.all([
    getFarmerListingCounts(db, farmerProfileId),
    getOfferCounts(db, { farmerProfileId }),
    getOrderCounts(db, { farmerProfileId }),
  ]);
  const activity = (await getNotifications(db, user.id, 5)).map((n) => ({
    id: n.id,
    title: n.title,
    body: n.body,
    createdAt: n.createdAt,
    href: notificationHref("FARMER", n.entityType, n.entityId),
  }));
  return (
    <RoleDashboard
      title="Farmer dashboard"
      subtitle="Your listings, offers and orders at a glance."
      accountStatus={user.status}
      stats={[
        { label: "Active listings", value: counts.ACTIVE + counts.PARTIALLY_SOLD },
        { label: "Pending offers", value: offers.PENDING },
        { label: "Awaiting payment", value: orders.PENDING_PAYMENT },
        { label: "Paid orders", value: orders.PAID },
      ]}
      emptyTitle="No activity yet"
      activity={activity}
    />
  );
}
