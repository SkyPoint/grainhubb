import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ReturnView } from "@/features/checkout/components/ReturnView";
import { uuidSchema } from "@/features/listings/schemas";
import { requireRole } from "@/server/auth/guards";

export const metadata: Metadata = { title: "Payment status" };

export default async function ReturnPage({
  params,
  searchParams,
}: {
  params: Promise<{ orderId: string }>;
  searchParams: Promise<{ outcome?: string }>;
}) {
  await requireRole("BUYER");
  const { orderId } = await params;
  const { outcome } = await searchParams;
  if (!uuidSchema.safeParse(orderId).success) notFound();
  return <ReturnView orderId={orderId} outcome={outcome ?? null} />;
}
