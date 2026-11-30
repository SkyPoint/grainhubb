import { expect, test, type Page } from "@playwright/test";
import { loginAs } from "./helpers";
import {
  cloudinaryConfigured,
  cloudinaryHas,
  deleteE2EUploads,
  expectCloudinaryImage,
  png,
  publicIdOf,
} from "./media-helpers";

/**
 * Profile pictures and listing photos, end to end against the real Cloudinary account (folder
 * grainhubb-e2e, emptied afterwards). Runs once, on desktop Chrome: it edits the shared demo farmer.
 */
test.skip(({ isMobile }) => isMobile, "runs once (desktop)");
test.skip(!cloudinaryConfigured(), "Cloudinary is not configured in .env");
test.describe.configure({ mode: "serial" });
test.afterAll(deleteE2EUploads);

const farmer = (page: Page) => loginAs(page, "farmer@grainhubb.local", /\/farmer\/dashboard/);
const buyer = (page: Page) => loginAs(page, "buyer@grainhubb.local", /\/buyer\/dashboard/);

/** Starts from "no picture" even if an earlier, interrupted run left one behind. */
async function clearAvatar(page: Page) {
  const remove = page.getByTestId("avatar-uploader").getByRole("button", { name: "Remove" });
  if (await remove.isVisible()) {
    await remove.click();
    await page.getByRole("tooltip").getByRole("button", { name: "Remove" }).click();
    await expect(page.getByText("Profile picture removed")).toBeVisible();
  }
}

async function uploadAvatar(page: Page, file: ReturnType<typeof png>) {
  await page.getByTestId("avatar-input").setInputFiles(file);
  await expect(page.getByText("Profile picture updated")).toBeVisible({ timeout: 30_000 });
  const img = page.getByTestId("avatar-uploader").locator("img");
  await expectCloudinaryImage(img);
  return (await img.getAttribute("src"))!;
}

test("profile picture: upload, show everywhere, replace, reject non-images, remove", async ({
  page,
}) => {
  await farmer(page);
  await page.goto("/account/profile");
  await page.waitForLoadState("networkidle");
  const uploader = page.getByTestId("avatar-uploader");
  await clearAvatar(page);
  await expect(uploader.getByRole("button", { name: "Upload photo" })).toBeVisible();

  // Upload: shown on the profile and, after the refresh, in the shell's account chip and sidebar.
  const first = await uploadAvatar(page, png("me.png", [200, 60, 40]));
  expect(first).toMatch(/\/grainhubb-e2e\/avatars\//);
  await expect(uploader.getByRole("button", { name: "Change photo" })).toBeVisible();
  await page.reload();
  await page.waitForLoadState("networkidle");
  for (const img of await page.getByTestId("shell-avatar").locator("img").all()) {
    await expectCloudinaryImage(img);
  }
  await expectCloudinaryImage(uploader.locator("img"));

  // Replace: the new picture is shown and the old file is deleted from Cloudinary.
  const second = await uploadAvatar(page, png("me2.png", [40, 90, 200]));
  expect(publicIdOf(second)).not.toBe(publicIdOf(first));
  await expect.poll(() => cloudinaryHas(publicIdOf(first)), { timeout: 20_000 }).toBe(false);
  expect(await cloudinaryHas(publicIdOf(second))).toBe(true);

  // A non-image is refused before anything is uploaded; the current picture stays.
  await page.getByTestId("avatar-input").setInputFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("not an image"),
  });
  await expect(page.getByText("Choose an image file")).toBeVisible();
  await expectCloudinaryImage(uploader.locator("img"));

  // Remove: back to initials everywhere, and the file is gone.
  await uploader.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("tooltip").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("Profile picture removed")).toBeVisible();
  await expect(uploader.locator("img")).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("shell-avatar").locator("img")).toHaveCount(0);
  await expect.poll(() => cloudinaryHas(publicIdOf(second)), { timeout: 20_000 }).toBe(false);
});

