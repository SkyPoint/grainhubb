import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { MockPayView } from "@/features/checkout/components/MockPayView";
import { db } from "@/server/db";
import { getPaymentProvider } from "@/server/integrations/payment";
import { getAttemptByReference } from "@/server/services/payments";

export const metadata: Metadata = { title: "Demo payment", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function MockPayPage({ params }: { params: Promise<{ reference: string }> }) {
  const { reference } = await params;
  let provider;
  try {
    provider = getPaymentProvider();
  } catch {
    notFound();
  }
  if (provider.name !== "mock" || !/^mock_[0-9a-f]{36}$/.test(reference)) notFound();

  const found = await getAttemptByReference(db, "mock", reference);
  if (!found || found.attempt.status !== "PENDING") notFound();

  return (
    <MockPayView
      reference={reference}
      amount={found.attempt.amount}
      currency={found.attempt.currency}
      orderNumber={found.orderNumber}
    />
  );
}
