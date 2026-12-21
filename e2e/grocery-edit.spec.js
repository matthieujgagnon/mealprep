import { expect, mondayAfter, test } from "./spec-clock.js";
import { confirmAdd } from "./inventory-confirm.js";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

// Every grocery row can be removed (recipe rows until their meals leave the
// plan, with a way back) and can carry your own amount next to the recipe's.

test.use({ viewport: { width: 1280, height: 1000 } });

async function setup(page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.fill('input[type="email"]', `grocery-edit+${Date.now()}-${Math.floor(Math.random() * 1e4)}@example.com`);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".tab.active")).toHaveText("Home");
  const recipe = await (
    await page.request.post("/api/recipes", {
      data: {
        title: "Garlic lemon pasta",
        baseServings: 2,
        ingredients: [
          { name: "garlic", quantity: 4, unit: "clove" },
          { name: "lemon", quantity: 1 },
          { name: "spaghetti", quantity: 1500, unit: "g" },
        ],
      },
    })
  ).json();
  await page.request.post("/api/planner", {
    data: { recipeId: recipe.id, weekStart: mondayAfter(1), dayOfWeek: 0, mealType: "dinner" },
  });
  await page.reload();
  await page.getByRole("button", { name: "Grocery", exact: true }).click();
}

// A grocery row, and the checkbox in it: only the checkbox checks the item off.
const check = (page, name) => page.getByRole("checkbox", { name: `Check off ${name}`, exact: true });
const row = (page, name) => page.locator(".riso-row").filter({ has: check(page, name) });

// What the server has saved. A change shows on screen at once and the save follows, so a test that
// reloads to prove it was saved waits for this first.
const savedOverrides = async (page) => (await page.request.get("/api/grocery-item-overrides")).json();

test("the recipe quantity is read-only with its unit, and how many to buy is a plain number you can change", async ({ page }) => {
  await setup(page);
  // The recipe quantity pill carries the unit; the number box next to it never does.
  await expect(row(page, "Garlic").locator(".riso-row-need.wide")).toHaveText("4 cloves");
  await expect(row(page, "Spaghetti").locator(".riso-row-need.wide")).toHaveText("1 1/2 kg");
  const garlic = row(page, "Garlic").getByLabel("Quantity of Garlic");
  const spaghetti = row(page, "Spaghetti").getByLabel("Quantity of Spaghetti");
  await expect(garlic).toHaveValue("4"); // a count: the recipe's number
  await expect(spaghetti).toHaveValue("1"); // a weight: one package

  // Only digits, a point, a comma and a slash can be typed.
  await garlic.fill("");
  await garlic.pressSequentially("2 heads");
  await expect(garlic).toHaveValue("2");
  await page.keyboard.press("Enter");
  await expect(garlic).toHaveValue("2");
  await expect(row(page, "Garlic").locator(".riso-row-need.wide")).toHaveText("4 cloves");

  // Editing the number doesn't check the item off.
  await expect(check(page, "Garlic")).toHaveAttribute("aria-checked", "false");

  await expect.poll(async () => (await savedOverrides(page)).find((o) => /garlic/.test(o.key))?.quantity).toBe("2");
  await page.reload();
  await page.getByRole("button", { name: "Grocery", exact: true }).click();
  await expect(row(page, "Garlic").getByLabel("Quantity of Garlic")).toHaveValue("2");

  // Not a number: it goes back to what it was. Empty: back to the starting number.
  await garlic.fill("0");
  await page.keyboard.press("Enter");
  await expect(garlic).toHaveValue("2");
  await garlic.fill("");
  await page.keyboard.press("Enter");
  await expect(garlic).toHaveValue("4");
});

