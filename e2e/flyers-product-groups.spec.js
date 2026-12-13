import { expect, realNow, test } from "./spec-clock.js";
import { PrismaClient } from "@prisma/client";

// One card per product: the hams of one real week (Nov 30 2026) were all one
// "Smoked ham" card, a 3.65 kg bone-in ham next to a 550 g boneless one.
// Now each kind of ham is its own card, and the deli pack's "2–175 g" reads
// as two packs. Deals are seeded straight into the database, like
// flyers-riso.spec.js.

const prisma = new PrismaClient();

test.use({ viewport: { width: 1280, height: 1000 } });

const WEEK = 7 * 24 * 60 * 60 * 1000;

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
      // Metro's ham in the two flyers before this one, at its regular price.
      ...[2, 1].map((w) => ham("Metro", "Jambon fumé p'tit caprice Lafleur, 550 g", "$15.49", 15.49, "each", { isCurrent: false, createdAt: realNow(-w * WEEK) })),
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
  // Rows use the clean deal names (server lib/dealNames.js): the name, then
  // the size and brand as tags.
  await expect(boneless).toContainText("Lafleur");
  await expect(boneless).not.toContainText("Sugardale");
  await page.waitForTimeout(400);
  await boneless.screenshot({ path: "test-results/product-groups-boneless.png" });

  // The open card (Deal card mockup): one verdict with the saving in dollars,
  // the same kind at every store cheapest per lb first, the other kinds of ham
  // as links, and Metro's own weeks only.
  await expect(boneless.locator(".riso-ing-sub")).toContainText("Metro · Smoked ham · 550 g");
  const verdict = boneless.locator(".riso-deal-verdict");
  await expect(verdict).toContainText("Save $3.50 · regular $15.49");
  await expect(verdict).toContainText("Super C has the same kind for less per lb, below.");
  await expect(boneless.locator(".riso-ing-add")).toHaveText("+ Add to list at Metro");
  await expect(boneless.locator(".riso-ing-section-title").first()).toContainText("Boneless ham this week");
  await expect(boneless.locator(".riso-ing-variant.lead .riso-ing-variant-name")).toHaveText("Smoked ham");
  await expect(boneless.locator(".riso-ing-variant.lead .riso-ing-variant-tags")).toContainText("Lafleur");
  await expect(boneless.locator(".riso-ing-kin-link")).toHaveCount(3);
  await expect(boneless.locator(".riso-ing-weeks")).toContainText("This one at Metro");
  await expect(boneless.locator(".riso-ing-week")).toHaveCount(3);
  await expect(boneless.locator(".riso-ing-week").last()).toContainText("This week");
  await expect(boneless.locator(".riso-ing-weeks")).toContainText("3 weeks of flyers so far");
  await expect(boneless).not.toContainText("LOWEST");
  await page.waitForTimeout(400);
  await boneless.screenshot({ path: "test-results/deal-card-1280.png" });
  // A link opens that kind's own card.
  await boneless.locator(".riso-ing-kin-link", { hasText: "Whole ham, bone-in" }).click();
  const whole = page.locator(".riso-ing-card.open").filter({ has: page.locator(".riso-ing-name", { hasText: /^Whole ham, bone-in$/ }) });
  await expect(whole).toBeVisible();
  await expect(whole.locator(".riso-ing-weeks")).toContainText("The first week we've seen it at Super C.");

  // On a phone, the same card in one column.
  await page.setViewportSize({ width: 390, height: 844 });
  // The picture is of the card only: the sticky top bar stays put for it.
  await page.addStyleTag({ content: "* { position: static !important; }" });
  await page.waitForTimeout(400);
  await boneless.screenshot({ path: "test-results/deal-card-390.png" });

  // "2–175 g" is 350 g: $8.00 is about $2.29 per 100 g (deli ham is priced
  // per 100 g, like at the counter), not $41/lb.
  const sliced = page.locator(".riso-ing-card").filter({ has: page.locator(".riso-ing-name", { hasText: /^Sliced ham$/ }) });
  await sliced.locator(".riso-ing-main").click();
  await expect(sliced).toContainText("$2.29/100 g");
  await expect(sliced).not.toContainText("$41");
});
