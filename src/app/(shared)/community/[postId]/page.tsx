import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Button, Card, Tag } from "antd";
import { PageHeader } from "@/components/ui/PageHeader";
import { CommentForm } from "@/features/community/components/CommentForm";
import { MessageMemberButton } from "@/features/community/components/MessageMemberButton";
import { ReportButton } from "@/features/community/components/ReportButton";
import { formatDate } from "@/lib/format";
import { ROLE_SHORT } from "@/lib/permissions/roles";
import { requireUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { getPost } from "@/server/services/community";

export const metadata: Metadata = { title: "Discussion" };
export const dynamic = "force-dynamic";

export default async function PostPage({ params }: { params: Promise<{ postId: string }> }) {
  const user = await requireUser();
  const { postId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(postId)) notFound();
  const found = await getPost(db, postId);
  if (!found) notFound();
  const { post, comments } = found;

  return (
    <>
      <PageHeader
        title={post.title}
        subtitle={`${post.category} · ${post.author.name} (${ROLE_SHORT[post.author.role]}) · ${formatDate(post.createdAt)}`}
        extra={
          <Link href="/community">
            <Button>All discussions</Button>
          </Link>
        }
      />
      <div style={{ display: "grid", gap: 16 }}>
        <Card>
          <p style={{ whiteSpace: "pre-wrap", marginTop: 0 }}>{post.body}</p>
          {post.author.userId !== user.id && (
            <div style={{ display: "flex", gap: 8 }}>
              <MessageMemberButton
                userId={post.author.userId}
                label={`Message ${post.author.name}`}
              />
              <ReportButton targetType="POST" targetId={post.id} />
            </div>
          )}
        </Card>
        <h3 style={{ margin: 0 }}>
          {comments.length} {comments.length === 1 ? "reply" : "replies"}
        </h3>
        {comments.map((c) => (
          <Card key={c.id} size="small" data-testid="comment">
            <div style={{ color: "var(--gh-text-2)", fontSize: 12, marginBottom: 4 }}>
              <strong>{c.author.name}</strong> <Tag>{ROLE_SHORT[c.author.role]}</Tag>
              {formatDate(c.createdAt)}
            </div>
            <div style={{ whiteSpace: "pre-wrap" }}>{c.body}</div>
            {c.author.userId !== user.id && <ReportButton targetType="COMMENT" targetId={c.id} />}
          </Card>
        ))}
        <Card title="Reply">
          <CommentForm postId={post.id} />
        </Card>
      </div>
    </>
  );
}
