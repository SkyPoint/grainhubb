import { and, asc, count, desc, eq, inArray, ne, or, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../db/schema";
import { DomainError } from "../errors";
import { recordAudit } from "./audit";
import { notify } from "./notifications";
import type {
  ModerationStatus,
  ReportStatus,
  ReportTargetType,
  UserRole,
} from "@/lib/constants/enums";

type Db = NodePgDatabase<Record<string, unknown>>;

export interface Person {
  userId: string;
  name: string;
  role: UserRole;
}

/** Public display names for users: a farm / company / carrier name, never an email. */
export async function getPeople(db: Db, userIds: string[]): Promise<Map<string, Person>> {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({
      id: s.users.id,
      role: s.users.role,
      farmName: s.farmerProfiles.farmName,
      farmer: s.farmerProfiles.fullName,
      company: s.buyerProfiles.companyName,
      buyer: s.buyerProfiles.fullName,
      carrier: s.transportCompanyProfiles.companyName,
    })
    .from(s.users)
    .leftJoin(s.farmerProfiles, eq(s.farmerProfiles.userId, s.users.id))
    .leftJoin(s.buyerProfiles, eq(s.buyerProfiles.userId, s.users.id))
    .leftJoin(s.transportCompanyProfiles, eq(s.transportCompanyProfiles.userId, s.users.id))
    .where(inArray(s.users.id, ids));
  return new Map(
    rows.map((r) => [
      r.id,
      {
        userId: r.id,
        role: r.role,
        name:
          r.role === "ADMIN"
            ? "GrainHubb team"
            : (r.farmName ?? r.farmer ?? r.company ?? r.buyer ?? r.carrier ?? "Member"),
      },
    ]),
  );
}

// ------------------------------------------------------------------ discussion board

export const POSTS_PER_PAGE = 15;

export interface PostSummary {
  id: string;
  title: string;
  category: string;
  excerpt: string;
  commentCount: number;
  lastActivityAt: Date;
  createdAt: Date;
  author: Person;
}

const missingPerson = (userId: string): Person => ({ userId, name: "Member", role: "FARMER" });

export async function listPosts(db: Db, q: { category?: string; page: number }) {
  const where = and(
    eq(s.discussionPosts.status, "VISIBLE"),
    q.category ? eq(s.discussionPosts.category, q.category) : undefined,
  );
  const [rows, [total]] = await Promise.all([
    db
      .select()
      .from(s.discussionPosts)
      .where(where)
      .orderBy(desc(s.discussionPosts.lastActivityAt), desc(s.discussionPosts.id))
      .limit(POSTS_PER_PAGE)
      .offset((q.page - 1) * POSTS_PER_PAGE),
    db.select({ n: count() }).from(s.discussionPosts).where(where),
  ]);
  const people = await getPeople(
    db,
    rows.map((r) => r.authorUserId),
  );
  const posts: PostSummary[] = rows.map((r) => ({
    id: r.id,
    title: r.title,
    category: r.category,
    excerpt: r.body.length > 180 ? `${r.body.slice(0, 180)}...` : r.body,
    commentCount: r.commentCount,
    lastActivityAt: r.lastActivityAt,
    createdAt: r.createdAt,
    author: people.get(r.authorUserId) ?? missingPerson(r.authorUserId),
  }));
  return { posts, total: total?.n ?? 0, page: q.page, pageSize: POSTS_PER_PAGE };
}

export interface CommentView {
  id: string;
  body: string;
  createdAt: Date;
  author: Person;
}

export async function getPost(db: Db, postId: string) {
  const [post] = await db
    .select()
    .from(s.discussionPosts)
    .where(and(eq(s.discussionPosts.id, postId), eq(s.discussionPosts.status, "VISIBLE")));
  if (!post) return null;
  const comments = await db
    .select()
    .from(s.discussionComments)
    .where(and(eq(s.discussionComments.postId, postId), eq(s.discussionComments.status, "VISIBLE")))
    .orderBy(asc(s.discussionComments.createdAt))
    .limit(500);
  const people = await getPeople(db, [post.authorUserId, ...comments.map((c) => c.authorUserId)]);
  return {
    post: {
      id: post.id,
      title: post.title,
      body: post.body,
      category: post.category,
      createdAt: post.createdAt,
      author: people.get(post.authorUserId) ?? missingPerson(post.authorUserId),
    },
    comments: comments.map<CommentView>((c) => ({
      id: c.id,
      body: c.body,
      createdAt: c.createdAt,
      author: people.get(c.authorUserId) ?? missingPerson(c.authorUserId),
    })),
  };
}

export async function createPost(
  db: Db,
  userId: string,
  input: { category: string; title: string; body: string },
) {
  const [row] = await db
    .insert(s.discussionPosts)
    .values({ authorUserId: userId, ...input })
    .returning({ id: s.discussionPosts.id });
  return row.id;
}

export async function createComment(db: Db, userId: string, postId: string, body: string) {
  return db.transaction(async (tx) => {
    const [post] = await tx
      .select()
      .from(s.discussionPosts)
      .where(and(eq(s.discussionPosts.id, postId), eq(s.discussionPosts.status, "VISIBLE")))
      .for("update");
    if (!post) throw new DomainError("NOT_FOUND", "Post not found");
    const [row] = await tx
      .insert(s.discussionComments)
      .values({ postId, authorUserId: userId, body })
      .returning({ id: s.discussionComments.id });
    await tx
      .update(s.discussionPosts)
      .set({ commentCount: sql`${s.discussionPosts.commentCount} + 1`, lastActivityAt: new Date() })
      .where(eq(s.discussionPosts.id, postId));
    if (post.authorUserId !== userId) {
      await notify(tx, {
        userId: post.authorUserId,
        type: "DISCUSSION_REPLY",
        title: "New reply on your post",
        body: post.title,
        entityType: "post",
        entityId: postId,
      });
    }
    return row.id;
  });
}

// ------------------------------------------------------------------ direct messages

const pair = (a: string, b: string) => (a < b ? ([a, b] as const) : ([b, a] as const));

/** Opens (or reuses) the conversation between two active members. */
export async function openThread(db: Db, userId: string, otherUserId: string): Promise<string> {
  if (userId === otherUserId) throw new DomainError("SELF_MESSAGE", "You cannot message yourself");
  const [other] = await db
    .select({ status: s.users.status })
    .from(s.users)
    .where(eq(s.users.id, otherUserId));
  if (!other || other.status !== "ACTIVE") throw new DomainError("NOT_FOUND", "Member not found");
  const [low, high] = pair(userId, otherUserId);
  await db
    .insert(s.messageThreads)
    .values({ userLowId: low, userHighId: high })
    .onConflictDoNothing();
  const [t] = await db
    .select({ id: s.messageThreads.id })
    .from(s.messageThreads)
    .where(and(eq(s.messageThreads.userLowId, low), eq(s.messageThreads.userHighId, high)));
  return t.id;
}

async function ownThread(db: Pick<Db, "select">, userId: string, threadId: string) {
  const [t] = await db
    .select()
    .from(s.messageThreads)
    .where(
      and(
        eq(s.messageThreads.id, threadId),
        or(eq(s.messageThreads.userLowId, userId), eq(s.messageThreads.userHighId, userId)),
      ),
    );
  // Someone else's conversation looks the same as a missing one.
  if (!t) throw new DomainError("NOT_FOUND", "Conversation not found");
  return t;
}

export async function sendMessage(db: Db, userId: string, threadId: string, body: string) {
  return db.transaction(async (tx) => {
    const t = await ownThread(tx, userId, threadId);
    const otherId = t.userLowId === userId ? t.userHighId : t.userLowId;
    const [other] = await tx
      .select({ status: s.users.status })
      .from(s.users)
      .where(eq(s.users.id, otherId));
    if (!other || other.status !== "ACTIVE") {
      throw new DomainError("RECIPIENT_UNAVAILABLE", "This member can no longer receive messages");
    }
    const [msg] = await tx
      .insert(s.directMessages)
      .values({ threadId, senderUserId: userId, body })
      .returning({ id: s.directMessages.id });
    await tx
      .update(s.messageThreads)
      .set({ lastMessageAt: new Date() })
      .where(eq(s.messageThreads.id, threadId));
    const people = await getPeople(tx as unknown as Db, [userId]);
    await notify(tx, {
      userId: otherId,
      type: "NEW_MESSAGE",
      title: `New message from ${people.get(userId)?.name ?? "a member"}`,
      body: body.length > 120 ? `${body.slice(0, 120)}...` : body,
      entityType: "thread",
      entityId: threadId,
    });
    return msg.id;
  });
}

export interface ThreadSummary {
  id: string;
  other: Person;
  lastBody: string | null;
  lastAt: Date;
  unread: number;
}

export async function listThreads(db: Db, userId: string): Promise<ThreadSummary[]> {
  const threads = await db
    .select()
    .from(s.messageThreads)
    .where(or(eq(s.messageThreads.userLowId, userId), eq(s.messageThreads.userHighId, userId)))
    .orderBy(desc(s.messageThreads.lastMessageAt))
    .limit(100);
  if (threads.length === 0) return [];
  const ids = threads.map((t) => t.id);
  const [msgs, unread] = await Promise.all([
    db
      .selectDistinctOn([s.directMessages.threadId], {
        threadId: s.directMessages.threadId,
        body: s.directMessages.body,
      })
      .from(s.directMessages)
      .where(inArray(s.directMessages.threadId, ids))
      .orderBy(s.directMessages.threadId, desc(s.directMessages.createdAt)),
    db
      .select({ threadId: s.directMessages.threadId, n: count() })
      .from(s.directMessages)
      .where(
        and(
          inArray(s.directMessages.threadId, ids),
          ne(s.directMessages.senderUserId, userId),
          sql`${s.directMessages.readAt} is null`,
        ),
      )
      .groupBy(s.directMessages.threadId),
  ]);
  const others = threads.map((t) => (t.userLowId === userId ? t.userHighId : t.userLowId));
  const people = await getPeople(db, others);
  const last = new Map(msgs.map((m) => [m.threadId, m.body]));
  const un = new Map(unread.map((u) => [u.threadId, u.n]));
  return threads.map((t, i) => ({
    id: t.id,
    other: people.get(others[i]) ?? missingPerson(others[i]),
    lastBody: last.get(t.id) ?? null,
    lastAt: t.lastMessageAt,
    unread: un.get(t.id) ?? 0,
  }));
}

export interface MessageView {
  id: string;
  body: string;
  mine: boolean;
  createdAt: Date;
}

/** Opens a conversation for reading and marks what the other person sent as read. */
export async function getThread(db: Db, userId: string, threadId: string) {
  const t = await ownThread(db, userId, threadId);
  const otherId = t.userLowId === userId ? t.userHighId : t.userLowId;
  await db
    .update(s.directMessages)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(s.directMessages.threadId, threadId),
        ne(s.directMessages.senderUserId, userId),
        sql`${s.directMessages.readAt} is null`,
      ),
    );
  const [rows, people] = await Promise.all([
    db
      .select()
      .from(s.directMessages)
      .where(eq(s.directMessages.threadId, threadId))
      .orderBy(asc(s.directMessages.createdAt))
      .limit(500),
    getPeople(db, [otherId]),
  ]);
  return {
    other: people.get(otherId) ?? missingPerson(otherId),
    messages: rows.map<MessageView>((m) => ({
      id: m.id,
      body: m.body,
      mine: m.senderUserId === userId,
      createdAt: m.createdAt,
    })),
  };
}