test("Edit item: tapping the name changes the name, how many, what it counts and a note; Inventory gets them", async ({ page }) => {
  await setup(page);
  await page.getByRole("button", { name: "Edit Garlic", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Edit item" });
  await expect(sheet.getByLabel("Name")).toHaveValue("Garlic");
  await expect(sheet).toContainText("Still counts for");
  await expect(sheet.getByLabel("How many")).toHaveValue("4");

  await sheet.getByLabel("Name").fill("Garlic bulbs");
  await expect(sheet).toContainText("Was “Garlic”.");
  await sheet.getByRole("button", { name: "One less" }).click();
  await sheet.getByRole("button", { name: "One less" }).click();
  await expect(sheet.getByLabel("How many")).toHaveValue("2");
  await sheet.getByRole("button", { name: "bags", exact: true }).click();
  await sheet.getByLabel("Note (optional)").fill("the purple kind");
  await sheet.getByRole("button", { name: "Save", exact: true }).click();
  await expect(sheet).toHaveCount(0);

  const garlic = row(page, "Garlic bulbs");
  await expect(garlic).toBeVisible();
  await expect(garlic.locator(".riso-row-note")).toHaveText("the purple kind");
  await expect(garlic.getByLabel("Quantity of Garlic bulbs")).toHaveValue("2");
  await expect(garlic.locator(".riso-row-unit")).toHaveText("bags");
  // Still the recipe's row: its recipe amount is unchanged.
  await expect(garlic.locator(".riso-row-need.wide")).toHaveText("4 cloves");

  // Typing a new number keeps the unit.
  await garlic.getByLabel("Quantity of Garlic bulbs").fill("3");
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => (await savedOverrides(page)).find((o) => /garlic/.test(o.key)))
    .toMatchObject({ name: "Garlic bulbs", quantity: "3 bag", note: "the purple kind" });
  await page.reload();
  await page.getByRole("button", { name: "Grocery", exact: true }).click();
  await expect(row(page, "Garlic bulbs").locator(".riso-row-unit")).toHaveText("bags");

  // Undo name puts the recipe's name back.
  await page.getByRole("button", { name: "Edit Garlic bulbs", exact: true }).click();
  await sheet.getByRole("button", { name: "Undo name" }).click();
  await expect(sheet.getByLabel("Name")).toHaveValue("Garlic");
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await expect(row(page, "Garlic bulbs")).toBeVisible();

  // Done shopping sends your name, number and unit to the Inventory sheet.
  await check(page, "Garlic bulbs").click();
  await check(page, "Garlic bulbs").click();
  await page.getByRole("button", { name: /^Done shopping/ }).click();
  await expect(page.locator(".riso-confirm input[value='Garlic bulbs']")).toHaveCount(1);
  await confirmAdd(page);
  await expect
    .poll(async () => (await (await page.request.get("/api/pantry-inventory")).json()).find((i) => i.name === "Garlic bulbs"))
    .toMatchObject({ quantity: 3, unit: "bag" });
});

test("any row can be removed, and a removed recipe row can be put back", async ({ page }) => {
  await setup(page);
  await expect(page.locator(".riso-grocery-header .riso-eyebrow")).toContainText("3 TO BUY");

  await page.getByRole("button", { name: "Remove Lemon", exact: true }).click();
  await expect(row(page, "Lemon")).toHaveCount(0);
  await expect(page.locator(".riso-grocery-header .riso-eyebrow")).toContainText("2 TO BUY");
  await expect(page.locator(".riso-grocery-removed")).toContainText("Lemon");

  // Hand-added rows delete outright.
  await page.fill('input[placeholder="Add an item, e.g. 2 lemons"]', "paper towels");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(row(page, "paper towels")).toBeVisible();
  await page.getByRole("button", { name: "Remove paper towels", exact: true }).click();
  await expect(row(page, "paper towels")).toHaveCount(0);

  // Removal is saved.
  await page.reload();
  await page.getByRole("button", { name: "Grocery", exact: true }).click();
  await expect(row(page, "Lemon")).toHaveCount(0);

  await page.getByRole("button", { name: "Put Lemon back on the list" }).click();
  await expect(row(page, "Lemon")).toBeVisible();
  await expect(page.locator(".riso-grocery-removed")).toHaveCount(0);
});

test("Share copies what's left to buy as a text list", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await setup(page);
  await page.evaluate(() => {
    // Desktop browsers without a share sheet fall back to the clipboard.
    delete navigator.share;
  });
  await check(page, "Lemon").click();
  await page.getByRole("button", { name: "Share", exact: true }).click();
  await expect(page.getByText("Copied - paste it anywhere")).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain("Grocery list");
  expect(text).toContain("- Garlic × 4 (4 cloves)");
  expect(text).not.toContain("Lemon"); // already in the cart
});

test("a leftover meal adds nothing to the list, and there's no Left off card", async ({ page }) => {
  await setup(page);
  const soup = await (
    await page.request.post("/api/recipes", { data: { title: "Leftover soup", ingredients: [{ name: "leek", quantity: 2 }] } })
  ).json();
  await page.request.post("/api/planner", {
    data: { recipeId: soup.id, weekStart: mondayAfter(1), dayOfWeek: 1, mealType: "lunch", isLeftover: true },
  });
  await page.reload();
  await page.getByRole("button", { name: "Grocery", exact: true }).click();
  await expect(row(page, "Lemon")).toBeVisible();
  await expect(row(page, "Leek")).toHaveCount(0);
  await expect(page.getByText("Left off this week")).toHaveCount(0);
});

