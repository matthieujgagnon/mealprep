import { expect, test } from "./spec-clock.js";
import { cancelAdd, confirmAdd } from "./inventory-confirm.js";

// "Paste a link" in Inventory: a grocery store's product link opens the confirmation sheet with
// that product (CLAUDE.md: nothing is added before it is confirmed). The test server reaches no
// outside site, the same as Metro refusing the app (Dec 2026), so the row comes from the link
// itself: the name, and the Prepared meals shelf from the store's aisle.

const METRO =
  "https://www.metro.ca/en/online-grocery/aisles/deli-prepared-meals/ready-meals-sides/meat-meals/chicken-vol-au-vent-filling/p/623798008203";

test.use({ viewport: { width: 1280, height: 1000 } });

async function signUp(page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.fill('input[type="email"]', `storelink+${Date.now()}-${Math.floor(Math.random() * 1e4)}@example.com`);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".tab.active")).toHaveText("Home");
}

const inventory = async (page) => await (await page.request.get("/api/pantry-inventory")).json();

test("a Metro link opens the sheet with its name as a prepared meal; cancel adds nothing, confirm adds it", async ({ page }) => {
  await signUp(page);
  await page.getByRole("button", { name: "Inventory", exact: true }).click();

  await page.getByRole("button", { name: "Paste a link" }).click();
  await page.getByLabel("Link to a product page").fill(METRO);
  await page.getByRole("button", { name: "Get it" }).click();

  const sheet = page.locator(".riso-confirm");
  await expect(sheet.locator(".riso-confirm-row")).toHaveCount(1);
  await expect(sheet.getByLabel("Name of Chicken vol-au-vent filling")).toHaveValue("Chicken vol-au-vent filling");
  await expect(sheet.getByLabel("Amount of Chicken vol-au-vent filling")).toHaveValue("1");
  await expect(sheet.locator(".riso-confirm-prepared")).toBeVisible();
  await expect(sheet).toContainText("Metro didn't let us open its page");

  await cancelAdd(page);
  expect(await inventory(page)).toHaveLength(0);

  await page.getByRole("button", { name: "Paste a link" }).click();
  await page.getByLabel("Link to a product page").fill(METRO);
  await page.getByRole("button", { name: "Get it" }).click();
  await confirmAdd(page);
  const items = await inventory(page);
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ name: "Chicken vol-au-vent filling", isPreparedMeal: true });
});

test("a link with no product in it says so and opens nothing", async ({ page }) => {
  await signUp(page);
  await page.getByRole("button", { name: "Inventory", exact: true }).click();
  await page.getByRole("button", { name: "Paste a link" }).click();
  await page.getByLabel("Link to a product page").fill("https://www.metro.ca/");
  await page.getByRole("button", { name: "Get it" }).click();
  await expect(page.getByText("Couldn't find a product in that link.")).toBeVisible();
  await expect(page.locator(".riso-confirm")).toHaveCount(0);
});
