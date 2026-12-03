import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/PageHeader";
import { FarmerSamples } from "@/features/samples/components/FarmerSamples";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getFarmerListings } from "@/server/services/listings";
import { getFarmerProfileId } from "@/server/services/profiles";
import { getFarmerSamples } from "@/server/services/samples";
import { sampleKitsEnabled } from "@/server/services/settings";

export const metadata: Metadata = { title: "Sample kits" };
export const dynamic = "force-dynamic";

export default async function SamplesPage() {
  const user = await requireRole("FARMER");
  if (!(await sampleKitsEnabled(db))) notFound();
  const profileId = await getFarmerProfileId(db, user.id);
  const [rows, listings] = await Promise.all([
    getFarmerSamples(db, profileId),
    getFarmerListings(db, profileId, { page: 1, pageSize: 50 }),
  ]);
  return (
    <>
      <PageHeader
        title="Sample kits"
        subtitle="Get your grain tested and show buyers the results on your listing."
      />
      <FarmerSamples
        samples={rows.map(({ sample, location }) => ({
          id: sample.id,
          code: sample.sampleCode,
          commodity: sample.commodityType,
          location,
          status: sample.status,
          requestedAt: sample.requestedAt.toISOString(),
          trackingNumber: sample.trackingNumber,
        }))}
        listings={listings.rows
          .filter((l) => l.status !== "CANCELLED" && l.status !== "SOLD")
          .map((l) => ({
            id: l.id,
            label: `${l.commodityType} - ${l.gradeQuality} (${l.location})`,
          }))}
      />
    </>
  );
}
