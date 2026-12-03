import { Suspense, type ReactNode } from "react";
import { requireRole, requireUser } from "@/server/auth/guards";
import type { UserRole } from "@/lib/constants/enums";
import { labEnabled } from "@/server/config/purchase";
import { db } from "@/server/db";
import { sendDueEmailsOccasionally } from "@/server/integrations/mailer";
import { getUnreadCount } from "@/server/services/notifications";
import { sampleKitsEnabled } from "@/server/services/settings";
import { AppShell } from "./AppShell";
import { PendingShell } from "./PendingShell";
import { ListSkeleton } from "@/components/ui/Skeletons";
import styles from "./shell.module.css";
import { LAB_NAV_ITEM, SAMPLES_NAV_ITEM, type NavItem } from "./nav-config";

/** Server-side gate + shell. Hiding nav is cosmetic; this redirect is the real protection. */
async function RoleShell({ role, children }: { role: UserRole; children: ReactNode }) {
  const user = await requireRole(role);
  sendDueEmailsOccasionally();
  const [unread, samplesOn] = await Promise.all([
    getUnreadCount(db, user.id),
    SAMPLES_NAV_ITEM[role] ? sampleKitsEnabled(db) : false,
  ]);
  const extraNav: NavItem[] = [];
  if (samplesOn && SAMPLES_NAV_ITEM[role]) extraNav.push(SAMPLES_NAV_ITEM[role]);
  if (role === "ADMIN" && labEnabled()) extraNav.push(LAB_NAV_ITEM);
  return (
    <AppShell
      user={{ email: user.email, role: user.role, avatarUrl: user.avatarUrl }}
      extraNav={extraNav}
      unread={unread}
    >
      {children}
    </AppShell>
  );
}

export function RoleLayout({ role, children }: { role: UserRole; children: ReactNode }) {
  return (
    <Suspense fallback={<PendingShell role={role} />}>
      <RoleShell role={role}>{children}</RoleShell>
    </Suspense>
  );
}

async function AnyRoleShell({ children }: { children: ReactNode }) {
  const user = await requireUser();
  sendDueEmailsOccasionally();
  const unread = await getUnreadCount(db, user.id);
  return (
    <AppShell
      user={{ email: user.email, role: user.role, avatarUrl: user.avatarUrl }}
      unread={unread}
    >
      {children}
    </AppShell>
  );
}

/** Shared pages (e.g. /account) render inside whichever shell matches the signed-in role. */
export function AnyRoleLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className={styles.bareLoading}>
          <ListSkeleton />
        </div>
      }
    >
      <AnyRoleShell>{children}</AnyRoleShell>
    </Suspense>
  );
}
