import { expect, test, thisMonday, todayIndex } from "./spec-clock.js";
import { PrismaClient } from "@prisma/client";

// The savings total: Done shopping with a sale item bought at its sale's
// store says what the trip saved, and Flyers' strip, its every-trip sheet and
// Home's grocery card all show the month's total from the same count. Deals
// are seeded straight into the database, like flyers-riso.spec.js.

const prisma = new PrismaClient();

async function signUp(page) {
  const email = `savings+${Date.now()}-${Math.floor(Math.random() * 1e4)}@example.com`;
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".tab.active")).toHaveText("Home");
  return email;
}

// Chicken breast on sale at Maxi ($3.99/lb, regular $5.49/lb) and rice at its
// normal price, for a planned meal that needs 500 g of chicken and the rice.
async function seed(page, email) {
  const user = await prisma.user.findUnique({ where: { email } });
  const base = { userId: user.id, source: "Flipp", isCurrent: true };
  await prisma.flyerDeal.createMany({
    data: [
      { ...base, store: "Maxi", category: "meat", item: "Chicken breast", matchName: "chicken breast", price: "$3.99/lb", unitPrice: 3.99, unitBasis: "lb", regularPrice: 5.49 },
      { ...base, store: "Maxi", category: "pantry", item: "Basmati rice", matchName: "basmati rice", price: "$5.99", unitPrice: 5.99, unitBasis: "each" },
    ],
  });
  const recipe = await (
    await page.request.post("/api/recipes", {
      data: { title: "Chicken and rice", baseServings: 2, ingredients: [{ name: "chicken breast", quantity: 500, unit: "g" }, { name: "basmati rice", quantity: 1, unit: "cup" }] },
    })
  ).json();
  await page.request.post("/api/planner", { data: { recipeId: recipe.id, weekStart: thisMonday(), dayOfWeek: todayIndex(), mealType: "dinner" } });
}

const box = (page, name) => page.locator(".riso-group").getByRole("checkbox", { name: new RegExp(`^Check off ${name}$`, "i") }).first();

for (const [label, viewport] of [
  ["a computer", { width: 1280, height: 1000 }],
  ["a phone", { width: 390, height: 844 }],
]) {
  test(`on ${label}: Done shopping says what the trip saved, and Flyers and Home show the month`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const email = await signUp(page);
    await seed(page, email);
    await page.reload();

    // Before any trip, Flyers' scoreboard says where savings will show, and Home has no report yet.
    await page.locator(".tabs .tab").nth(5).click();
    await expect(page.locator(".riso-savings-board")).toContainText("Your savings show here after your first Done shopping");
    await page.locator(".tabs .tab").nth(0).click();
    await expect(page.locator(".riso-home-grocery")).toBeVisible();
    await expect(page.locator(".riso-month-report")).toHaveCount(0);

    await page.locator(".tabs .tab").nth(4).click();
    await expect(box(page, "Chicken breast")).toBeVisible();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `test-results/savings-grocery-${viewport.width}.png`, fullPage: viewport.width > 500 });
    await box(page, "Chicken breast").click();
    await box(page, "Basmati rice").click();
    await page.getByRole("button", { name: /^Done shopping/ }).first().click();
    const confirm = page.locator(".riso-confirm");
    await confirm.getByRole("button", { name: /^(Add \d to inventory|Done, add nothing)$/ }).click();

    // 500 g at $3.99/lb is $4.40; at the regular $5.49/lb, $6.05: $1.65 saved.
    // The rice was at its normal price: it saved nothing and isn't listed.
    const sheet = page.getByRole("dialog", { name: "What this trip saved" });
    await expect(sheet).toBeVisible();
    // The last tick's toast leaves, so it doesn't sit on the sheet.
    await expect(page.locator(".riso-toast:not(.leaving)")).toHaveCount(0);
    await expect(sheet.locator(".riso-savings-title")).toHaveText("You saved $1.65");
    await expect(sheet.locator(".riso-savings-list li")).toHaveCount(2);
    await expect(sheet.locator(".riso-savings-list li").first()).toContainText("Chicken breast · Maxi");
    await expect(sheet.locator(".riso-savings-list li").first()).toContainText("$4.40, regular $6.05");
    await expect(sheet.locator(".riso-savings-month")).toContainText("$1.65");
    await page.waitForTimeout(700);
    await page.screenshot({ path: `test-results/savings-trip-${viewport.width}.png` });
    await sheet.getByRole("button", { name: "Nice" }).click();
    await expect(sheet).toHaveCount(0);

    // Kept on the server: a reload still has it.
    await page.reload();
    await page.locator(".tabs .tab").nth(5).click();
    const board = page.locator(".riso-savings-board");
    await expect(board.locator(".riso-savings-board-amount")).toHaveText("$1.65");
    await expect(board.locator(".riso-savings-board-line")).toHaveText(/^in \w+, over 1 trip$/);
    await expect(board.locator(".riso-savings-board-wins li")).toHaveCount(1);
    await expect(board.locator(".riso-savings-board-wins li")).toContainText("Chicken breast · Maxi");
    await board.scrollIntoViewIfNeeded();
    await board.screenshot({ path: `test-results/savings-flyers-${viewport.width}.png` });
    await board.getByRole("button", { name: "Every trip ›" }).click();
    const history = page.getByRole("dialog", { name: "Saved with the app, every trip" });
    await expect(history.locator(".riso-savings-list li")).toHaveCount(1);
    await expect(history.locator(".riso-savings-list li")).toContainText("Maxi · 1 sale item");
    await page.waitForTimeout(700);
    await page.screenshot({ path: `test-results/savings-history-${viewport.width}.png` });
    await page.keyboard.press("Escape");
    if (await history.count()) await history.locator(".riso-popup-close, .riso-sheet-close").first().click().catch(() => {});

    await page.locator(".tabs .tab").nth(0).click();
    const report = page.locator(".riso-month-report");
    const tiles = report.locator(".riso-month-report-tile");
    await expect(tiles.nth(0)).toContainText("$1.65");
    await expect(tiles.nth(0)).toContainText("saved on sale items");
    await expect(tiles.nth(1)).toContainText("0meals cooked at home");
    await expect(tiles.nth(2)).toContainText("foods used up");
    await report.scrollIntoViewIfNeeded();
    await report.screenshot({ path: `test-results/savings-home-${viewport.width}.png` });
    await page.screenshot({ path: `test-results/savings-home-page-${viewport.width}.png`, fullPage: true });
    await tiles.nth(0).click();
    await expect(page.getByRole("dialog", { name: "Saved with the app, every trip" })).toBeVisible();
  });
}
