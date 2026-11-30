import { expect, mondayAfter, realNow, specNow, test } from "./spec-clock.js";
import { quebecDayIn } from "./quebec-day.js";
import { saveRecipe } from "./recipe-form.js";
import { PrismaClient } from "@prisma/client";

// Regression coverage for the Flyers screen's Riso Poster "11a Weekly
// briefing" redesign (design_handoff_riso/README.md). Real (non-mock) deals
// only ever come from the upload and Flipp imports, both of which depend on
// services unreachable from this sandbox (Gemini, Flipp) - so, like
// password-reset.spec.js's reset-token seeding, deals with real price
// history are seeded directly via Prisma, standing in for "a few weeks of
// real uploads" rather than exercising the upload route itself.

const prisma = new PrismaClient();

function uniqueEmail() {
  return `flyers-riso+${Date.now()}-${Math.floor(Math.random() * 10000)}@example.com`;
}

async function signUp(page, email) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".tab.active")).toBeVisible(); // signed in (the name may be inside the account menu)
}

async function addRecipe(page, title, ingredientName) {
  await page.getByRole("button", { name: "Recipes", exact: true }).click();
  await page.getByRole("button", { name: "+ New recipe" }).click();
  await page.fill('input[placeholder="Grandma\'s lasagna"]', title);
  await page.fill('input[aria-label="LEFTOVERS KEEP"]', "4");
  await page.fill('input[aria-label="Ingredient"]', ingredientName);
  await page.fill('input[aria-label="Quantity"]', "1");
  await page.fill('textarea[placeholder="Describe this step"]', "Cook it.");
  await saveRecipe(page);
}

async function openFlyers(page) {
  await page.getByRole("button", { name: "Flyers", exact: true }).click();
  await expect(page.locator(".riso-flyer-controls")).toBeVisible();
}

// One ingredient's card, and the same card opened to every store's product.
const card = (page, name) => page.locator(".riso-ing-card").filter({ has: page.getByRole("heading", { name, exact: true }) });
async function openCard(page, name) {
  await page.getByRole("button", { name: `${name}: every store's price` }).click();
  await expect(card(page, name).locator(".riso-ing-panel")).toBeVisible();
  return card(page, name);
}

const weeksAgo = (n) => realNow(-n * 7 * 24 * 60 * 60 * 1000);

// Seven weeks of "chicken breast" @ Metro (today is under every earlier
// week, and there are the 6 earlier weeks a 6-month low needs) plus one
// brand-new item with zero history, for one user.
async function seedChickenHistory(userId) {
  const earlier = [[14, 6.49], [12, 5.99], [10, 6.29], [6, 5.79]].map(([weeks, unitPrice]) => ({
    userId, store: "Metro", source: "Metro", category: "protein",
    item: "Chicken breast", matchName: "chicken breast", price: `$${unitPrice}/lb`,
    unitPrice, unitBasis: "lb", isCurrent: false, createdAt: weeksAgo(weeks),
  }));
  await prisma.flyerDeal.createMany({
    data: [
      ...earlier,
      {
        userId, store: "Metro", source: "Metro", category: "protein",
        item: "Chicken breast", matchName: "chicken breast", price: "$6.99/lb",
        unitPrice: 6.99, unitBasis: "lb", isCurrent: false, createdAt: weeksAgo(8),
      },
      {
        userId, store: "Metro", source: "Metro", category: "protein",
        item: "Chicken breast", matchName: "chicken breast", price: "$5.49/lb",
        unitPrice: 5.49, unitBasis: "lb", isCurrent: false, createdAt: weeksAgo(4),
      },
      {
        userId, store: "Metro", source: "Metro", category: "protein",
        item: "Chicken breast", matchName: "chicken breast", price: "$4.49/lb",
        unitPrice: 4.49, unitBasis: "lb", isCurrent: true, createdAt: realNow(),
      },
      {
        userId, store: "IGA", source: "IGA", category: "produce",
        item: "Bell peppers", matchName: "bell peppers", price: "$1.49/lb",
        unitPrice: 1.49, unitBasis: "lb", isCurrent: true, createdAt: realNow(),
      },
    ],
  });
}

