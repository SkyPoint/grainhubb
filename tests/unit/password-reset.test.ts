import { describe, expect, it } from "vitest";
import { renderEmail } from "@/lib/email/templates";
import { forgotPasswordSchema, resetPasswordSchema } from "@/features/auth/schemas";

describe("password reset", () => {
  it("the reset email carries the link and says it is single-use and time-limited", () => {
    const m = renderEmail("PASSWORD_RESET", {
      link: "https://x.test/reset-password?token=abc",
      minutes: 60,
    });
    expect(m.text).toContain("https://x.test/reset-password?token=abc");
    expect(m.text).toContain("60 minutes");
    expect(m.text).toContain("works once");
  });

  it("the changed-password email warns the owner", () => {
    const m = renderEmail("PASSWORD_CHANGED", { link: "https://x.test/login" });
    expect(m.subject).toMatch(/changed/i);
    expect(m.text).toContain("If this was not you");
  });

  it("validates the request and reset forms", () => {
    expect(forgotPasswordSchema.safeParse({ email: "nope" }).success).toBe(false);
    expect(forgotPasswordSchema.safeParse({ email: "a@b.co" }).success).toBe(true);
    const base = { token: "x".repeat(40), password: "GoodPass123", confirmPassword: "GoodPass123" };
    expect(resetPasswordSchema.safeParse(base).success).toBe(true);
    expect(resetPasswordSchema.safeParse({ ...base, confirmPassword: "other" }).success).toBe(
      false,
    );
    expect(
      resetPasswordSchema.safeParse({ ...base, password: "short1", confirmPassword: "short1" })
        .success,
    ).toBe(false);
  });
});