test("Clear empties the Removed strip and the rows stay off the list", async ({ page }) => {
  await setup(page);
  await page.getByRole("button", { name: "Remove Lemon", exact: true }).click();
  await expect(page.locator(".riso-grocery-removed")).toContainText("Lemon");
  await page.locator(".riso-grocery-removed").getByRole("button", { name: "Clear" }).click();
  await expect(page.locator(".riso-grocery-removed")).toHaveCount(0);
  await expect.poll(async () => (await savedOverrides(page)).find((o) => /lemon/.test(o.key))).toMatchObject({ removed: true, hidden: true });
  await page.reload();
  await page.getByRole("button", { name: "Grocery", exact: true }).click();
  await expect(row(page, "Garlic")).toBeVisible();
  await expect(row(page, "Lemon")).toHaveCount(0);
  await expect(page.locator(".riso-grocery-removed")).toHaveCount(0);
});

test("checked items never show as unchecked while the list loads", async ({ page }) => {
  await setup(page);
  await check(page, "Garlic").click();
  await expect(check(page, "Garlic")).toHaveAttribute("aria-checked", "true");
  // Slow the checkmarks down: the rows must wait for them.
  await page.route("**/api/grocery-checked", async (route) => {
    await new Promise((r) => setTimeout(r, 800));
    await route.continue();
  });
  await page.reload();
  await page.getByRole("button", { name: "Grocery", exact: true }).click();
  const garlic = check(page, "Garlic");
  await garlic.waitFor();
  expect(await garlic.getAttribute("aria-checked")).toBe("true");
});

test("stores: add one and drag an item into it; it stays there", async ({ page }) => {
  await setup(page);
  // Close How it works, so the item and the new store both fit on the screen for the drag.
  await page.locator(".riso-hint-strip").getByRole("button", { name: "Got it" }).click();
  await page.getByRole("button", { name: "+ Add store" }).click();
  await page.getByLabel("Store name").fill("Costco");
  await page.getByRole("button", { name: "Add", exact: true }).last().click();
  const costco = page.getByRole("region", { name: "Costco store" });
  await expect(costco).toContainText("Drag items here");

  // The whole row drags (not only its grip).
  const from = await row(page, "Garlic").locator(".riso-row-name").boundingBox();
  const to = await costco.boundingBox();
  await page.mouse.move(from.x + 10, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 25, from.y + 10, { steps: 4 });
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect(costco.getByRole("checkbox", { name: "Check off Garlic", exact: true })).toBeVisible();
  // It moves on screen at once and the save follows: wait until the server has the item in the store.
  await expect.poll(async () => {
    const stores = await (await page.request.get("/api/grocery-sections")).json();
    return stores.find((s) => s.name === "Costco")?.assignments.length;
  }).toBe(1);

  await page.reload();
  await page.getByRole("button", { name: "Grocery", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Costco store" }).getByRole("checkbox", { name: "Check off Garlic", exact: true })
  ).toBeVisible();
});

test("Done shopping adds the queued items to Inventory once, takes them off the list, and says the groceries are done", async ({ page }) => {
  await setup(page);
  // Two taps each: queued for Inventory (+), so Done shopping's sheet ticks them.
  for (const name of ["Garlic", "Lemon", "Spaghetti"]) {
    await check(page, name).click();
    await check(page, name).click();
  }
  // Everything in the cart: the card goes dark before Done shopping.
  await expect(page.locator(".riso-grocery-cart")).toHaveClass(/done/);
  await page.getByRole("button", { name: "Done shopping · add 3 to inventory" }).click();
  await confirmAdd(page);
  await expect(page.locator(".riso-grocery-cart-done")).toHaveText("Groceries done ✓ Nothing left to buy.");
  await expect(row(page, "Garlic")).toHaveCount(0);
  // Still off the list after a reload, and not added a second time. (It shows done at once and the
  // saves follow: wait until the server has all three bought and the garlic in Inventory.)
  await expect
    .poll(async () => {
      const checked = await (await page.request.get("/api/grocery-checked")).json();
      const stock = await (await page.request.get("/api/pantry-inventory")).json();
      return { bought: checked.length === 3 && checked.every((c) => c.bought), garlic: stock.filter((i) => /garlic/i.test(i.name)).length };
    })
    .toEqual({ bought: true, garlic: 1 });
  await page.reload();
  await page.getByRole("button", { name: "Grocery", exact: true }).click();
  await expect(page.locator(".riso-grocery-cart-done")).toBeVisible();
  await expect(row(page, "Garlic")).toHaveCount(0);
  const inventory = await (await page.request.get("/api/pantry-inventory")).json();
  expect(inventory.filter((i) => /garlic/i.test(i.name))).toHaveLength(1);

  await page.getByRole("button", { name: "Home", exact: true }).click();
  await expect(page.locator(".riso-home-grocery")).toContainText("Groceries done ✓");
});

test("stores reorder by dragging their heading and keep that order", async ({ page }) => {
  await setup(page);
  for (const name of ["Costco", "Adonis"]) {
    await page.getByRole("button", { name: "+ Add store" }).click();
    await page.getByLabel("Store name").fill(name);
    await page.getByRole("button", { name: "Add", exact: true }).last().click();
    await expect(page.getByRole("region", { name: `${name} store` })).toBeVisible();
  }
  const names = () => page.locator(".riso-group .riso-group-name").allInnerTexts();
  const before = await names();
  expect(before.indexOf("Adonis")).toBeGreaterThan(before.indexOf("Costco"));

  const grip = await page.getByLabel("Reorder the Adonis store").boundingBox();
  const costco = await page.getByRole("region", { name: "Costco store" }).boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + 10, grip.y - 10, { steps: 4 });
  await page.mouse.move(costco.x + 60, costco.y + 5, { steps: 12 });
  await page.mouse.up();
  await expect.poll(async () => {
    const after = await names();
    return after.indexOf("Adonis") < after.indexOf("Costco");
  }).toBe(true);
  // The stores move on screen at once and the save follows: wait until the server has the order.
  await expect.poll(async () => {
    const saved = (await (await page.request.get("/api/grocery-sections")).json()).map((s) => s.name);
    return saved.indexOf("Adonis") < saved.indexOf("Costco");
  }).toBe(true);
  await page.reload();
  await page.getByRole("button", { name: "Grocery", exact: true }).click();
  await expect.poll(async () => {
    const after = await names();
    return after.indexOf("Adonis") < after.indexOf("Costco");
  }).toBe(true);
});

