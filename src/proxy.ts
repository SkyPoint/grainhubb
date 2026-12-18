import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import { authConfig } from "@/server/auth/auth.config";
import { roleForPath } from "@/lib/permissions/roles";

/**
 * Optimistic, coarse route protection only (JWT, no DB). Real authorization - active status,
 * role and ownership - is enforced again in server guards and domain services.
 */
/** Signed-in pages that every role shares (the public /help guide is deliberately not here). */
const SHARED_PROTECTED = ["/map", "/guide"];

const { auth } = NextAuth(authConfig);

export default auth((req) => {
  const { pathname } = req.nextUrl;
  const session = req.auth;
  const owner = roleForPath(pathname);
  const isProtected =
    owner !== null ||
    pathname.startsWith("/account") ||
    SHARED_PROTECTED.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  // Members get the guide inside the app shell (same address, different page).
  if (pathname === "/help" && session?.user) {
    return NextResponse.rewrite(new URL("/guide", req.nextUrl));
  }

  if (isProtected && !session?.user) {
    const url = new URL("/login", req.nextUrl);
    url.searchParams.set("callbackUrl", pathname);
    return NextResponse.redirect(url);
  }

  if (session?.user && owner && owner !== session.user.role) {
    return NextResponse.redirect(new URL("/forbidden", req.nextUrl));
  }

  return NextResponse.next();
});

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|brand|photos|screens|video|icon.png|apple-icon.png).*)",
  ],
};
