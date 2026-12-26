import { expect, test } from "./spec-clock.js";
import { PrismaClient } from "@prisma/client";

// Flyers' "5 best discounts per store" (components/StoreTopDeals.jsx).
const prisma = new PrismaClient();

async function openWithDeals(page) {
  const email = `flyers-top+${Date.now()}-${Math.floor(Math.random() * 10000)}@example.com`;
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".tab.active")).toBeVisible();
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const row = (store, item, unitPrice, regularPrice) => ({
    userId: user.id, store, source: store, category: "other", item, matchName: item.toLowerCase(),
    price: `$${unitPrice}`, unitPrice, unitBasis: "each", regularPrice, isCurrent: true,
  });
  await prisma.flyerDeal.createMany({
    data: [
      row("Maxi", "Broccoli", 2, 4), row("Maxi", "Cheddar", 6, 8), row("Maxi", "Eggs", 3, 5), row("Maxi", "Basmati rice", 6, 10),
      row("Maxi", "Salmon", 9, 10), row("Maxi", "Butter", 4, 7), row("Maxi", "Orange juice", 1, 9), row("Maxi", "Bananas", 1, null),
      row("Metro", "Penne", 1, 4), row("Metro", "Apples", 5, null),
    ],
  });
  await page.getByRole("button", { name: "Flyers", exact: true }).click();
  await page.getByRole("button", { name: "This week's deals" }).click();
  await expect(page.locator(".riso-top")).toBeVisible();
}

test("each store's best discounts, the biggest first, go on the list and open", async ({ page }) => {
  await openWithDeals(page);
  const maxi = page.getByRole("article", { name: "Maxi", exact: true });
  // Broccoli 50%, butter 43%, rice and eggs 40%, cheddar 25%; juice is a drink, salmon is sixth.
  await expect(maxi.locator(".riso-top-name")).toHaveText(["Broccoli", "Butter", "Basmati rice", "Eggs", "Cheddar"]);
  await expect(maxi.locator(".riso-sticker")).toHaveText("50% off");
  // A store with one real discount shows one.
  await expect(page.getByRole("article", { name: "Metro", exact: true }).locator(".riso-top-name")).toHaveText(["Penne"]);

  await maxi.getByRole("button", { name: "Add Butter at Maxi to the grocery list" }).click();
  await expect(maxi.getByRole("button", { name: "Take Butter at Maxi off the grocery list" })).toHaveAttribute("aria-pressed", "true");
  await maxi.getByRole("button", { name: "Take Butter at Maxi off the grocery list" }).click();
  await expect(maxi.getByRole("button", { name: "Add Butter at Maxi to the grocery list" })).toBeVisible();

  await maxi.getByRole("button", { name: "Open Broccoli" }).click();
  await expect(page.locator(".riso-deal-detail")).toContainText("Broccoli");
});

test("See all shows that store's deals below, and the cards stay", async ({ page }) => {
  await openWithDeals(page);
  await page.getByRole("button", { name: "See all 2 Metro deals" }).click();
  await expect(page.locator(".riso-store-switch button.active")).toHaveText("Metro");
  await expect(page.locator(".riso-ing-card")).toHaveCount(2);
  await expect(page.locator(".riso-top-store")).toHaveCount(2);
});

test("on a phone the stores are one row to swipe and the page does not scroll sideways", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWithDeals(page);
  const [a, b] = await page.locator(".riso-top-store").evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
  expect(b.top).toBe(a.top);
  expect(b.left).toBeLessThan(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