test("the list waits for stores and deals, so items never show in Any store first", async ({ page }) => {
  await setup(page);
  // A store of your own, and a flyer at Metro: unfiled items belong in Metro.
  await page.request.post("/api/grocery-sections", { data: { name: "Costco" } });
  const me = await (await page.request.get("/api/auth/me")).json();
  await prisma.flyerDeal.create({
    data: {
      userId: me.id, store: "Metro", source: "Flipp", category: "dairy", item: "Butter",
      matchName: "butter", price: "$4.99", unitPrice: 4.99, unitBasis: "each", isCurrent: true,
    },
  });
  const storeNames = () => page.locator(".riso-group-name").allInnerTexts();

  // Deals answer slowly; before, the list drew without them and put every
  // item in "Any store" until they arrived. The test holds the answer itself and lets it go
  // when it has looked, so nothing depends on a timer.
  let letDealsThrough;
  const dealsHeld = new Promise((resolve) => (letDealsThrough = resolve));
  let dealsAsked;
  const dealsRequested = new Promise((resolve) => (dealsAsked = resolve));
  const deals = "**/api/deals?lite=1";
  await page.route(deals, async (route) => {
    dealsAsked();
    await dealsHeld;
    await route.continue();
  });
  // The first visit on this browser: no copy of the last deals kept yet (lib/dealsStore.js).
  await page.evaluate(() => localStorage.removeItem("mealprep-deals"));
  await page.reload();
  await page.getByRole("button", { name: "Grocery", exact: true }).click();
  await dealsRequested; // the page has asked for the deals and is waiting for them
  await expect(page.locator(".riso-grocery-loading")).toBeVisible();
  expect(await storeNames()).not.toContain("Any store");

  letDealsThrough();
  const metro = page.getByRole("region", { name: "Metro store" });
  await expect(metro.getByRole("checkbox", { name: "Check off Garlic", exact: true })).toBeVisible();
  expect(await storeNames()).not.toContain("Any store");

  // Coming back to the tab shows it straight away, already in place: with the deals held again
  // and never answered, the list is still there, so it is not waiting for them.
  await page.unroute(deals);
  await page.route(deals, () => {});
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await page.getByRole("button", { name: "Grocery", exact: true }).click();
  await expect(metro.getByRole("checkbox", { name: "Check off Garlic", exact: true })).toBeVisible();
  expect(await storeNames()).not.toContain("Any store");

  // Reloading the page shows it from the last deals kept in this browser, in place, while
  // the new ones are still on their way (here, never answered).
  await page.reload();
  await page.getByRole("button", { name: "Grocery", exact: true }).click();
  await expect(metro.getByRole("checkbox", { name: "Check off Garlic", exact: true })).toBeVisible();
  expect(await storeNames()).not.toContain("Any store");
});
