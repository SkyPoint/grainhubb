import Link from "next/link";
import type { Metadata } from "next";
import { Alert } from "antd";
import { PageHeader } from "@/components/ui/PageHeader";
import { AdminSamples } from "@/features/samples/components/AdminSamples";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { listSamples } from "@/server/services/samples";
import { sampleKitsEnabled } from "@/server/services/settings";

export const metadata: Metadata = { title: "Sample kits" };
export const dynamic = "force-dynamic";

export default async function AdminSamplesPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string }>;
}) {
  await requireRole("ADMIN");
  const { code } = await searchParams;
  const [rows, enabled] = await Promise.all([listSamples(db), sampleKitsEnabled(db)]);
  return (
    <>
      <PageHeader
        title="Sample kits"
        subtitle="Receive samples, enter lab results, review, then publish them to the listing."
      />
      {!enabled && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          data-testid="samples-disabled"
          title="Sample kits are switched off"
          description={
            <>
              Farmers cannot see or create sample kits. Kits created earlier can still be processed
              here. Turn the feature on under <Link href="/admin/settings">Settings</Link>.
            </>
          }
        />
      )}
      <AdminSamples
        highlight={code}
        rows={rows.map(({ sample, farmerName, location }) => ({
          id: sample.id,
          code: sample.sampleCode,
          farmer: farmerName,
          commodity: sample.commodityType,
          location,
          status: sample.status,
          requestedAt: sample.requestedAt.toISOString(),
          trackingNumber: sample.trackingNumber,
          results: sample.testedAt
            ? [
                sample.testWeight && `TW ${Number(sample.testWeight)}`,
                sample.moisturePct && `Moist ${Number(sample.moisturePct)}%`,
                sample.proteinPct && `Prot ${Number(sample.proteinPct)}%`,
                sample.dockagePct && `Dock ${Number(sample.dockagePct)}%`,
              ]
                .filter(Boolean)
                .join(", ")
            : null,
        }))}
      />
    </>
  );
}
