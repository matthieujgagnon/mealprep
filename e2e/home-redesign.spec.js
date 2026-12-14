import { expect, realNow, specNow, test } from "./spec-clock.js";
import { addInventoryItem, itemForm } from "./inventory-form.js";
import { saveRecipe } from "./recipe-form.js";
import { PrismaClient } from "@prisma/client";
import { quebecDayIn } from "./quebec-day.js";

const prisma = new PrismaClient();

// A real (uploaded-flyer) deal for the signed-in user - sample deals never
// count as "on sale" outside the Flyers page.
async function seedRealDeal(page) {
  const me = await (await page.request.get("/api/auth/me")).json();
  const userId = me.user?.id ?? me.id;
  await prisma.flyerDeal.create({
    data: {
      userId, store: "Metro", source: "Metro", category: "meat",
      item: "Boneless chicken breast", matchName: "boneless chicken breast", price: "$4.99/lb",
      unitPrice: 4.99, unitBasis: "lb", regularPrice: 7.99, isCurrent: true, createdAt: realNow(),
    },
  });
  await page.reload();
}

// Covers pieces specific to the Home redesign: the "N of your recipes use
// X" sale-deal link, and the Riso Poster "Makeable now" row (its own plain
// row design, not the shared dark .meal-card — see makeable-vapor.spec.js's
// header comment for the same precedent on the Makeable tab). Home's old
// light/dark toggle was removed when Home moved to the Riso Poster design:
// design_handoff_riso/README.md's fidelity note says light ("paper") is the
// only mode designed so far ("black paper" dark mode is future work), so
// there's currently nothing for a toggle to switch to.

function uniqueEmail() {
  return `home-redesign+${Date.now()}-${Math.floor(Math.random() * 10000)}@example.com`;
}

async function signUp(page, email) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".tab.active")).toBeVisible(); // signed in (the name may be inside the account menu)
}

test("Makeable now counts what's ready and lists it with a ready tag", async ({ page }) => {
  await signUp(page, uniqueEmail());

  await page.getByRole("button", { name: "Recipes", exact: true }).click();
  await page.getByRole("button", { name: "+ New recipe" }).click();
  await page.fill('input[placeholder="Grandma\'s lasagna"]', "Home Redesign Test Dish");
  await page.fill('input[aria-label="LEFTOVERS KEEP"]', "2");
  await page.fill('input[aria-label="Ingredient"]', "test ingredient");
  await page.fill('input[aria-label="Quantity"]', "1");
  await page.fill('textarea[placeholder="Describe this step"]', "Combine and serve.");
  await saveRecipe(page);

  await page.getByRole("button", { name: "Inventory", exact: true }).click();
  await addInventoryItem(page, "test ingredient");

  await page.getByRole("button", { name: "Home", exact: true }).click();
  // Makeable now is just the count and a link to Makeable (the one-tap add
  // lives on the Makeable screen).
  const card = page.locator(".riso-home-makeable");
  await expect(card.locator(".riso-home-makeable-num")).toHaveText("1");
  await expect(card).toContainText("ready to cook now");
  await expect(card.locator(".riso-nearly-row")).toHaveCount(0);
  await card.getByRole("button", { name: "All →" }).click();
  await expect(page.locator(".tab.active")).toHaveText("Makeable");
});

test("an open protein links to your recipes that use it, and that opens Recipes filtered to it", async ({ page }) => {
  await signUp(page, uniqueEmail());
  await seedRealDeal(page);

  await page.getByRole("button", { name: "Recipes", exact: true }).click();
  await page.getByRole("button", { name: "+ New recipe" }).click();
  await page.fill('input[placeholder="Grandma\'s lasagna"]', "Home Redesign Chicken Dish");
  await page.fill('input[aria-label="LEFTOVERS KEEP"]', "2");
  await page.fill('input[aria-label="Ingredient"]', "chicken breast");
  await page.fill('input[aria-label="Quantity"]', "1");
  await page.fill('textarea[placeholder="Describe this step"]', "Grill until done.");
  await saveRecipe(page);

  await page.getByRole("button", { name: "Home", exact: true }).click();
  await page.waitForTimeout(400);

  // The seeded deal is "Boneless chicken breast": opening Chicken ends with
  // a link saying how many recipes use it.
  await page.getByRole("button", { name: /^Chicken:/ }).click();
  const link = page.getByRole("dialog", { name: "Chicken on sale" }).locator(".riso-protein-link").first();
  await expect(link).toHaveText("See your recipe with chicken →");

  await link.click();
  await expect(page.locator(".tab.active")).toHaveText("Recipes");
  await expect(page.getByText("Home Redesign Chicken Dish")).toBeVisible();
  await expect(page.getByRole("button", { name: /^PROTEIN/ })).toContainText("Chicken");
  await expect(page.locator(".riso-recipes-searchbar input")).toHaveValue("");
});

