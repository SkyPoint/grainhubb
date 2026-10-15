"use client";

import { usePathname } from "next/navigation";
import type { UserRole } from "@/lib/constants/enums";
import { DashboardSkeleton, ListSkeleton } from "@/components/ui/Skeletons";
import { AppShell } from "./AppShell";

/**
 * Fallback while a role layout checks the session: the real sidebar plus a skeleton that matches the
 * page being opened, so there is no generic flash before the page's own skeleton.
 */
export function PendingShell({ role }: { role: UserRole }) {
  const pathname = usePathname();
  return (
    <AppShell user={{ email: "", role }} pending>
      {pathname.endsWith("/dashboard") ? <DashboardSkeleton /> : <ListSkeleton />}
    </AppShell>
  );
}
