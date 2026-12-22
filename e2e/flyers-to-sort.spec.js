import { expect, test } from "./spec-clock.js";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

// To sort (Flyers step 3, Admin): the lines the app can't read as one
// product are asked one at a time. A "Yes" on a choice tile splits it into
// its products; a fix renames a size-range line and gives it one size, so
// Flyers shows the fixed name. Answers are kept for every account
// (ProductMatch), so this spec cleans its own lines before and after.
// playwright.config.js lists e2e-admin@example.com in ADMIN_EMAILS.
const prisma = new PrismaClient();
const ADMIN = "e2e-admin@example.com";
const PASSWORD = "adminpass123";
const RANGE = "Pommes de terre Superfries McCain | McCain Superfries potatoes, 550-800 g";
const CHOICE = "KETCHUP HEINZ, 750 ML – 1 L MAYONNAISE HEINZ, 675 ML TARTINADE MIRACLE WHIP, 650-890 ML";

async function forgetAnswers() {
  await prisma.productMatch.deleteMany({ where: { OR: [{ name: { contains: "superfries" } }, { name: { contains: "miracle whip" } }] } });
}

test.use({ viewport: { width: 1280, height: 900 }, locale: "en-CA" });

test.beforeAll(forgetAnswers);
test.afterAll(async () => {
  await forgetAnswers();
  await prisma.$disconnect();
});

test("an admin sorts a choice tile and fixes a size range, and Flyers shows the answers", async ({ page }) => {
  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  const admin = await prisma.user.upsert({ where: { email: ADMIN }, update: { passwordHash, locale: "en" }, create: { email: ADMIN, passwordHash, locale: "en" } });
  await prisma.flyerDeal.deleteMany({ where: { userId: admin.id } });
  const base = { userId: admin.id, source: "Flipp", store: "Maxi", isCurrent: true, unitBasis: "each" };
  await prisma.flyerDeal.createMany({
    data: [
      { ...base, item: RANGE, matchName: "potatoes", category: "frozen", price: "$2.99", unitPrice: 2.99 },
      { ...base, item: CHOICE, matchName: "ketchup", category: "pantry", price: "$3.99", unitPrice: 3.99 },
    ],
  });

  await page.goto("/");
  await page.fill('input[type="email"]', ADMIN);
  await page.fill('input[type="password"]', PASSWORD);
  await page.locator('input[type="password"]').press("Enter");
  await expect(page.locator(".app-header")).toBeVisible();
  await page.goto("/admin/database");
  await page.getByRole("button", { name: /Flyers to sort/ }).click();

  const card = page.locator(".riso-tosort-card");
  await expect(card.getByRole("heading", { name: "Flyers to sort" })).toBeVisible();
  await card.getByRole("button", { name: "Sort 2 lines" }).click();

  const popup = page.getByRole("dialog", { name: "Flyers to sort" });
  // Choices come first (lib/toSort.js), read where each product's size was
  // printed: the tile is three products.
  await expect(popup).toContainText("1 of 2");
  await expect(popup.getByRole("heading", { name: "This flyer tile has 3 products. Is that right?" })).toBeVisible();
  await expect(popup.locator(".riso-tosort-answer li")).toHaveCount(3);
  await popup.getByRole("button", { name: "Yes, 3 products" }).click();

  await expect(popup).toContainText("2 of 2");
  await expect(popup.getByRole("heading", { name: "Is this the right product?" })).toBeVisible();
  await expect(popup).toContainText("size range");
  await popup.getByRole("button", { name: "No, fix it" }).click();
  await popup.getByLabel("What is it?").fill("Superfries");
  await popup.getByLabel("Size").fill("650 g");
  await popup.getByRole("button", { name: "Frozen", exact: true }).click();
  await popup.getByRole("button", { name: "Save" }).click();

  await expect(popup.getByRole("heading", { name: "All done" })).toBeVisible();
  await expect(popup).toContainText("2 sorted, 0 skipped");
  await popup.getByRole("button", { name: "Back to Database" }).click();
  await expect(card).toContainText("Nothing to sort this week");

  const saved = await prisma.productMatch.findMany({ where: { OR: [{ name: { contains: "superfries" } }, { name: { contains: "miracle whip" } }] } });
  expect(saved.every((row) => row.sortedAt)).toBe(true);
  expect(saved.find((row) => row.name.includes("superfries")).label).toMatchObject({ en: "Superfries", size: "650 g", form: "frozen" });

  // Flyers: the choice tile is three products, and the fries carry Matt's
  // name with a price per 100 g from his one size ($2.99 for 650 g).
  await page.goto("/");
  await page.getByRole("button", { name: "Flyers", exact: true }).click();
  const cards = page.locator(".riso-ing-card");
  await expect(cards.filter({ has: page.locator(".riso-ing-name", { hasText: /^Ketchup$/ }) })).toHaveCount(1);
  await expect(cards.filter({ has: page.locator(".riso-ing-name", { hasText: /^Mayonnaise$/ }) })).toHaveCount(1);
  await expect(cards.filter({ has: page.locator(".riso-ing-name", { hasText: /^Tartinade miracle whip$/ }) })).toHaveCount(1);
  const fries = cards.filter({ hasText: "Superfries" });
  await expect(fries).toHaveCount(1);
  await expect(fries).toContainText("650 g");
  await expect(fries).toContainText("$0.46/100 g");
});
