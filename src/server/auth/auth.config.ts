import type { NextAuthConfig } from "next-auth";

/**
 * Edge-safe Auth.js config (no database imports) so it can be used by proxy.ts.
 * The Credentials provider is added in auth.ts.
 */
export const authConfig = {
  trustHost: true,
  // Auth.js defaults are httpOnly + SameSite=Lax; in production this also adds Secure and the
  // __Secure- name prefix so browsers refuse the cookie over plain HTTP.
  session: { strategy: "jwt", maxAge: 60 * 60 * 24 * 7 },
  pages: { signIn: "/login" },
  providers: [],
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        token.uid = user.id as string;
        token.role = user.role;
        token.status = user.status;
        token.sv = user.sessionVersion;
      }
      return token;
    },
    session({ session, token }) {
      session.user.id = token.uid;
      session.user.role = token.role;
      session.user.status = token.status;
      session.user.sessionVersion = token.sv;
      return session;
    },
  },
} satisfies NextAuthConfig;
