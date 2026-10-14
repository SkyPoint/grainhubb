import { expect, test, type Page } from "@playwright/test";
import { loginAs } from "./helpers";

/** No page may scroll sideways at phone, tablet or desktop widths. */
const WIDTHS = [360, 768, 1280];

const ROLES: { name: string; login: (p: Page) => Promise<void>; pages: string[] }[] = [
  {
    name: "buyer",
    login: (p) => loginAs(p, "buyer@grainhubb.local", /\/buyer\/dashboard/),
    pages: [
      "/buyer/dashboard",
      "/buyer/marketplace",
      "/buyer/orders",
      "/buyer/offers",
      "/account/profile",
      "/account/notifications",
    ],
  },
  {
    name: "farmer",
    login: (p) => loginAs(p, "farmer@grainhubb.local", /\/farmer\/dashboard/),
    pages: [
      "/farmer/dashboard",
      "/farmer/listings",
      "/farmer/listings/new",
      "/farmer/offers",
      "/farmer/orders",
    ],
  },
  {
    name: "transport",
    login: (p) => loginAs(p, "transport@grainhubb.local", /\/transport\/dashboard/),
    pages: [
      "/transport/dashboard",
      "/transport/marketplace",
      "/transport/bids",
      "/transport/loads",
    ],
  },
  {
    name: "admin",
    login: (p) => loginAs(p, "admin@grainhubb.local", /\/admin\/dashboard/),
    pages: [
      "/admin/dashboard",
      "/admin/users",
      "/admin/listings",
      "/admin/reviews",
      "/admin/payments",
      "/admin/emails",
      "/admin/audit",
    ],
  },
];

test("public pages fit every width", async ({ page }) => {
  for (const w of WIDTHS) {
    await page.setViewportSize({ width: w, height: 800 });
    for (const path of ["/", "/login", "/register"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const over = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(over, `${path} at ${w}px`).toBeLessThanOrEqual(0);
    }
  }
});

for (const role of ROLES) {
  test(`${role.name} pages fit every width`, async ({ page }) => {
    test.setTimeout(180_000);
    await role.login(page);
    for (const w of WIDTHS) {
      await page.setViewportSize({ width: w, height: 800 });
      for (const path of role.pages) {
        await page.goto(path);
        await page.waitForLoadState("networkidle");
        const over = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(over, `${path} at ${w}px`).toBeLessThanOrEqual(0);
      }
    }
  });
}
