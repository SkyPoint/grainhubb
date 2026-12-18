import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { authConfig } from "./auth.config";
import { db } from "../db";
import { verifyLoginChallenge } from "../services/two-factor";
import { DomainError } from "../errors";
import { verifyCodeSchema } from "@/features/auth/schemas";

class InvalidCode extends CredentialsSignin {
  code = "invalid_code";
}

/**
 * The ONLY way to obtain a session. There is deliberately no password-only provider: the password
 * is checked by loginAction, which emails a one-time code, and a session is issued here only for a
 * valid code. Calling /api/auth/callback/* directly therefore cannot skip the second factor.
 */
export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      id: "two-factor",
      credentials: { challengeId: {}, code: {} },
      async authorize(raw) {
        const parsed = verifyCodeSchema.safeParse(raw);
        if (!parsed.success) throw new InvalidCode();
        try {
          const user = await verifyLoginChallenge(db, parsed.data.challengeId, parsed.data.code);
          return {
            id: user.id,
            email: user.email,
            role: user.role,
            status: user.status,
            sessionVersion: user.sessionVersion,
          };
        } catch (err) {
          if (err instanceof DomainError) throw new InvalidCode();
          throw err;
        }
      },
    }),
  ],
});
