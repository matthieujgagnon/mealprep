import { expect, test, thisMonday, todayIndex } from "./spec-clock.js";
import { PrismaClient } from "@prisma/client";

// What the grocery list costs and saves (design: Cookbook | Grocery Just a List, Dec 18 2026):
// the list itself shows only a SALE tag; Cost and savings under it has the estimated total,
// the sale savings with its saved-so-far bar, and Where to shop.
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

test("the list shows only SALE tags; Cost and savings under it has the total, the savings and what's saved so far", async ({ page }) => {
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

  // The list is only a list: each sale item has a yellow SALE tag, no price and no "Save $X",
  // and no store ends with a savings line.
  const chicken = page.locator(".riso-row").filter({ hasText: "Chicken breast" });
  await expect(chicken.locator(".riso-row-deal")).toHaveText("SALE›");
  await expect(page.locator(".riso-group .riso-row-deal-price, .riso-group .riso-row-save, .riso-group-savings")).toHaveCount(0);
  await expect(page.locator(".riso-grocery-savings, .riso-grocery-sale, .riso-split-nudge")).toHaveCount(0);

  // Money lives in Cost and savings, under the list.
  const cost = page.getByRole("region", { name: "Cost and savings" });
  const savings = cost.locator("[data-cost=savings]");
  await expect(savings.locator(".riso-cost-amount")).toHaveText("$2.65");
  await expect(savings).toContainText("From 2 items on sale");
  await expect(savings).toContainText("$0.00 saved so far");
  await expect(savings).toHaveCSS("background-color", "rgb(255, 225, 77)"); // yellow = deals and savings
  // The estimate: chicken at Maxi ($4.40) and eggs at IGA ($4.29), both sale prices.
  const total = cost.locator("[data-cost=total]");
  await expect(total.locator(".riso-cost-amount")).toHaveText("$8.69");
  await expect(total).toContainText("For all 2 items, shopping the cheapest way.");
  await expect(total).toContainText("2 sale price · 0 last seen · 0 estimate");
  // Neither store has both, so only the split is a bar, and the card says so.
  const shop = cost.locator("[data-cost=shop]");
  await expect(shop.locator(".riso-cost-bar-name")).toHaveText(["Split: IGA + Maxi"]);
  await expect(shop).toContainText("No single store has everything: IGA + Maxi together do.");

  // Check the chicken off: saved so far moves, its tag hides, and the total is what's left.
  await chicken.getByRole("checkbox").click();
  await expect(chicken.locator(".riso-row-deal")).toHaveCount(0);
  await expect(savings).toContainText("$1.65 saved so far");
  await expect(savings.locator(".riso-cost-amount")).toHaveText("$2.65");
  await expect(total.locator(".riso-cost-amount")).toHaveText("$4.29");
});
