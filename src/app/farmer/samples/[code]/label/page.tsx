import { notFound } from "next/navigation";
import type { Metadata } from "next";
import QRCode from "qrcode";
import { Alert, Card } from "antd";
import { PageHeader } from "@/components/ui/PageHeader";
import { PrintButton } from "@/features/samples/components/PrintButton";
import { formatDate } from "@/lib/format";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getFarmerProfileId } from "@/server/services/profiles";
import { getFarmerSampleByCode } from "@/server/services/samples";
import { sampleKitsEnabled } from "@/server/services/settings";

export const metadata: Metadata = { title: "Sample label" };
export const dynamic = "force-dynamic";

export default async function SampleLabelPage({ params }: { params: Promise<{ code: string }> }) {
  const user = await requireRole("FARMER");
  const { code } = await params;
  if (!/^GHS-[A-Z0-9]{8}$/.test(code) || !(await sampleKitsEnabled(db))) notFound();
  const found = await getFarmerSampleByCode(db, await getFarmerProfileId(db, user.id), code);
  if (!found) notFound();
  const { sample, grade, location, farmName, fullName } = found;
  const base = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  const qr = await QRCode.toDataURL(`${base}/s/${sample.sampleCode}`, { margin: 1, width: 240 });

  return (
    <>
      <PageHeader
        title="Sample label"
        subtitle="Print this, attach it to the sample bag, and send the sample in."
        extra={<PrintButton />}
      />
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        title="Collect a representative sample: take several scoops from different places in the bin or truck, mix them, and fill the bag about three-quarters full. Seal it, attach this label, and ship it using your prepaid label."
      />
      <Card style={{ maxWidth: 520 }} data-testid="sample-label">
        <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt={`QR code for sample ${sample.sampleCode}`} width={160} height={160} />
          <div>
            <div style={{ fontSize: 12, letterSpacing: 1 }}>GRAINHUBB SAMPLE</div>
            <div style={{ fontSize: 28, fontWeight: 700, fontFamily: "monospace" }}>
              {sample.sampleCode}
            </div>
            <div>{farmName || fullName}</div>
            <div>
              {sample.commodityType} - {grade}
            </div>
            <div>{location}</div>
            <div style={{ color: "var(--gh-text-2)" }}>
              Requested {formatDate(sample.requestedAt)}
            </div>
          </div>
        </div>
      </Card>
    </>
  );
}
