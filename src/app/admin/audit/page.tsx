import type { Metadata } from "next";
import { AuditView } from "@/features/admin/components/AdminViews";
import { auditQuery } from "@/features/admin/schemas";
import { firstParams } from "@/features/listings/schemas";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { listAudit } from "@/server/services/admin";

export const metadata: Metadata = { title: "Audit log" };
export const dynamic = "force-dynamic";

export default async function AdminAuditPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireRole("ADMIN");
  const q = auditQuery.parse(firstParams(await searchParams));
  const res = await listAudit(db, q);
  return (
    <AuditView
      rows={res.rows}
      total={res.total}
      page={res.page}
      pageSize={res.pageSize}
      filters={{ action: q.action }}
    />
  );
}
