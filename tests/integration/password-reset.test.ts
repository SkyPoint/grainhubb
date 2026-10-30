import { afterAll, describe, expect, it } from "vitest";
import { and, desc, eq } from "drizzle-orm";
import * as s from "@/server/db/schema";
import { AuthFailure, authenticate, registerAccount } from "@/server/services/accounts";
import {
  isResetTokenValid,
  requestPasswordReset,
  resetPassword,
} from "@/server/services/password-reset";
import { DomainError } from "@/server/errors";
import { db, pool } from "./helpers";

afterAll(() => pool.end());

let n = 0;
const OLD = "Passw0rd-long-enough";
const NEW = "Brand-new-passw0rd";

async function makeUser() {
  const email = `reset-${Date.now()}-${++n}@test.dev`;
  const user = await registerAccount(db, {
    role: "BUYER",
    email,
    password: OLD,
    confirmPassword: OLD,
    fullName: "Ada Buyer",
    phone: "515-555-0100",
  });
  return { user, email };
}

/** The token travels only inside the emailed link; tests read it from the queued email. */
async function latestResetToken(email: string): Promise<string> {
  const [row] = await db
    .select()
    .from(s.emailOutbox)
    .where(and(eq(s.emailOutbox.toEmail, email), eq(s.emailOutbox.template, "PASSWORD_RESET")))
    .orderBy(desc(s.emailOutbox.createdAt))
    .limit(1);
  const link = (row.payload as { link: string }).link;
  return new URL(link).searchParams.get("token")!;
}

describe("password reset (self-service, no admin)", () => {
  it("emails a single-use link that sets a new password and signs out other sessions", async () => {
    const { user, email } = await makeUser();
    expect(await requestPasswordReset(db, email.toUpperCase())).toBe(true); // email is case-insensitive

    const token = await latestResetToken(email);
    expect(token.length).toBeGreaterThan(30);
    expect(await isResetTokenValid(db, token)).toBe(true);

    // only a hash is stored, never the token itself
    const stored = await db
      .select()
      .from(s.passwordResetTokens)
      .where(eq(s.passwordResetTokens.userId, user.id));
    expect(stored.every((t) => t.tokenHash !== token)).toBe(true);

    await resetPassword(db, token, NEW);

    await expect(authenticate(db, email, OLD)).rejects.toBeInstanceOf(AuthFailure);
    const signedIn = await authenticate(db, email, NEW);
    expect(signedIn.id).toBe(user.id);
    expect(signedIn.sessionVersion).toBe(user.sessionVersion + 1);

    // the link is used up
    expect(await isResetTokenValid(db, token)).toBe(false);
    await expect(resetPassword(db, token, "Another-passw0rd")).rejects.toBeInstanceOf(DomainError);

    // and the owner is told the password changed
    const changed = await db
      .select()
      .from(s.emailOutbox)
      .where(and(eq(s.emailOutbox.toEmail, email), eq(s.emailOutbox.template, "PASSWORD_CHANGED")));
    expect(changed).toHaveLength(1);
  });

  it("the activity email says who asked for a reset but never carries the link", async () => {
    const tester = `activity-${Date.now()}@test.dev`;
    const before = process.env.NOTIFICATION_COPY_EMAILS;
    process.env.NOTIFICATION_COPY_EMAILS = tester;
    try {
      const { email } = await makeUser();
      await requestPasswordReset(db, email);
      const token = await latestResetToken(email);
      const [activity] = await db
        .select()
        .from(s.emailOutbox)
        .where(eq(s.emailOutbox.toEmail, tester));
      expect(activity.template).toBe("ACTIVITY");
      expect(JSON.stringify(activity.payload)).toContain(
        `${email} (buyer) asked for a password reset`,
      );
      expect(JSON.stringify(activity.payload)).not.toContain(token);
    } finally {
      process.env.NOTIFICATION_COPY_EMAILS = before;
    }
  });

  it("gives no sign of whether an email has an account", async () => {
    expect(await requestPasswordReset(db, `nobody-${Date.now()}@test.dev`)).toBe(false);
  });

  it("suspended accounts cannot reset their way back in", async () => {
    const { user, email } = await makeUser();
    await db.update(s.users).set({ status: "SUSPENDED" }).where(eq(s.users.id, user.id));
    expect(await requestPasswordReset(db, email)).toBe(false);
  });

  it("an expired link is rejected", async () => {
    const { user, email } = await makeUser();
    await requestPasswordReset(db, email);
    const token = await latestResetToken(email);
    await db
      .update(s.passwordResetTokens)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(s.passwordResetTokens.userId, user.id));
    expect(await isResetTokenValid(db, token)).toBe(false);
    await expect(resetPassword(db, token, NEW)).rejects.toBeInstanceOf(DomainError);
    expect((await authenticate(db, email, OLD)).id).toBe(user.id); // password unchanged
  });

  it("requesting again cancels the older link", async () => {
    const { email } = await makeUser();
    await requestPasswordReset(db, email);
    const first = await latestResetToken(email);
    await new Promise((r) => setTimeout(r, 5));
    await requestPasswordReset(db, email);
    const second = await latestResetToken(email);
    expect(second).not.toBe(first);
    expect(await isResetTokenValid(db, first)).toBe(false);
    expect(await isResetTokenValid(db, second)).toBe(true);
  });
});
