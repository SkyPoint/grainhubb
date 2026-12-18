import { describe, expect, it } from "vitest";
import { renderEmail } from "@/lib/email/templates";
import { resendCodeSchema, verifyCodeSchema } from "@/features/auth/schemas";

const id = "3f2b8c1e-7a4d-4e0b-9c55-0d1f6a2b7c90";

describe("sign-in code", () => {
  it("the email carries the code and says it is single-use and time-limited", () => {
    const m = renderEmail("LOGIN_CODE", { code: "042917", minutes: 10 });
    expect(m.subject).toContain("042917");
    expect(m.text).toContain("042917");
    expect(m.text).toContain("10 minutes");
    expect(m.text).toContain("works once");
  });

  it("accepts exactly six digits, keeping leading zeros", () => {
    expect(verifyCodeSchema.safeParse({ challengeId: id, code: "042917" }).success).toBe(true);
    expect(verifyCodeSchema.safeParse({ challengeId: id, code: " 042917 " }).success).toBe(true);
    for (const code of ["12345", "1234567", "12a456", ""]) {
      expect(verifyCodeSchema.safeParse({ challengeId: id, code }).success).toBe(false);
    }
    expect(verifyCodeSchema.safeParse({ challengeId: "nope", code: "123456" }).success).toBe(false);
    expect(resendCodeSchema.safeParse({ challengeId: id }).success).toBe(true);
  });
});
