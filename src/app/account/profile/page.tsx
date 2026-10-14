import type { Metadata } from "next";
import { ProfileView } from "@/features/profiles/components/ProfileView";
import { requireUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getOwnProfile } from "@/server/services/profiles";
import { getRatingSummary, getReviewsForTarget } from "@/server/services/reviews";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
  const user = await requireUser();
  const profile = await getOwnProfile(db, user.id, user.role);

  // Sellers and carriers show their verified rating and recent reviews.
  const reviewTarget =
    profile.role === "FARMER"
      ? ({ type: "FARMER", id: profile.data.id } as const)
      : profile.role === "TRANSPORT"
        ? ({ type: "TRANSPORT_COMPANY", id: profile.data.id } as const)
        : null;
  const [rating, reviews] = reviewTarget
    ? await Promise.all([
        getRatingSummary(db, reviewTarget.type, reviewTarget.id),
        getReviewsForTarget(db, reviewTarget.type, reviewTarget.id, 10),
      ])
    : [null, []];

  return (
    <ProfileView
      user={{ email: user.email, role: user.role, status: user.status }}
      profile={profile.role === "ADMIN" ? null : JSON.parse(JSON.stringify(profile))}
      rating={rating}
      reviews={reviews}
    />
  );
}
