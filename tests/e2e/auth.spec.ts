import { expect, test, type Page } from "@playwright/test";
import { enterEmailedCode } from "./helpers";

const SEED_PASSWORD = "GrainHubb!2026";

async function login(page: Page, email: string, password = SEED_PASSWORD) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  // Wrong credentials stop at step 1 with an error; correct ones continue to the emailed code.
  if (password === SEED_PASSWORD && !email.startsWith("nobody")) await enterEmailedCode(page);
}

test.describe("route protection", () => {
  test("unauthenticated visitors are sent to login", async ({ page }) => {
    await page.goto("/farmer/dashboard");
    await expect(page).toHaveURL(/\/login\?callbackUrl=%2Ffarmer%2Fdashboard/);
    await page.goto("/account/profile");
    await expect(page).toHaveURL(/\/login/);
  });

  test("a farmer cannot open buyer or admin areas", async ({ page }) => {
    await login(page, "farmer@grainhubb.local");
    await expect(page).toHaveURL(/\/farmer\/dashboard/);
    for (const path of ["/buyer/dashboard", "/admin/dashboard", "/transport/dashboard"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/forbidden/);
      await expect(page.getByText("Access denied")).toBeVisible();
    }
  });
});

test.describe("sign in", () => {
  const roleCases: [string, RegExp][] = [
    ["farmer@grainhubb.local", /\/farmer\/dashboard/],
    ["buyer@grainhubb.local", /\/buyer\/dashboard/],
    ["transport@grainhubb.local", /\/transport\/dashboard/],
    ["admin@grainhubb.local", /\/admin\/dashboard/],
  ];
  for (const [email, url] of roleCases) {
    test(`${email} lands on its own dashboard`, async ({ page }) => {
      await login(page, email);
      await expect(page).toHaveURL(url);
    });
  }

  test("wrong password shows a generic error", async ({ page }) => {
    await login(page, "farmer@grainhubb.local", "definitely-wrong-1");
    await expect(page.getByText("Incorrect email or password")).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });

  test("unknown email gives the same error", async ({ page }) => {
    await login(page, "nobody@grainhubb.local", "whatever-123456");
    await expect(page.getByText("Incorrect email or password")).toBeVisible();
  });

  test("signing out ends the session", async ({ page }) => {
    await login(page, "buyer@grainhubb.local");
    await expect(page).toHaveURL(/\/buyer\/dashboard/);
    // wait until the dashboard has finished loading, as a person would before signing out
    await expect(page.getByRole("heading", { name: "Buyer dashboard" })).toBeVisible();
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByText("Sign out").click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/buyer/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });
});

test.describe("registration", () => {
  test("a new buyer can register and lands on the buyer dashboard", async ({ page }) => {
    const email = `e2e-buyer-${Date.now()}@example.com`;
    await page.goto("/register");
    await page.getByLabel("Full name").fill("E2E Buyer");
    await page.getByLabel("Phone", { exact: true }).fill("402-555-0111");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill("E2E-Passw0rd-long");
    await page.getByLabel("Confirm password").fill("E2E-Passw0rd-long");
    await page.getByRole("button", { name: "Create account" }).click();
    await enterEmailedCode(page);
    await expect(page).toHaveURL(/\/buyer\/dashboard/);
    await expect(page.getByRole("heading", { name: "Buyer dashboard" })).toBeVisible();
  });

  test("duplicate email is rejected with a field error", async ({ page }) => {
    await page.goto("/register");
    await page.getByLabel("Full name").fill("Dup");
    await page.getByLabel("Phone", { exact: true }).fill("402-555-0111");
    await page.getByLabel("Email").fill("buyer@grainhubb.local");
    await page.getByLabel("Password", { exact: true }).fill("E2E-Passw0rd-long");
    await page.getByLabel("Confirm password").fill("E2E-Passw0rd-long");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByText("This email is already registered")).toBeVisible();
  });

  test("transport registration asks for company fields", async ({ page }) => {
    await page.goto("/register?role=carrier");
    await page.waitForLoadState("networkidle");
    await expect(page.getByLabel("Company name")).toBeVisible();
    await expect(page.getByLabel("Contact name")).toBeVisible();
  });
});

test.describe("profile", () => {
  test("a farmer can update their profile", async ({ page }) => {
    await login(page, "farmer@grainhubb.local");
    await expect(page).toHaveURL(/\/farmer\/dashboard/);
    await page.goto("/account/profile");
    const city = `Ames ${Date.now() % 1000}`;
    await page.getByLabel("City").fill(city);
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Profile updated")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("City")).toHaveValue(city);
  });
});

test.describe("responsive shell", () => {
  test.use({ viewport: { width: 390, height: 800 } });

  test("mobile users open the menu from the header and can reach their profile", async ({
    page,
  }) => {
    await login(page, "buyer@grainhubb.local");
    await expect(page).toHaveURL(/\/buyer\/dashboard/);
    await page.getByRole("button", { name: "Open menu" }).click();
    await page.getByRole("link", { name: "Profile" }).click();
    await expect(page).toHaveURL(/\/account\/profile/);
    await expect(page.getByRole("heading", { name: "Profile" })).toBeVisible();
  });
});
