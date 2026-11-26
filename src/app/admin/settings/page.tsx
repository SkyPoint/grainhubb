import type { Metadata } from "next";
import { SettingsView } from "@/features/admin/components/SettingsView";
import { getEnv } from "@/env";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getPlatformFee } from "@/server/services/settings";

export const metadata: Metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

export default async function AdminSettingsPage() {
  await requireRole("ADMIN");
  return <SettingsView fee={await getPlatformFee(db, getEnv().PLATFORM_FEE_PERCENT)} />;
}
