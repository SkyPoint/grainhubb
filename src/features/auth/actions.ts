"use server";

import { AuthError } from "next-auth";
import { eq } from "drizzle-orm";
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resendCodeSchema,
  resetPasswordSchema,
  verifyCodeSchema,
} from "./schemas";
import { runAction, type ActionResult } from "@/server/actions/safe-action";
import { db } from "@/server/db";
import { loginChallenges, users } from "@/server/db/schema";
import { signIn, signOut } from "@/server/auth/auth";
import { authenticate, AuthFailure, registerAccount } from "@/server/services/accounts";
import { createLoginChallenge, resendLoginChallenge } from "@/server/services/two-factor";
import { requestPasswordReset, resetPassword } from "@/server/services/password-reset";
import { processOutbox } from "@/server/services/notifications";
import { sendMail } from "@/server/integrations/mailer";
import { logger } from "@/server/logging/logger";
import { recordAudit } from "@/server/services/audit";
import { DomainError } from "@/server/errors";
import { ROLE_HOME } from "@/lib/permissions/roles";

const LOGIN_MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: "Incorrect email or password",
  SUSPENDED: "This account has been suspended. Please contact support.",
  PENDING: "This account is awaiting approval.",
};

/** Sends the sign-in code right away (the person is waiting for it); the cron worker retries on failure. */
async function flushCodeEmail() {
  try {
    await processOutbox(db, sendMail, { batchSize: 5 });
  } catch (err) {
    logger.error({ err }, "immediate sign-in code email failed");
  }
}

export interface CodeStep {
  challengeId: string;
  email: string;
}

/** Step 1: checks the password and emails a one-time code. No session exists until step 2. */
export async function loginAction(raw: unknown): Promise<ActionResult<CodeStep>> {
  return runAction(
    {
      schema: loginSchema,
      rateLimit: "login",
      rateLimitKey: (i) => i.email.toLowerCase(),
      handler: async ({ input }) => {
        try {
          const user = await authenticate(db, input.email, input.password);
          const challengeId = await createLoginChallenge(db, user.id);
          await flushCodeEmail();
          return { challengeId, email: user.email };
        } catch (err) {
          if (err instanceof AuthFailure) {
            await recordAudit(db, {
              action: "auth.login_failed",
              entityType: "user",
              metadata: { reason: err.code },
            });
            throw new DomainError(err.code, LOGIN_MESSAGES[err.code]);
          }
          throw err;
        }
      },
    },
    raw,
  );
}

/** Step 2: the emailed code is checked inside the auth provider, which then issues the session. */
export async function verifyCodeAction(
  raw: unknown,
): Promise<ActionResult<{ redirectTo: string }>> {
  return runAction(
    {
      schema: verifyCodeSchema,
      rateLimit: "otp",
      rateLimitKey: (i) => i.challengeId,
      handler: async ({ input }) => {
        try {
          await signIn("two-factor", { ...input, redirect: false });
        } catch (err) {
          if (err instanceof AuthError) {
            throw new DomainError(
              "INVALID_CODE",
              "That code is incorrect or has expired. Request a new one.",
            );
          }
          throw err;
        }
        const [row] = await db
          .select({ role: users.role })
          .from(users)
          .innerJoin(loginChallenges, eq(loginChallenges.userId, users.id))
          .where(eq(loginChallenges.id, input.challengeId))
          .limit(1);
        return { redirectTo: row ? ROLE_HOME[row.role] : "/" };
      },
    },
    raw,
  );
}

export async function resendCodeAction(raw: unknown): Promise<ActionResult<CodeStep>> {
  return runAction(
    {
      schema: resendCodeSchema,
      rateLimit: "otp",
      rateLimitKey: (i) => i.challengeId,
      handler: async ({ input }) => {
        const challengeId = await resendLoginChallenge(db, input.challengeId);
        await flushCodeEmail();
        return { challengeId, email: "" };
      },
    },
    raw,
  );
}

export async function registerAction(raw: unknown): Promise<ActionResult<CodeStep>> {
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
        // New accounts confirm their email with the same sign-in code.
        const challengeId = await createLoginChallenge(db, user.id);
        await flushCodeEmail();
        return { challengeId, email: user.email };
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
