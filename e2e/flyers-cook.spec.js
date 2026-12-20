import { expect, realNow, test } from "./spec-clock.js";
import { PrismaClient } from "@prisma/client";

// Flyers' Cook from the deals (Matt, Dec 16 2026): Flyers opens on the meals
// this week's deals make cheap. Deals and recipes are seeded with Prisma, as in
// flyers-riso.spec.js (real flyers only come from Flipp, out of reach here);
// the names and prices are from Matt's stores' flyers that week.

const prisma = new PrismaClient();
test.use({ flyersView: null }); // what a person sees: Flyers opens on Cook from the deals

const shotDir = process.env.COOK_SHOTS || null;

function uniqueEmail() {
  return `flyers-cook+${Date.now()}-${Math.floor(Math.random() * 10000)}@example.com`;
}

async function signUp(page, email) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".tab.active")).toBeVisible();
}

const deal = (userId, store, item, matchName, unitPrice, unitBasis, regularPrice, category) => ({
  userId, store, source: store, category, item, matchName,
  price: unitBasis === "lb" ? `$${unitPrice}/lb` : `$${unitPrice}`,
  unitPrice, unitBasis, regularPrice, isCurrent: true, createdAt: realNow(),
});

async function seed(userId) {
  await prisma.flyerDeal.createMany({
    data: [
      deal(userId, "Super C", "Pacific white shrimp, 1.35 kg", "shrimp", 22.99, "each", 29.99, "seafood"),
      deal(userId, "Super C", "Green cabbage", "cabbage", 0.59, "lb", 0.99, "produce"),
      deal(userId, "Metro", "Extra lean ground pork", "ground pork", 2.99, "lb", 3.99, "protein"),
      deal(userId, "Super C", "Picnic pork shoulder", "pork shoulder", 3.49, "lb", 3.99, "protein"),
      deal(userId, "Super C", "Hass avocados", "avocado", 0.99, "each", 1.49, "produce"),
      deal(userId, "Super C", "Wildflower honey, 1 kg", "honey", 8.99, "each", 11.99, "pantry"),
      deal(userId, "Super C", "Broccoli crown", "broccoli", 2.49, "each", 3.49, "produce"),
      deal(userId, "Super C", "Green onions", "green onions", 1.79, "each", 2.49, "produce"),
      deal(userId, "Maxi", "Mini cucumbers, 6", "cucumbers", 1.99, "each", 2.99, "produce"),
      deal(userId, "Metro", "Toothpaste", "toothpaste", 2.5, "each", 4.99, "other"),
    ],
  });
  const recipes = [
    ["Honey-Garlic Shrimp Chow Mein", ["Ginger", "Garlic", "Soy sauce", "Honey", "Jumbo shrimp", "Cooking oil", "Chow mein noodle", "White onion", "Broccoli floret", "Carrot", "Cabbage", "Salt", "Pepper", "Scallion"]],
    ["Egg Roll Soup", ["Ground pork", "Olive oil", "Medium white onion", "Medium carrots", "Garlic", "Small green cabbage", "Chicken stock", "Ground ginger", "Toasted sesame oil", "Toasted sesame seeds", "Wonton strips"]],
    ["Slow-Cooker Pork Tacos w/ Hoisin", ["Sesame oil", "Yellow onion", "Garlic", "Fresh ginger", "Hoisin sauce", "Pork shoulder", "Flour tortillas", "Rice vinegar", "Green cabbage", "Cucumbers", "Carrots", "Cilantro"]],
    ["Shrimp Tacos with Avocado Yogurt Sauce", ["Shrimp", "Chili powder", "Garlic", "Olive oil", "Avocado", "Plain greek yogurt", "Lemon juice", "Cilantro", "Corn tortilla", "Lettuce", "Lime"]],
    ["Chocolate Lava Cakes", ["Unsalted butter", "Bittersweet chocolate", "Sugar", "Egg", "Flour"]],
  ];
  for (const [title, names] of recipes) {
    await prisma.recipe.create({
      data: {
        userId, title, mealSlots: title.startsWith("Chocolate") ? ["dessert"] : ["dinner"], inCookbook: true, instructions: "[]",
        ingredients: { create: names.map((name, position) => ({ name, position })) },
      },
    });
  }
}

