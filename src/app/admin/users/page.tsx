import type { Metadata } from "next";
import { UsersView } from "@/features/admin/components/AdminViews";
import { usersQuery } from "@/features/admin/schemas";
import { firstParams } from "@/features/listings/schemas";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { listUsers } from "@/server/services/admin";
import { getPricingSettings } from "@/server/services/settings";

export const metadata: Metadata = { title: "Users" };
export const dynamic = "force-dynamic";

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireRole("ADMIN");
  const q = usersQuery.parse(firstParams(await searchParams));
  const [res, pricing] = await Promise.all([listUsers(db, q), getPricingSettings(db)]);
  return (
    <UsersView
      rows={res.rows}
      total={res.total}
      page={res.page}
      pageSize={res.pageSize}
      filters={{ search: q.search, role: q.role, status: q.status }}
      foundingMonths={pricing.foundingMonths}
    />
  );
}
