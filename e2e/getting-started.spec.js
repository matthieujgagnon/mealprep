import { expect, realNow, test, thisMonday, todayIndex } from "./spec-clock.js";

// Home's Getting started card (components/GettingStarted.jsx, lib/gettingStarted.js): four steps
// that tick themselves, a Go button each, the tour again, Hide; gone once all four are done.

async function signUp(page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.fill('input[type="email"]', `start+${realNow().getTime()}-${Math.floor(Math.random() * 100000)}@example.com`);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".home-page")).toBeVisible();
}

const card = (page) => page.locator(".riso-home-start");
const goHome = (page) => page.getByRole("button", { name: "Home", exact: true }).click();

test("a new account sees four steps; each ticks itself, and the card goes once all four are done", async ({ page }) => {
  await signUp(page);
  await expect(card(page)).toContainText("Getting started");
  await expect(card(page)).toContainText("0 of 4");
  await expect(card(page).getByRole("button", { name: "Go" })).toHaveCount(4);

  // Go opens the step's tab; opening Grocery is a step of its own.
  await card(page).getByRole("button", { name: "Go: Open your grocery list" }).click();
  await expect(page.locator(".home-page")).toHaveCount(0);
  await goHome(page);
  await expect(card(page)).toContainText("1 of 4");
  await expect(card(page).locator("li.done")).toContainText("Open your grocery list");

  await page.request.post("/api/pantry-inventory", { data: { name: "eggs", location: "fridge" } });
  const recipe = await (await page.request.post("/api/recipes", { data: { title: "Omelette", ingredients: [{ name: "eggs" }] } })).json();
  await page.reload();
  await expect(card(page)).toContainText("2 of 4");
  await expect(card(page)).toContainText("(1 of 3)");

  for (const title of ["Soup", "Salad"]) await page.request.post("/api/recipes", { data: { title, ingredients: [{ name: "salt" }] } });
  await page.request.post("/api/planner", { data: { recipeId: recipe.id, weekStart: thisMonday(), dayOfWeek: todayIndex(), mealType: "dinner" } });
  await page.reload();
  await expect(page.locator(".home-page")).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});

test("the tour plays again over Home, and Hide keeps the card away", async ({ page }) => {
  await signUp(page);
  await card(page).getByRole("button", { name: "▶ Watch the 45-second tour" }).click();
  const dialog = page.getByRole("dialog", { name: "A 45-second tour of the app" });
  await expect(dialog.locator("video")).toBeVisible();
  await dialog.getByRole("button", { name: "Skip" }).click();
  await expect(dialog).toHaveCount(0);

  await card(page).getByRole("button", { name: "Hide" }).click();
  await expect(card(page)).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".home-page")).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});

test("a finished card never flashes while Home loads, and a week with nothing planned does not bring it back", async ({ page }) => {
  await signUp(page);
  // Seen at any moment, even for one frame, from here on (addInitScript runs again on each load).
  await page.addInitScript(() => {
    window.sawStart = false;
    new MutationObserver(() => {
      if (document.querySelector(".riso-home-start")) window.sawStart = true;
    }).observe(document, { childList: true, subtree: true });
  });
  await card(page).getByRole("button", { name: "Go: Open your grocery list" }).click();
  await page.request.post("/api/pantry-inventory", { data: { name: "eggs", location: "fridge" } });
  let recipe;
  for (const title of ["Omelette", "Soup", "Salad"]) {
    recipe = await (await page.request.post("/api/recipes", { data: { title, ingredients: [{ name: "salt" }] } })).json();
  }
  const meal = await (
    await page.request.post("/api/planner", { data: { recipeId: recipe.id, weekStart: thisMonday(), dayOfWeek: todayIndex(), mealType: "dinner" } })
  ).json();

  // Each list in turn arrives last, well after Home is on screen.
  for (const slow of ["**/api/recipes", "**/api/pantry-inventory", "**/api/planner?*", "**/api/planner/upcoming*"]) {
    await page.route(slow, async (route) => {
      await new Promise((r) => setTimeout(r, 700));
      await route.continue();
    });
    await page.evaluate(() => localStorage.removeItem(Object.keys(localStorage).find((k) => k.endsWith("-getting-started")) || ""));
    await page.reload();
    await expect(page.locator(".home-page")).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(await page.evaluate(() => window.sawStart), slow).toBe(false);
    await page.unroute(slow);
  }

  // The meal is gone, so that step is open again: the card was finished once and stays away.
  await page.request.delete(`/api/planner/${meal.id}`);
  await page.reload();
  await expect(page.locator(".home-page")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(card(page)).toHaveCount(0);
});