test("Flyers shows sample data with the Riso layout before any real flyer exists", async ({ page }) => {
  await signUp(page, uniqueEmail());

  await openFlyers(page);
  await expect(page.getByText("deals, sorted.")).toBeVisible();
  // Sample deals fill the layout (so the page shows how it works) under a
  // clear "sample" note...
  await expect(page.locator(".riso-flyers-sample-note")).toContainText("example deals");
  await expect(page.locator(".riso-brief")).toHaveCount(3);
  await expect(page.locator(".riso-ing-card").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Upload flyer" })).toBeVisible();

  // ...but never count as real prices anywhere else.
  await page.getByRole("button", { name: "Grocery", exact: true }).click();
  await expect(page.getByText("No deals yet")).toBeVisible();
});

test("real deals show as ingredient cards with a 6-month low, a freeze tip and the briefing", async ({ page }) => {
  const email = uniqueEmail();
  await signUp(page, email);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  await seedChickenHistory(user.id);

  await openFlyers(page);
  const lows = page.locator(".riso-brief.accent");
  await expect(lows).toContainText("Deals to grab");
  await expect(lows.locator(".riso-brief-row")).toHaveText([/Chicken breast.*6-month low.*\$4\.49\/lb.*Metro/i]);

  const chicken = card(page, "Chicken breast");
  await expect(chicken.locator(".riso-ing-low")).toHaveText("6-MO LOW");
  await expect(chicken.locator(".riso-ing-sub")).toContainText("freezes");
  await expect(chicken.locator(".riso-ing-tile")).toHaveText([/METRO\s*\$4\.49\s*per lb/]);

  const opened = await openCard(page, "Chicken breast");
  // Price history: 6 monthly bars (this month green - a good price) and
  // the lowest, average and highest prices.
  await expect(opened.locator(".riso-ing-verdict")).toHaveText("6-MO LOW");
  await expect(opened.locator(".riso-ing-bar-col")).toHaveCount(6);
  await expect(opened.locator(".riso-ing-bar.good")).toHaveCount(1);
  await expect(opened.locator(".riso-ing-stats")).toContainText("LOWEST$4.49");
  await expect(opened.locator(".riso-ing-stats")).toContainText("HIGHEST$6.99");

  const peppers = await openCard(page, "Bell peppers");
  await expect(peppers.locator(".riso-ing-range-none")).toHaveText("No history for this item yet. It builds each week from the imports.");
  await expect(peppers.locator(".riso-ing-bars")).toHaveCount(0);
});

test("the same ingredient at several stores is one card, cheapest tile in green", async ({ page }) => {
  const email = uniqueEmail();
  await signUp(page, email);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const base = { userId: user.id, source: "Flipp", category: "produce", unitBasis: "lb", isCurrent: true };
  await prisma.flyerDeal.createMany({
    data: [
      { ...base, store: "Metro", item: "Bananas | bananes importées", matchName: "bananas", price: "$0.89/lb", unitPrice: 0.89 },
      { ...base, store: "Super C", item: "Bananas", matchName: "bananas", price: "$0.79/lb", unitPrice: 0.79 },
      { ...base, store: "Maxi", item: "Bananas", matchName: "bananas", price: "$0.84/lb", unitPrice: 0.84 },
      { ...base, store: "Metro", item: "Kiwis | kiwis", matchName: "kiwis", price: "$3.99", unitPrice: 3.99, unitBasis: "each" },
    ],
  });

  await openFlyers(page);
  const bananas = card(page, "Bananas");
  await expect(bananas.locator(".riso-ing-sub")).toContainText("bananes importées");
  await expect(bananas.locator(".riso-ing-tile")).toHaveCount(3);
  await expect(bananas.locator(".riso-ing-tile.best")).toHaveText(/SUPER C\s*\$0\.79/);
  await expect(page.locator(".riso-brief.plain .riso-brief-row")).toHaveText([/Bananas.*save \$0\.10\/lb vs metro/i]);

  // Open: every store's product, cheapest first.
  const opened = await openCard(page, "Bananas");
  await expect(opened.locator(".riso-ing-variant-store")).toHaveText(["SUPER C", "MAXI", "METRO"]);

  // One store at a time: an ingredient it doesn't carry disappears.
  await page.locator(".riso-store-switch").getByRole("button", { name: "Super C" }).click();
  await expect(card(page, "Kiwis")).toHaveCount(0);
  await expect(card(page, "Bananas").locator(".riso-ing-tile")).toHaveCount(1);

  // Slice and rank.
  await page.locator(".riso-store-switch").getByRole("button", { name: "All stores" }).click();
  await page.getByRole("button", { name: "Can freeze" }).click();
  await expect(page.locator(".riso-ing-group-head h4").first()).toHaveText("Freezes well");
  await expect(page.getByRole("region", { name: "Freezes well" })).toContainText("Bananas");
  await page.getByRole("button", { name: "A to Z" }).click();
  await expect(page.locator(".riso-ing-name")).toHaveText(["Bananas", "Kiwis"]);
});

test("watching from the detail view persists", async ({ page }) => {
  const email = uniqueEmail();
  await signUp(page, email);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  await seedChickenHistory(user.id);

  await openFlyers(page);
  let chicken = await openCard(page, "Chicken breast");
  await chicken.getByRole("button", { name: "Chicken breast details" }).click();
  const detail = page.getByRole("dialog", { name: "Chicken breast" });
  await detail.getByRole("button", { name: "☆ Watch this" }).click();
  await expect(detail.getByRole("button", { name: "★ Watching" })).toBeVisible();
  await detail.getByRole("button", { name: "Close" }).click();

  await page.reload();
  await openFlyers(page);
  chicken = await openCard(page, "Chicken breast");
  await chicken.getByRole("button", { name: "Chicken breast details" }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "★ Watching" })).toBeVisible();
});

