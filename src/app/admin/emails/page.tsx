import type { Metadata } from "next";
import { EmailsAdminView } from "@/features/admin/components/AdminViews";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { listFailedEmails } from "@/server/services/admin";

export const metadata: Metadata = { title: "Failed emails" };
export const dynamic = "force-dynamic";

export default async function AdminEmailsPage() {
  await requireRole("ADMIN");
  return <EmailsAdminView rows={await listFailedEmails(db)} />;
}
