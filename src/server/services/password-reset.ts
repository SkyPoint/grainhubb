import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../db/schema";
import { hashPassword } from "../auth/password";
import { DomainError } from "../errors";
import { recordAudit } from "./audit";
import { reportActivity } from "./notifications";

type Db = NodePgDatabase<Record<string, unknown>>;

export const RESET_TOKEN_MINUTES = 60;

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const baseUrl = () => (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");

/**
 * Creates a reset link for an active account and queues the email. Returns true when an email was
 * queued. Callers must NOT reveal that to the visitor: the response is the same whether or not the
 * address has an account.
 */
export async function requestPasswordReset(db: Db, email: string): Promise<boolean> {
  const [user] = await db
    .select({ id: s.users.id, email: s.users.email, role: s.users.role, status: s.users.status })
    .from(s.users)
    .where(eq(sql`lower(${s.users.email})`, email.trim().toLowerCase()))
    .limit(1);
  if (!user || user.status !== "ACTIVE") return false;

  const token = randomBytes(32).toString("base64url");
  await db.transaction(async (tx) => {
    // Only the newest link works.
    await tx
      .update(s.passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(s.passwordResetTokens.userId, user.id), isNull(s.passwordResetTokens.usedAt)));
    await tx.insert(s.passwordResetTokens).values({
      userId: user.id,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + RESET_TOKEN_MINUTES * 60_000),
    });
    // The activity email never carries the link: it signs into this account.
    await reportActivity(tx, {
      summary: `${user.email} (${user.role.toLowerCase()}) asked for a password reset link`,
      path: "/admin/users",
      entityType: "user",
      entityId: user.id,
    });
    await tx.insert(s.emailOutbox).values({
      toEmail: user.email,
      template: "PASSWORD_RESET",
      payload: {
        link: `${baseUrl()}/reset-password?token=${token}`,
        minutes: RESET_TOKEN_MINUTES,
      },
      relatedEntityType: "user",
      relatedEntityId: user.id,
    });
  });
  await recordAudit(db, {
    actorUserId: user.id,
    action: "auth.password_reset_requested",
    entityType: "user",
    entityId: user.id,
  });
  return true;
}

const INVALID = () =>
  new DomainError("INVALID_TOKEN", "This reset link is invalid or has expired. Request a new one.");

/** True when the token exists, is unused and has not expired (used to show the form or an error). */
export async function isResetTokenValid(db: Db, token: string): Promise<boolean> {
  if (!token) return false;
  const [row] = await db
    .select({ id: s.passwordResetTokens.id })
    .from(s.passwordResetTokens)
    .where(
      and(
        eq(s.passwordResetTokens.tokenHash, hashToken(token)),
        isNull(s.passwordResetTokens.usedAt),
        gt(s.passwordResetTokens.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return !!row;
}

/**
 * Sets a new password from a reset link. The link is consumed, every other session is signed out
 * (session_version bump) and a confirmation email is queued. No administrator is involved.
 */
export async function resetPassword(db: Db, token: string, newPassword: string): Promise<void> {
  const passwordHash = await hashPassword(newPassword);
  const userId = await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(s.passwordResetTokens)
      .where(
        and(
          eq(s.passwordResetTokens.tokenHash, hashToken(token)),
          isNull(s.passwordResetTokens.usedAt),
          gt(s.passwordResetTokens.expiresAt, new Date()),
        ),
      )
      .for("update");
    if (!row) throw INVALID();

    const [user] = await tx.select().from(s.users).where(eq(s.users.id, row.userId));
    if (!user || user.status !== "ACTIVE") throw INVALID();

    await tx
      .update(s.users)
      .set({ passwordHash, sessionVersion: user.sessionVersion + 1 })
      .where(eq(s.users.id, user.id));
    await tx
      .update(s.passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(s.passwordResetTokens.userId, user.id), isNull(s.passwordResetTokens.usedAt)));
    await reportActivity(tx, {
      summary: `${user.email} (${user.role.toLowerCase()}) reset their password`,
      path: "/admin/users",
      entityType: "user",
      entityId: user.id,
    });
    await tx.insert(s.emailOutbox).values({
      toEmail: user.email,
      template: "PASSWORD_CHANGED",
      payload: { link: `${baseUrl()}/login` },
      relatedEntityType: "user",
      relatedEntityId: user.id,
    });
    return user.id;
  });
  await recordAudit(db, {
    actorUserId: userId,
    action: "auth.password_reset_completed",
    entityType: "user",
    entityId: userId,
  });
}
