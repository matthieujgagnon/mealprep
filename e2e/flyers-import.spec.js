import { expect, test } from "./spec-clock.js";

// The Flyers auto-import strip and its settings. The test server's Flipp
// address refuses connections (see playwright.config.js),
// so "Get this week's flyers now" always takes the failure path here; the success path is
// covered against fixtures in server/src/lib/flyerImport.db.test.js.

async function signUpToFlyers(page) {
  const email = `flyers-import+${Date.now()}-${Math.floor(Math.random() * 1e4)}@example.com`;
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".tab.active")).toBeVisible(); // signed in (the name may be inside the account menu)
  await page.getByRole("button", { name: "Flyers", exact: true }).click();
  // The import, its settings and the stores' flyers are behind My stores.
  await page.getByRole("button", { name: "My stores" }).click();
}

test("My stores starts with the default stores, and each change saves at once", async ({ page }) => {
  await signUpToFlyers(page);
  const panel = page.locator(".riso-mystores");
  await expect(panel.getByRole("switch", { name: "Bring them in automatically" })).toHaveAttribute("aria-checked", "true");
  await expect(panel.locator(".riso-mystores-tile-name")).toHaveText([/^Metro/, /^IGA/, /^Maxi/, /^Super C/, /^Provigo/]);
  await expect(panel.locator(".riso-mystores-postal")).toHaveText("H2T 2S3");
  await expect(panel.locator(".riso-mystores-status")).toHaveText("Nothing imported yet.");
  // The page's one quiet line says the same.
  await expect(page.locator(".riso-flyers-import-line")).toHaveText("Imported every Thursday from Metro, IGA, Maxi, Super C, Provigo. Nothing imported yet.");

  // A wrong postal code is refused and the old one stays.
  await panel.getByRole("button", { name: "Change" }).click();
  await panel.getByLabel("Postal code").fill("12345");
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(panel.locator(".riso-error")).toContainText("Canadian postal code");
  await panel.getByLabel("Postal code").fill("h3b 1a7");
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(panel.locator(".riso-mystores-postal")).toHaveText("H3B 1A7");

  // Removing a store saves at once, and the toast's Undo puts it back.
  await panel.getByRole("button", { name: "Remove Maxi" }).click();
  await expect(panel.locator(".riso-mystores-tile-name")).toHaveText([/^Metro/, /^IGA/, /^Super C/, /^Provigo/]);
  await expect(page.getByText("Maxi removed from your stores")).toBeVisible();
  await expect.poll(async () => (await (await page.request.get("/api/flyers/settings")).json()).stores).toEqual(["Metro", "IGA", "Super C", "Provigo"]);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(async () => (await (await page.request.get("/api/flyers/settings")).json()).stores).toEqual(["Metro", "IGA", "Maxi", "Super C", "Provigo"]);

  await panel.getByRole("switch", { name: "Bring them in automatically" }).click();
  await expect.poll(async () => (await (await page.request.get("/api/flyers/settings")).json()).autoImport).toBe(false);
  await expect(page.locator(".riso-flyers-import-line")).toContainText("when you press Get this week's flyers now");
  const saved = await (await page.request.get("/api/flyers/settings")).json();
  expect(saved).toMatchObject({ postalCode: "H3B1A7", autoImport: false });
});

test("Add a store lists only the stores Flipp has near the postal code", async ({ page }) => {
  await page.route("**/api/flyers/stores?**", (route) =>
    route.fulfill({ json: { stores: ["Adonis", "IGA extra", "Metro", "Super C"] } })
  );
  await signUpToFlyers(page);
  const panel = page.locator(".riso-mystores");
  // Maxi and Provigo have no flyer on Flipp here: they say so.
  await expect(panel.locator(".riso-mystores-tile.gone")).toHaveCount(2);
  await expect(panel.locator(".riso-mystores-tile.gone").first()).toContainText("No flyer near you");

  await panel.getByRole("button", { name: "+ Add a store" }).click();
  const sheet = page.getByRole("dialog", { name: "Add a store" });
  await expect(sheet.locator(".riso-mystores-row-name")).toHaveText(["IGA extra", "Metro", "Super C", "Adonis"]);
  await sheet.getByRole("searchbox").fill("ado");
  await expect(sheet.locator(".riso-mystores-row-name")).toHaveText(["Adonis"]);
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/flyers/settings") && r.request().method() === "PUT"),
    sheet.getByRole("button", { name: "Add Adonis" }).click(),
  ]);
  await expect(sheet.getByRole("button", { name: "Remove Adonis" })).toHaveAttribute("aria-pressed", "true");
  await sheet.getByRole("button", { name: "Done" }).click();
  await expect(panel.locator(".riso-mystores-tile-name").last()).toHaveText("Adonis");
  const saved = await (await page.request.get("/api/flyers/settings")).json();
  expect(saved.stores).toEqual(["Metro", "IGA", "Maxi", "Super C", "Provigo", "Adonis"]);
});

test("each store's flyer can be opened from the Flyers page and an item's details", async ({ page }) => {
  await signUpToFlyers(page);
  const links = page.locator(".riso-mystores-flyers a");
  await expect(links.first()).toBeVisible();
  const metro = page.locator(".riso-mystores-flyers").getByRole("link", { name: "Open the Metro flyer ↗" });
  if (await metro.count()) await expect(metro).toHaveAttribute("href", "https://www.metro.ca/en/flyer");
  for (const a of await links.all()) {
    await expect(a).toHaveAttribute("target", "_blank");
    expect(await a.getAttribute("href")).toMatch(/^https:\/\//);
  }
  await page.locator(".riso-ing-main").first().click();
  await page.locator(".riso-ing-variant-names").first().click();
  await expect(page.getByRole("dialog").getByRole("link", { name: /^Open the .+ flyer ↗$/ })).toBeVisible();
});

test("Get this week's flyers now reports when Flipp can't be reached", async ({ page }) => {
  await signUpToFlyers(page);
  const panel = page.locator(".riso-mystores");
  await panel.getByRole("button", { name: "Get this week's flyers now" }).click();
  const status = panel.locator(".riso-mystores-status");
  await expect(status).toHaveClass(/bad/);
  await expect(status).toContainText("didn't work");
  await expect(status).toContainText("Flipp");
  await expect(panel.getByRole("button", { name: "Try again now" })).toBeVisible();
  await expect(page.locator(".riso-flyers-import-line")).toHaveClass(/failed/);
  // The sample deals stay until a real import works.
  await expect(page.locator(".riso-flyers-sample-note")).toBeVisible();
});

test("the weekly cron endpoint refuses without the shared secret", async ({ request }) => {
  const res = await request.post("/api/cron/flyer-import");
  expect([401, 503]).toContain(res.status());
});
