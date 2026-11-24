import Link from "next/link";
import type { Metadata } from "next";
import { Card, Empty, Tag } from "antd";
import { PageHeader } from "@/components/ui/PageHeader";
import { NewPostForm } from "@/features/community/components/NewPostForm";
import { DISCUSSION_CATEGORIES } from "@/lib/constants/enums";
import { ROLE_SHORT } from "@/lib/permissions/roles";
import { formatDate } from "@/lib/format";
import { requireUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { listPosts } from "@/server/services/community";

export const metadata: Metadata = { title: "Discussion" };
export const dynamic = "force-dynamic";

const pageHref = (category: string | undefined, page: number) =>
  `/community?${category ? `category=${encodeURIComponent(category)}&` : ""}page=${page}`;

export default async function CommunityPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; page?: string }>;
}) {
  await requireUser();
  const sp = await searchParams;
  const category = (DISCUSSION_CATEGORIES as readonly string[]).includes(sp.category ?? "")
    ? sp.category
    : undefined;
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));
  const { posts, total, pageSize } = await listPosts(db, { category, page });

  return (
    <>
      <PageHeader
        title="Discussion board"
        subtitle="Farmers, buyers, brokers and carriers talking shop. Be civil, stay on topic, no spam; use Report on anything that breaks the rules."
      />
      <div style={{ display: "grid", gap: 16 }}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link href="/community">
            <Tag color={!category ? "green" : undefined} style={{ cursor: "pointer" }}>
              All
            </Tag>
          </Link>
          {DISCUSSION_CATEGORIES.map((c) => (
            <Link key={c} href={`/community?category=${encodeURIComponent(c)}`}>
              <Tag color={category === c ? "green" : undefined} style={{ cursor: "pointer" }}>
                {c}
              </Tag>
            </Link>
          ))}
        </div>
        {posts.length === 0 ? (
          <Card>
            <Empty description="No posts yet. Start the conversation below." />
          </Card>
        ) : (
          posts.map((p) => (
            <Card key={p.id} size="small" data-testid="post-card">
              <Link href={`/community/${p.id}`} style={{ fontWeight: 600, fontSize: 16 }}>
                {p.title}
              </Link>
              <div style={{ color: "var(--gh-text-2)", margin: "4px 0" }}>{p.excerpt}</div>
              <div style={{ color: "var(--gh-text-2)", fontSize: 12 }}>
                <Tag>{p.category}</Tag>
                {p.author.name} ({ROLE_SHORT[p.author.role]}) · {formatDate(p.createdAt)} ·{" "}
                {p.commentCount} {p.commentCount === 1 ? "reply" : "replies"}
              </div>
            </Card>
          ))
        )}
        {total > pageSize && (
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            {page > 1 && <Link href={pageHref(category, page - 1)}>Newer</Link>}
            <span>
              Page {page} of {Math.ceil(total / pageSize)}
            </span>
            {page * pageSize < total && <Link href={pageHref(category, page + 1)}>Older</Link>}
          </div>
        )}
        <Card title="Start a discussion">
          <NewPostForm />
        </Card>
      </div>
    </>
  );
}
