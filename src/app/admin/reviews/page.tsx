import type { Metadata } from "next";
import { ReviewsAdminView } from "@/features/admin/components/AdminViews";
import { reviewsQuery } from "@/features/admin/schemas";
import { firstParams } from "@/features/listings/schemas";
import { requireRole } from "@/server/auth/guards";
import { db } from "@/server/db";
import { listReviews } from "@/server/services/admin";

export const metadata: Metadata = { title: "Review moderation" };
export const dynamic = "force-dynamic";

export default async function AdminReviewsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireRole("ADMIN");
  const q = reviewsQuery.parse(firstParams(await searchParams));
  const res = await listReviews(db, q);
  return (
    <ReviewsAdminView
      rows={res.rows}
      total={res.total}
      page={res.page}
      pageSize={res.pageSize}
      filters={{ status: q.status }}
    />
  );
}
