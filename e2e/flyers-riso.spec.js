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
  await expect(page.getByText("this week.")).toBeVisible();
  // Sample deals fill the layout (so the page shows how it works) under a
  // clear "sample" note...
  await expect(page.locator(".riso-flyers-sample-note")).toContainText("example deals");
  await expect(page.locator(".riso-brief")).toHaveCount(0);
  await expect(page.locator(".riso-ing-card").first()).toBeVisible();
  // The two views, and the import behind the settings button.
  await expect(page.getByRole("button", { name: "This week's deals" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Compare my list" })).toBeVisible();
  await expect(page.locator(".riso-mystores")).toHaveCount(0);
  await page.getByRole("button", { name: "My stores" }).click();
  await expect(page.locator(".riso-mystores")).toBeVisible();
  await expect(page.getByRole("button", { name: "Upload flyer" })).toBeVisible();

  // ...but never count as real prices anywhere else.
  await page.getByRole("button", { name: "Grocery", exact: true }).click();
  await expect(page.getByText("Grocery list.")).toBeVisible();
  await expect(page.locator(".riso-group .riso-row-deal")).toHaveCount(0);
  await expect(page.locator(".riso-cost-card.savings .riso-cost-amount")).toHaveCount(0);
});

test("real deals show as ingredient cards with a 6-month low and a freeze tip", async ({ page }) => {
  const email = uniqueEmail();
  await signUp(page, email);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  await seedChickenHistory(user.id);

  await openFlyers(page);
  const chicken = card(page, "Chicken breast");
  await expect(chicken.locator(".riso-ing-save")).toHaveText("6-month low");
  await expect(chicken.locator(".riso-ing-sub")).toContainText("Metro");
  await expect(chicken.locator(".riso-ing-sub")).toContainText("freezes");
  await expect(chicken.locator(".riso-ing-price")).toHaveText(/\$4\.49\s*per lb/);
  await expect(chicken.locator(".riso-ing-kind")).toHaveText("PROTEIN");

  const opened = await openCard(page, "Chicken breast");
  // One verdict, then this store's weeks: one bar a week, this week green
  // (a good price).
  await expect(opened.locator(".riso-deal-verdict strong")).toHaveText("Stock up");
  await expect(opened.locator(".riso-deal-verdict")).toContainText("Its lowest price in 6 months");
  await expect(opened.locator(".riso-ing-weeks")).toContainText("This one at Metro");
  await expect(opened.locator(".riso-ing-week")).toHaveCount(7);
  await expect(opened.locator(".riso-ing-week-bar.good")).toHaveCount(1);
  await expect(opened.locator(".riso-ing-week").last()).toContainText("$4.49This week");
  await expect(opened.locator(".riso-ing-weeks")).toContainText("7 weeks of flyers so far.");

  const peppers = await openCard(page, "Bell peppers");
  await expect(peppers.locator(".riso-ing-weeks-note")).toHaveText("The first week we've seen it at IGA. More weeks fill in as flyers come.");
  await expect(peppers.locator(".riso-ing-week")).toHaveCount(0);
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
  // The card leads with the cheapest store, and says how many others have it.
  await expect(bananas.locator(".riso-ing-sub")).toContainText("Super C");
  await expect(bananas.locator(".riso-ing-price b")).toHaveText("$0.79");
  await expect(bananas.locator(".riso-ing-more")).toHaveText("+2 more stores");

  // Open: every store's product, cheapest first.
  const opened = await openCard(page, "Bananas");
  await expect(opened.locator(".riso-ing-variant-store")).toHaveText([/^SUPER C/, "MAXI", "METRO"]);

  // One store at a time: an ingredient it doesn't carry disappears.
  await page.locator(".riso-store-switch").getByRole("button", { name: "Super C" }).click();
  await expect(card(page, "Kiwis")).toHaveCount(0);
  await expect(card(page, "Bananas").locator(".riso-ing-more")).toHaveCount(0);

  // Kind chips and sort.
  await page.locator(".riso-store-switch").getByRole("button", { name: "All stores" }).click();
  await page.getByRole("button", { name: /^Fruit \d/ }).click();
  await expect(page.locator(".riso-ing-name")).toHaveText(["Bananas", "Kiwis"].sort());
  await page.getByRole("button", { name: /^All \d/ }).click();
  await page.getByLabel("Sort").selectOption({ label: "A to Z" });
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
  // The card's own + List, for the store it leads with.
  const front = card(page, "Chicken breast");
  await front.getByRole("button", { name: "Add Chicken breast at Metro to the grocery list" }).click();
  await expect(front.locator(".riso-ing-quick")).toHaveText("✓ On list");
  await front.getByRole("button", { name: "Take Chicken breast at Metro off the grocery list" }).click();
  await expect(front.locator(".riso-ing-quick")).toHaveText("+ List");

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

test("a deal's detail view keeps the 6-month history", async ({ page }) => {
  const email = uniqueEmail();
  await signUp(page, email);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  await seedChickenHistory(user.id);

  await openFlyers(page);
  const opened = await openCard(page, "Chicken breast");
  await opened.getByRole("button", { name: "Chicken breast details" }).click();

  const detail = page.getByRole("dialog", { name: "Chicken breast" });
  await expect(detail.locator(".riso-deal-detail-where")).toHaveText("MetroMEAT & POULTRY");
  // From Flyers too, its list button files it under that store.
  await detail.getByRole("button", { name: "+ Add to grocery list · Metro" }).click();
  await expect(detail.getByRole("button", { name: "✓ On your list · Metro" })).toBeVisible();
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
  await expect(page.locator(".riso-ing-card").first()).toBeVisible();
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
    // The verdict says it's under Quebec's average; that is never counted
    // as money saved, so there's no "Save $" line. Quebec's average is one
    // line under this store's (first) week.
    await expect(fruit.locator(".riso-deal-verdict strong")).toHaveText("Stock up");
    await expect(fruit.locator(".riso-deal-verdict")).toContainText("30% under Quebec's average");
    await expect(fruit.locator(".riso-ing-saving")).toHaveCount(0);
    await expect(fruit.locator(".riso-ing-weeks")).toContainText("The first week we've seen it at Metro.");
    await expect(fruit.locator(".riso-ing-weeks")).toContainText("Quebec's average in Aug 2026: $5.00/lb (Statistics Canada).");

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
  await expect(opened.locator(".riso-ing-variant-name")).toHaveText("Seedless navel oranges");
  await expect(opened.locator(".riso-ing-variant-tags .riso-ing-tag").first()).toHaveText("3 lb");
  await opened.getByRole("button", { name: "Seedless navel oranges details" }).click();
  const why = page.getByRole("dialog").locator(".riso-deal-detail-photo-why");
  await expect(why).toContainText("Photo didn't load: 127.0.0.1");
  await expect(why.getByRole("link", { name: "Open the photo ↗" })).toHaveAttribute("href", "http://127.0.0.1:9/missing.jpg");
});

test("search finds French or English names", async ({ page }) => {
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
  await expect(page.locator(".riso-ing-name")).toHaveCount(3);

  // Accents don't matter.
  await page.getByLabel("Search flyer items").fill("epinards");
  await expect(page.locator(".riso-ing-name")).toHaveText(["Spinach"]);
  await page.getByLabel("Search flyer items").fill("beef");
  await expect(page.locator(".riso-ing-name")).toHaveText(["Ground beef"]);
});

test("a deal with no history at its own store saves only against its own regular price", async ({ page }) => {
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
  // Packaged food is priced per 100 g, like a shelf tag: $4.49 for 454 g.
  await expect(butter.locator(".riso-ing-price")).toHaveText(/\$4\.49\s*\$0\.99\/100 g/);
  const opened = await openCard(page, "Salted butter");
  await expect(opened.locator(".riso-ing-variant-fr")).toHaveText("Reg. $6.49 · 31% off");
  // Other stores' butter never sets Metro's usual price: the saving is
  // against Metro's own printed regular price, and the weeks are Metro's.
  await expect(opened.locator(".riso-ing-saving")).toHaveText("Save $2.00 · regular $6.49");
  await expect(opened.locator(".riso-ing-weeks")).toContainText("The first week we've seen it at Metro.");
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
  // By store it sits in the cheapest store, with a SALE tag (the list shows no prices).
  await expect(bacon.locator(".riso-row-deal")).toHaveText("SALE›");
  await expect(page.getByRole("region", { name: "Super C store" })).toContainText("Bacon");
  await expect(groceryRow("Lemon juice").locator(".riso-row-deal")).toHaveCount(0);
  await expect(groceryRow("Red bell pepper").locator(".riso-row-deal")).toHaveCount(0);

  await bacon.locator(".riso-row-deal").click();
  const dialog = page.getByRole("dialog");
  // The title is the tidy name and size; the brand has its own line.
  await expect(dialog.getByRole("heading", { level: 3 })).toHaveText("Bacon, 375 g");
  await expect(dialog).toContainText("Brand: Maple Leaf");
  // "Also on sale" names the other deal and its size, and says how it compares per lb.
  // It's another product (not the same Maple Leaf bacon), so it's in the smaller list.
  // The store comes first, on its sticker; bacon is already on the list there.
  await expect(dialog.locator(".riso-deal-detail-where .riso-deal-detail-store")).toHaveText("Super C");
  await expect(dialog.getByText("✓ On your list · Super C")).toBeVisible();
  const others = dialog.locator(".riso-deal-detail-others");
  await expect(others.locator(".riso-deal-detail-other-list.same")).toHaveCount(0);
  const rows = others.locator(".riso-deal-detail-other-list.other .riso-deal-detail-other");
  await expect(rows).toHaveCount(1);
  await expect(rows.nth(0).locator(".riso-deal-detail-other-name")).toHaveText("Bacon · 500 g");
  await expect(rows.nth(0).locator(".riso-deal-detail-store")).toHaveText("Metro");
  await expect(rows.nth(0).locator(".riso-deal-detail-other-tag")).toHaveText("12% more");
  await expect(rows.nth(0)).toContainText("$5.43/lb");
  // Tapping it swaps the card to that deal.
  await rows.nth(0).click();
  await expect(dialog.getByRole("heading", { level: 3 })).toHaveText("Bacon, 500 g");
  // At Metro, the card says where it's on the list and moves it there instead of adding it twice.
  await expect(dialog.locator(".riso-deal-detail-where .riso-deal-detail-store")).toHaveText("Metro");
  await expect(dialog).toContainText("On your list at Super C");
  await dialog.getByRole("button", { name: "Buy it at Metro instead" }).click();
  await expect(dialog.getByText("✓ On your list · Metro")).toBeVisible();
  await expect(page.getByRole("region", { name: "Metro store" })).toContainText("Bacon");
  await page.keyboard.press("Escape");
  await bacon.locator(".riso-row-deal").click();
  // Opening it didn't check the item off.
  await expect(bacon.getByRole("checkbox")).toHaveAttribute("aria-checked", "false");

  // Aisles: lemon juice is pantry, red bell pepper is produce.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "By aisle" }).click();
  await expect(bacon.locator(".riso-row-deal")).toHaveText("SALESuper C›"); // outside By store, the store follows the tag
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
    ],
  });
  // Last week's Super C price, saved per item before the price reader was fixed: a shared
  // flyer row (every account's history), so it belongs to no account. One left by an
  // earlier run that stopped halfway would show in every account's history: cleared first.
  await prisma.flyerDeal.deleteMany({ where: { shared: true, store: "Super C", item: "McIntosh apples" } });
  const past = await prisma.flyerDeal.create({
    data: { ...base, userId: null, shared: true, store: "Super C", item: "McIntosh apples", matchName: "mcintosh apples", price: "$1.09", unitPrice: 1.09, unitBasis: "each", isCurrent: false, createdAt: weeksAgo(1) },
  });

  await openFlyers(page);
  const apples = card(page, "Mcintosh apples");
  // Loose is cheapest; open, the bag shows what you pay and what that is per lb.
  await expect(apples.locator(".riso-ing-sub")).toContainText("Super C");
  await expect(apples.locator(".riso-ing-price")).toHaveText(/\$0\.99\s*per lb/);
  const open = await openCard(page, "Mcintosh apples");
  await expect(open.locator(".riso-ing-variant-price")).toHaveText([/\$0\.99\s*per lb/, /\$5\.99\s*\$2\.00\/lb/]);

  // The import check (My stores › Import details): per-store counts, and the old per-lb price to fix.
  await page.getByRole("button", { name: "My stores" }).click();
  await page.getByRole("button", { name: "Import details" }).click();
  const report = page.getByLabel("Import check");
  await expect(report.getByRole("row", { name: /Metro/ })).toContainText("100%");
  await expect(report).toContainText("1 earlier week stored");
  await expect(report.locator(".riso-report-fix")).toContainText("1 older price was saved per item but was per lb");
  await report.getByRole("button", { name: "Mark them per lb" }).click();
  await expect(report).toContainText("Fixed 1 price.");
  await expect(report.locator(".riso-report-fix")).toHaveCount(0);
  const fixed = await prisma.flyerDeal.findUnique({ where: { id: past.id } });
  expect(fixed).toMatchObject({ unitBasis: "lb", price: "$1.09/lb" });
  await prisma.flyerDeal.delete({ where: { id: past.id } });
});