test("Flyers opens on Cook from the deals: the deals your meals use, then the meals, and planning one sums up the week", async ({ page }) => {
  const email = uniqueEmail();
  await signUp(page, email);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  await seed(user.id);
  await page.reload();

  await page.getByRole("button", { name: "Flyers", exact: true }).click();
  await expect(page.getByRole("button", { name: "Cook from the deals", pressed: true })).toBeVisible();

  // Meals only (the cake is a dessert), most sale food first.
  const cards = page.locator(".cook-card");
  await expect(cards.first()).toContainText("Honey-Garlic Shrimp Chow Mein");
  await expect(cards).toHaveCount(4);
  await expect(page.locator(".cook")).not.toContainText("Chocolate Lava Cakes");
  await expect(cards.first().locator(".cook-cap")).toHaveText(/4 of 14 on sale/i);
  await expect(cards.first().locator(".cook-stores")).toHaveText("All at Super C");
  // Honey $3.00 + shrimp $7.00 + cabbage $0.40 (1 lb) + green onions $0.70 off their regular prices.
  await expect(cards.first().locator(".cook-card-save")).toHaveText("Saves about $11.10 vs regular prices");

  // Deals: only what a meal uses (no toothpaste), proteins first.
  const tiles = page.locator(".cook-deal");
  await expect(page.locator(".cook-deals")).not.toContainText("Toothpaste");
  await expect(tiles.filter({ hasText: "Green cabbage" })).toContainText("in 3 recipes");
  await expect(tiles.filter({ hasText: "Green cabbage" }).locator(".cook-save")).toHaveText("Save $0.40/lb");

  if (shotDir) await page.screenshot({ path: `${shotDir}/cook-computer.png`, fullPage: true });

  // Tapping a deal keeps only its recipes.
  await tiles.filter({ hasText: "Extra lean ground pork" }).click();
  await expect(page.getByRole("heading", { name: "Cook it 1 way" })).toBeVisible();
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("Egg Roll Soup");
  await page.getByRole("button", { name: "Show every deal ✕" }).click();
  await expect(cards).toHaveCount(4);

  // Plan it is the one slot picker; once planned, the card says so and the bar sums up the week.
  await cards.first().getByRole("button", { name: "Plan it" }).click();
  const picker = page.locator(".riso-picker");
  await expect(picker).toBeVisible();
  await picker.getByRole("button", { name: /^Add to/ }).click();
  await expect(cards.filter({ hasText: "Honey-Garlic Shrimp Chow Mein" }).getByRole("button", { name: "✓ Planned" })).toBeVisible();
  await expect(page.locator(".cook-week")).toContainText("1 meal planned from the deals");
  await expect(page.locator(".cook-week")).toContainText("4 sale items at Super C");
  await expect(page.locator(".cook-week-save")).toHaveText("saves about $11.10");

  if (shotDir) await page.screenshot({ path: `${shotDir}/cook-planned.png`, fullPage: false });

  await page.getByRole("button", { name: "Open grocery list" }).click();
  await expect(page.locator(".tab.active")).toHaveText(/Grocery/);
});

test("on a phone the deals scroll sideways and the cards are one column", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const email = uniqueEmail();
  await signUp(page, email);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  await seed(user.id);
  await page.reload();
  await page.getByRole("button", { name: "Flyers", exact: true }).click();
  await expect(page.locator(".cook-card").first()).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(390);
  if (shotDir) await page.screenshot({ path: `${shotDir}/cook-phone.png`, fullPage: true });
  await page.locator(".cook-card").first().getByRole("button", { name: "Plan it" }).click();
  await page.locator(".riso-picker").getByRole("button", { name: /^Add to/ }).click();
  await expect(page.locator(".cook-week")).toBeVisible();
  if (shotDir) await page.screenshot({ path: `${shotDir}/cook-phone-planned.png` });
});
