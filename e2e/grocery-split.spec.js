import { expect, test, thisMonday, todayIndex } from "./spec-clock.js";
import { PrismaClient } from "@prisma/client";

// "One store, or split it and save?" (Compare in Grocery and Flyers): the
// cheapest single store next to the cheapest split across the stores you
// tick, each extra stop saving at least the minimum; "Use this split" files
// each item under its store. Deals are seeded straight into the database, like
// grocery-compare.spec.js. Prices are the Split Stores mockup's.

const prisma = new PrismaClient();

const PRICES = {
  "chicken thighs": [8.99, 13.49, 12.99],
  shrimp: [7.99, 11.99, 10.99],
  lemon: [1.58, 1.38, 1.4],
  "basmati rice": [6.49, 4.99, 5.29],
  "diced tomatoes": [1.99, 1.49, 1.29],
  "greek yogurt": [6.49, 4.49, 5.49],
  broccoli: [2.99, 2.49, 2.29],
  butter: [6.99, 5.99, 5.79],
};
const STORES = ["IGA", "Super C", "Maxi"];

async function setUp(page) {
  const email = `grocery-split+${Date.now()}-${Math.floor(Math.random() * 1e4)}@example.com`;
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".tab.active")).toHaveText("Home");
  const user = await prisma.user.findUnique({ where: { email } });
  await prisma.flyerDeal.createMany({
    data: STORES.flatMap((store, s) =>
      Object.entries(PRICES).map(([name, prices]) => ({
        userId: user.id,
        source: "Flipp",
        category: "other",
        store,
        item: name[0].toUpperCase() + name.slice(1),
        matchName: name,
        price: `$${prices[s].toFixed(2)}`,
        unitPrice: prices[s],
        unitBasis: "each",
        isCurrent: true,
      })),
    ),
  });
  const recipe = await (
    await page.request.post("/api/recipes", {
      data: { title: "Big shop", baseServings: 2, ingredients: Object.keys(PRICES).map((name) => ({ name, quantity: 1 })) },
    })
  ).json();
  await page.request.post("/api/planner", { data: { recipeId: recipe.id, weekStart: thisMonday(), dayOfWeek: todayIndex(), mealType: "dinner" } });
  await page.reload();
}

test("splitting the list across stores shows what it saves, and Use this split sorts the list", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await setUp(page);
  await page.getByRole("button", { name: "Grocery", exact: true }).click();

  // Where to shop, under the list, offers the split: one store against the split, as bars.
  const shop = page.getByRole("region", { name: "Cost and savings" }).locator("[data-cost=shop]");
  await expect(shop.locator(".riso-cost-bar-name")).toHaveText(["All at IGA", "All at Maxi", "All at Super C", "Split: IGA + Super C"]);
  await expect(shop.locator(".riso-cost-bars li.best .riso-cost-bar-total")).toHaveText("$37.81");
  await expect(shop).toContainText("Split between IGA + Super C saves $5.70 over shopping at IGA alone.");
  await expect(shop.getByRole("button", { name: "Use this split" })).toBeVisible();
  // See every store opens the full comparison, with its own Use this split.
  await shop.getByRole("button", { name: "See every store ›" }).click();

  const split = page.locator(".riso-split");
  const cards = split.locator(".riso-split-card");
  await expect(cards.nth(0).locator(".riso-split-big")).toHaveText("$43.51");
  await expect(cards.nth(0).locator(".riso-split-bar > span:first-child")).toHaveText(["IGA", "Maxi", "Super C"]);
  await expect(cards.nth(1).locator(".riso-split-big")).toHaveText("$37.81");
  await expect(cards.nth(1).locator(".riso-split-sticker")).toHaveText("SAVE $5.70");
  await expect(cards.nth(1).locator(".riso-split-stophead")).toHaveText(["IGA$16.98", "Super C$20.83"]);
  // Maxi saves only 60¢ more: under the $5 minimum, so it's left out.
  await expect(split.locator(".riso-split-note")).toContainText("Adding Maxi would only save $0.60 more");

  // A lower minimum takes the 3rd stop.
  await split.locator(".riso-split-gear").click();
  for (let i = 0; i < 5; i++) await page.getByRole("button", { name: "Less" }).click();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(cards.nth(1).locator(".riso-split-big")).toHaveText("$37.21");
  await expect(cards.nth(1).locator(".riso-split-stophead")).toHaveCount(3);
  // Back to $5.
  await split.locator(".riso-split-gear").click();
  for (let i = 0; i < 5; i++) await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(cards.nth(1).locator(".riso-split-big")).toHaveText("$37.81");

  // Leaving a store out: no IGA, and its card goes too.
  await split.locator(".riso-split-chip", { hasText: "IGA" }).click();
  await expect(cards.nth(0).locator(".riso-split-line")).toContainText("Maxi");
  await expect(page.locator(".riso-compare-name")).toHaveText(["Maxi", "Super C"]);
  await split.locator(".riso-split-chip", { hasText: "IGA" }).click();

  // Use this split: the list By store, each item under its store.
  await split.getByRole("button", { name: "Use this split" }).click();
  const iga = page.locator('section[aria-label*="IGA"]');
  await expect(iga).toContainText("Chicken thigh");
  await expect(iga).toContainText("Shrimp");
  await expect(page.locator('section[aria-label*="Super C"]')).toContainText("Butter");
  // Back on the list, which is now filed the split's way: no button, and it says so.
  await expect(shop).toContainText("Your list is already split the cheapest way.");
  await expect(shop.getByRole("button", { name: "Use this split" })).toHaveCount(0);
});
