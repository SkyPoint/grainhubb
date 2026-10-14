import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/PageHeader";
import { LabConsole } from "@/features/lab/components/LabConsole";
import { labEnabled } from "@/server/config/purchase";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getLabSnapshot, listSandboxListings } from "@/server/lab/lab";

export const metadata: Metadata = { title: "Inventory lab" };
export const dynamic = "force-dynamic";

export default async function InventoryLabPage() {
  await requireRole("ADMIN");
  if (!labEnabled()) notFound();

  const listings = await listSandboxListings(db);
  const snapshot = listings[0] ? await getLabSnapshot(db, listings[0].id) : null;

  return (
    <>
      <PageHeader
        title="Inventory lab"
        subtitle="Watch reservations, locking, expiry and idempotency work, step by step."
      />
      <LabConsole initial={{ listings, snapshot }} />
    </>
  );
}
