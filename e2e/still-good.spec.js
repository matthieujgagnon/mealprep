import { expect, realNow, specNow, test } from "./spec-clock.js";
import { asSavedDay, quebecDayIn } from "./quebec-day.js";
import { skipTour } from "./tour.js";

// "Still good?" (client/src/components/StillGood.jsx): the check-in the app opens with when a food's
// use-by passed or is close. Runs on the second server (playwright.config.js): the main one turns
// the check-in off so it never opens over the other specs' pages.

test.use({ viewport: { width: 390, height: 844 } });

function uniqueEmail(prefix) {
  return `${prefix}+${realNow().getTime()}-${Math.floor(Math.random() * 100000)}@example.com`;
}

// A new account that started empty, with these Inventory items ([name, days until use-by]).
async function signUpWith(page, foods) {
  await page.goto("/");
  await page.getByRole("button", { name: /^(Sign up|Créer un compte|S'inscrire)$/ }).click();
  await page.fill('input[type="email"]', uniqueEmail("sg"));
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: /^(Create account|Créer le compte|Créer un compte)$/ }).click();
  await skipTour(page);
  await page.getByRole("button", { name: "Start empty" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  for (const [name, days] of foods) {
    await page.request.post("/api/pantry-inventory", { data: { name, location: "fridge", expiresAt: quebecDayIn(days, specNow()) } });
  }
}

const json = async (page, path) => (await page.request.get(path)).json();
const check = (page) => page.getByRole("dialog");
const card = (page, name) => check(page).locator(".sg-card", { hasText: name });

test("opening the app asks about the foods whose date passed or is close; the answers are applied on Done", async ({ page }) => {
  await signUpWith(page, [["Chicken", -2], ["Milk", 1], ["Lettuce", 2], ["Rice", 30]]);
  await page.reload();
  await expect(check(page).getByRole("heading", { name: "Still good?" })).toBeVisible();
  await expect(check(page).locator(".sg-card")).toHaveCount(3);
  await expect(card(page, "Chicken")).toContainText("Date passed 2 days ago");
  await expect(card(page, "Milk")).toContainText("Best by tomorrow");
  await expect(card(page, "Rice")).toHaveCount(0);

  await card(page, "Chicken").getByRole("button", { name: "Tossed" }).click();
  await card(page, "Milk").getByRole("button", { name: "Ate it" }).click();
  await card(page, "Milk").getByRole("button", { name: "Undo" }).click();
  await card(page, "Milk").getByRole("button", { name: "Still good" }).click();
  await expect(card(page, "Milk")).toContainText("Good for 3 more days");
  // Nothing has changed yet.
  expect(await json(page, "/api/pantry-inventory")).toHaveLength(4);

  await check(page).getByRole("button", { name: "Done for now" }).click();
  await expect(check(page)).toHaveCount(0);
  await expect(page.getByText("Thanks. Your Inventory is up to date.")).toBeVisible();
  const items = await json(page, "/api/pantry-inventory");
  expect(items.map((i) => i.name).sort()).toEqual(["Lettuce", "Milk", "Rice"]);
  expect(items.find((i) => i.name === "Milk").expiresAt).toBe(asSavedDay(quebecDayIn(3, specNow())));
  // Tossed is in Recently removed, where Put back is.
  expect((await json(page, "/api/pantry-inventory/removed")).map((r) => [r.item.name, r.how])).toEqual([["Chicken", "wasted"]]);

  // Once a day: the unanswered lettuce does not bring the screen back today.
  await page.reload();
  await expect(page.locator(".tab.active, .riso-home").first()).toBeVisible();
  await expect(check(page)).toHaveCount(0);
});

test("Ask me later changes nothing, in French too", async ({ page }) => {
  await signUpWith(page, [["Yogourt", 0], ["Riz", 40]]);
  await page.request.patch("/api/auth/me", { data: { locale: "fr" } });
  await page.reload();
  await expect(check(page).getByRole("heading", { name: "Encore bon?" })).toBeVisible();
  await expect(card(page, "Yogourt")).toContainText("Meilleur avant aujourd'hui");
  await check(page).getByRole("button", { name: "Plus tard" }).click();
  await expect(check(page)).toHaveCount(0);
  expect(await json(page, "/api/pantry-inventory")).toHaveLength(2);
});

test("nothing close to its date means no screen", async ({ page }) => {
  await signUpWith(page, [["Rice", 40]]);
  await page.reload();
  await expect(page.locator(".tab.active, .riso-home").first()).toBeVisible();
  await expect(check(page)).toHaveCount(0);
});
