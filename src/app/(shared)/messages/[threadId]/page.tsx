import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Button, Card } from "antd";
import { PageHeader } from "@/components/ui/PageHeader";
import { MessageComposer } from "@/features/community/components/MessageComposer";
import { ReportButton } from "@/features/community/components/ReportButton";
import { DomainError } from "@/server/errors";
import { requireUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getThread } from "@/server/services/community";

export const metadata: Metadata = { title: "Conversation" };
export const dynamic = "force-dynamic";

export default async function ThreadPage({ params }: { params: Promise<{ threadId: string }> }) {
  const user = await requireUser();
  const { threadId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(threadId)) notFound();
  let thread;
  try {
    thread = await getThread(db, user.id, threadId);
  } catch (err) {
    if (err instanceof DomainError) notFound();
    throw err;
  }
  return (
    <>
      <PageHeader
        title={thread.other.name}
        subtitle="Conversation"
        extra={
          <Link href="/messages">
            <Button>All messages</Button>
          </Link>
        }
      />
      <div style={{ display: "grid", gap: 12, maxWidth: 720 }}>
        {thread.messages.map((m) => (
          <div key={m.id} style={{ justifySelf: m.mine ? "end" : "start", maxWidth: "85%" }}>
            <Card
              size="small"
              style={{ background: m.mine ? "var(--gh-accent-soft, #e8f5e3)" : undefined }}
              data-testid="message"
            >
              <div style={{ whiteSpace: "pre-wrap" }}>{m.body}</div>
              <div style={{ color: "var(--gh-text-2)", fontSize: 12, marginTop: 4 }}>
                {new Date(m.createdAt).toLocaleString("en-US", {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
                {!m.mine && <ReportButton targetType="MESSAGE" targetId={m.id} />}
              </div>
            </Card>
          </div>
        ))}
        <MessageComposer threadId={threadId} />
      </div>
    </>
  );
}
