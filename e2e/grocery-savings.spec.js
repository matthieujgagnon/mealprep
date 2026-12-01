import { expect, test, thisMonday, todayIndex } from "./spec-clock.js";
import { PrismaClient } from "@prisma/client";

// What the grocery list saves (design: Cookbook | Grocery Savings): each sale row's
// usual price crossed out and "Save $X", the "This list saves you" card with its
// saved-so-far bar, and a store's "Sale savings at Maxi" / "Saved at Maxi" line.
// Every amount is lib/savings.js itemSaving, the count Done shopping records.
// Deals are seeded straight into the database, like grocery-compare.spec.js.

const prisma = new PrismaClient();

test.use({ viewport: { width: 1280, height: 1000 } });

async function signUp(page) {
  const email = `grocery-savings+${Date.now()}-${Math.floor(Math.random() * 1e4)}@example.com`;
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".tab.active")).toHaveText("Home");
  return email;
}

test("the grocery list shows what its sale items save, and what's saved so far", async ({ page }) => {
  const email = await signUp(page);
  const user = await prisma.user.findUnique({ where: { email } });
  const base = { userId: user.id, source: "Flipp", category: "meat", isCurrent: true };
  await prisma.flyerDeal.createMany({
    data: [
      // 500 g at $3.99/lb, regular $5.49/lb: $4.40 instead of $6.05, so $1.65 saved.
      { ...base, store: "Maxi", item: "Chicken breast", matchName: "chicken breast", price: "$3.99/lb", unitPrice: 3.99, unitBasis: "lb", regularPrice: 5.49 },
      // One dozen at $4.29, regular $5.29: $1.00 saved.
      { ...base, store: "IGA", item: "Eggs, 12", matchName: "eggs", category: "dairy", price: "$4.29", unitPrice: 4.29, unitBasis: "each", regularPrice: 5.29 },
    ],
  });
  const recipe = await (
    await page.request.post("/api/recipes", {
      data: { title: "Chicken and eggs", baseServings: 2, ingredients: [{ name: "chicken breast", quantity: 500, unit: "g" }, { name: "eggs", quantity: 12 }] },
    })
  ).json();
  await page.request.post("/api/planner", { data: { recipeId: recipe.id, weekStart: thisMonday(), dayOfWeek: todayIndex(), mealType: "dinner" } });
  await page.reload();
  await page.getByRole("button", { name: "Grocery", exact: true }).click();

  // The card: both items' savings added up, nothing saved yet.
  const card = page.locator(".riso-grocery-savings");
  await expect(card.locator(".riso-grocery-savings-amt")).toHaveText("$2.65");
  await expect(card).toContainText("From 2 items on sale");
  await expect(card.locator(".riso-grocery-savings-sofar")).toHaveText("$0.00 saved so far");

  // Each sale row: the sale price, the usual price crossed out, and what it saves.
  const chicken = page.locator(".riso-row").filter({ hasText: "Chicken breast" });
  await expect(chicken.locator(".riso-row-deal-price")).toHaveText("$3.99/lb");
  await expect(chicken.locator(".riso-row-deal-usual")).toHaveText("$5.49");
  await expect(chicken.locator(".riso-row-save")).toHaveText("Save $1.65");

  // Each store ends with its own line.
  const maxi = page.locator(".riso-group").filter({ has: page.locator(".riso-group-name", { hasText: "Maxi" }) });
  await expect(maxi.locator(".riso-group-savings")).toContainText("Sale savings at Maxi");
  await expect(maxi.locator(".riso-group-savings-amt")).toHaveText("$1.65 to save");

  // Buy these first: dollars, not a percentage.
  await expect(page.locator(".riso-grocery-sale-price").first()).toHaveText(/^Save \$/);

  // Check the chicken off: it's saved, on its row, its store and the card.
  await chicken.getByRole("checkbox").click();
  await expect(chicken.locator(".riso-row-save")).toHaveText("Saved $1.65");
  await expect(chicken.locator(".riso-row-deal")).toHaveCount(0);
  await expect(maxi.locator(".riso-group-savings")).toContainText("Saved at Maxi");
  await expect(maxi.locator(".riso-group-savings-amt")).toHaveText("$1.65");
  await expect(card.locator(".riso-grocery-savings-sofar")).toHaveText("$1.65 saved so far");
  await expect(card.locator(".riso-grocery-savings-amt")).toHaveText("$2.65");
});
