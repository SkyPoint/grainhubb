import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/PageHeader";
import { ProspectsView } from "@/features/admin/components/ProspectsView";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { listProspects } from "@/server/services/prospects";

export const metadata: Metadata = { title: "Outreach tracker" };
export const dynamic = "force-dynamic";

export default async function ProspectsPage() {
  await requireRole("ADMIN");
  const rows = await listProspects(db);
  const iso = (d: Date | null) => (d ? d.toISOString() : null);
  return (
    <>
      <PageHeader
        title="Outreach tracker"
        subtitle="Farmers, elevators, feedlots, mills, pea processors and trucking companies: who we spoke to, how interested they are, and when to follow up."
      />
      <ProspectsView
        rows={rows.map((r) => ({
          id: r.id,
          name: r.name,
          organization: r.organization,
          segment: r.segment,
          phone: r.phone,
          email: r.email,
          interest: r.interest,
          lastContactedAt: iso(r.lastContactedAt),
          followUpAt: iso(r.followUpAt),
          nextStep: r.nextStep,
          notes: r.notes,
          done: r.done,
        }))}
      />
    </>
  );
}