export async function getUnreadMessageCount(db: Db, userId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(s.directMessages)
    .innerJoin(s.messageThreads, eq(s.messageThreads.id, s.directMessages.threadId))
    .where(
      and(
        or(eq(s.messageThreads.userLowId, userId), eq(s.messageThreads.userHighId, userId)),
        ne(s.directMessages.senderUserId, userId),
        sql`${s.directMessages.readAt} is null`,
      ),
    );
  return row?.n ?? 0;
}

// ------------------------------------------------------------------ reporting + moderation

/** Does this user have standing to report that item? Participants of a message, the reviewed party of a review, anyone for public posts. */
async function assertCanReport(db: Db, userId: string, type: ReportTargetType, targetId: string) {
  switch (type) {
    case "POST": {
      const [r] = await db
        .select({ id: s.discussionPosts.id })
        .from(s.discussionPosts)
        .where(eq(s.discussionPosts.id, targetId));
      if (!r) throw new DomainError("NOT_FOUND", "Post not found");
      return;
    }
    case "COMMENT": {
      const [r] = await db
        .select({ id: s.discussionComments.id })
        .from(s.discussionComments)
        .where(eq(s.discussionComments.id, targetId));
      if (!r) throw new DomainError("NOT_FOUND", "Comment not found");
      return;
    }
    case "MESSAGE": {
      const [m] = await db
        .select({ threadId: s.directMessages.threadId })
        .from(s.directMessages)
        .where(eq(s.directMessages.id, targetId));
      if (!m) throw new DomainError("NOT_FOUND", "Message not found");
      await ownThread(db, userId, m.threadId);
      return;
    }
    case "REVIEW": {
      const [rv] = await db.select().from(s.reviews).where(eq(s.reviews.id, targetId));
      if (!rv) throw new DomainError("NOT_FOUND", "Review not found");
      // The reviewed party (the farmer / carrier it is about) can dispute it.
      const profile =
        rv.targetType === "FARMER"
          ? await db
              .select({ userId: s.farmerProfiles.userId })
              .from(s.farmerProfiles)
              .where(eq(s.farmerProfiles.id, rv.targetId))
          : await db
              .select({ userId: s.transportCompanyProfiles.userId })
              .from(s.transportCompanyProfiles)
              .where(eq(s.transportCompanyProfiles.id, rv.targetId));
      if (profile[0]?.userId !== userId) {
        throw new DomainError("FORBIDDEN", "Only the party being reviewed can report a review");
      }
      return;
    }
  }
}

