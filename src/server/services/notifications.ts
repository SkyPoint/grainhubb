import { and, count, desc, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../db/schema";
import { renderEmail, type EmailTemplates, type TemplateName } from "@/lib/email/templates";
import { logger } from "../logging/logger";

type Db = NodePgDatabase<Record<string, unknown>>;
/** Works with the pool-backed db and with a transaction handle (so events commit atomically). */
type Executor = Pick<Db, "insert" | "select" | "update">;

export type ProfileKind = "FARMER" | "BUYER" | "TRANSPORT";

/** Resolves the account that owns a profile. Returns null if the profile is gone. */
export async function userIdForProfile(
  ex: Executor,
  kind: ProfileKind,
  profileId: string,
): Promise<string | null> {
  const table =
    kind === "FARMER"
      ? s.farmerProfiles
      : kind === "BUYER"
        ? s.buyerProfiles
        : s.transportCompanyProfiles;
  const [row] = await ex
    .select({ userId: table.userId })
    .from(table)
    .where(eq(table.id, profileId));
  return row?.userId ?? null;
}

export interface NotifyInput<K extends TemplateName> {
  userId: string;
  /** In-app notification (always created). */
  type: string;
  title: string;
  body?: string;
  entityType?: string;
  entityId?: string;
  /** Email to queue alongside (same transaction). */
  email?: { template: K; payload: EmailTemplates[K] };
}

/**
 * Records an in-app notification and queues the email in the SAME transaction as the business event:
 * if the event rolls back, nothing is announced. The email is sent later by the cron worker, so a slow
 * or failing SMTP server can never block or break a purchase.
 */
export async function notify<K extends TemplateName>(
  ex: Executor,
  input: NotifyInput<K>,
): Promise<void> {
  const related = {
    relatedEntityType: input.entityType ?? null,
    relatedEntityId: input.entityId ?? null,
  };
  await ex.insert(s.notifications).values({
    userId: input.userId,
    type: input.type,
    title: input.title,
    body: input.body ?? null,
    ...related,
  });
  if (!input.email) {
    // In-app only for the user, but the testing copies still get to see it.
    await queueCopies(ex, null, {
      template: "NOTIFICATION",
      payload: {
        title: input.title,
        body: input.body ?? null,
        link: appLink("/account/notifications"),
      },
      ...related,
    });
    return;
  }
  const [user] = await ex
    .select({ email: s.users.email, status: s.users.status })
    .from(s.users)
    .where(eq(s.users.id, input.userId));
  if (!user || user.status !== "ACTIVE") return;
  await queueEmail(ex, {
    toEmail: user.email,
    template: input.email.template,
    payload: input.email.payload as Record<string, unknown>,
    ...related,
  });
}

const appLink = (path: string) =>
  `${(process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "")}${path}`;

/**
 * Testing period: the client asked for every site notification to also be emailed to their tester
 * (Jonathan) and the developer (Arham). NOTIFICATION_COPY_EMAILS (comma-separated) overrides the
 * list; set it to "off" at launch.
 */
const DEFAULT_COPY_EMAILS = "jonathanhilde11@gmail.com,arhamsaif66@gmail.com";

export function copyRecipients(): string[] {
  return (process.env.NOTIFICATION_COPY_EMAILS ?? DEFAULT_COPY_EMAILS)
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.includes("@"));
}

/** Never copied: a reset link signs into the recipient's account. */
const NOT_COPIED: ReadonlySet<string> = new Set<TemplateName>(["PASSWORD_RESET"]);

type OutboxRow = Omit<typeof s.emailOutbox.$inferInsert, "toEmail">;

async function queueCopies(ex: Executor, recipient: string | null, row: OutboxRow): Promise<void> {
  if (NOT_COPIED.has(row.template)) return;
  const to = copyRecipients().filter((e) => e !== recipient?.toLowerCase());
  if (to.length === 0) return;
  await ex.insert(s.emailOutbox).values(to.map((toEmail) => ({ ...row, toEmail })));
}

/** Queues an email for its recipient, plus a copy for each testing address (see copyRecipients). */
export async function queueEmail(
  ex: Executor,
  row: typeof s.emailOutbox.$inferInsert,
): Promise<void> {
  await ex.insert(s.emailOutbox).values(row);
  await queueCopies(ex, row.toEmail, row);
}

// ------------------------------------------------------------------ outbox worker

export type SendMail = (mail: {
  to: string;
  subject: string;
  text: string;
  html: string;
}) => Promise<void>;

export const MAX_EMAIL_ATTEMPTS = 5;
/** Exponential backoff: 1, 2, 4, 8 minutes... */
export const retryDelayMinutes = (attempt: number) => 2 ** Math.max(0, attempt - 1);

/**
 * Sends due emails. Rows are claimed with FOR UPDATE SKIP LOCKED, so overlapping cron runs never
 * send the same email twice. A failure records the error and schedules a retry; after
 * MAX_EMAIL_ATTEMPTS the row is marked FAILED and left for an admin to see.
 */
