"use server";

import { AuthError } from "next-auth";
import { eq, sql } from "drizzle-orm";
import { forgotPasswordSchema, loginSchema, registerSchema, resetPasswordSchema } from "./schemas";
import { runAction, type ActionResult } from "@/server/actions/safe-action";
import { db } from "@/server/db";
import { users } from "@/server/db/schema";
import { signIn, signOut } from "@/server/auth/auth";
import { registerAccount } from "@/server/services/accounts";
import { requestPasswordReset, resetPassword } from "@/server/services/password-reset";
import { processOutbox } from "@/server/services/notifications";
import { sendMail } from "@/server/integrations/mailer";
import { logger } from "@/server/logging/logger";
import { recordAudit } from "@/server/services/audit";
import { DomainError } from "@/server/errors";
import { ROLE_HOME } from "@/lib/permissions/roles";

const LOGIN_MESSAGES: Record<string, string> = {
  invalid_credentials: "Incorrect email or password",
  account_suspended: "This account has been suspended. Please contact support.",
  account_pending: "This account is awaiting approval.",
};

async function establishSession(email: string, password: string) {
  try {
    await signIn("credentials", { email, password, redirect: false });
  } catch (err) {
    if (err instanceof AuthError) {
      const code = (err as AuthError & { code?: string }).code ?? "invalid_credentials";
      throw new DomainError(code, LOGIN_MESSAGES[code] ?? LOGIN_MESSAGES.invalid_credentials);
    }
    throw err;
  }
}

export async function loginAction(raw: unknown): Promise<ActionResult<{ redirectTo: string }>> {
  return runAction(
    {
      schema: loginSchema,
      rateLimit: "login",
      rateLimitKey: (i) => i.email.toLowerCase(),
      handler: async ({ input }) => {
        await establishSession(input.email, input.password);
        // Role-aware landing. "/" is the public website, so send the user to their own dashboard.
        const [row] = await db
          .select({ role: users.role })
          .from(users)
          .where(eq(sql`lower(${users.email})`, input.email.trim().toLowerCase()))
          .limit(1);
        return { redirectTo: row ? ROLE_HOME[row.role] : "/" };
      },
    },
    raw,
  );
}

export async function registerAction(raw: unknown): Promise<ActionResult<{ redirectTo: string }>> {
  return runAction(
    {
      schema: registerSchema,
      rateLimit: "register",
      handler: async ({ input }) => {
        const user = await registerAccount(db, input);
        await recordAudit(db, {
          actorUserId: user.id,
          action: "auth.register",
          entityType: "user",
          entityId: user.id,
          metadata: { role: user.role },
        });
        await establishSession(input.email, input.password);
        return { redirectTo: ROLE_HOME[user.role] };
      },
    },
    raw,
  );
}

export async function logoutAction(): Promise<void> {
  await signOut({ redirectTo: "/login" });
}

/**
 * Always answers the same way, so nobody can use this form to find out which emails have accounts.
 * The email is sent right away (not left for the cron worker) because the person is waiting for it.
 */
export async function forgotPasswordAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: forgotPasswordSchema,
      rateLimit: "passwordReset",
      rateLimitKey: (i) => i.email.toLowerCase(),
      handler: async ({ input }) => {
        const queued = await requestPasswordReset(db, input.email);
        if (queued) {
          try {
            await processOutbox(db, sendMail, { batchSize: 5 });
          } catch (err) {
            // The row stays queued and the cron worker retries it.
            logger.error({ err }, "immediate password reset email failed");
          }
        }
        return undefined;
      },
    },
    raw,
  );
}

export async function resetPasswordAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: resetPasswordSchema,
      rateLimit: "passwordReset",
      handler: async ({ input }) => {
        await resetPassword(db, input.token, input.password);
        try {
          await processOutbox(db, sendMail, { batchSize: 5 });
        } catch (err) {
          logger.error({ err }, "immediate password changed email failed");
        }
        return undefined;
      },
    },
    raw,
  );
}