test("Home shows the proteins on sale this week: the biggest savings as pictures, the rest as chips, and opens a kind", async ({ page }) => {
  // Pictures: the best buy of each kind with a real sale, biggest saving first.
  // A kind on a flyer with nothing to compare is a chip. A kind with nothing
  // this week isn't shown.
  await signUp(page, uniqueEmail());
  const me = await (await page.request.get("/api/auth/me")).json();
  const userId = me.user?.id ?? me.id;
  const row = (item, matchName, unitPrice, extra = {}) => ({
    userId, store: "Metro", source: "Metro", category: "protein", item, matchName, price: `$${unitPrice}/lb`,
    unitPrice, unitBasis: "lb", isCurrent: true, createdAt: realNow(), ...extra,
  });
  await prisma.flyerDeal.createMany({
    data: [
      row("POITRINES DE POULET FRAIS DÉSOSSÉES", "fresh boneless chicken breasts", 4.87, { store: "Super C", regularPrice: 8.49 }),
      row("FRESH CHICKEN LEGS", "fresh chicken legs", 1.97, { regularPrice: 2.49 }),
      // A pie and a points offer aren't chicken on sale.
      row("PÂTÉ AU POULET IRRÉSISTIBLE, 1,2 kg", "chicken pie", 1.13, { regularPrice: 4.99 }),
      { ...row("Poulet entier", "whole chicken", 1), unitPrice: null, unitBasis: null, price: "Points offer" },
      row("BŒUF HACHÉ MAIGRE", "lean ground beef", 5.97),
      row("filet de saumon Atlantique frais | fresh Atlantic salmon fillet", "fresh atlantic salmon fillet", 9.99, { regularPrice: 13.99 }),
    ],
  });
  await page.reload();

  const block = page.locator(".riso-home-proteins");
  await expect(block.getByRole("heading", { name: "Proteins on sale" })).toBeVisible();
  await expect(block.locator(".riso-protein-pick-kicker")).toHaveText(["Chicken · Super C", "Fish · Metro"]);
  const chicken = block.locator(".riso-protein-pick").first();
  await expect(chicken).toContainText("$4.87/lb");
  await expect(chicken.locator(".riso-protein-pick-off")).toHaveText("43% off");
  await expect(chicken).toHaveClass(/best/);
  await expect(block).not.toContainText("pie");
  // Nothing to compare ground beef with: a chip, and it still opens onto its price.
  const beef = block.getByRole("button", { name: /^Beef:/ });
  await expect(beef).toContainText("from $5.97/lb");
  for (const kind of ["Pork", "Seafood", "Turkey", "Lamb", "Tofu"]) {
    await expect(block.getByRole("button", { name: new RegExp(`^${kind}:`) })).toHaveCount(0);
  }
  await beef.click();
  const beefSheet = page.getByRole("dialog", { name: "Beef on sale" });
  await expect(beefSheet.locator(".riso-protein-product")).toHaveCount(1);
  await expect(beefSheet.locator(".riso-protein-product").first()).toContainText("$5.97");
  await expect(beefSheet.locator(".riso-protein-unsure")).toHaveText("Can't tell yet");
  await page.keyboard.press("Escape");
  await expect(beefSheet).toHaveCount(0);

  // Opening Chicken lists its real sales only, best buy first.
  await chicken.click();
  const sheet = page.getByRole("dialog", { name: "Chicken on sale" });
  const products = sheet.locator(".riso-protein-product");
  await expect(products).toHaveCount(2);
  await expect(products.first()).toContainText("Chicken breasts");
  await expect(products.first()).toContainText("Super C");
  await expect(products.first().locator(".riso-protein-off")).toHaveText("43% off");
  await expect(products.first().locator(".riso-protein-product-sub")).toHaveText("Reg. $8.49/lb");
  await expect(products.nth(1)).toContainText("Chicken legs");

  // + List puts the product on the grocery list, and the row says so;
  // tapping "On list" takes it off again (with the Undo toast).
  const listBtn = products.first().locator(".riso-protein-list-btn");
  await listBtn.click();
  await expect(listBtn).toHaveText("✓ On list");
  await listBtn.click();
  await expect(listBtn).toHaveText("+ List");
  await expect(page.getByText("Chicken breasts taken off your grocery list")).toBeVisible();
  await listBtn.click();
  await expect(listBtn).toHaveText("✓ On list");

  // Tapping outside closes it.
  await page.locator(".riso-popup-overlay").click({ position: { x: 5, y: 5 } });
  await expect(sheet).toHaveCount(0);

  await page.getByRole("button", { name: "Grocery", exact: true }).click();
  await expect(page.getByText("Chicken breasts", { exact: true }).first()).toBeVisible();
});

