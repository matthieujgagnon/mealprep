import { expect, test, thisMonday, todayAt, todayIndex } from "./spec-clock.js";

// "How many did you eat?" on a planned leftover's card (PlannerCards.jsx EatLeftovers): the portions
// come off Inventory right away, once, and Undo puts everything back.

async function start(page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.fill('input[type="email"]', `ate+${Date.now()}-${Math.floor(Math.random() * 1e4)}@example.com`);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".tab.active")).toHaveText("Home");
  await page.clock.setFixedTime(todayAt(19));
  const recipe = await (await page.request.post("/api/recipes", { data: { title: "Chicken Burritos", baseServings: 4, mealSlots: ["dinner"], instructions: ["Roll."], ingredients: [{ name: "tortillas", quantity: 7, unit: "" }] } })).json();
  const item = await (await page.request.post("/api/pantry-inventory", { data: { name: "Chicken Burritos", quantity: 6, unit: "portion", location: "freezer", isLeftover: true, recipeId: recipe.id } })).json();
  const entry = await (await page.request.post("/api/planner", { data: { recipeId: recipe.id, weekStart: thisMonday(), dayOfWeek: todayIndex(), mealType: "dinner", isLeftover: true, leftoverItemId: item.id } })).json();
  await page.reload();
  await page.getByRole("button", { name: "Planner", exact: true }).click();
  await page.locator(".riso-planner-card").first().click();
  return { item, entry };
}
const left = async (page) => (await (await page.request.get("/api/pantry-inventory")).json()).map((i) => i.quantity);
const saved = async (page, id) => (await (await page.request.get(`/api/planner?week=${thisMonday()}`)).json()).find((e) => e.id === id);

for (const [where, size] of [["computer", { width: 1280, height: 900 }], ["phone", { width: 390, height: 844 }]]) {
  test(`on a ${where}: We ate 2 takes 2 off now, nothing more when the day passes, and Undo puts them back`, async ({ page }) => {
    await page.setViewportSize(size);
    const { entry } = await start(page);
    const card = page.getByRole("dialog", { name: "Chicken Burritos" });
    await expect(card.getByText("How many did you eat?")).toBeVisible();
    await expect(card.getByRole("button", { name: "We ate 1" })).toBeVisible();
    await card.getByRole("button", { name: "One more portion" }).click();
    await expect(card.locator(".riso-eat-left")).toHaveText("4left in the freezer");
    await card.getByRole("button", { name: "We ate 2" }).click();
    await expect(card.getByText("2 portions eaten")).toBeVisible();
    await expect(page.locator(".riso-planner-card-cooked")).toHaveText("✓ Eaten");
    expect(await left(page)).toEqual([4]);
    expect(await saved(page, entry.id)).toMatchObject({ servings: 2, isLeftover: true });

    // Neither the day passing nor a second answer takes any more.
    await page.request.post("/api/pantry-inventory/leftovers/settle", { data: { today: "2099-01-01" } });
    expect((await page.request.post("/api/pantry-inventory/leftovers/eat", { data: { entryId: entry.id, portions: 1 } })).status()).toBe(409);
    expect(await left(page)).toEqual([4]);

    await page.locator(".riso-toast").getByRole("button", { name: "Undo" }).click();
    await expect.poll(() => left(page)).toEqual([6]);
    await expect.poll(async () => (await saved(page, entry.id)).cookedAt).toBeNull();
    // On a computer, the click on Undo is outside the card and closes it.
    if (where === "computer") await page.locator(".riso-planner-card").first().click();
    await expect(card.getByText("How many did you eat?")).toBeVisible();
  });
}

test("eating them all takes the leftovers out of Inventory, and Undo brings them back", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const { entry } = await start(page);
  const card = page.getByRole("dialog", { name: "Chicken Burritos" });
  for (let i = 0; i < 5; i++) await card.getByRole("button", { name: "One more portion" }).click();
  await expect(card.getByRole("button", { name: "One more portion" })).toBeDisabled();
  await card.getByRole("button", { name: "We ate 6" }).click();
  await expect(card.getByText("6 portions eaten")).toBeVisible(); // saved: the preview already said 0 left
  await expect(card.locator(".riso-eat-left")).toHaveText("0all eaten");
  expect(await left(page)).toEqual([]);
  expect((await page.request.post("/api/pantry-inventory/leftovers/eat", { data: { entryId: entry.id, portions: 99 } })).status()).toBe(404);
  await page.locator(".riso-toast").getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => left(page)).toEqual([6]);
});
