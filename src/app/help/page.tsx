import Link from "next/link";
import type { Metadata } from "next";
import { Button, Card } from "antd";
import { AnyRoleLayout } from "@/components/navigation/RoleLayout";
import { PageHeader } from "@/components/ui/PageHeader";
import { GUIDES } from "@/features/help/guides";
import { db } from "@/server/db";
import { sampleKitsEnabled } from "@/server/services/settings";
import { getCurrentUser } from "@/server/auth/guards";

export const metadata: Metadata = {
  title: "How GrainHubb works",
  description: "Step-by-step guides for farmers, buyers, brokers and trucking companies.",
};
export const dynamic = "force-dynamic";

function Content({ sampleKits }: { sampleKits: boolean }) {
  return (
    <>
      <PageHeader
        title="How GrainHubb works"
        subtitle="Step-by-step guides for every kind of member."
      />
      <nav
        aria-label="Guides"
        style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}
      >
        {GUIDES.map((g) => (
          <a key={g.id} href={`#${g.id}`}>
            <Button size="small">{g.title.replace(/^For /, "")}</Button>
          </a>
        ))}
      </nav>
      <div
        style={{ display: "grid", gap: 16, maxWidth: 820, gridTemplateColumns: "minmax(0, 1fr)" }}
      >
        {GUIDES.map((g) => (
          <Card key={g.id} id={g.id} title={g.title} style={{ scrollMarginTop: 80 }}>
            <p style={{ marginTop: 0, color: "var(--gh-text-2)" }}>{g.intro}</p>
            <ol style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 10 }}>
              {g.steps
                .filter((s) => !s.feature || (s.feature === "sampleKits" && sampleKits))
                .map((s) => (
                  <li key={s.title}>
                    <strong>{s.title}.</strong> {s.body}
                  </li>
                ))}
            </ol>
          </Card>
        ))}
      </div>
    </>
  );
}

export default async function HelpPage() {
  const [user, sampleKits] = await Promise.all([getCurrentUser(), sampleKitsEnabled(db)]);
  if (user) {
    return (
      <AnyRoleLayout>
        <Content sampleKits={sampleKits} />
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
      <Content sampleKits={sampleKits} />
    </main>
  );
}
