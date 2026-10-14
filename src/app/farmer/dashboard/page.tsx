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
      actions={[
        { label: "New listing", href: "/farmer/listings/new", icon: "plus" },
        { label: "View offers", href: "/farmer/offers", icon: "offers" },
      ]}
      stats={[
        {
          label: "Active listings",
          value: counts.ACTIVE + counts.PARTIALLY_SOLD,
          href: "/farmer/listings",
          icon: "listings",
        },
        { label: "Pending offers", value: offers.PENDING, href: "/farmer/offers", icon: "offers" },
        {
          label: "Awaiting payment",
          value: orders.PENDING_PAYMENT,
          href: "/farmer/orders",
          icon: "payment",
        },
        { label: "Paid orders", value: orders.PAID, href: "/farmer/orders", icon: "paid" },
      ]}
      emptyTitle="No activity yet"
      emptyHint="Offers, orders and payment updates will show up here as they happen."
      activity={activity}
    />
  );
}
