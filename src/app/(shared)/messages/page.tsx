import Link from "next/link";
import type { Metadata } from "next";
import { Badge, Card, Empty } from "antd";
import { PageHeader } from "@/components/ui/PageHeader";
import { formatDate } from "@/lib/format";
import { requireUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { listThreads } from "@/server/services/community";

export const metadata: Metadata = { title: "Messages" };
export const dynamic = "force-dynamic";

export default async function MessagesPage() {
  const user = await requireUser();
  const threads = await listThreads(db, user.id);
  return (
    <>
      <PageHeader
        title="Messages"
        subtitle="Direct conversations with other members. Your email address and phone number are never shown."
      />
      {threads.length === 0 ? (
        <Card>
          <Empty description="No conversations yet. Use Message on a listing or a discussion post to start one." />
        </Card>
      ) : (
        <div style={{ display: "grid", gap: 8 }}>
          {threads.map((t) => (
            <Link key={t.id} href={`/messages/${t.id}`}>
              <Card size="small" hoverable data-testid="thread">
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <strong>{t.other.name}</strong>
                  <span style={{ color: "var(--gh-text-2)" }}>
                    {formatDate(t.lastAt)} {t.unread > 0 && <Badge count={t.unread} />}
                  </span>
                </div>
                <div
                  style={{
                    color: "var(--gh-text-2)",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {t.lastBody ?? "No messages yet"}
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
