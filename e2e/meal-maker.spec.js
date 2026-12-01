import { expect, specNow, test, thisMonday } from "./spec-clock.js";
import { quebecDayIn } from "./quebec-day.js";

// The meal maker (« Composer un repas », components/MealMaker.jsx): from an empty Planner slot,
// pick a protein, a starch and vegetables (what you have first, with HAVE IT), see the plate,
// and Add puts the plate in that slot; only what you don't have goes on the grocery list, the
// plate is not on the Recipes page, and the same foods made again are the same plate.

async function signUp(page, { french = false } = {}) {
  if (french) await page.addInitScript(() => localStorage.setItem("mealprep-lang", "fr"));
  await page.goto("/");
  await page.getByRole("button", { name: /^(Sign up|Créer un compte|S'inscrire)$/ }).click();
  await page.fill('input[type="email"]', `meal-maker+${Date.now()}-${Math.floor(Math.random() * 1e4)}@example.com`);
  await page.fill('input[type="password"]', "testpass123");
  await page.locator("form button[type=submit], form .riso-btn").last().click();
  await expect(page.locator(".tab.active")).toBeVisible();
  if (french) await page.request.patch("/api/auth/me", { data: { locale: "fr" } });
}

const post = async (page, url, data) => (await page.request.post(url, { data })).json();
// The Planner opens once there is a recipe (before that it asks for one).
const aRecipe = (page) => post(page, "/api/recipes", { title: "Tomato soup", mealSlots: ["lunch"], instructions: ["Cook."], ingredients: [{ name: "tomatoes" }] });
const inventory = (page, name) => post(page, "/api/pantry-inventory", { name, quantity: 2, unit: "unit", location: "pantry", expiresAt: quebecDayIn(60, specNow()) });
const go = async (page, name) => {
  await page.goto("/");
  await page.getByRole("button", { name, exact: true }).first().click();
};
const tile = (page, row, name) => page.locator(".mm-row", { has: page.locator(".mm-row-title", { hasText: row }) }).locator(".mm-tile", { hasText: name });

test.describe("on a computer", () => {
  test.use({ viewport: { width: 1280, height: 1000 } });

  test("make a plate from an empty slot: it is planned, only what's missing goes on the list, and it stays off Recipes", async ({ page }) => {
    await signUp(page);
    await aRecipe(page);
    await inventory(page, "rice");
    await go(page, "Planner");

    await page.locator(".riso-planner-cell:not(.past) .riso-planner-cell-empty").last().click();
    await page.getByRole("button", { name: "Make a meal", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Make a meal" });
    await expect(dialog).toBeVisible();

    // What you have comes first in its row, marked HAVE IT.
    const starch = dialog.locator(".mm-row", { has: page.locator(".mm-row-title", { hasText: "Starch" }) }).locator(".mm-tile");
    await expect(starch.first()).toContainText("Rice");
    await expect(starch.first()).toContainText("HAVE IT");

    const add = dialog.getByRole("button", { name: /^Add to / });
    await expect(add).toBeDisabled();
    await tile(page, "Protein", "Chicken thighs").click();
    await tile(page, "Starch", "Rice").click();
    await tile(page, "Vegetables", "Broccoli").click();
    await tile(page, "Vegetables", "Carrots").click();
    await tile(page, "Vegetables", "Green beans").click();
    await expect(dialog.locator(".mm-sum-title")).toHaveText("Chicken thighs, rice, broccoli, carrots and green beans");
    await expect(dialog.locator(".mm-fact")).toContainText(["You have 1", "4 to buy"]);
    await page.screenshot({ path: test.info().outputPath("desktop-en-meal-maker.png") });
    await add.click();
    await expect(dialog).toHaveCount(0);

    // On the board, in that slot.
    const week = await (await page.request.get(`/api/planner?week=${thisMonday()}`)).json();
    const planned = week.find((e) => e.recipe?.title === "Chicken thighs, rice, broccoli, carrots and green beans");
    expect(planned).toBeTruthy();
    expect(planned.mealType).toBe("dinner");
    await expect(page.locator(".riso-planner-board").getByText("Chicken thighs, rice, broccoli, carrots and green beans")).toBeVisible();

    // Making the same plate again is the same recipe.
    const plates = (await (await page.request.get("/api/recipes")).json()).filter((r) => r.isPlate);
    expect(plates).toHaveLength(1);

    // The grocery list: the four to buy, not the rice.
    await go(page, "Grocery");
    for (const name of ["Chicken thighs", "Broccoli", "Carrots", "Green beans"]) {
      await expect(page.locator(".riso-group .riso-row", { hasText: name }).first()).toBeVisible();
    }
    await expect(page.locator(".riso-group .riso-row", { hasText: /^Rice/ })).toHaveCount(0);

    // Not a recipe on the Recipes page.
    await go(page, "Recipes");
    await expect(page.getByText("Chicken thighs, rice, broccoli, carrots and green beans")).toHaveCount(0);
  });
});

test.describe("on a phone, in French", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the meal maker opens from a slot's card as a bottom sheet, in French", async ({ page }) => {
    await signUp(page, { french: true });
    await aRecipe(page);
    await inventory(page, "rice");
    await go(page, "Planificateur");
    await page.locator(".pmb-cell:not(.past) .pmb-empty").first().click();
    await page.getByRole("button", { name: "Composer un repas", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Composer un repas" });
    await expect(sheet).toBeVisible();
    await expect(sheet.locator(".mm-tile", { hasText: "Riz" }).first()).toContainText("J'EN AI");
    await sheet.getByRole("button", { name: "Surprenez-moi" }).click();
    await expect(sheet.getByRole("button", { name: /^Ajouter à / })).toBeEnabled();
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBeLessThanOrEqual(390);
    await page.screenshot({ path: test.info().outputPath("phone-fr-meal-maker.png") });
  });
});