export async function reportContent(
  db: Db,
  userId: string,
  input: { targetType: ReportTargetType; targetId: string; reason: string },
) {
  await assertCanReport(db, userId, input.targetType, input.targetId);
  const inserted = await db
    .insert(s.contentReports)
    .values({
      targetType: input.targetType,
      targetId: input.targetId,
      reviewId: input.targetType === "REVIEW" ? input.targetId : null,
      reporterUserId: userId,
      reason: input.reason,
    })
    .onConflictDoNothing()
    .returning({ id: s.contentReports.id });
  if (inserted.length === 0) {
    throw new DomainError("ALREADY_REPORTED", "You already reported this and it is under review");
  }
}

export interface AdminReportRow {
  id: string;
  targetType: ReportTargetType;
  targetId: string;
  reason: string;
  status: ReportStatus;
  createdAt: Date;
  resolutionNote: string | null;
  /** What was reported, so the admin can judge it without leaving the page. */
  excerpt: string;
  reporter: string;
}

export async function listReports(
  db: Db,
  status: ReportStatus = "OPEN",
): Promise<AdminReportRow[]> {
  const rows = await db
    .select()
    .from(s.contentReports)
    .where(eq(s.contentReports.status, status))
    .orderBy(desc(s.contentReports.createdAt))
    .limit(100);
  const people = await getPeople(
    db,
    rows.map((r) => r.reporterUserId),
  );
  const out: AdminReportRow[] = [];
  for (const r of rows) {
    let excerpt = "(content removed)";
    if (r.targetType === "POST") {
      const [p] = await db
        .select()
        .from(s.discussionPosts)
        .where(eq(s.discussionPosts.id, r.targetId));
      if (p) excerpt = `${p.title} - ${p.body}`;
    } else if (r.targetType === "COMMENT") {
      const [c] = await db
        .select()
        .from(s.discussionComments)
        .where(eq(s.discussionComments.id, r.targetId));
      if (c) excerpt = c.body;
    } else if (r.targetType === "MESSAGE") {
      const [m] = await db
        .select()
        .from(s.directMessages)
        .where(eq(s.directMessages.id, r.targetId));
      if (m) excerpt = m.body;
    } else {
      const [v] = await db.select().from(s.reviews).where(eq(s.reviews.id, r.targetId));
      if (v) excerpt = `${v.rating}/5 - ${v.comment ?? "(no comment)"}`;
    }
    out.push({
      id: r.id,
      targetType: r.targetType,
      targetId: r.targetId,
      reason: r.reason,
      status: r.status,
      createdAt: r.createdAt,
      resolutionNote: r.resolutionNote,
      excerpt: excerpt.slice(0, 400),
      reporter: people.get(r.reporterUserId)?.name ?? "Member",
    });
  }
  return out;
}

