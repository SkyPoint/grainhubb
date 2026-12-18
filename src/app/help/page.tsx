import Link from "next/link";
import type { Metadata } from "next";
import { Button } from "antd";
import { AnyRoleLayout } from "@/components/navigation/RoleLayout";
import { HelpContent } from "@/features/help/HelpContent";
import { db } from "@/server/db";
import { sampleKitsEnabled } from "@/server/services/settings";
import { getCurrentUser } from "@/server/auth/guards";

export const metadata: Metadata = {
  title: "How GrainHubb works",
  description: "Step-by-step guides for farmers, buyers, brokers and trucking companies.",
};
export const dynamic = "force-dynamic";

export default async function HelpPage() {
  const [user, sampleKits] = await Promise.all([getCurrentUser(), sampleKitsEnabled(db)]);
  if (user) {
    return (
      <AnyRoleLayout>
        <HelpContent sampleKits={sampleKits} />
      </AnyRoleLayout>
    );
  }
  return (
    <main style={{ maxWidth: 900, margin: "0 auto", padding: "24px 16px" }}>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginBottom: 16 }}>
        <Link href="/">
          <Button>Home</Button>
        </Link>
        <Link href="/login">
          <Button>Sign in</Button>
        </Link>
        <Link href="/register">
          <Button type="primary">Join</Button>
        </Link>
      </div>
      <HelpContent sampleKits={sampleKits} />
    </main>
  );
}
