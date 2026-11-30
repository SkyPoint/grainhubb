import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { auth } from "./auth";
import { db } from "../db";
import { users } from "../db/schema";
import type { AccountStatus, UserRole } from "@/lib/constants/enums";
import { ROLE_HOME } from "@/lib/permissions/roles";
import { ForbiddenError, UnauthorizedError } from "../errors";
import { logger } from "../logging/logger";

export interface CurrentUser {
  id: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  /** Profile picture URL (Cloudinary), or null. */
  avatarUrl: string | null;
}

/**
 * Resolves the signed-in user from the session AND the database on every request, so suspension,
 * role changes and session-version bumps take effect immediately (a JWT alone would not).
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await auth();
  if (!session?.user?.id) return null;

  const [row] = await db.select().from(users).where(eq(users.id, session.user.id)).limit(1);
  if (!row) return null;
  if (row.status !== "ACTIVE") return null;
  if (row.sessionVersion !== session.user.sessionVersion) return null;

  return {
    id: row.id,
    email: row.email,
    role: row.role,
    status: row.status,
    avatarUrl: row.avatarUrl,
  };
});

/** For pages/layouts: redirects instead of throwing. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireRole(...roles: UserRole[]): Promise<CurrentUser> {
  const user = await requireUser();
  if (!roles.includes(user.role)) redirect("/forbidden");
  return user;
}

/**
 * For the sign-in / sign-up pages. If the session cannot be checked (database unreachable), show the
 * form rather than an error page: this only decides whether to skip the form, never grants access.
 */
export async function redirectIfSignedIn(): Promise<void> {
  const user = await getCurrentUser().catch((err) => {
    logger.error({ err }, "could not check the session on a public auth page");
    return null;
  });
  if (user) redirect(ROLE_HOME[user.role]);
}

/** For server actions / route handlers: throws typed errors instead of redirecting. */
export async function assertUser(roles?: readonly UserRole[]): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) throw new UnauthorizedError();
  if (roles && !roles.includes(user.role)) throw new ForbiddenError();
  return user;
}
