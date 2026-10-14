import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { authConfig } from "./auth.config";
import { db } from "../db";
import { AuthFailure, authenticate } from "../services/accounts";
import { loginSchema } from "@/features/auth/schemas";
import { recordAudit } from "../services/audit";

/** Error codes travel to the client; they are intentionally generic. */
class InvalidCredentials extends CredentialsSignin {
  code = "invalid_credentials";
}
class AccountSuspended extends CredentialsSignin {
  code = "account_suspended";
}
class AccountPending extends CredentialsSignin {
  code = "account_pending";
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: { email: {}, password: {} },
      async authorize(raw) {
        const parsed = loginSchema.safeParse(raw);
        if (!parsed.success) throw new InvalidCredentials();
        try {
          const user = await authenticate(db, parsed.data.email, parsed.data.password);
          await recordAudit(db, {
            actorUserId: user.id,
            action: "auth.login",
            entityType: "user",
            entityId: user.id,
          });
          return {
            id: user.id,
            email: user.email,
            role: user.role,
            status: user.status,
            sessionVersion: user.sessionVersion,
          };
        } catch (err) {
          if (err instanceof AuthFailure) {
            await recordAudit(db, {
              action: `auth.login_failed`,
              entityType: "user",
              metadata: { reason: err.code },
            });
            if (err.code === "SUSPENDED") throw new AccountSuspended();
            if (err.code === "PENDING") throw new AccountPending();
            throw new InvalidCredentials();
          }
          throw err;
        }
      },
    }),
  ],
});
