import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { loginAs } from "./helpers";

const buyer = (p: Page) => loginAs(p, "buyer@grainhubb.local", /\/buyer\/dashboard/);
const admin = (p: Page) => loginAs(p, "admin@grainhubb.local", /\/admin\/dashboard/);

test.describe("transport security", () => {
  test("every page carries the hardening headers", async ({ request }) => {
    const res = await request.get("/login");
    const h = res.headers();
    expect(h["content-security-policy"]).toContain("default-src 'self'");
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["x-powered-by"]).toBeUndefined();
  });

  test("the policy does not break the app: no CSP violations on key pages", async ({ page }) => {
    const violations: string[] = [];
    page.on("console", (m) => {
      if (/content security policy/i.test(m.text())) violations.push(m.text());
    });
    await page.goto("/login");
    await page.waitForLoadState("networkidle");
    await buyer(page);
    for (const path of ["/buyer/marketplace", "/buyer/orders", "/account/notifications"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
    }
    expect(violations).toEqual([]);
  });

  test("the session cookie is HttpOnly and SameSite=Lax", async ({ page, context }) => {
    await buyer(page);
    const session = (await context.cookies()).find((c) => /authjs\.session-token/.test(c.name));
    expect(session).toBeDefined();
    expect(session!.httpOnly).toBe(true);
    expect(session!.sameSite).toBe("Lax");
  });
});

test.describe("unauthenticated and cross-role API access", () => {
  test("status endpoint, cron and webhook refuse anonymous callers", async ({ request }) => {
    const id = "00000000-0000-4000-8000-000000000000";
    expect((await request.get(`/api/orders/${id}/status`)).status()).toBe(404);
    expect((await request.get("/api/cron/expire-reservations")).status()).toBe(401);
    expect((await request.get("/api/cron/send-emails")).status()).toBe(401);
    expect(
      (
        await request.get("/api/cron/send-emails", {
          headers: { authorization: "Bearer wrong-secret" },
        })
      ).status(),
    ).toBe(401);
    expect((await request.post("/api/payments/webhook", { data: "{}" })).status()).toBe(400);
  });

  test("health endpoint reveals no internals", async ({ request }) => {
    const body = await (await request.get("/api/health")).json();
    expect(Object.keys(body).sort()).toEqual(["db", "status", "time"]);
  });

  test("a buyer cannot reach the admin, farmer or carrier areas", async ({ page }) => {
    await buyer(page);
    for (const path of ["/admin/users", "/farmer/listings", "/transport/loads"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/forbidden/);
    }
  });

  test("anonymous visitors are sent to login for protected pages", async ({ page }) => {
    for (const path of ["/buyer/orders", "/account/notifications", "/admin/audit"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login/);
    }
  });
});

test.describe("accessibility (WCAG A/AA automated checks)", () => {
  const check = async (page: Page) => {
    await page.waitForLoadState("networkidle");
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    const summary = results.violations.map(
      (v) => `${v.id} (${v.impact}): ${v.nodes.length}x ${v.nodes[0]?.target.join(" ")}`,
    );
    expect(summary).toEqual([]);
  };

  test("login and register", async ({ page }) => {
    await page.goto("/login");
    await check(page);
    await page.goto("/register");
    await check(page);
  });

  test("buyer marketplace and notifications", async ({ page }) => {
    await buyer(page);
    await page.goto("/buyer/marketplace");
    await check(page);
    await page.goto("/account/notifications");
    await check(page);
  });

  test("admin dashboard and users", async ({ page }) => {
    await admin(page);
    await check(page);
    await page.goto("/admin/users");
    await check(page);
  });
});
