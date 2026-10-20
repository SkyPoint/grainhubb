import type { Metadata } from "next";
import Link from "next/link";
import { Button, Result } from "antd";
import { ResetPasswordForm } from "@/features/auth/components/ResetPasswordForm";
import { db } from "@/server/db";
import { isResetTokenValid } from "@/server/services/password-reset";

export const metadata: Metadata = { title: "Reset password", robots: { index: false } };

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token = "" } = await searchParams;
  if (!(await isResetTokenValid(db, token))) {
    return (
      <Result
        status="warning"
        title="This reset link has expired"
        subTitle="Links work once and last 60 minutes. Request a new one to continue."
        extra={
          <Link href="/forgot-password">
            <Button type="primary">Request a new link</Button>
          </Link>
        }
      />
    );
  }
  return <ResetPasswordForm token={token} />;
}
