import { expect, realNow, test } from "./spec-clock.js";
import { accountButton } from "./account-menu.js";
import { skipTour } from "./tour.js";

// The first open, and "Fill my kitchen" (client/src/components/FirstOpen.jsx). A new account is
// asked once how it wants to start; "Fill my kitchen" is the tap-what-you-have picker, whose
// "Add N to my kitchen" button is the Inventory confirmation (CLAUDE.md). Runs on the second server, the
// one with examples on, because that is the one that asks (playwright.config.js).

test.use({ viewport: { width: 390, height: 844 } });

function uniqueEmail(prefix) {
  return `${prefix}+${realNow().getTime()}-${Math.floor(Math.random() * 100000)}@example.com`;
}

async function signUp(page, email, { tour = true } = {}) {
  await page.goto("/");
  await page.getByRole("button", { name: /^(Sign up|Créer un compte|S'inscrire)$/ }).click();
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: /^(Create account|Créer le compte|Créer un compte)$/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  if (tour) await skipTour(page);
}

const json = async (page, path) => (await page.request.get(path)).json();
const flow = (page) => page.getByRole("dialog");
const tile = (page, name) => page.locator(".fo-grid").getByRole("button", { name, exact: true });

test("the welcome asks once; Start empty adds nothing and never asks again", async ({ page }) => {
  await signUp(page, uniqueEmail("fo-empty"));
  await expect(flow(page).getByRole("heading", { name: "What's in your kitchen?" })).toBeVisible();
  await flow(page).getByRole("button", { name: "Start empty" }).click();
  await expect(flow(page)).toHaveCount(0);
  expect(await json(page, "/api/pantry-inventory")).toEqual([]);
  expect((await json(page, "/api/examples")).counts.total).toBe(0);
  await page.reload();
  await expect(page.locator(".tab.active, .riso-home").first()).toBeVisible();
  await expect(flow(page)).toHaveCount(0);
});

test("Fill my kitchen: nothing is added until the button, then every ticked food is, where it is kept, with a guessed use-by when it has one", async ({ page }) => {
  await signUp(page, uniqueEmail("fo-kitchen"));
  await flow(page).getByRole("button", { name: /Fill my kitchen/ }).click();
  await expect(flow(page).getByRole("heading", { name: "Tap what you have." })).toBeVisible();
  await expect(flow(page).getByRole("button", { name: "Tap a food to start" })).toBeDisabled();

  await tile(page, "Milk").click();
  await tile(page, "Eggs").click();
  await tile(page, "Milk").click(); // off again
  await tile(page, "Milk").click();
  await flow(page).getByRole("tab", { name: /Pantry/ }).click();
  await tile(page, "Rice").click();
  // A food that is not in the list: typed, and added as written.
  await flow(page).getByRole("searchbox").fill("Kimchi");
  await flow(page).getByRole("button", { name: "+ Add “Kimchi”" }).click();
  await expect(tile(page, "Kimchi")).toHaveAttribute("aria-pressed", "true");
  await expect(flow(page).getByRole("tab", { name: "Fridge 2" })).toBeVisible();
  expect(await json(page, "/api/pantry-inventory")).toEqual([]);

  await flow(page).getByRole("button", { name: "Add 4 to my kitchen" }).click();
  await expect(flow(page)).toHaveCount(0);
  await expect(page.getByText("4 foods added to your Inventory.")).toBeVisible();
  const items = await json(page, "/api/pantry-inventory");
  expect(items.map((i) => [i.name, i.location]).sort()).toEqual([
    ["Eggs", "fridge"],
    ["Kimchi", "pantry"],
    ["Milk", "fridge"],
    ["Rice", "pantry"],
  ]);
  expect(items.every((i) => i.isExample === false)).toBe(true);
  // Milk and pantry foods have their own date on the package: no guess for them.
  expect(items.filter((i) => i.expiresAt).map((i) => i.name)).toEqual(["Eggs"]);
  expect((await json(page, "/api/examples")).counts.total).toBe(0);
});

test("Do this later adds nothing; the account menu's Fill my kitchen opens the picker again, in French too", async ({ page }) => {
  await signUp(page, uniqueEmail("fo-later"));
  await flow(page).getByRole("button", { name: /Fill my kitchen/ }).click();
  await tile(page, "Butter").click();
  await flow(page).getByRole("button", { name: "Do this later" }).click();
  await expect(flow(page)).toHaveCount(0);
  expect(await json(page, "/api/pantry-inventory")).toEqual([]);

  await page.request.patch("/api/auth/me", { data: { locale: "fr" } });
  await page.reload();
  await (await accountButton(page, "Remplir ma cuisine")).click();
  await expect(flow(page).getByRole("heading", { name: "Touchez ce que vous avez." })).toBeVisible();
  await expect(tile(page, "Lait")).toBeVisible();
  await tile(page, "Lait").click();
  await flow(page).getByRole("button", { name: "Ajouter 1 à ma cuisine" }).click();
  await expect(flow(page)).toHaveCount(0);
  expect((await json(page, "/api/pantry-inventory")).map((i) => i.name)).toEqual(["Lait"]);
});

test("the first open starts with the startup video: Skip goes to the welcome, which plays it again, and Continue follows its end", async ({ page }) => {
  await signUp(page, uniqueEmail("fo-tour"), { tour: false });
  const video = flow(page).getByLabel("A 45-second tour of the app");
  await expect(video).toBeVisible();
  // It plays by itself, muted, in the language shown.
  await expect.poll(() => video.evaluate((v) => v.currentTime)).toBeGreaterThan(0);
  expect(await video.evaluate((v) => [v.muted, v.currentSrc.split("/").pop()])).toEqual([true, "startup-en.webm"]);
  await flow(page).getByRole("button", { name: "Skip", exact: true }).click();
  await expect(flow(page).getByRole("heading", { name: "What's in your kitchen?" })).toBeVisible();

  // Played again from the welcome, to the end: Continue, and Watch again.
  await flow(page).getByRole("button", { name: "▶ Watch the 45-second tour" }).click();
  await expect(video).toBeVisible();
  await video.evaluate((v) => { v.currentTime = v.duration - 0.3; });
  await expect(flow(page).getByRole("button", { name: "Watch again" })).toBeVisible();
  await flow(page).getByRole("button", { name: "Continue", exact: true }).click();
  await expect(flow(page).getByRole("heading", { name: "What's in your kitchen?" })).toBeVisible();
  expect(await (await page.request.get("/api/pantry-inventory")).json()).toEqual([]);
});

test("in French, the video is the French one and Passer goes on", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("mealprep-lang", "fr"));
  await page.goto("/");
  await page.getByRole("button", { name: "S'inscrire" }).click();
  await page.fill('input[type="email"]', uniqueEmail("fo-tour-fr"));
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: "Créer un compte" }).click();
  const video = flow(page).getByLabel("Une visite de l'application en 45 secondes");
  await expect.poll(() => video.evaluate((v) => v.currentSrc.split("/").pop())).toBe("startup-fr.webm");
  await flow(page).getByRole("button", { name: "Passer" }).click();
  await expect(flow(page).getByRole("button", { name: /Remplir ma cuisine/ })).toBeVisible();
});
