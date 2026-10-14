import type { Metadata } from "next";
import { getNotifications } from "@/server/services/notifications";
import { notificationHref } from "@/features/notifications/links";
import { RoleDashboard } from "@/components/ui/RoleDashboard";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getTransportBidCounts } from "@/server/services/bids";
import { getAwardedLoadCount } from "@/server/services/transport-selection";
import { getTransportProfileId } from "@/server/services/profiles";

export const metadata: Metadata = { title: "Transportation dashboard" };

export default async function TransportDashboard() {
  const user = await requireRole("TRANSPORT");
  const companyId = await getTransportProfileId(db, user.id);
  const [counts, loads] = await Promise.all([
    getTransportBidCounts(db, companyId),
    getAwardedLoadCount(db, companyId),
  ]);
  const activity = (await getNotifications(db, user.id, 5)).map((n) => ({
    id: n.id,
    title: n.title,
    body: n.body,
    createdAt: n.createdAt,
    href: notificationHref("TRANSPORT", n.entityType, n.entityId),
  }));
  return (
    <RoleDashboard
      title="Transportation dashboard"
      subtitle="Your bids and awarded loads."
      accountStatus={user.status}
      stats={[
        { label: "Active bids", value: counts.ACTIVE },
        {
          label: "Awarded loads",
          value: loads,
        },
      ]}
      emptyTitle="No activity yet"
      activity={activity}
    />
  );
}
