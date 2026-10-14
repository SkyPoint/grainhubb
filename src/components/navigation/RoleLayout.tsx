import type { ReactNode } from "react";
import { requireRole, requireUser } from "@/server/auth/guards";
import type { UserRole } from "@/lib/constants/enums";
import { labEnabled } from "@/server/config/purchase";
import { db } from "@/server/db";
import { getUnreadCount } from "@/server/services/notifications";
import { AppShell } from "./AppShell";
import { LAB_NAV_ITEM } from "./nav-config";

/** Server-side gate + shell. Hiding nav is cosmetic; this redirect is the real protection. */
export async function RoleLayout({ role, children }: { role: UserRole; children: ReactNode }) {
  const user = await requireRole(role);
  const extraNav = role === "ADMIN" && labEnabled() ? [LAB_NAV_ITEM] : [];
  const unread = await getUnreadCount(db, user.id);
  return (
    <AppShell user={{ email: user.email, role: user.role }} extraNav={extraNav} unread={unread}>
      {children}
    </AppShell>
  );
}

/** Shared pages (e.g. /account) render inside whichever shell matches the signed-in role. */
export async function AnyRoleLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  const unread = await getUnreadCount(db, user.id);
  return (
    <AppShell user={{ email: user.email, role: user.role }} unread={unread}>
      {children}
    </AppShell>
  );
}