test("a product's deal card goes to that deal in Flyers, and its list button takes an added product off the list", async ({ page }) => {
  await signUp(page, uniqueEmail());
  await seedRealDeal(page);
  const block = page.locator(".riso-home-proteins");
  await block.getByRole("button", { name: /^Chicken:/ }).click();
  await page.getByRole("dialog", { name: "Chicken on sale" }).locator(".riso-protein-product-open").first().click();
  await page.locator(".riso-deal-detail").getByRole("button", { name: "See in Flyers →" }).click();

  await expect(page.locator(".tab.active")).toHaveText("Flyers");
  const card = page.getByRole("dialog");
  await expect(card).toBeVisible();
  await expect(card).toContainText("Boneless chicken breast");
  // Closing it and coming back to Flyers later doesn't reopen it.
  await card.getByRole("button", { name: /close/i }).first().click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await page.getByRole("button", { name: "Flyers", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Add a product from its deal card, check the grocery card counts it, then take it off.
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await block.getByRole("button", { name: /^Chicken:/ }).click();
  await page.getByRole("dialog", { name: "Chicken on sale" }).locator(".riso-protein-product-open").first().click();
  const deal = page.locator(".riso-deal-detail");
  const count = page.locator(".home-grocery-number");
  const before = Number(await count.textContent());
  await deal.getByRole("button", { name: "+ Add to grocery list" }).click();
  await expect(count).toHaveText(String(before + 1));
  await deal.getByRole("button", { name: "✓ On your grocery list" }).click();
  await expect(deal.getByRole("button", { name: "+ Add to grocery list" })).toBeVisible();
  await expect(count).toHaveText(String(before));
});

test("Use it up finds recipes for those items; Makeable now counts the ones one or two items away", async ({ page }) => {
  await signUp(page, uniqueEmail());
  const soon = quebecDayIn(2, specNow()); // a Quebec day, like a use-by date the Inventory form saves
  for (const name of ["parsley", "cucumber", "chickpeas"]) {
    await page.request.post("/api/pantry-inventory", { data: { name, location: "fridge", expiresAt: soon } });
  }
  for (const r of [
    { title: "Tzatziki chickpea salad", ingredients: [{ name: "chickpeas" }, { name: "cucumber" }, { name: "dill" }] },
    { title: "Parsley pesto", ingredients: [{ name: "parsley" }, { name: "pine nuts" }] },
    { title: "Toast", ingredients: [{ name: "bread" }] },
  ]) {
    await page.request.post("/api/recipes", { data: r });
  }
  await page.reload();

  const useUp = page.locator(".riso-home-useup");
  await expect(useUp.locator(".riso-useup-row")).toHaveCount(3);
  await expect(useUp).toContainText("1 recipe uses two or more of these.");
  await useUp.getByRole("button", { name: "Cook with these →" }).click();
  await expect(page.getByRole("heading", { name: "Your recipes." })).toBeVisible();
  await expect(page.locator(".rpc-title")).toHaveCount(2);
  await expect(page.locator(".rpc", { hasText: "Parsley pesto" })).toBeVisible();
  await expect(page.locator(".rpc", { hasText: "Toast" })).toHaveCount(0);

  await page.getByRole("button", { name: "Home", exact: true }).click();
  const makeable = page.locator(".riso-home-makeable");
  await expect(makeable.locator(".riso-home-makeable-num")).toHaveText("0");
  await expect(makeable).toContainText("2 are one or two items away");
  await makeable.getByRole("button", { name: "All →" }).click();
  await expect(page.locator(".tab.active")).toHaveText("Makeable");
});