export async function processOutbox(
  db: Db,
  send: SendMail,
  opts: { now?: Date; batchSize?: number } = {},
): Promise<{ sent: number; failed: number; retried: number }> {
  // Production uses the database clock (the same clock that stamped next_attempt_at); tests inject one.
  const clock = (plusMinutes = 0) =>
    opts.now
      ? new Date(opts.now.getTime() + plusMinutes * 60_000)
      : sql<Date>`now() + ${plusMinutes} * interval '1 minute'`;
  const batch = opts.batchSize ?? 100;
  let sent = 0;
  let failed = 0;
  let retried = 0;

  for (let i = 0; i < batch; i++) {
    const outcome = await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(s.emailOutbox)
        .where(and(eq(s.emailOutbox.status, "PENDING"), lte(s.emailOutbox.nextAttemptAt, clock())))
        .orderBy(s.emailOutbox.createdAt)
        .limit(1)
        .for("update", { skipLocked: true });
      if (!row) return "EMPTY" as const;

      try {
        const mail = renderEmail(row.template as TemplateName, row.payload as never);
        await send({ to: row.toEmail, ...mail });
        await tx
          .update(s.emailOutbox)
          .set({ status: "SENT", sentAt: clock(), attempts: row.attempts + 1, lastError: null })
          .where(eq(s.emailOutbox.id, row.id));
        return "SENT" as const;
      } catch (err) {
        const attempts = row.attempts + 1;
        const message = err instanceof Error ? err.message : String(err);
        const giveUp = attempts >= MAX_EMAIL_ATTEMPTS;
        await tx
          .update(s.emailOutbox)
          .set({
            attempts,
            lastError: message.slice(0, 500),
            status: giveUp ? "FAILED" : "PENDING",
            nextAttemptAt: clock(retryDelayMinutes(attempts)),
          })
          .where(eq(s.emailOutbox.id, row.id));
        logger.warn({ emailId: row.id, attempts, giveUp }, "email send failed");
        return giveUp ? ("FAILED" as const) : ("RETRY" as const);
      }
    });
    if (outcome === "EMPTY") break;
    if (outcome === "SENT") sent++;
    else if (outcome === "FAILED") failed++;
    else retried++;
  }
  return { sent, failed, retried };
}

// ------------------------------------------------------------------ in-app queries / commands

export interface NotificationRow {
  id: string;
  type: string;
  title: string;
  body: string | null;
  entityType: string | null;
  entityId: string | null;
  read: boolean;
  createdAt: Date;
}

export async function getNotifications(
  db: Db,
  userId: string,
  limit = 50,
): Promise<NotificationRow[]> {
  const rows = await db
    .select()
    .from(s.notifications)
    .where(eq(s.notifications.userId, userId))
    .orderBy(desc(s.notifications.createdAt))
    .limit(limit);
  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    title: r.title,
    body: r.body,
    entityType: r.relatedEntityType,
    entityId: r.relatedEntityId,
    read: r.readAt !== null,
    createdAt: r.createdAt,
  }));
}

export async function getUnreadCount(db: Db, userId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(s.notifications)
    .where(and(eq(s.notifications.userId, userId), isNull(s.notifications.readAt)));
  return row?.n ?? 0;
}

/** One notification, only if it belongs to the user. */
export async function getNotification(
  db: Db,
  userId: string,
  id: string,
): Promise<NotificationRow | null> {
  const [r] = await db
    .select()
    .from(s.notifications)
    .where(and(eq(s.notifications.id, id), eq(s.notifications.userId, userId)));
  if (!r) return null;
  return {
    id: r.id,
    type: r.type,
    title: r.title,
    body: r.body,
    entityType: r.relatedEntityType,
    entityId: r.relatedEntityId,
    read: r.readAt !== null,
    createdAt: r.createdAt,
  };
}

/** Deletes the given notifications, or every read one when `onlyRead` is set. Scoped to the owner. */
export async function deleteNotifications(
  db: Db,
  userId: string,
  opts: { ids?: string[]; onlyRead?: boolean },
): Promise<void> {
  if (!opts.onlyRead && !(opts.ids && opts.ids.length > 0)) return;
  await db
    .delete(s.notifications)
    .where(
      and(
        eq(s.notifications.userId, userId),
        opts.ids && opts.ids.length > 0 ? inArray(s.notifications.id, opts.ids) : undefined,
        opts.onlyRead ? sql`${s.notifications.readAt} is not null` : undefined,
      ),
    );
}

/** Marks the given notifications (or all, when ids omitted) read. Scoped to the owner. */
export async function markRead(db: Db, userId: string, ids?: string[]): Promise<void> {
  const owner = eq(s.notifications.userId, userId);
  await db
    .update(s.notifications)
    .set({ readAt: sql`now()` })
    .where(
      and(
        owner,
        isNull(s.notifications.readAt),
        ids && ids.length > 0 ? inArray(s.notifications.id, ids) : undefined,
      ),
    );
}
