import type { Metadata } from "next";
import { Card, Descriptions } from "antd";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusTag } from "@/components/ui/StatusTag";
import { ProfileForm } from "@/features/profiles/components/ProfileForm";
import { PasswordForm } from "@/features/profiles/components/PasswordForm";
import { requireUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getOwnProfile } from "@/server/services/profiles";
import { getRatingSummary, getReviewsForTarget } from "@/server/services/reviews";
import { RatingStars } from "@/components/ui/RatingStars";
import { ROLE_LABEL } from "@/lib/permissions/roles";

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
    <>
      <PageHeader title="Profile" subtitle="Manage your account details." />
      <Card style={{ marginBottom: 16 }}>
        <Descriptions
          column={{ xs: 1, md: 3 }}
          size="small"
          items={[
            { key: "email", label: "Email", children: user.email },
            { key: "type", label: "Account type", children: ROLE_LABEL[user.role] },
            { key: "status", label: "Status", children: <StatusTag status={user.status} /> },
          ]}
        />
      </Card>
      {profile.role !== "ADMIN" && (
        <Card title="Details" style={{ marginBottom: 16 }}>
          <ProfileForm profile={JSON.parse(JSON.stringify(profile))} />
        </Card>
      )}
      {rating && (
        <Card
          title="Your verified reviews"
          style={{ marginBottom: 16 }}
          data-testid="profile-reviews"
        >
          <RatingStars average={rating.average} count={rating.count} />
          <div style={{ display: "grid", gap: 12, marginTop: 12 }}>
            {reviews.map((r) => (
              <div key={r.id}>
                <strong>{r.buyerName}</strong> rated {r.rating}/5
                {r.comment && <div style={{ color: "#4a5a52" }}>{r.comment}</div>}
              </div>
            ))}
          </div>
        </Card>
      )}
      <Card title="Change password">
        <PasswordForm />
      </Card>
    </>
  );
}
