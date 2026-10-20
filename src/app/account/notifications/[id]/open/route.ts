import { NextResponse, type NextRequest } from "next/server";
import { uuidSchema } from "@/features/listings/schemas";
import { notificationHref } from "@/features/notifications/links";
import { getCurrentUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getNotification, markRead } from "@/server/services/notifications";

/**
 * Opening a notification marks it read and forwards to what it is about (order, offer, listing...).
 * Owner-scoped: someone else's notification id just lands on the notifications page.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/login", req.nextUrl));
  const fallback = new URL("/account/notifications", req.nextUrl);
  if (!uuidSchema.safeParse(id).success) return NextResponse.redirect(fallback);
  const n = await getNotification(db, user.id, id);
  if (!n) return NextResponse.redirect(fallback);
  if (!n.read) await markRead(db, user.id, [n.id]);
  return NextResponse.redirect(
    new URL(notificationHref(user.role, n.entityType, n.entityId), req.nextUrl),
  );
}