test("the open card shows this store's weeks and Quebec's latest average", async ({ page }) => {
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
    await expect(opened.locator(".riso-ing-week")).toHaveCount(2);
    await expect(opened.locator(".riso-ing-weeks")).toContainText("2 weeks of flyers so far.");
    await expect(opened.locator(".riso-ing-weeks")).toContainText("$4.00/lb (Statistics Canada).");
  } finally {
    await prisma.priceBaseline.delete({ where: { product } });
  }
});

test("a real sale shows its saving on the card", async ({ page }) => {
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
  await expect(card(page, "Wombat apples").locator(".riso-ing-save")).toHaveText("41% off the regular price");
  await expect(card(page, "Numbat wine").locator(".riso-ing-save")).toHaveCount(0);
  // Biggest saving first.
  await expect(page.locator(".riso-ing-name")).toHaveText(["Wombat apples", "Numbat wine"]);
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
  // Its list button puts it on the grocery list, like the row's own mark.
  await page.locator(".riso-deal-detail").getByRole("button", { name: "+ Add to grocery list · Maxi" }).click();
  await expect(page.locator(".riso-deal-detail").getByRole("button", { name: "✓ On your list · Maxi" })).toBeVisible();
  await expect(row("Mangoes")).toContainText("ON YOUR LIST");
  await page.locator(".riso-deal-detail").getByRole("button", { name: "✓ On your list · Maxi" }).click();
  await expect(page.locator(".riso-deal-detail").getByRole("button", { name: "+ Add to grocery list · Maxi" })).toBeVisible();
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
  // In the open card, with why; Also on sale opens the other store's card.
  await openCard(page, "Wombat apples");
  await card(page, "Wombat apples").getByRole("button", { name: "Wombat apples details" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".riso-deal-verdict strong")).toHaveText("Stock up");
  await expect(dialog.locator(".riso-deal-verdict p")).toHaveText("41% off the regular price, and it freezes.");
  await dialog.locator("button.riso-deal-detail-other", { hasText: "IGA" }).click();
  await expect(dialog.locator(".riso-deal-detail-name")).toHaveText("Wombat apples, Gala");
  await expect(dialog.locator(".riso-deal-verdict strong")).toHaveText("Buy");
  await expect(dialog.locator(".riso-deal-verdict p")).toHaveText("12% off the regular price.");
  // And back.
  await dialog.locator("button.riso-deal-detail-other", { hasText: "MAXI" }).click();
  await expect(dialog.locator(".riso-deal-detail-name")).toHaveText("Wombat apples");
});

