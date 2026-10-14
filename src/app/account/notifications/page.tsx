import { requireUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getNotifications, getUnreadCount } from "@/server/services/notifications";
import { notificationHref } from "@/features/notifications/links";
import { NotificationsView } from "@/features/notifications/components/NotificationsView";

export const metadata = { title: "Notifications" };
export const dynamic = "force-dynamic";

export default async function NotificationsPage() {
  const user = await requireUser();
  const [rows, unread] = await Promise.all([
    getNotifications(db, user.id),
    getUnreadCount(db, user.id),
  ]);
  const items = rows.map((n) => ({
    id: n.id,
    title: n.title,
    body: n.body,
    read: n.read,
    createdAt: n.createdAt.toISOString(),
    href: notificationHref(user.role, n.entityType, n.entityId),
  }));
  return <NotificationsView items={items} unread={unread} />;
}
