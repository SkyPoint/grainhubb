import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/PageHeader";
import { AdminReports } from "@/features/community/components/AdminReports";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { listReports } from "@/server/services/community";

export const metadata: Metadata = { title: "Reports" };
export const dynamic = "force-dynamic";

export default async function AdminReportsPage() {
  await requireRole("ADMIN");
  const rows = await listReports(db, "OPEN");
  return (
    <>
      <PageHeader
        title="Reports"
        subtitle="Posts, replies, messages and reviews that members reported or disputed."
      />
      <AdminReports rows={rows} />
    </>
  );
}
