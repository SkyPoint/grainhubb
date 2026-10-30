import "server-only";
import type { ZodType, z } from "zod";
import type { UserRole } from "@/lib/constants/enums";
import { assertUser, type CurrentUser } from "../auth/guards";
import { DomainError } from "../errors";
import { sendQueuedEmailsSoon } from "../integrations/mailer";
import { logger } from "../logging/logger";
import { clientIp, enforceRateLimit, type RateLimitPolicy } from "../security/rate-limit";

export type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: string; fieldErrors?: Record<string, string> };

interface ActionOptions<S extends ZodType, T> {
  schema: S;
  /** Omit for public actions (login/register). Provide roles (or []) to require a signed-in active user. */
  roles?: readonly UserRole[];
  rateLimit?: RateLimitPolicy;
  /** Extra part of the rate-limit key (e.g. the submitted email for login). */
  rateLimitKey?: (input: z.infer<S>) => string;
  handler: (ctx: { input: z.infer<S>; user: CurrentUser | null }) => Promise<T>;
}

/**
 * Wraps every mutation: validate (Zod) -> authenticate/authorize -> rate-limit -> run -> map errors.
 * Expected failures become {ok:false}; unexpected ones are logged and returned as a generic message
 * so stack traces and internals never reach the browser.
 */
export async function runAction<S extends ZodType, T>(
  options: ActionOptions<S, T>,
  raw: unknown,
): Promise<ActionResult<T>> {
  try {
    const parsed = options.schema.safeParse(raw);
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.join(".");
        if (key && !fieldErrors[key]) fieldErrors[key] = issue.message;
      }
      return {
        ok: false,
        error: "Please correct the highlighted fields",
        code: "VALIDATION",
        fieldErrors,
      };
    }

    const user = options.roles ? await assertUser(options.roles) : null;

    if (options.rateLimit) {
      const ip = await clientIp();
      const suffix = options.rateLimitKey ? `:${options.rateLimitKey(parsed.data)}` : "";
      await enforceRateLimit(options.rateLimit, user ? `u:${user.id}` : `ip:${ip}${suffix}`);
    }

    const data = await options.handler({ input: parsed.data, user });
    sendQueuedEmailsSoon();
    return { ok: true, data };
  } catch (err) {
    if (err instanceof DomainError) {
      return { ok: false, error: err.message, code: err.code, fieldErrors: err.fieldErrors };
    }
    logger.error({ err }, "unexpected action error");
    return { ok: false, error: "Something went wrong. Please try again.", code: "INTERNAL" };
  }
}
