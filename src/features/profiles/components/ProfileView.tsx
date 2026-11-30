import { Card } from "antd";
import { PageHeader } from "@/components/ui/PageHeader";
import { RatingStars } from "@/components/ui/RatingStars";
import { StatusTag } from "@/components/ui/StatusTag";
import { ROLE_LABEL } from "@/lib/permissions/roles";
import type { UserRole } from "@/lib/constants/enums";
import type { RatingSummary } from "@/server/services/reviews";
import { ReportButton } from "@/features/community/components/ReportButton";
import { AvatarUploader } from "@/features/media/components/AvatarUploader";
import { PasswordForm } from "./PasswordForm";
import { ProfileForm } from "./ProfileForm";
import styles from "../profile.module.css";

type FormProfile = Parameters<typeof ProfileForm>[0]["profile"];

export interface ProfileViewProps {
  user: { email: string; role: UserRole; status: string; avatarUrl: string | null };
  /** Display name for the picture's initials (profile name, else the email). */
  displayName: string;
  /** Cloudinary configured: the picture can be changed. */
  mediaEnabled: boolean;
  /** Present for farmers, buyers and carriers; administrators have no profile details. */
  profile: FormProfile | null;
  rating: RatingSummary | null;
  reviews: { id: string; buyerName: string; rating: number; comment: string | null }[];
}

/** Account page: a summary strip, then details and password side by side (password alone for admins). */
export function ProfileView({
  user,
  displayName,
  mediaEnabled,
  profile,
  rating,
  reviews,
}: ProfileViewProps) {
  const password = (
    <Card title="Change password">
      <PasswordForm wide={!profile} />
    </Card>
  );

  return (
    <>
      <PageHeader title="Profile" subtitle="Manage your account details." />
      <div className={styles.page}>
        <section className={styles.summary} aria-label="Account summary">
          <AvatarUploader name={displayName} avatarUrl={user.avatarUrl} enabled={mediaEnabled} />
          <dl className={styles.facts}>
            <div>
              <dt>Email</dt>
              <dd>{user.email}</dd>
            </div>
            <div>
              <dt>Account type</dt>
              <dd>{ROLE_LABEL[user.role]}</dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>
                <StatusTag status={user.status} />
              </dd>
            </div>
          </dl>
        </section>

        {profile ? (
          <div className={styles.cols}>
            <div className={styles.col}>
              <Card title="Details">
                <ProfileForm profile={profile} />
              </Card>
              {rating && (
                <Card title="Your verified reviews" data-testid="profile-reviews">
                  <RatingStars average={rating.average} count={rating.count} />
                  <div style={{ display: "grid", gap: 12, marginTop: 12 }}>
                    {reviews.map((r) => (
                      <div key={r.id}>
                        <strong>{r.buyerName}</strong> rated {r.rating}/5
                        {r.comment && <div style={{ color: "var(--gh-text-2)" }}>{r.comment}</div>}
                        <ReportButton
                          targetType="REVIEW"
                          targetId={r.id}
                          label="Dispute / report"
                        />
                      </div>
                    ))}
                  </div>
                </Card>
              )}
            </div>
            <div className={styles.col}>{password}</div>
          </div>
        ) : (
          password
        )}
      </div>
    </>
  );
}
