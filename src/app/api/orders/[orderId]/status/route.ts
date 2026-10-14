import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getBuyerProfileId } from "@/server/services/profiles";
import { getPaymentState } from "@/server/services/payments";
import { uuidSchema } from "@/features/listings/schemas";

export const dynamic = "force-dynamic";

/** Polled by the checkout return page. Reports OUR database state only, buyer-scoped. */
export async function GET(_req: Request, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  const user = await getCurrentUser();
  if (!user || user.role !== "BUYER" || !uuidSchema.safeParse(orderId).success) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  const state = await getPaymentState(db, await getBuyerProfileId(db, user.id), orderId);
  if (!state) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json(state, { headers: { "Cache-Control": "no-store" } });
}
