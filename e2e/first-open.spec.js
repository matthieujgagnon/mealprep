import { expect, realNow, specNow, test } from "./spec-clock.js";
import { asSavedDay, quebecDayIn } from "./quebec-day.js";
import { accountButton } from "./account-menu.js";

// The first open, and "Fill my kitchen" (client/src/components/FirstOpen.jsx). A new account is
// asked once how it wants to start; "Fill my kitchen" is the tap-what-you-have picker, whose "How
// fresh is it?" screen is the Inventory confirmation (CLAUDE.md). Runs on the second server, the
// one with examples on, because that is the one that asks (playwright.config.js).

test.use({ viewport: { width: 390, height: 844 } });

function uniqueEmail(prefix) {
  return `${prefix}+${realNow().getTime()}-${Math.floor(Math.random() * 100000)}@example.com`;
}

async function signUp(page, email) {
  await page.goto("/");
  await page.getByRole("button", { name: /^(Sign up|Créer un compte|S'inscrire)$/ }).click();
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: /^(Create account|Créer le compte|Créer un compte)$/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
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

test("Fill my kitchen: nothing is added until the last screen's button, then every food is, where it is kept and dated by its band", async ({ page }) => {
  await signUp(page, uniqueEmail("fo-kitchen"));
  await flow(page).getByRole("button", { name: /Fill my kitchen/ }).click();
  await expect(flow(page).getByRole("heading", { name: "Tap what you have." })).toBeVisible();
  await expect(flow(page).getByRole("button", { name: "Next" })).toBeDisabled();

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
  await expect(flow(page).locator(".fo-count")).toHaveText("4 foods");
  expect(await json(page, "/api/pantry-inventory")).toEqual([]);

  await flow(page).getByRole("button", { name: "Next" }).click();
  await expect(flow(page).getByRole("heading", { name: "How fresh is it?" })).toBeVisible();
  await expect(flow(page).locator(".fo-chip")).toHaveCount(4);
  // Rice keeps; a tap moves it to Eat first (the next band round).
  const keeps = flow(page).getByRole("region", { name: "Keeps" });
  await expect(keeps.locator(".fo-chip", { hasText: "Rice" })).toBeVisible();
  await keeps.locator(".fo-chip", { hasText: "Rice" }).click();
  await expect(flow(page).getByRole("region", { name: "Eat first" }).locator(".fo-chip", { hasText: "Rice" })).toBeVisible();
  // Back adds nothing, and the picks are still there.
  await flow(page).getByRole("button", { name: "Back" }).click();
  await expect(flow(page).locator(".fo-count")).toHaveText("4 foods");
  expect(await json(page, "/api/pantry-inventory")).toEqual([]);
  await flow(page).getByRole("button", { name: "Next" }).click();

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
  expect(items.every((i) => i.isExample === false && i.expiresAt)).toBe(true);
  // Rice was moved to Eat first: 2 days from today, whatever the guess was.
  expect(items.find((i) => i.name === "Rice").expiresAt).toBe(asSavedDay(quebecDayIn(2, specNow())));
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
  await flow(page).getByRole("button", { name: "Suivant" }).click();
  await flow(page).getByRole("button", { name: "Ajouter 1 à ma cuisine" }).click();
  await expect(flow(page)).toHaveCount(0);
  expect((await json(page, "/api/pantry-inventory")).map((i) => i.name)).toEqual(["Lait"]);
});
