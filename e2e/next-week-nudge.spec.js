import { expect, specNow, test } from "./spec-clock.js";
import { addDays, quebecMoment, quebecWeekStart } from "./quebec-day.js";

// "Next week: N planned →" (lib/homeWeek.js nextWeekNudge): on a Sunday evening with only tonight
// planned this week and meals next week (what a Sunday signup gets from the examples), Home's week
// strip and the Planner point to next week, and the pill takes you there.

const sunday = addDays(quebecWeekStart(specNow()), 6);
const nextMonday = addDays(sunday, 1);

async function signUp(page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.fill('input[type="email"]', `nudge+${Date.now()}-${Math.floor(Math.random() * 1e4)}@example.com`);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".tab.active")).toHaveText("Home");
}

const SOUP = {
  title: "Nudge soup",
  baseServings: 4,
  mealSlots: ["dinner"],
  instructions: ["Simmer everything."],
  ingredients: [{ name: "carrots", quantity: 3, unit: "" }],
};

test("a Sunday with next week planned: Home and the Planner point to next week", async ({ page }) => {
  await page.clock.setFixedTime(quebecMoment(sunday, 18));
  await page.setViewportSize({ width: 1280, height: 900 });
  await signUp(page);
  const recipe = await (await page.request.post("/api/recipes", { data: SOUP })).json();
  const plan = (weekStart, dayOfWeek, mealType = "dinner") =>
    page.request.post("/api/planner", { data: { recipeId: recipe.id, weekStart, dayOfWeek, mealType } });
  await plan(quebecWeekStart(quebecMoment(sunday, 18)), 6);
  await plan(nextMonday, 0);
  await plan(nextMonday, 1);
  await plan(nextMonday, 1, "lunch");
  await page.reload();

  // Home: suppers only, so 2 (the lunch is not counted until All meals).
  const homePill = page.locator(".riso-home-week-next");
  await expect(homePill).toHaveText("Next week: 2 planned →");
  await homePill.click();
  await expect(page.locator(".riso-home-week-header h3")).toContainText("Next week's suppers");
  await expect(homePill).toHaveCount(0);

  // Planner: every meal next week.
  await page.getByRole("button", { name: "Planner", exact: true }).click();
  const plannerPill = page.locator(".phd-next .riso-pill");
  await expect(plannerPill).toHaveText("Next week: 3 planned →");
  await plannerPill.click();
  await expect(page.locator(".phd-next")).toHaveCount(0);
  await expect(page.locator(".riso-planner-card")).toHaveCount(3);
});

test("no pill when something is still planned later this week", async ({ page }) => {
  const thursday = addDays(sunday, -3);
  await page.clock.setFixedTime(quebecMoment(thursday, 18));
  await page.setViewportSize({ width: 1280, height: 900 });
  await signUp(page);
  const recipe = await (await page.request.post("/api/recipes", { data: SOUP })).json();
  await page.request.post("/api/planner", { data: { recipeId: recipe.id, weekStart: quebecWeekStart(quebecMoment(sunday, 18)), dayOfWeek: 5, mealType: "dinner" } });
  await page.request.post("/api/planner", { data: { recipeId: recipe.id, weekStart: nextMonday, dayOfWeek: 0, mealType: "dinner" } });
  await page.reload();
  await expect(page.locator(".riso-home-week-header h3")).toContainText("This week's suppers");
  await expect(page.locator(".riso-home-week-next")).toHaveCount(0);
  await page.getByRole("button", { name: "Planner", exact: true }).click();
  await expect(page.locator(".riso-planner-card")).toHaveCount(1);
  await expect(page.locator(".phd-next")).toHaveCount(0);
});
