import { expect, realNow, test, thisMonday, todayIndex } from "./spec-clock.js";
import { PrismaClient } from "@prisma/client";

// Grocery's Compare stores view: what's left to buy priced at every store,
// one card per store, the same rows in the same order, cheapest store first.
// Deals are seeded straight into the database (flyer imports need services
// the tests can't reach), like flyers-riso.spec.js.

const prisma = new PrismaClient();

test.use({ viewport: { width: 1280, height: 1000 } });

async function signUp(page) {
  const email = `grocery-compare+${Date.now()}-${Math.floor(Math.random() * 1e4)}@example.com`;
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".tab.active")).toHaveText("Home");
  return email;
}

const weeksAgo = (n) => realNow(-n * 7 * 24 * 60 * 60 * 1000);
const store = (page, name) => page.locator(".riso-compare-store").filter({ has: page.locator(".riso-compare-name", { hasText: name }) });

test("Compare stores lines the list up at every store, cheapest store first", async ({ page }) => {
  const email = await signUp(page);
  const user = await prisma.user.findUnique({ where: { email } });
  const base = { userId: user.id, source: "Flipp", category: "meat" };
  await prisma.flyerDeal.createMany({
    data: [
      { ...base, store: "Maxi", item: "Chicken breast", matchName: "chicken breast", price: "$3.99/lb", unitPrice: 3.99, unitBasis: "lb", isCurrent: true },
      { ...base, store: "IGA", item: "Eggs, 12", matchName: "eggs", category: "dairy", price: "$4.29", unitPrice: 4.29, unitBasis: "each", isCurrent: true },
      { ...base, store: "IGA", item: "Chicken breast", matchName: "chicken breast", price: "$5.49/lb", unitPrice: 5.49, unitBasis: "lb", isCurrent: false, createdAt: weeksAgo(3) },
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
  // Compare has no tab: "See every store", in Cost and savings under the list, opens it.
  await page.getByRole("button", { name: "See every store ›" }).click();

  // Both stores, the one pricing everything first, outlined as the cheapest.
  await expect(page.locator(".riso-compare-name")).toHaveText(["IGA", "Maxi"]);
  await expect(store(page, "IGA")).toHaveClass(/best/);
  await expect(store(page, "IGA").locator(".riso-compare-pill")).toHaveText("CHEAPEST");

  // The same items in the same order in each card.
  for (const name of ["IGA", "Maxi"]) {
    await expect(store(page, name).locator(".riso-compare-text b")).toHaveText(["Chicken breast", "Egg"]);
  }
  // Chicken: 500 g at $3.99/lb on sale at Maxi ($4.40, the cheapest, green),
  // the last flyer price at IGA ($5.49/lb, 3 weeks ago: $6.05).
  const maxiChicken = store(page, "Maxi").locator(".riso-compare-price").first();
  await expect(maxiChicken).toHaveClass(/sale/);
  await expect(maxiChicken).toHaveClass(/low/);
  await expect(maxiChicken.locator("b")).toHaveText("$4.40");
  await expect(maxiChicken.locator("small")).toHaveText("$0.88/100 g");
  const igaChicken = store(page, "IGA").locator(".riso-compare-price").first();
  await expect(igaChicken.locator("b")).toHaveText("$6.05");
  await expect(igaChicken).not.toHaveClass(/sale|low/);
  await igaChicken.click();
  await expect(igaChicken.locator("small")).toHaveText(/^Flyer price on /);

  // Eggs: no price at Maxi yet, and its total says so.
  await expect(store(page, "Maxi").locator(".riso-compare-price.none")).toHaveCount(1);
  await expect(store(page, "Maxi").locator(".riso-compare-foot")).toContainText("1 of 2 priced");
  await expect(store(page, "IGA").locator(".riso-compare-foot")).toContainText("2 items");
  await expect(store(page, "IGA").locator(".riso-compare-foot b")).toHaveText("$10.34");

  // Every row is the same height in every card, so items line up.
  const tops = async (name) => store(page, name).locator(".riso-compare-row").evaluateAll((rows) => rows.map((r) => Math.round(r.getBoundingClientRect().top)));
  expect(await tops("IGA")).toEqual(await tops("Maxi"));
});

test("Flyers has the same comparison under Compare my list, with the list's cost at the cheapest store", async ({ page }) => {
  const email = await signUp(page);
  const user = await prisma.user.findUnique({ where: { email } });
  const base = { userId: user.id, source: "Flipp", category: "meat", isCurrent: true };
  await prisma.flyerDeal.createMany({
    data: [
      { ...base, store: "Maxi", item: "Chicken breast", matchName: "chicken breast", price: "$3.99/lb", unitPrice: 3.99, unitBasis: "lb" },
      { ...base, store: "IGA", item: "Chicken breast", matchName: "chicken breast", price: "$5.49/lb", unitPrice: 5.49, unitBasis: "lb" },
    ],
  });
  const recipe = await (
    await page.request.post("/api/recipes", { data: { title: "Chicken", baseServings: 2, ingredients: [{ name: "chicken breast", quantity: 500, unit: "g" }] } })
  ).json();
  await page.request.post("/api/planner", { data: { recipeId: recipe.id, weekStart: thisMonday(), dayOfWeek: todayIndex(), mealType: "dinner" } });
  await page.reload();
  await page.getByRole("button", { name: "Flyers", exact: true }).click();

  await page.getByRole("button", { name: "Compare my list" }).click();
  await expect(page.getByRole("button", { name: "Compare my list" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".riso-compare-name")).toHaveText(["Maxi", "IGA"]);
  await expect(store(page, "Maxi").locator(".riso-compare-foot b")).toHaveText("$4.40");

  // Tapping an item opens that store's deal card; the other store is one tap away.
  if (process.env.COMPARE_SHOTS) await page.locator(".riso-compare-stores").screenshot({ path: `${process.env.COMPARE_SHOTS}/compare-rows.png` });
  await store(page, "Maxi").getByRole("button", { name: /^Open the deal card for .* at Maxi$/ }).click();
  const card = page.locator(".riso-deal-detail");
  await expect(card).toBeVisible();
  await expect(card).toContainText("Maxi");
  if (process.env.COMPARE_SHOTS) await page.screenshot({ path: `${process.env.COMPARE_SHOTS}/compare-deal-card.png` });
  await card.locator(".riso-deal-detail-close").click();
  await expect(card).toHaveCount(0);

  // The view is remembered on this device.
  await page.reload();
  await page.getByRole("button", { name: "Flyers", exact: true }).click();
  await expect(page.locator(".riso-compare-store")).toHaveCount(2);
});