test("+ List puts the ingredient on the grocery list under that store", async ({ page }) => {
  const email = uniqueEmail();
  await signUp(page, email);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  await seedChickenHistory(user.id);

  await openFlyers(page);
  const chicken = await openCard(page, "Chicken breast");
  await chicken.getByRole("button", { name: "Add Chicken breast at Metro to the grocery list" }).click();
  await expect(chicken.locator(".riso-ing-list")).toHaveText("✓");
  // The button doesn't open the detail view.
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.getByRole("button", { name: "Grocery", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Metro store" }).getByRole("checkbox", { name: "Check off Chicken breast", exact: true })
  ).toBeVisible();

  // Again takes it off.
  await openFlyers(page);
  const again = await openCard(page, "Chicken breast");
  await again.getByRole("button", { name: "Take Chicken breast at Metro off the grocery list" }).click();
  await expect(again.locator(".riso-ing-list")).toHaveText("+ List");
});

test("a briefing row opens its deal, and the detail view keeps the 6-month history", async ({ page }) => {
  const email = uniqueEmail();
  await signUp(page, email);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  await seedChickenHistory(user.id);

  await openFlyers(page);
  // Opens the deal straight away, even with its category folded away.
  await page.locator(".riso-ing-group-head", { hasText: "Meat & poultry" }).click();
  await page.locator(".riso-brief.accent .riso-brief-row", { hasText: "Chicken breast" }).click();

  const detail = page.getByRole("dialog", { name: "Chicken breast" });
  await expect(detail).toContainText("METRO · MEAT & POULTRY");
  await expect(detail.locator(".riso-deal-detail-price strong")).toHaveText("$4.49/lb");
  await expect(detail.locator(".riso-deal-detail-history-head span")).toHaveText("6-MO LOW");
  await expect(detail.locator(".riso-deal-bar-col")).toHaveCount(6);
  await expect(detail.locator(".riso-deal-bar.now.good")).toHaveCount(1);
  await expect(detail.locator(".riso-deal-stats")).toContainText("LOWEST$4.49");
  await expect(detail.locator(".riso-deal-stats")).toContainText("HIGHEST$6.99");
  await expect(detail).toContainText("❄ Freezes");
  await expect(detail.locator(".riso-deal-detail-low")).toHaveText("6-month low!");

  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("Flyers has no What to cook section, even with a matching recipe", async ({ page }) => {
  const email = uniqueEmail();
  await signUp(page, email);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  await seedChickenHistory(user.id);
  await addRecipe(page, "Riso Cook Test Dish", "chicken breast");

  await openFlyers(page);
  await expect(page.locator(".riso-briefing")).toBeVisible();
  await expect(page.getByText("Meals built on this week's deals")).toHaveCount(0);
});

test("a deal with no history yet is compared with Quebec's average price", async ({ page }) => {
  const email = uniqueEmail();
  await signUp(page, email);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  // A made-up product so this shared (all-accounts) row can't touch other tests.
  const product = `Quokkafruit ${Date.now()}, per kilogram`;
  await prisma.priceBaseline.create({
    data: { product, item: product.split(",")[0].toLowerCase(), unitBasis: "lb", price: 5.0, month: "2026-08" },
  });
  try {
    await prisma.flyerDeal.create({
      data: {
        userId: user.id, store: "Metro", source: "Flipp", category: "produce",
        item: `${product.split(",")[0]} bunch`, matchName: `${product.split(",")[0].toLowerCase()} bunch`,
        price: "$3.50/lb", unitPrice: 3.5, unitBasis: "lb", isCurrent: true,
      },
    });

    await openFlyers(page);
    const name = await page.locator(".riso-ing-name", { hasText: "Quokkafruit" }).innerText();
    const fruit = await openCard(page, name);
    // The Quebec average banner, green for a good price.
    const qc = fruit.locator(".riso-ing-qc");
    await expect(qc).toHaveClass(/good/);
    await expect(qc).toContainText("QUEBEC AVERAGE · AUG 2026");
    await expect(qc).toContainText("$5.00/lb");
    await expect(qc).toContainText("Stock-up price · 30% less than it usually costs in Quebec");
    await expect(fruit.locator(".riso-ing-range-none")).toContainText("No history for this item yet");

    await fruit.getByRole("button", { name: /Quokkafruit .* details/ }).click();
    const avg = page.getByRole("dialog").locator(".riso-deal-detail-avg");
    await expect(avg).toHaveClass(/stock-up/);
    await expect(avg).toContainText("QUEBEC AVERAGE · AUG 2026");
    await expect(avg).toContainText("$5.00/lb");
    await expect(avg).toContainText("Stock-up price · 30% less than it usually costs in Quebec");
  } finally {
    await prisma.priceBaseline.delete({ where: { product } });
  }
});

test("cards show the product photo or a food emoji, and the detail says why a photo didn't load", async ({ page }) => {
  const email = uniqueEmail();
  await signUp(page, email);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const photo =
    "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="red"/></svg>');
  const base = { userId: user.id, store: "Metro", source: "Flipp", price: "$9.99", unitPrice: 9.99, unitBasis: "each", isCurrent: true };
  await prisma.flyerDeal.createMany({
    data: [
      { ...base, category: "protein", item: "PC BLACK LABEL SALMON FILLETS (400G)", matchName: "salmon fillets", imageUrl: photo },
      { ...base, category: "produce", item: "Seedless Navel Oranges 3 Lb", matchName: "oranges", imageUrl: "http://127.0.0.1:9/missing.jpg" },
    ],
  });

  await openFlyers(page);
  await expect(card(page, "Salmon fillets").locator("img.riso-ing-cover")).toHaveAttribute("src", photo);
  const oranges = card(page, "Oranges");
  await expect(oranges.locator(".riso-ing-cover-emoji")).toHaveText("🍊");

  // The tidy flyer name is in the open card; its detail says why the photo didn't show.
  const opened = await openCard(page, "Oranges");
  await expect(opened.locator(".riso-ing-variant-name")).toHaveText("Seedless navel oranges, 3 lb");
  await opened.getByRole("button", { name: "Seedless navel oranges, 3 lb details" }).click();
  const why = page.getByRole("dialog").locator(".riso-deal-detail-photo-why");
  await expect(why).toContainText("Photo didn't load: 127.0.0.1");
  await expect(why.getByRole("link", { name: "Open the photo ↗" })).toHaveAttribute("href", "http://127.0.0.1:9/missing.jpg");
});

test("cards group by aisle, and search finds French or English names", async ({ page }) => {
  const email = uniqueEmail();
  await signUp(page, email);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const base = { userId: user.id, store: "Metro", source: "Flipp", category: "other", price: "$3.99", unitPrice: 3.99, unitBasis: "each", isCurrent: true };
  await prisma.flyerDeal.createMany({
    data: [
      { ...base, item: "Baby spinach | épinards bébé", matchName: "spinach" },
      { ...base, item: "Lean ground beef", matchName: "ground beef" },
      { ...base, item: "Paper towels, 6 rolls", matchName: "paper towels" },
    ],
  });

  await openFlyers(page);
  await expect(page.locator(".riso-ing-group-head h4")).toHaveText(["Fruits & vegetables", "Meat & poultry", "Household & personal care"]);

  // Accents don't matter.
  await page.getByLabel("Search flyer items").fill("epinards");
  await expect(page.locator(".riso-ing-name")).toHaveText(["Spinach"]);
  await page.getByLabel("Search flyer items").fill("beef");
  await expect(page.locator(".riso-ing-name")).toHaveText(["Ground beef"]);
});

test("a deal with no history at its own store is compared with other stores, per lb", async ({ page }) => {
  const email = uniqueEmail();
  await signUp(page, email);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const base = { userId: user.id, source: "Flipp", category: "dairy", unitBasis: "each" };
  await prisma.flyerDeal.createMany({
    data: [
      // Earlier weeks' flyers, at other stores (6 weeks: enough to call a
      // lowest price).
      ...[9, 8, 7, 6].map((w) => ({ ...base, store: "Maxi", item: "Beurre salé, 454 g", matchName: "Salted Butter (454 g)", price: "$6.49", unitPrice: 6.49, isCurrent: false, createdAt: weeksAgo(w) })),
      { ...base, store: "Maxi", item: "Beurre salé, 454 g", matchName: "Salted Butter (454 g)", price: "$6.99", unitPrice: 6.99, isCurrent: false, createdAt: weeksAgo(5) },
      { ...base, store: "IGA", item: "Beurre salé, 454 g", matchName: "Salted Butter (454 g)", price: "$5.99", unitPrice: 5.99, isCurrent: false, createdAt: weeksAgo(2) },
      // This week at Metro: a new item there, with the flyer's own "save".
      { ...base, store: "Metro", item: "LACTANTIA SALTED BUTTER 454 G", matchName: "salted butter", price: "$4.49", unitPrice: 4.49, regularPrice: 6.49, isCurrent: true },
    ],
  });

  await openFlyers(page);
  const butter = card(page, "Salted butter");
  await expect(butter.locator(".riso-ing-tile")).toHaveText([/METRO\s*\$4\.49\s*\$4\.49\/lb/]);
  const opened = await openCard(page, "Salted butter");
  await expect(opened.locator(".riso-ing-variant-fr")).toHaveText("Reg. $6.49 · 31% off");
  await expect(opened.locator(".riso-ing-chart-head")).toContainText("cheapest store, 7 weeks of flyers · per lb");
  await expect(opened.locator(".riso-ing-verdict")).toHaveText("LOWEST AROUND");
});

test("on the grocery list, a sale item's price shows where it's cheapest, wherever it's filed, and opens the flyer item", async ({ page }) => {
  const email = uniqueEmail();
  await signUp(page, email);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const recipe = await (
    await page.request.post("/api/recipes", { data: { title: "BLT", ingredients: [{ name: "bacon" }, { name: "lemon juice" }, { name: "red bell pepper" }] } })
  ).json();
  // Next week's Monday: its meals are always still ahead (the list covers meals from today on).
  await page.request.post("/api/planner", { data: { recipeId: recipe.id, weekStart: mondayAfter(1), dayOfWeek: 2, mealType: "dinner" } });
  const base = { userId: user.id, source: "Flipp", category: "other", unitBasis: "each", isCurrent: true };
  await prisma.flyerDeal.createMany({
    data: [
      { ...base, store: "Super C", item: "Maple Leaf bacon, 375 g", matchName: "maple leaf bacon", price: "$3.99", unitPrice: 3.99 },
      { ...base, store: "Metro", item: "Bacon, 500 g", matchName: "bacon", price: "$5.99", unitPrice: 5.99 },
      // Shares words with list items but isn't them.
      { ...base, store: "Metro", item: "Orange juice", matchName: "orange juice", price: "$2.99", unitPrice: 2.99 },
      { ...base, store: "Maxi", item: "Red pepper flakes", matchName: "red pepper flakes", price: "$2.49", unitPrice: 2.49 },
    ],
  });

  await page.reload();
  await page.getByRole("button", { name: "Grocery", exact: true }).click();
  const groceryRow = (name) => page.locator(".riso-group .riso-row").filter({ has: page.getByRole("checkbox", { name: `Check off ${name}`, exact: true }) });
  const bacon = groceryRow("Bacon");
  // By store it sits in the cheapest store, and the price says how much.
  await expect(bacon.locator(".riso-row-deal")).toHaveText("$3.99›");
  await expect(page.getByRole("region", { name: "Super C store" })).toContainText("Bacon");
  await expect(groceryRow("Lemon juice").locator(".riso-row-deal")).toHaveCount(0);
  await expect(groceryRow("Red bell pepper").locator(".riso-row-deal")).toHaveCount(0);

  await bacon.locator(".riso-row-deal").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Maple Leaf bacon, 375 g");
  await expect(dialog.locator(".riso-deal-detail-others")).toContainText("Metro · $5.99");
  // Opening it didn't check the item off.
  await expect(bacon.getByRole("checkbox")).toHaveAttribute("aria-checked", "false");

  // Aisles: lemon juice is pantry, red bell pepper is produce.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "By aisle" }).click();
  await expect(bacon.locator(".riso-row-deal")).toHaveText("$3.99Super C›"); // outside By store, the store follows the price
  await expect(page.locator(".riso-group", { hasText: "Pantry" })).toContainText("Lemon juice");
  await expect(page.locator(".riso-group", { hasText: "Fruits & vegetables" })).toContainText("Red bell pepper");
});

test("a bag of apples isn't compared as equal to loose apples per lb, and the import check finds and fixes old per-lb prices", async ({ page }) => {
  const email = uniqueEmail();
  await signUp(page, email);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const base = { userId: user.id, source: "Flipp", category: "produce", isCurrent: true };
  await prisma.flyerDeal.createMany({
    data: [
      { ...base, store: "Metro", item: "McIntosh apples, 3 lb bag", matchName: "mcintosh apples", price: "$5.99", unitPrice: 5.99, unitBasis: "each", imageUrl: "https://example.com/a.jpg" },
      { ...base, store: "Super C", item: "McIntosh apples", matchName: "mcintosh apples", price: "$0.99/lb", unitPrice: 0.99, unitBasis: "lb" },
      // Last week's Super C price, saved per item before the price reader was fixed.
      { ...base, store: "Super C", item: "McIntosh apples", matchName: "mcintosh apples", price: "$1.09", unitPrice: 1.09, unitBasis: "each", isCurrent: false, createdAt: weeksAgo(1) },
    ],
  });

  await openFlyers(page);
  const apples = card(page, "Mcintosh apples");
  // The bag shows what you pay and what that is per lb; loose is cheapest.
  await expect(apples.locator(".riso-ing-tile")).toHaveText([/METRO\s*\$5\.99\s*\$2\.00\/lb/, /SUPER C\s*\$0\.99\s*per lb/]);
  await expect(apples.locator(".riso-ing-tile.best")).toContainText("SUPER C");

  // The import check: per-store counts, and the old per-lb price to fix.
  await page.getByRole("button", { name: "Check import" }).click();
  const report = page.getByLabel("Import check");
  await expect(report.getByRole("row", { name: /Metro/ })).toContainText("100%");
  await expect(report).toContainText("1 earlier week stored");
  await expect(report.locator(".riso-report-fix")).toContainText("1 older price was saved per item but was per lb");
  await report.getByRole("button", { name: "Mark them per lb" }).click();
  await expect(report).toContainText("Fixed 1 price.");
  await expect(report.locator(".riso-report-fix")).toHaveCount(0);
  const fixed = await prisma.flyerDeal.findFirst({ where: { userId: user.id, isCurrent: false } });
  expect(fixed).toMatchObject({ unitBasis: "lb", price: "$1.09/lb" });
});

test("every chart shows Quebec's monthly average for 6 months, and how many weeks of flyers it rests on", async ({ page }) => {
  const email = uniqueEmail();
  await signUp(page, email);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const name = `Wombatberry ${Date.now()}`;
  const product = `${name}, per kilogram`;
  // Statistics Canada's last 6 months, ending last month.
  const months = [];
  for (let i = 6; i >= 1; i--) {
    const d = realNow();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() - i);
    months.push(d.toISOString().slice(0, 7));
  }
  await prisma.priceBaseline.create({
    data: {
      product, item: name.toLowerCase(), unitBasis: "lb", price: 4.0, month: months.at(-1),
      history: JSON.stringify(months.map((month, i) => ({ month, price: 4 + i * 0.1 }))),
    },
  });
  try {
    const base = { userId: user.id, store: "Metro", source: "Flipp", category: "produce", item: name, matchName: name.toLowerCase(), unitBasis: "lb" };
    await prisma.flyerDeal.createMany({
      data: [
        { ...base, price: "$3.99/lb", unitPrice: 3.99, isCurrent: false, createdAt: weeksAgo(3) },
        { ...base, price: "$2.99/lb", unitPrice: 2.99, isCurrent: true },
      ],
    });
    await openFlyers(page);
    const shown = await page.locator(".riso-ing-name", { hasText: "Wombatberry" }).innerText();
    const opened = await openCard(page, shown);
    await expect(opened.locator(".riso-ing-chart-head")).toContainText("cheapest store, 2 weeks of flyers · per lb");
    await expect(opened.locator(".riso-ing-bar-col")).toHaveCount(6);
    // The 5 Statistics Canada months inside the chart's 6 months.
    await expect(opened.locator(".riso-ing-qc-mark")).toHaveCount(5);
    await expect(opened.locator(".riso-ing-legend")).toContainText("Quebec average (Statistics Canada)");
  } finally {
    await prisma.priceBaseline.delete({ where: { product } });
  }
});

test("categories fold away, stay folded, and a search opens them", async ({ page }) => {
  const email = uniqueEmail();
  await signUp(page, email);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const base = { userId: user.id, store: "Metro", source: "Flipp", category: "other", price: "$3.99", unitPrice: 3.99, unitBasis: "each", isCurrent: true };
  await prisma.flyerDeal.createMany({
    data: [
      { ...base, item: "Baby spinach", matchName: "spinach" },
      { ...base, item: "Lean ground beef", matchName: "ground beef" },
    ],
  });
  await openFlyers(page);
  const produce = page.locator(".riso-ing-group-head", { hasText: "Fruits & vegetables" });
  await expect(produce).toHaveAttribute("aria-expanded", "true");
  await produce.click();
  await expect(produce).toHaveAttribute("aria-expanded", "false");
  await expect(card(page, "Spinach")).toHaveCount(0);
  await expect(card(page, "Ground beef")).toBeVisible();

  // Remembered after a reload.
  await page.reload();
  await openFlyers(page);
  await expect(card(page, "Spinach")).toHaveCount(0);

  // A search opens it; Open all brings everything back.
  await page.getByLabel("Search flyer items").fill("spinach");
  await expect(card(page, "Spinach")).toBeVisible();
  await page.getByLabel("Search flyer items").fill("");
  await page.getByRole("button", { name: "Fold all" }).click();
  await expect(page.locator(".riso-ing-card")).toHaveCount(0);
  await page.getByRole("button", { name: "Open all" }).click();
  await expect(page.locator(".riso-ing-card")).toHaveCount(2);
});

test("Jump to takes you straight to a category, opening it if it's folded", async ({ page }) => {
  const email = uniqueEmail();
  await signUp(page, email);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const base = { userId: user.id, store: "Metro", source: "Flipp", category: "other", price: "$3.99", unitPrice: 3.99, unitBasis: "each", isCurrent: true };
  const fruit = ["apples", "pears", "plums", "kiwis", "lemons", "limes", "oranges", "grapes", "carrots", "onions", "leeks", "beets", "celery", "spinach", "lettuce", "cabbage"];
  await prisma.flyerDeal.createMany({
    data: [
      ...fruit.map((f) => ({ ...base, item: f, matchName: f })),
      { ...base, item: "Lean ground beef", matchName: "ground beef" },
      { ...base, item: "Pork chops", matchName: "pork chops" },
      { ...base, item: "Cheddar cheese", matchName: "cheddar cheese" },
    ],
  });
  await openFlyers(page);
  await page.getByRole("button", { name: "Open all" }).click();

  const bar = page.getByRole("navigation", { name: "Jump to a category" });
  await expect(bar.getByRole("button", { name: /Meat & poultry/ })).toBeVisible();
  await bar.getByRole("button", { name: /Dairy & eggs/ }).click();
  const dairy = page.locator(".riso-ing-group-head", { hasText: "Dairy & eggs" });
  // On screen, just under the sticky bar (not hidden behind it).
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
  await expect(dairy).toBeInViewport();
  const barBottom = await bar.evaluate((el) => el.getBoundingClientRect().bottom);
  expect((await dairy.boundingBox()).y).toBeGreaterThanOrEqual(barBottom - 1);
  // Not hidden under the sticky search panel either.
  const panelBottom = await page.locator(".riso-flyer-controls").evaluate((el) => el.getBoundingClientRect().bottom);
  expect(barBottom).toBeGreaterThanOrEqual(panelBottom - 1);
  await expect(bar.getByRole("button", { name: /Dairy & eggs/ })).toHaveClass(/active/);
  // The bar stays on screen while scrolled.
  await expect(bar).toBeInViewport();

  // A folded category opens when you jump to it.
  const meat = page.locator(".riso-ing-group-head", { hasText: "Meat & poultry" });
  await meat.click();
  await expect(meat).toHaveAttribute("aria-expanded", "false");
  await bar.getByRole("button", { name: /Meat & poultry/ }).click();
  await expect(meat).toHaveAttribute("aria-expanded", "true");
  await expect(card(page, "Ground beef")).toBeInViewport();
});

test("Sales only keeps what's really on sale, with its saving on the card and in the briefing", async ({ page }) => {
  const email = uniqueEmail();
  await signUp(page, email);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const base = { userId: user.id, source: "Flipp", isCurrent: true };
  await prisma.flyerDeal.createMany({
    data: [
      { ...base, store: "Maxi", category: "produce", item: "Wombat apples", matchName: "wombat apples", price: "$0.99/lb", unitPrice: 0.99, unitBasis: "lb", regularPrice: 1.69 },
      { ...base, store: "IGA", category: "other", item: "Numbat wine, 750 mL", matchName: "numbat wine", price: "$14.99", unitPrice: 14.99, unitBasis: "each" },
    ],
  });

  await openFlyers(page);
  await expect(page.locator(".riso-ing-name")).toHaveCount(2);
  await expect(card(page, "Wombat apples").locator(".riso-ing-save")).toHaveText("41% OFF");
  await expect(card(page, "Numbat wine").locator(".riso-ing-save")).toHaveCount(0);
  await expect(page.locator(".riso-brief.accent .riso-brief-row")).toHaveText([/Wombat apples.*41% off the regular price.*Maxi/i]);

  // Only the sale; remembered on this device.
  await page.getByRole("button", { name: "Sales only" }).click();
  await expect(page.locator(".riso-ing-name")).toHaveText(["Wombat apples"]);
  await page.reload();
  await page.getByRole("button", { name: "Flyers", exact: true }).click();
  await expect(page.getByRole("button", { name: "Sales only" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".riso-ing-name")).toHaveText(["Wombat apples"]);
  await page.getByRole("button", { name: "Sales only" }).click();
  await expect(page.locator(".riso-ing-name")).toHaveCount(2);
});

test("a recipe's sale pill is only for a real sale and opens the deal; on hand needs the same cut; Makeable shows them only with Show sales on", async ({ page }) => {
  const email = uniqueEmail();
  await signUp(page, email);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  await page.request.post("/api/recipes", {
    data: { title: "Mango chicken", ingredients: [{ name: "mangoes" }, { name: "chicken thighs" }, { name: "quokka beans" }] },
  });
  await page.request.post("/api/pantry-inventory", { data: { name: "Chicken Breast Fillets", location: "fridge", expiresAt: quebecDayIn(30, specNow()) } });
  const base = { userId: user.id, source: "Flipp", category: "produce", unitBasis: "each", isCurrent: true };
  await prisma.flyerDeal.createMany({
    data: [
      // In the flyer at its regular price: not a sale.
      { ...base, store: "Metro", item: "Mangoes, peeled and cubed", matchName: "mangoes", price: "$11.99", unitPrice: 11.99 },
      { ...base, store: "Maxi", item: "Mangoes", matchName: "mangoes", price: "$1.50", unitPrice: 1.5, regularPrice: 2.49 },
      { ...base, store: "IGA", item: "Quokka beans", matchName: "quokka beans", price: "$2.99", unitPrice: 2.99 },
    ],
  });

  await page.reload();
  await page.getByRole("button", { name: "Recipes", exact: true }).click();
  await page.getByText("Mango chicken", { exact: true }).click();
  // The recipe card's To buy rows.
  const row = (name) => page.locator(".riso-rc-buy").filter({ hasText: name });
  // Chicken breasts in the fridge aren't chicken thighs: they are still to buy.
  await expect(row("Chicken thighs")).toBeVisible();
  await expect(page.locator(".riso-rc-have")).toHaveCount(0);
  await expect(row("Mangoes").locator(".riso-sale-tag")).toHaveText("Maxi$1.50");
  await expect(row("Quokka beans").locator(".riso-sale-tag")).toHaveCount(0);

  // The pill opens the deal's own card.
  await row("Mangoes").locator(".riso-sale-tag").click();
  await expect(page.locator(".riso-deal-detail")).toBeVisible();
  await expect(page.locator(".riso-deal-detail-name")).toHaveText("Mangoes");
  await page.locator(".riso-deal-detail-close").click();
  await expect(page.locator(".riso-deal-detail")).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Makeable: the same real deal as a green % on the pill; Show sales is on to begin with, and turning it off is remembered.
  await page.goto("/");
  await page.getByRole("button", { name: "Makeable", exact: true }).click();
  const card = page.locator(".mkc", { hasText: "Mango chicken" });
  const sales = page.getByRole("button", { name: "Show sales", exact: true });
  await expect(sales).toHaveAttribute("aria-pressed", "true");
  await expect(card.locator(".mkc-sale")).toHaveCount(1); // the mangoes only: the beans are at their regular price
  await expect(card.locator(".mkc-pill", { hasText: "mangoes" }).locator(".mkc-sale")).toBeVisible();
  await sales.click();
  await expect(card.locator(".mkc-sale")).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: "Makeable", exact: true }).click();
  await expect(page.getByRole("button", { name: "Show sales", exact: true })).toHaveAttribute("aria-pressed", "false");
});

test("each deal says whether to buy it, and Also on sale opens the other store's card", async ({ page }) => {
  const email = uniqueEmail();
  await signUp(page, email);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const base = { userId: user.id, source: "Flipp", isCurrent: true, category: "produce" };
  await prisma.flyerDeal.createMany({
    data: [
      { ...base, store: "Maxi", item: "Wombat apples", matchName: "wombat apples", price: "$0.99/lb", unitPrice: 0.99, unitBasis: "lb", regularPrice: 1.69 },
      { ...base, store: "IGA", item: "Wombat apples, Gala", matchName: "wombat apples", price: "$1.49/lb", unitPrice: 1.49, unitBasis: "lb", regularPrice: 1.69 },
      { ...base, store: "Metro", category: "other", item: "Numbat wine", matchName: "numbat wine", price: "$14.99", unitPrice: 14.99, unitBasis: "each" },
    ],
  });

  await openFlyers(page);
  // On the card: the plain answer.
  await expect(card(page, "Wombat apples").locator(".riso-verdict b")).toHaveText("Stock up");
  await expect(card(page, "Numbat wine").locator(".riso-verdict b")).toHaveText("Can't tell yet");

  // In the open card, with why; Also on sale opens the other store's card.
  await openCard(page, "Wombat apples");
  await card(page, "Wombat apples").getByRole("button", { name: "Wombat apples details" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".riso-deal-verdict strong")).toHaveText("Stock up");
  await expect(dialog.locator(".riso-deal-verdict p")).toHaveText("41% off the regular price, and it freezes.");
  await dialog.getByRole("button", { name: "IGA · $1.49/lb →" }).click();
  await expect(dialog.locator(".riso-deal-detail-name")).toHaveText("Wombat apples, Gala");
  await expect(dialog.locator(".riso-deal-verdict strong")).toHaveText("Buy");
  await expect(dialog.locator(".riso-deal-verdict p")).toHaveText("12% off the regular price.");
  // And back.
  await dialog.getByRole("button", { name: "Maxi · $0.99/lb →" }).click();
  await expect(dialog.locator(".riso-deal-detail-name")).toHaveText("Wombat apples");
});
