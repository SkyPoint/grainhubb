# Phase 10 - hardening, QA and responsive

## Authorization
- `tests/unit/authz-audit.test.ts` scans every `"use server"` file: each action must go through `runAction` with an explicit `roles` list and a `rateLimit`, except `loginAction`, `registerAction`, `logoutAction`. Adding an action without them fails CI.
- `mockPayAction` (demo payment page) now requires the BUYER role and ownership of the order (it was previously unauthenticated).
- E2E: anonymous visitors are redirected to login; wrong-role visitors get /forbidden; status endpoint, cron routes and webhook refuse anonymous or wrongly-signed callers; `/api/health` exposes only `status`, `db`, `time`.

## Transport and cookies
- Headers on every route: Content-Security-Policy (self-only; inline script/style allowed because Next.js and Ant Design inject them - a nonce-based policy is a later step), frame-ancestors none, object-src none, form-action self, HSTS (production), nosniff, X-Frame-Options DENY, Referrer-Policy, Permissions-Policy, COOP. E2E loads real pages and fails on any CSP violation.
- Session cookie: HttpOnly, SameSite=Lax; in production also Secure with the `__Secure-` prefix (tested for HttpOnly/SameSite).
- PayPal: checkout is a top-level redirect to PayPal's approval page, so no CSP change is needed. Embedded PayPal Smart Buttons would need `script-src`/`frame-src` for www.paypal.com.

## Rate limits (Postgres-backed, shared across processes)
login 10/15 min per IP+email; register 8/hour per IP; sensitive actions (offers, bids, checkout, reviews, password) 30/min per user; other mutations 120/min per user; webhook 300/min per IP. Unchanged after review; revisit with real traffic.

## Dependencies
- Production audit: 0 vulnerabilities. Fixed by upgrading nodemailer to 10.1.0 (override forces next-auth's optional copy to match) and pinning `@auth/core` explicitly so type augmentation resolves.
- Dev-only audit findings remain in ESLint tooling (`braces` via eslint-config-next); they never ship to production.

## Accessibility (axe, WCAG 2.1 A/AA)
Checked login, register, buyer marketplace, notifications, admin dashboard and users. Fixed: muted text and placeholders (solid darker colours instead of opacity), status-tag colours, danger-button red, links distinguishable without colour, unlabeled admin filters. The brand Grain yellow is only used as an accent on Forest, never as text on white.

## Responsive
`tests/e2e/responsive.spec.ts` visits every main page of every role at 360, 768 and 1280 px and fails on horizontal scrolling.

## Not done / follow-ups
- Firefox and WebKit are not in the Playwright matrix yet (Chromium desktop + Pixel 7 only); add in CI.
- Nonce-based CSP; per-account lockout after repeated failed logins (currently IP+email rate limit only).
