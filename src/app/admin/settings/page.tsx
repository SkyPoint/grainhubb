import type { Metadata } from "next";
import { SettingsView } from "@/features/admin/components/SettingsView";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getFeatureSettings, getPricingSettings } from "@/server/services/settings";

export const metadata: Metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

export default async function AdminSettingsPage() {
  await requireRole("ADMIN");
  const [pricing, features] = await Promise.all([getPricingSettings(db), getFeatureSettings(db)]);
  return <SettingsView pricing={pricing} features={features} />;
}