/** ACTION hides the reported item (reversibly); DISMISS leaves it up. Either way the report is closed and audited. */
export async function resolveReport(
  db: Db,
  admin: { id: string },
  reportId: string,
  decision: "ACTION" | "DISMISS",
  note?: string,
) {
  await db.transaction(async (tx) => {
    const [r] = await tx
      .select()
      .from(s.contentReports)
      .where(eq(s.contentReports.id, reportId))
      .for("update");
    if (!r) throw new DomainError("NOT_FOUND", "Report not found");
    if (r.status !== "OPEN")
      throw new DomainError("ALREADY_RESOLVED", "This report is already closed");
    if (decision === "ACTION") {
      const hidden: ModerationStatus = "HIDDEN";
      if (r.targetType === "POST") {
        await tx
          .update(s.discussionPosts)
          .set({ status: hidden })
          .where(eq(s.discussionPosts.id, r.targetId));
      } else if (r.targetType === "COMMENT") {
        await tx
          .update(s.discussionComments)
          .set({ status: hidden })
          .where(eq(s.discussionComments.id, r.targetId));
      } else if (r.targetType === "REVIEW") {
        await tx
          .update(s.reviews)
          .set({ moderationStatus: hidden })
          .where(eq(s.reviews.id, r.targetId));
      }
      // Messages are private; "action" on one is recorded and the admin follows up with the member.
    }
    await tx
      .update(s.contentReports)
      .set({
        status: decision === "ACTION" ? "ACTIONED" : "DISMISSED",
        resolutionNote: note ?? null,
        resolvedByUserId: admin.id,
        resolvedAt: new Date(),
      })
      .where(eq(s.contentReports.id, reportId));
    await recordAudit(tx, {
      actorUserId: admin.id,
      action: `admin.report_${decision.toLowerCase()}`,
      entityType: r.targetType.toLowerCase(),
      entityId: r.targetId,
      metadata: { reportId, note: note ?? null },
    });
  });
}

export async function countOpenReports(db: Db): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(s.contentReports)
    .where(eq(s.contentReports.status, "OPEN"));
  return row?.n ?? 0;
}