test("listing photos: farmer adds and edits photos, buyers see the cover, gallery and seller picture", async ({
  page,
  browser,
}) => {
  const name = `E2EPhoto${Date.now()}`;
  await farmer(page);

  // The seller has a profile picture, which buyers will see beside the listing.
  await page.goto("/account/profile");
  await page.waitForLoadState("networkidle");
  const avatar = await uploadAvatar(page, png("seller.png", [30, 140, 60]));

  // Create a listing with three photos.
  await page.goto("/farmer/listings/new");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Commodity").fill(name);
  await page.getByLabel("Grade / quality").fill("No. 2 Yellow");
  await page.getByLabel("Quantity (bushels)").fill("5000");
  await page.getByLabel("Asking price per bushel").fill("4.60");
  await page.getByLabel("Location").fill("Ames, IA");
  await page.getByLabel("Pickup availability").fill("Weekdays 7am-5pm");
  await page
    .getByTestId("listing-photos-input")
    .setInputFiles([
      png("bin.png", [220, 180, 40]),
      png("truck.png", [90, 90, 90]),
      png("sample.png", [160, 110, 60]),
    ]);
  const tiles = page.getByTestId("listing-photo-tile");
  await expect(tiles).toHaveCount(3, { timeout: 45_000 });
  await expect(page.getByTestId("listing-photo-uploading")).toHaveCount(0);
  for (const img of await tiles.locator("img").all()) await expectCloudinaryImage(img);
  await expect(tiles.first()).toContainText("Cover");
  const uploaded = await tiles
    .locator("img")
    .evaluateAll((els) => els.map((e) => (e as HTMLImageElement).src));
  await page.getByRole("button", { name: "Publish listing" }).click();
  await expect(page).toHaveURL(/\/farmer\/listings\/[0-9a-f-]{36}$/);
  const listingUrl = page.url();
  const listingId = listingUrl.split("/").pop()!;

  // The farmer's listing page shows all three in the gallery, and the list shows a thumbnail.
  const gallery = page.getByTestId("farmer-listing-photos").getByTestId("listing-gallery");
  await expect(gallery.locator("img")).toHaveCount(3);
  for (const img of await gallery.locator("img").all()) await expectCloudinaryImage(img);
  await page.goto("/farmer/listings");
  await expectCloudinaryImage(page.getByRole("row", { name: new RegExp(name) }).locator("img"));

  // A buyer sees the cover on the marketplace card, the gallery and the seller's picture.
  const buyerCtx = await browser.newContext();
  const b = await buyerCtx.newPage();
  await buyer(b);
  await b.goto(`/buyer/marketplace?q=${name}`);
  const card = b.getByTestId("listing-card");
  await expect(card).toHaveCount(1);
  const cover = card.getByTestId("listing-card-photo");
  await expectCloudinaryImage(cover);
  expect(publicIdOf((await cover.getAttribute("src"))!)).toBe(publicIdOf(uploaded[0]));
  await expectCloudinaryImage(card.getByTestId("avatar").locator("img"));
  await b.goto(`/buyer/listings/${listingId}`);
  await expect(b.getByTestId("listing-gallery").locator("img")).toHaveCount(3);
  const sellerImg = b.getByTestId("seller-info").getByTestId("avatar").locator("img");
  await expectCloudinaryImage(sellerImg);
  expect(publicIdOf((await sellerImg.getAttribute("src"))!)).toBe(publicIdOf(avatar));

  // Edit: remove the cover, move the last photo first, add a new one.
  await page.goto(`${listingUrl}/edit`);
  await page.waitForLoadState("networkidle");
  await expect(tiles).toHaveCount(3);
  await page.getByRole("button", { name: "Remove photo 1" }).click();
  await expect(tiles).toHaveCount(2);
  await page.getByRole("button", { name: "Move photo 2 earlier" }).click();
  await page.getByTestId("listing-photos-input").setInputFiles(png("new.png", [20, 20, 160]));
  await expect(tiles).toHaveCount(3, { timeout: 30_000 });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(listingUrl);

  // Order is now: sample, truck, new. The removed photo is deleted from Cloudinary.
  const after = await gallery
    .locator("img")
    .evaluateAll((els) => els.map((e) => (e as HTMLImageElement).src));
  expect(after).toHaveLength(3);
  expect(publicIdOf(after[0])).toBe(publicIdOf(uploaded[2]));
  expect(publicIdOf(after[1])).toBe(publicIdOf(uploaded[1]));
  await expect.poll(() => cloudinaryHas(publicIdOf(uploaded[0])), { timeout: 20_000 }).toBe(false);

  // The buyer's card follows the new cover.
  await b.goto(`/buyer/marketplace?q=${name}`);
  expect(publicIdOf((await b.getByTestId("listing-card-photo").getAttribute("src"))!)).toBe(
    publicIdOf(uploaded[2]),
  );
  await buyerCtx.close();

  // Tidy up: cancel the listing and remove the demo farmer's picture.
  await page.getByRole("button", { name: "Cancel listing" }).first().click();
  await page.getByRole("tooltip").getByRole("button", { name: "Cancel listing" }).click();
  await expect(page.getByText("Listing cancelled")).toBeVisible();
  await page.goto("/account/profile");
  await page.waitForLoadState("networkidle");
  await page.getByTestId("avatar-uploader").getByRole("button", { name: "Remove" }).click();
  await page.getByRole("tooltip").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("Profile picture removed")).toBeVisible();
});

test("carriers get a profile picture but no listing photos", async ({ page }) => {
  await loginAs(page, "transport@grainhubb.local", /\/transport\/dashboard/);
  await page.goto("/account/profile");
  await page.waitForLoadState("networkidle");
  // Carriers have profile pictures, but no listing photo picker exists for them anywhere.
  await expect(page.getByTestId("avatar-uploader")).toBeVisible();
  await page.goto("/farmer/listings/new");
  await expect(page).toHaveURL(/\/forbidden/);
});
