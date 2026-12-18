import { createHash, randomInt } from "node:crypto";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../db/schema";
import { DomainError } from "../errors";
import { recordAudit } from "./audit";

type Db = NodePgDatabase<Record<string, unknown>>;

export const OTP_MINUTES = 10;
export const OTP_MAX_ATTEMPTS = 5;

/** The challenge id salts the hash, so equal codes never share a hash. */
const hashCode = (challengeId: string, code: string) =>
  createHash("sha256").update(`${challengeId}:${code}`).digest("hex");

const BAD_CODE = () =>
  new DomainError("INVALID_CODE", "That code is incorrect or has expired. Request a new one.");

/**
 * Starts the second sign-in step for a user whose password was just verified: invalidates any earlier
 * code, stores the hash of a fresh 6-digit code and queues the email. Returns the challenge id the
 * browser must send back together with the code.
 */
export async function createLoginChallenge(db: Db, userId: string): Promise<string> {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  return db.transaction(async (tx) => {
    const [user] = await tx.select().from(s.users).where(eq(s.users.id, userId));
    if (!user) throw BAD_CODE();
    await tx
      .update(s.loginChallenges)
      .set({ usedAt: new Date() })
      .where(and(eq(s.loginChallenges.userId, userId), isNull(s.loginChallenges.usedAt)));
    const [row] = await tx
      .insert(s.loginChallenges)
      .values({ userId, codeHash: "", expiresAt: new Date(Date.now() + OTP_MINUTES * 60_000) })
      .returning({ id: s.loginChallenges.id });
    await tx
      .update(s.loginChallenges)
      .set({ codeHash: hashCode(row.id, code) })
      .where(eq(s.loginChallenges.id, row.id));
    // Sent only to the account owner; testing-period activity copies deliberately never carry codes.
    await tx.insert(s.emailOutbox).values({
      toEmail: user.email,
      template: "LOGIN_CODE",
      payload: { code, minutes: OTP_MINUTES },
      relatedEntityType: "user",
      relatedEntityId: user.id,
    });
    return row.id;
  });
}

/** Issues a fresh code for the account behind a recent challenge ("Resend code"). */
export async function resendLoginChallenge(db: Db, challengeId: string): Promise<string> {
  const [row] = await db
    .select({ userId: s.loginChallenges.userId })
    .from(s.loginChallenges)
    .where(
      and(
        eq(s.loginChallenges.id, challengeId),
        gt(s.loginChallenges.createdAt, sql`now() - interval '30 minutes'`),
      ),
    );
  if (!row)
    throw new DomainError("CHALLENGE_GONE", "This sign-in has expired. Please start again.");
  return createLoginChallenge(db, row.userId);
}

export type VerifiedUser = typeof s.users.$inferSelect;

/**
 * Checks the code and consumes the challenge. Wrong guesses are counted; after OTP_MAX_ATTEMPTS the
 * challenge is dead and a new one must be requested. Returns the user on success.
 */
export async function verifyLoginChallenge(
  db: Db,
  challengeId: string,
  code: string,
): Promise<VerifiedUser> {
  const result = await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(s.loginChallenges)
      .where(
        and(
          eq(s.loginChallenges.id, challengeId),
          isNull(s.loginChallenges.usedAt),
          gt(s.loginChallenges.expiresAt, new Date()),
        ),
      )
      .for("update");
    if (!row) return null;
    if (row.attempts >= OTP_MAX_ATTEMPTS) return null;

    if (row.codeHash !== hashCode(row.id, code.trim())) {
      const attempts = row.attempts + 1;
      await tx
        .update(s.loginChallenges)
        .set({ attempts, usedAt: attempts >= OTP_MAX_ATTEMPTS ? new Date() : null })
        .where(eq(s.loginChallenges.id, row.id));
      return null;
    }
    await tx
      .update(s.loginChallenges)
      .set({ usedAt: new Date() })
      .where(eq(s.loginChallenges.id, row.id));
    const [user] = await tx.select().from(s.users).where(eq(s.users.id, row.userId));
    return user ?? null;
  });
  if (!result || result.status !== "ACTIVE") throw BAD_CODE();

  await db
    .update(s.users)
    .set({ lastLoginAt: new Date(), emailVerifiedAt: result.emailVerifiedAt ?? new Date() })
    .where(eq(s.users.id, result.id));
  await recordAudit(db, {
    actorUserId: result.id,
    action: "auth.login",
    entityType: "user",
    entityId: result.id,
  });
  return result;
}

/** Used by tests and the cleanup of stale rows. */
export async function purgeExpiredChallenges(db: Db): Promise<void> {
  await db
    .delete(s.loginChallenges)
    .where(sql`${s.loginChallenges.expiresAt} < now() - interval '1 day'`);
}
