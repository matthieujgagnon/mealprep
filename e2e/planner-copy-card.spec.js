import { quebecDayIn } from "./quebec-day.js";
import { expect, specNow, test, thisMonday, todayIndex } from "./spec-clock.js";

// Dec 12 2026: a planned prepared meal or note can be copied like a recipe. On a computer, Option
// (Alt) while dragging leaves the original and puts the same note, still linked to its Inventory
// item, in the empty slot. On a phone, or without the keyboard, its card's Plan again turns on a
// mode where each empty slot tapped gets a copy, until Done.

async function signUp(page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.fill('input[type="email"]', `pcopy+${Date.now()}-${Math.floor(Math.random() * 1e4)}@example.com`);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".tab.active")).toHaveText("Home");
  await page.request.post("/api/recipes", { data: { title: "Stir-fry", mealSlot: "dinner", instructions: ["Cook it."], ingredients: [{ name: "broccoli" }] } });
}

const addItem = async (page, data) => (await page.request.post("/api/pantry-inventory", { data })).json();
const weekEntries = async (page) => (await page.request.get(`/api/planner?week=${thisMonday()}`)).json();

async function planPrepared(page, item, dayOfWeek) {
  const entry = await (await page.request.post("/api/planner/blank", { data: { weekStart: thisMonday(), dayOfWeek, mealType: "dinner", note: `Prepared meal · ${item.name}` } })).json();
  return (await page.request.put(`/api/planner/${entry.id}`, { data: { isLeftover: true, leftoverItemId: item.id } })).json();
}

const openPlanner = async (page) => {
  await page.reload();
  await page.getByRole("button", { name: "Planner", exact: true }).first().click();
};

const MEALS = ["breakfast", "lunch", "dinner"];
const cell = (page, day, meal) => page.locator(".riso-planner-cell").nth(MEALS.indexOf(meal) * 7 + day);

async function drag(page, from, to) {
  const a = await from.boundingBox();
  const b = await to.boundingBox();
  await page.keyboard.down("Alt");
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(250);
  await page.mouse.move(a.x + a.width / 2 + 12, a.y + a.height / 2, { steps: 4 });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 12 });
  await page.waitForTimeout(150);
  await expect(page.locator("body")).toHaveClass(/riso-copy-drag/);
  await page.mouse.up();
  await page.keyboard.up("Alt");
}

test.describe("on a computer", () => {
  test.use({ viewport: { width: 1440, height: 1100 } });

  test("Option-drag copies a prepared meal as itself, linked to the same item; the toast says when more are planned than are left, and Undo takes the copy off", async ({ page }) => {
    await signUp(page);
    const pizza = await addItem(page, { name: "Frozen pizza", quantity: 1, unit: "box", location: "freezer", isPreparedMeal: true, expiresAt: quebecDayIn(60, specNow()) });
    await planPrepared(page, pizza, todayIndex());
    await openPlanner(page);
    const cards = page.locator(".riso-planner-card.linked.prepared");
    await expect(cards).toHaveCount(1);
    await drag(page, cards.first(), cell(page, todayIndex(), "lunch"));
    await expect.poll(async () => (await weekEntries(page)).length).toBe(2);
    // A copy is saved in two steps (the note, then its link to the item): wait for both.
    await expect.poll(async () => (await weekEntries(page)).every((e) => e.leftoverItemId === pizza.id && e.isLeftover)).toBe(true);
    await expect(cards).toHaveCount(2);
    const toast = page.getByRole("status").filter({ hasText: "Frozen pizza planned again for" });
    await expect(toast).toContainText("only 1 left in your Inventory");
    await toast.getByRole("button", { name: "Undo" }).click();
    await expect.poll(async () => (await weekEntries(page)).length).toBe(1);
  });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("Plan again on a prepared meal's card copies it into each empty slot tapped, until Done", async ({ page }) => {
    await signUp(page);
    const pizza = await addItem(page, { name: "Frozen pizza", quantity: 3, unit: "box", location: "freezer", isPreparedMeal: true, expiresAt: quebecDayIn(60, specNow()) });
    await planPrepared(page, pizza, todayIndex());
    await openPlanner(page);
    await page.locator(".pmb-cell .riso-planner-card.linked.prepared").first().click();
    await page.getByRole("button", { name: "Plan again" }).click();
    const bar = page.locator(".riso-planagain");
    await expect(bar).toContainText("Tap empty slots to plan Frozen pizza again");
    const targets = page.locator(".pmb-empty.leftover-target:not([disabled])");
    await expect(targets.first()).toHaveText("+ again");
    await targets.first().click();
    await expect.poll(async () => (await weekEntries(page)).length).toBe(2);
    await targets.first().click();
    await expect.poll(async () => (await weekEntries(page)).length).toBe(3);
    console.log('DBG', JSON.stringify((await weekEntries(page)).map((e) => [e.dayOfWeek, e.mealType, e.leftoverItemId, e.isLeftover, e.recipe?.title, e.cookedAt])), pizza.id);
    // A copy is saved in two steps (the note, then its link to the item): wait for both.
    await expect.poll(async () => (await weekEntries(page)).every((e) => e.leftoverItemId === pizza.id)).toBe(true);
    await bar.getByRole("button", { name: "Done" }).click();
    await expect(bar).toHaveCount(0);
    await expect(page.locator(".pmb-empty.leftover-target")).toHaveCount(0);
  });
});
