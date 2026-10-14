import type { Metadata } from "next";
import { PaymentsAdminView } from "@/features/admin/components/AdminViews";
import { pageQuery } from "@/features/admin/schemas";
import { firstParams } from "@/features/listings/schemas";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { listPaymentIssues, listPayments } from "@/server/services/admin";

export const metadata: Metadata = { title: "Payments" };
export const dynamic = "force-dynamic";

export default async function AdminPaymentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireRole("ADMIN");
  const { page } = pageQuery.parse(firstParams(await searchParams));
  const [res, issues] = await Promise.all([listPayments(db, page), listPaymentIssues(db)]);
  return (
    <PaymentsAdminView
      issues={issues}
      rows={res.rows}
      total={res.total}
      page={res.page}
      pageSize={res.pageSize}
    />
  );
}
