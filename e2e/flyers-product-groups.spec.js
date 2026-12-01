import { expect, test } from "./spec-clock.js";
import { PrismaClient } from "@prisma/client";

// One card per product: the hams of one real week (Nov 30 2026) were all one
// "Smoked ham" card, a 3.65 kg bone-in ham next to a 550 g boneless one.
// Now each kind of ham is its own card, and the deli pack's "2–175 g" reads
// as two packs. Deals are seeded straight into the database, like
// flyers-riso.spec.js.

const prisma = new PrismaClient();

test.use({ viewport: { width: 1280, height: 1000 } });

test("hams sort into whole, boneless, steak and sliced cards, each priced per lb fairly", async ({ page }) => {
  const email = `product-groups+${Date.now()}-${Math.floor(Math.random() * 1e4)}@example.com`;
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".tab.active")).toHaveText("Home");
  const user = await prisma.user.findUnique({ where: { email } });
  const base = { userId: user.id, source: "Flipp", category: "meat", isCurrent: true };
  const ham = (store, item, price, unitPrice, unitBasis, extra = {}) => ({ ...base, store, item, matchName: "smoked ham", price, unitPrice, unitBasis, ...extra });
  await prisma.flyerDeal.createMany({
    data: [
      ham("Super C", "sugardale hickory smoked ham, 3.65 kg | Jambon fumé au noyer sugardale", "$3.49/lb", 3.49, "lb"),
      ham("Maxi", "Tranche de jambon fumé au noyer désossé cook's, 227 g", "$3.00", 3.0, "each"),
      ham("Super C", "selection boneless smoked ham, 1.4 kg | Jambon fumé désossé selection", "$18.99", 18.99, "each"),
      ham("Super C", "irrésistible artisan half moon smoked ham | Jambon fumé demi-lune désossé irrésistible artisan", "$7.99/lb", 7.99, "lb"),
      ham("Metro", "Jambon fumé p'tit caprice Lafleur, 550 g", "$11.99", 11.99, "each", { regularPrice: 15.49 }),
      ham("Super C", "the deli-shop smoked ham, 2–175 g | Jambon cuit haché le petit charcutier", "$8.00", 8.0, "each"),
    ],
  });
  await page.reload();
  await page.getByRole("button", { name: "Flyers", exact: true }).click();

  const names = page.locator(".riso-ing-name");
  await expect(names).toHaveCount(4);
  const all = await names.allInnerTexts();
  expect(all.sort()).toEqual(["Boneless ham", "Ham steak", "Sliced ham", "Whole ham, bone-in"]);

  // The boneless card holds the three boneless hams only.
  const boneless = page.locator(".riso-ing-card").filter({ has: page.locator(".riso-ing-name", { hasText: /^Boneless ham$/ }) });
  await expect(boneless.locator(".riso-ing-more")).toHaveText("+1 more store");
  await page.screenshot({ path: "test-results/product-groups-cards.png" });
  await boneless.locator(".riso-ing-main").click();
  await expect(boneless).toContainText("p'tit caprice");
  await expect(boneless).not.toContainText("sugardale");
  await page.waitForTimeout(400);
  await boneless.screenshot({ path: "test-results/product-groups-boneless.png" });

  // "2–175 g" is 350 g: $8.00 is about $10.37/lb, not $41/lb.
  const sliced = page.locator(".riso-ing-card").filter({ has: page.locator(".riso-ing-name", { hasText: /^Sliced ham$/ }) });
  await sliced.locator(".riso-ing-main").click();
  await expect(sliced).toContainText("$10.37");
  await expect(sliced).not.toContainText("$41");
});
