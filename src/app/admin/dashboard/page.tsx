import type { Metadata } from "next";
import { AdminDashboard } from "@/features/admin/components/AdminDashboard";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { ADMIN_RANGES, getAdminOverview, type AdminRange } from "@/server/services/admin";

export const metadata: Metadata = { title: "Admin dashboard" };
export const dynamic = "force-dynamic";

export default async function AdminDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string | string[] }>;
}) {
  await requireRole("ADMIN");
  const raw = (await searchParams).range;
  const first = Array.isArray(raw) ? raw[0] : raw;
  const range: AdminRange = ADMIN_RANGES.find((r) => r === first) ?? "30d";
  const overview = await getAdminOverview(db, range);
  return <AdminDashboard o={overview} />;
}
