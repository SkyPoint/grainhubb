import { count, desc, eq, inArray } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../db/schema";
import { DomainError } from "../errors";
import { recordAudit } from "./audit";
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

// ------------------------------------------------------------------ reporting + moderation

/** Does this user have standing to report that item? Participants of a message, the reviewed party of a review, anyone for public posts. */
async function assertCanReport(db: Db, userId: string, type: ReportTargetType, targetId: string) {
  switch (type) {
    case "POST":
    case "COMMENT":
      // The discussion board was removed (not in the SRS scope); only old reports remain readable.
      throw new DomainError("NOT_AVAILABLE", "Discussion is not available");
    case "MESSAGE":
      // Direct messaging was removed (not in the SRS scope); only old reports remain readable.
      throw new DomainError("NOT_AVAILABLE", "Messaging is not available");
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
