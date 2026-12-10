import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as s from "@/server/db/schema";
import { authenticate, createAdminAccount } from "@/server/services/accounts";
import { db } from "./helpers";

async function makeAdmin() {
  const [user] = await db
    .insert(s.users)
    .values({
      email: `admin-${Date.now()}-${Math.random()}@test.dev`,
      passwordHash: "x",
      role: "ADMIN",
    })
    .returning();
  return user;
}

describe("adding a team member (admin)", () => {
  it("creates an active, verified admin whose temporary password works, and audits it", async () => {
    const actor = await makeAdmin();
    const email = `Team-${Date.now()}@Test.dev`;
    const created = await createAdminAccount(db, actor, email);

    const [row] = await db.select().from(s.users).where(eq(s.users.id, created.id));
    expect(row).toMatchObject({ email: email.toLowerCase(), role: "ADMIN", status: "ACTIVE" });
    expect(row.emailVerifiedAt).not.toBeNull();
    expect(created.temporaryPassword.length).toBeGreaterThanOrEqual(12);
    expect((await authenticate(db, email, created.temporaryPassword)).id).toBe(created.id);

    const audit = await db
      .select()
      .from(s.auditEvents)
      .where(eq(s.auditEvents.entityId, created.id));
    expect(audit.map((a) => a.action)).toContain("admin.admin_added");
    expect(JSON.stringify(audit)).not.toContain(created.temporaryPassword);
  });

  it("refuses an email that already has an account", async () => {
    const actor = await makeAdmin();
    await expect(createAdminAccount(db, actor, actor.email.toUpperCase())).rejects.toMatchObject({
      code: "EMAIL_TAKEN",
    });
  });
});
