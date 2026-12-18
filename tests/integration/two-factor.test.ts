import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import * as s from "@/server/db/schema";
import { registerAccount } from "@/server/services/accounts";
import {
  createLoginChallenge,
  OTP_MAX_ATTEMPTS,
  OTP_MAX_CODES,
  resendLoginChallenge,
  verifyLoginChallenge,
} from "@/server/services/two-factor";
import { db, pool } from "./helpers";

const PASSWORD = "GoodPass12345";
const email = (tag: string) =>
  `tf-${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.com`;

async function newUser(tag: string) {
  return registerAccount(db, {
    role: "BUYER",
    email: email(tag),
    password: PASSWORD,
    confirmPassword: PASSWORD,
    fullName: "Two Factor",
    phone: "402-555-0101",
  });
}

async function codeFor(userId: string): Promise<string> {
  const rows = await db
    .select()
    .from(s.emailOutbox)
    .where(eq(s.emailOutbox.relatedEntityId, userId))
    .orderBy(s.emailOutbox.createdAt);
  const last = rows.filter((r) => r.template === "LOGIN_CODE").at(-1)!;
  return (last.payload as { code: string }).code;
}

afterAll(() => pool.end());

describe("login challenges", () => {
  it("a correct code signs the user in once and stamps last login", async () => {
    const user = await newUser("ok");
    const id = await createLoginChallenge(db, user.id);
    const code = await codeFor(user.id);
    const verified = await verifyLoginChallenge(db, id, code);
    expect(verified.id).toBe(user.id);
    const [row] = await db.select().from(s.users).where(eq(s.users.id, user.id));
    expect(row.lastLoginAt).not.toBeNull();
    await expect(verifyLoginChallenge(db, id, code)).rejects.toMatchObject({
      code: "INVALID_CODE",
    });
  });

  it("locks after too many wrong guesses, even for the right code", async () => {
    const user = await newUser("lock");
    const id = await createLoginChallenge(db, user.id);
    const code = await codeFor(user.id);
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < OTP_MAX_ATTEMPTS; i++) {
      await expect(verifyLoginChallenge(db, id, wrong)).rejects.toMatchObject({
        code: "INVALID_CODE",
      });
    }
    await expect(verifyLoginChallenge(db, id, code)).rejects.toMatchObject({
      code: "INVALID_CODE",
    });
  });

  it("a new code replaces the old one, and resend works from the old challenge", async () => {
    const user = await newUser("resend");
    const first = await createLoginChallenge(db, user.id);
    const firstCode = await codeFor(user.id);
    const second = await resendLoginChallenge(db, first);
    expect(second).not.toBe(first);
    await expect(verifyLoginChallenge(db, first, firstCode)).rejects.toMatchObject({
      code: "INVALID_CODE",
    });
    const secondCode = await codeFor(user.id);
    await expect(verifyLoginChallenge(db, second, secondCode)).resolves.toMatchObject({
      id: user.id,
    });
  });

  it("an expired challenge is refused", async () => {
    const user = await newUser("exp");
    const id = await createLoginChallenge(db, user.id);
    const code = await codeFor(user.id);
    await db
      .update(s.loginChallenges)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(s.loginChallenges.id, id));
    await expect(verifyLoginChallenge(db, id, code)).rejects.toMatchObject({
      code: "INVALID_CODE",
    });
  });
});

describe("abuse limits", () => {
  it("caps how many codes one account can be sent in a window", async () => {
    const user = await newUser("cap");
    let id = await createLoginChallenge(db, user.id);
    for (let i = 1; i < OTP_MAX_CODES; i++) id = await resendLoginChallenge(db, id);
    await expect(resendLoginChallenge(db, id)).rejects.toMatchObject({ code: "TOO_MANY_CODES" });
  });

  it("blanks codes that were already emailed", async () => {
    const user = await newUser("scrub");
    await createLoginChallenge(db, user.id);
    await db
      .update(s.emailOutbox)
      .set({ status: "SENT" })
      .where(eq(s.emailOutbox.relatedEntityId, user.id));
    await createLoginChallenge(db, user.id);
    const rows = await db
      .select()
      .from(s.emailOutbox)
      .where(eq(s.emailOutbox.relatedEntityId, user.id));
    const sent = rows.filter((r) => r.status === "SENT");
    expect(sent).toHaveLength(1);
    expect((sent[0].payload as { code: string }).code).toBe("------");
  });
});
