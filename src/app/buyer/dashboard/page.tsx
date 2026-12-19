import type { Metadata } from "next";
import { getNotifications } from "@/server/services/notifications";
import { notificationHref } from "@/features/notifications/links";
import { RoleDashboard } from "@/components/ui/RoleDashboard";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { PlanCard } from "@/features/pricing/components/PlanCard";
import { getMembership } from "@/server/services/memberships";
import { getPricingSettings } from "@/server/services/settings";
import { getOfferCounts } from "@/server/services/offers";
import { getOrderCounts } from "@/server/services/orders";
import { getBuyerProfileId } from "@/server/services/profiles";
import { countFreightAwaitingChoice } from "@/server/services/transport-selection";

export const metadata: Metadata = { title: "Buyer dashboard" };

export default async function BuyerDashboard() {
  const user = await requireRole("BUYER");
  const buyerProfileId = await getBuyerProfileId(db, user.id);
  const [offers, orders, freight] = await Promise.all([
    getOfferCounts(db, { buyerProfileId }),
    getOrderCounts(db, { buyerProfileId }),
    countFreightAwaitingChoice(db, buyerProfileId),
  ]);
  const [membership, pricing] = await Promise.all([
    getMembership(db, user.id),
    getPricingSettings(db),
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
      actions={[
        { label: "Browse marketplace", href: "/buyer/marketplace", icon: "search" },
        { label: "My offers", href: "/buyer/offers", icon: "offers" },
      ]}
      stats={[
        { label: "Active offers", value: offers.PENDING, href: "/buyer/offers", icon: "offers" },
        {
          label: "Checkouts to complete",
          value: orders.PENDING_PAYMENT,
          href: "/buyer/orders",
          icon: "payment",
        },
        { label: "Platform fee paid", value: orders.PAID, href: "/buyer/orders", icon: "paid" },
        {
          label: "Freight quotes to review",
          value: freight,
          href: "/buyer/freight?view=open",
          icon: "loads",
        },
      ]}
      emptyTitle="No activity yet"
      emptyHint="Your offers, orders and payment updates will show up here."
      activity={activity}
      extra={
        <PlanCard
          role="BUYER"
          foundingUntil={membership.foundingUntil}
          subscribedUntil={membership.subscribedUntil}
          founding={membership.founding}
          subscribed={membership.subscribed}
          pricing={pricing}
        />
      }
    />
  );
}
