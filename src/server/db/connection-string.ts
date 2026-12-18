/**
 * pg treats sslmode=require/prefer/verify-ca as verify-full today and warns that this will change
 * (weaker libpq semantics) in pg v9. Spelling out verify-full keeps the strict behaviour we have now
 * and silences the warning, without anyone having to edit DATABASE_URL on each host.
 * A URL that already opts into uselibpqcompat, or uses another mode, is left untouched.
 */
export function withExplicitSslMode(url: string | undefined): string | undefined {
  if (!url || /[?&]uselibpqcompat=/.test(url)) return url;
  return url.replace(/([?&]sslmode=)(prefer|require|verify-ca)(?=&|$)/, "$1verify-full");
}