test("Also on sale lists the same product at other stores apart from other products", async ({ page }) => {
  const email = uniqueEmail();
  await signUp(page, email);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const base = { userId: user.id, source: "Flipp", isCurrent: true, category: "protein", unitBasis: "each", matchName: "bacon" };
  await prisma.flyerDeal.createMany({
    data: [
      { ...base, store: "Super C", item: "Maple Leaf bacon, 375 g", price: "$3.99", unitPrice: 3.99 },
      { ...base, store: "Maxi", item: "Maple Leaf bacon, 375 g", price: "$3.49", unitPrice: 3.49 },
      { ...base, store: "Metro", item: "Bacon, 500 g", price: "$5.99", unitPrice: 5.99 },
    ],
  });
  await openFlyers(page);
  await page.getByRole("button", { name: /every store's price$/ }).first().click();
  // Open Super C's product from the card's list of stores.
  await page.locator(".riso-ing-variant", { hasText: "Super C" }).locator(".riso-ing-variant-names").click();
  const dialog = page.getByRole("dialog");
  const same = dialog.locator(".riso-deal-detail-other-list.same .riso-deal-detail-other");
  // Cheapest first, with this one in its place.
  await expect(same).toHaveCount(2);
  await expect(same.nth(0).locator(".riso-deal-detail-other-name")).toHaveText("Maxi");
  await expect(same.nth(0).locator(".riso-deal-detail-other-tag")).toHaveText("13% less");
  await expect(same.nth(1)).toHaveClass(/this/);
  await expect(same.nth(1).locator(".riso-deal-detail-other-here")).toHaveText("YOU'RE HERE");
  // The other bacon is in the smaller list under it.
  const other = dialog.locator(".riso-deal-detail-other-list.other .riso-deal-detail-other");
  await expect(other).toHaveCount(1);
  await expect(other.nth(0).locator(".riso-deal-detail-other-name")).toHaveText("Bacon · 500 g");
  await expect(dialog.locator(".riso-deal-detail-others")).toContainText("OTHER PRODUCTS ON SALE");
});

// Dec 16 2026: Metro's "Free with purchase" rice noodles (a price that can't be
// read, alone in its card) broke the whole Flyers page.
test("a deal whose price can't be read gets its card and the page still opens", async ({ page }) => {
  const email = uniqueEmail();
  await signUp(page, email);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  await seedChickenHistory(user.id);
  await prisma.flyerDeal.create({
    data: {
      userId: user.id, store: "Metro", source: "Metro", category: "pantry",
      item: "NOUILLES AU RIZ HAIKU | RICE NOODLES, 200-300 g", matchName: "rice noodles", price: "Free with purchase",
      unitPrice: null, unitBasis: null, isCurrent: true, createdAt: realNow(),
    },
  });

  await openFlyers(page);
  await expect(page.getByText("Something went wrong")).toHaveCount(0);
  await expect(card(page, "Chicken breast")).toBeVisible();
  await expect(page.locator(".riso-ing-card").filter({ hasText: /rice noodles/i })).toBeVisible();
});
