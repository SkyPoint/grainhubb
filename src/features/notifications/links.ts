import type { UserRole } from "@/lib/constants/enums";

/** Where a notification should take its recipient, by role. Falls back to the notifications page. */
export function notificationHref(
  role: UserRole,
  entityType: string | null,
  entityId: string | null,
): string {
  const fallback = "/account/notifications";
  if (!entityType) return fallback;
  const r = role.toLowerCase();
  switch (entityType) {
    case "order":
      if (!entityId) return fallback;
      return role === "TRANSPORT" ? `/transport/loads/${entityId}` : `/${r}/orders/${entityId}`;
    case "offer":
      return role === "FARMER" ? "/farmer/offers" : role === "BUYER" ? "/buyer/offers" : fallback;
    case "listing":
      if (!entityId) return fallback;
      return role === "ADMIN" ? "/admin/listings" : `/${r}/listings/${entityId}`;
    case "freight":
      if (!entityId) return fallback;
      return role === "TRANSPORT" ? `/transport/freight/${entityId}` : `/${r}/orders/${entityId}`;
    case "thread":
      return entityId ? `/messages/${entityId}` : "/messages";
    case "post":
      return entityId ? `/community/${entityId}` : "/community";
    case "sample":
      return role === "ADMIN" ? "/admin/samples" : "/farmer/samples";
    case "review":
      return "/account/profile";
    default:
      return fallback;
  }
}
