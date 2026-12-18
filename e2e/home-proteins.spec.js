import { expect, realNow, specNow, test } from "./spec-clock.js";
import { quebecDayIn } from "./quebec-day.js";
import { langSwitch } from "./account-menu.js";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

// Home's Proteins on sale card, Matt's pick B (Dec 13 2026, mockup "Cookbook |
// Protein Deals"): this week's three biggest savings as pictures, a chip for every
// other kind, each kind in the shared Popup (a bottom sheet on a phone) with a
// row per product and its own + List (Undo when taken off), a row opening the
// deal card, and the states the mockup doesn't draw (loading, no data, a failed
// load). The logic itself is unit-tested in lib/proteins.test.js; the recipes link
// and "Can't tell yet" are also in home-redesign.spec.js and polish-e.spec.js.

// A flyer's end day is a Quebec day, so "in N days" is counted from the Quebec day (e2e/quebec-day.js).
const dateIn = (days) => quebecDayIn(days, specNow());

async function signUp(page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.fill('input[type="email"]', `home-proteins+${Date.now()}-${Math.floor(Math.random() * 1e4)}@example.com`);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".tab.active")).toHaveText("Home");
  const me = await (await page.request.get("/api/auth/me")).json();
  return me.user?.id ?? me.id;
}

// A plain gradient standing in for a flyer photo.
const PHOTO =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="120"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f3c6a5"/><stop offset="1" stop-color="#c9774a"/></linearGradient></defs><rect width="200" height="120" fill="url(#g)"/></svg>'
  );

// Four chicken sales, fish and pork (so the three pictures are Chicken, Fish and
// Pork), tofu with nothing to compare (a chip), and a non-protein that must not count.
async function seed(userId) {
  const row = (item, matchName, unitPrice, extra = {}) => ({
    userId, store: "Metro", source: "Metro", category: "protein", item, matchName, price: `$${unitPrice}/lb`,
    unitPrice, unitBasis: "lb", isCurrent: true, createdAt: realNow(), ...extra,
  });
  await prisma.flyerDeal.createMany({
    data: [
      row("Poitrines de poulet désossées | Boneless chicken breasts", "boneless chicken breasts", 4.87, { store: "Super C", regularPrice: 8.49, validUntil: dateIn(1), imageUrl: PHOTO }),
      row("Cuisses de poulet | Chicken thighs", "chicken thighs", 2.49, { store: "Metro", regularPrice: 4.99, validUntil: dateIn(3) }),
      row("Pilons de poulet | Chicken drumsticks", "chicken drumsticks", 1.99, { store: "IGA", regularPrice: 3.49 }),
      row("Poulet entier | Whole chicken", "whole chicken", 2.29, { store: "Maxi", regularPrice: 3.19 }),
      row("Filet de saumon Atlantique | Atlantic salmon fillet", "atlantic salmon fillet", 9.99, { store: "Maxi", regularPrice: 14.99, validUntil: dateIn(0) }),
      row("Longe de porc | Pork loin", "pork loin", 3.49, { store: "Super C", regularPrice: 4.69 }),
      row("Firm tofu", "firm tofu", 2.99, { store: "IGA", price: "$2.99", unitBasis: "each" }),
      row("Bananas", "bananas", 0.69, { category: "produce" }),
    ],
  });
}

// The one answer the Home card asks for (the lite list of this week's deals).
const DEALS_URL = /\/api\/deals\?lite=1/;

const card = (page) => page.locator(".riso-home-proteins");
// Proteins on sale is on Home's second screen: go there (at once, not smoothly) before measuring where a row sits.
async function onScreenTwo(page) {
  await page.evaluate(() => {
    const scroller = document.querySelector(".home-scroller");
    scroller.style.scrollBehavior = "auto";
    scroller.scrollTop = document.querySelector('[data-screen="2"]').offsetTop;
    scroller.style.scrollBehavior = "";
  });
  await expect(card(page)).toBeInViewport();
}
const pick = (page, kind) => card(page).locator(".riso-protein-pick", { has: page.locator(".riso-protein-pick-kicker", { hasText: new RegExp(`^${kind} ·`) }) });
const chip = (page, kind) => card(page).locator(".riso-protein-chip", { has: page.locator(".riso-protein-chip-kind", { hasText: new RegExp(`^${kind}$`) }) });
const sheet = (page, title) => page.getByRole("dialog", { name: title });

test.describe("Proteins on sale on a computer", () => {
  test.use({ viewport: { width: 1280, height: 1000 } });

  test("the three biggest savings as pictures, biggest first with the green shadow; every other kind a chip", async ({ page }) => {
    await seedAndLoad(page);
    await onScreenTwo(page);
    const picks = card(page).locator(".riso-protein-pick");
    await expect(picks).toHaveCount(3);
    await expect(card(page).locator(".riso-protein-pick-kicker")).toHaveText(["Chicken · Metro", "Fish · Maxi", "Pork · Super C"]);
    await expect(picks.first()).toContainText("Chicken thighs");
    await expect(picks.first()).toContainText("$2.49/lb");
    await expect(picks.first().locator(".riso-protein-pick-off")).toHaveText("50% off");
    await expect(picks.first()).toHaveClass(/best/);
    const shadows = await picks.evaluateAll((els) => els.map((e) => getComputedStyle(e).boxShadow));
    expect(shadows[0]).toMatch(/16, 201, 92/); // --riso-green
    for (const s of shadows.slice(1)) expect(s).toBe("none");
    // Three across, one line.
    const ys = await picks.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().y)));
    expect(new Set(ys).size).toBe(1);
    await expect(card(page).locator(".riso-protein-cap").first()).toHaveText("This week's 3 biggest savings");

    // Tofu has nothing to compare: a chip, with its price and its drawn mark (not ⬜).
    await expect(card(page).locator(".riso-protein-chip")).toHaveCount(1);
    await expect(chip(page, "Tofu")).toContainText("from $2.99");
    await expect(chip(page, "Tofu").locator("svg.riso-protein-tofu")).toHaveCount(1);
    await expect(card(page)).not.toContainText("⬜");
  });

  test("a product with a photo shows it; one without gets the striped paper with the kind's emoji", async ({ page }) => {
    await seedAndLoad(page);
    await expect(pick(page, "Chicken").locator(".riso-deal-photo.placeholder")).toHaveText("🍗");
    expect(await pick(page, "Chicken").locator(".riso-deal-photo.placeholder").evaluate((e) => getComputedStyle(e).backgroundImage)).toContain("repeating-linear-gradient");
    expect((await pick(page, "Chicken").locator(".riso-protein-pick-photo").boundingBox()).height).toBeCloseTo(96, 0);
    await pick(page, "Chicken").click();
    const breasts = sheet(page, "Chicken on sale").locator(".riso-protein-product", { hasText: "Chicken breasts" });
    await expect(breasts.locator("img.riso-deal-photo")).toBeVisible();
  });

  test("a picture opens its kind: every product as a row, best buy first, with only the values the flyers give", async ({ page }) => {
    await seedAndLoad(page);
    await pick(page, "Chicken").click();
    const dialog = sheet(page, "Chicken on sale");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "Chicken on sale" })).toBeVisible();
    await expect(dialog).toContainText("4 on sale this week · biggest saving first");
    const rows = dialog.locator(".riso-protein-product");
    await expect(rows).toHaveCount(4);
    await expect(rows.first()).toContainText("Chicken thighs");
    await expect(rows.first().locator(".riso-protein-off")).toHaveText("50% off");
    // Breasts: regular price and ends tomorrow.
    const breasts = rows.filter({ hasText: "Chicken breasts" });
    await expect(breasts.locator(".riso-protein-product-sub")).toHaveText("Reg. $8.49/lb · ends tomorrow");
    // Drumsticks: the flyer has no end date: only the regular price.
    await expect(rows.filter({ hasText: "Chicken drumsticks" }).locator(".riso-protein-product-sub")).toHaveText("Reg. $3.49/lb");
    // Esc closes it.
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    // A product that ends today says so.
    await pick(page, "Fish").click();
    await expect(sheet(page, "Fish on sale").locator(".riso-protein-product-sub")).toContainText("ends today");
  });

  test("+ List, then \"On list\" takes it off with the Undo toast, and Undo puts it back", async ({ page }) => {
    await seedAndLoad(page);
    const count = page.locator(".home-grocery-number");
    const before = Number(await count.textContent());
    await pick(page, "Pork").click();
    const row = sheet(page, "Pork on sale").locator(".riso-protein-product").first();

    await row.getByRole("button", { name: "Add Pork loin to the grocery list" }).click();
    const onList = row.getByRole("button", { name: "Pork loin is on the grocery list. Tap to take it off." });
    await expect(onList).toHaveText("✓ On list");
    await expect(count).toHaveText(String(before + 1));

    await onList.click();
    await expect(row.getByRole("button", { name: "Add Pork loin to the grocery list" })).toHaveText("+ List");
    await expect(count).toHaveText(String(before));
    const toast = page.locator(".riso-toast");
    await expect(toast).toContainText("taken off your grocery list");
    await toast.getByRole("button", { name: "Undo" }).click();
    await expect(onList).toBeVisible();
    await expect(count).toHaveText(String(before + 1));

    // And it is really on the list, with its flyer deal.
    const extras = await (await page.request.get("/api/grocery-extra-items")).json();
    expect(extras.filter((e) => /pork/i.test(e.name))).toHaveLength(1);
  });

  test("two quick taps on + List add it once", async ({ page }) => {
    await seedAndLoad(page);
    await pick(page, "Pork").click();
    const row = sheet(page, "Pork on sale").locator(".riso-protein-product").first();
    await row.locator(".riso-protein-list-btn").dblclick();
    await expect(row.locator(".riso-protein-list-btn")).toHaveText("✓ On list");
    const extras = await (await page.request.get("/api/grocery-extra-items")).json();
    expect(extras.filter((e) => /pork/i.test(e.name))).toHaveLength(1);
  });

  test("tapping a product opens the deal card every sale opens; closing it comes back to the kind", async ({ page }) => {
    await seedAndLoad(page);
    await pick(page, "Chicken").click();
    await sheet(page, "Chicken on sale").locator(".riso-protein-product-open", { hasText: "Chicken drumsticks" }).click();
    const deal = page.locator(".riso-deal-detail");
    await expect(deal).toBeVisible();
    await expect(deal).toContainText("$1.99");
    await expect(sheet(page, "Chicken on sale")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(deal).toHaveCount(0);
    await expect(sheet(page, "Chicken on sale")).toBeVisible();
  });

  test("a kind with a price but nothing to compare it with opens from its chip and shows its prices", async ({ page }) => {
    await seedAndLoad(page);
    await chip(page, "Tofu").click();
    const dialog = sheet(page, "Tofu on sale");
    await expect(dialog).toContainText("1 on a flyer · can't tell yet if it's a good price");
    const rows = dialog.locator(".riso-protein-product");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("Firm tofu");
    await expect(rows.first()).toContainText("$2.99");
    await expect(rows.first().locator(".riso-protein-off")).toHaveCount(0);
    await expect(rows.first().locator(".riso-protein-unsure")).toHaveText("Can't tell yet");
  });

  test("See all in Flyers closes the kind and opens Flyers", async ({ page }) => {
    await seedAndLoad(page);
    await pick(page, "Chicken").click();
    await sheet(page, "Chicken on sale").getByRole("button", { name: "See all in Flyers →" }).click();
    await expect(sheet(page, "Chicken on sale")).toHaveCount(0);
    await expect(page.locator(".tab.active")).toHaveText("Flyers");
  });
});

test.describe("Proteins on sale on a wide screen", () => {
  test.use({ viewport: { width: 1600, height: 1000 } });

  test("beside Makeable now as well, the card is a third of the page: the three pictures fit, nothing cut", async ({ page }) => {
    const userId = await signUp(page);
    await seed(userId);
    // A recipe ready to cook, so Makeable now shows beside it.
    await page.request.post("/api/recipes", { data: { title: "Omelette", ingredients: [{ name: "eggs", quantity: 4, unit: "" }] } });
    await page.request.post("/api/pantry-inventory", { data: { name: "eggs", quantity: 12, location: "fridge", expiresAt: quebecDayIn(30, specNow()) } });
    await page.reload();
    await expect(page.locator(".riso-home-bottom-row.three .riso-home-makeable")).toBeVisible();
    await expect(card(page).locator(".riso-protein-pick")).toHaveCount(3);
    const cardBox = await card(page).boundingBox();
    for (const box of await card(page).locator(".riso-protein-pick").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()))) {
      expect(box.right).toBeLessThanOrEqual(cardBox.x + cardBox.width);
    }
    expect(await fitProblems(page, 1600)).toEqual([]);
  });
});

test.describe("Proteins on sale on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the pictures scroll sideways inside the card, the page doesn't; a kind opens as a bottom sheet of cards, two across, each with its own + List", async ({ page }) => {
    await seedAndLoad(page);
    await onScreenTwo(page);
    const list = card(page).locator(".riso-protein-picks");
    expect(await list.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    const cardBox = await card(page).boundingBox();
    expect(cardBox.x + cardBox.width).toBeLessThanOrEqual(390);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

    await pick(page, "Chicken").click();
    const dialog = sheet(page, "Chicken on sale");
    await expect(dialog).toHaveClass(/riso-sheet/);
    const cards = dialog.locator(".riso-protein-product");
    // Two across: each card is under half the screen and inside it (read as the sheet slides up).
    await expect.poll(() => cards.first().evaluate((el) => { const r = el.getBoundingClientRect(); return r.width < 195 && r.right <= 390; })).toBe(true);
    const add = cards.first().locator(".riso-protein-list-btn");
    await expect(add).toHaveText("+ List");
    expect((await add.boundingBox()).height).toBeGreaterThanOrEqual(40);
    await add.click();
    await expect(add).toHaveText("✓ On list");
  });

  test("in French everything fits: the pictures, the chips, the sheet and the page", async ({ page }) => {
    await seedAndLoad(page);
    await langSwitch(page).getByRole("button", { name: "Français" }).click();
    await expect(card(page).getByRole("heading", { name: "Protéines en rabais" })).toBeVisible();
    await expect(pick(page, "Poulet").locator(".riso-protein-pick-off")).toHaveText("50 % de rabais");
    // The product is named from the French half of the flyer's name.
    await expect(pick(page, "Poulet")).toContainText("Cuisses de poulet");
    await expect(chip(page, "Tofu")).toContainText("dès 2,99");
    expect(await fitProblems(page)).toEqual([]);
    await pick(page, "Poulet").click();
    const dialog = sheet(page, "Poulet en rabais");
    await expect(dialog).toContainText("4 en rabais cette semaine · plus gros rabais en premier");
    await expect(dialog.getByRole("button", { name: "Tout voir dans Circulaires →" })).toBeVisible();
    for (const el of await dialog.locator("button").evaluateAll((els) => els.map((e) => ({ name: e.getAttribute("aria-label") || e.textContent.trim(), cut: e.scrollWidth > e.clientWidth + 1 })))) {
      expect(el.cut, `"${el.name}" cuts its text`).toBe(false);
    }
    await page.screenshot({ path: test.info().outputPath("proteins-phone-fr.png") });
  });
});

test.describe("Proteins on sale: loading, nothing to show and a failed load", () => {
  test.use({ viewport: { width: 1280, height: 1000 } });

  test("while the deals load, quiet grey tiles; then the pictures", async ({ page }) => {
    await signUp(page).then(seed);
    await page.route(DEALS_URL, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });
    // No copy of the last deals kept in this browser yet (lib/dealsStore.js).
    await page.evaluate(() => localStorage.removeItem("mealprep-deals"));
    await page.reload();
    const loading = card(page).getByRole("status", { name: "Loading this week's flyers…" });
    await expect(loading).toBeVisible();
    await expect(loading).toHaveAttribute("aria-busy", "true");
    await expect(loading.locator(".riso-protein-pick.skeleton")).toHaveCount(3);
    await expect(card(page)).not.toContainText("No flyer deals loaded yet.");
    await expect(pick(page, "Chicken")).toBeVisible();
    await expect(loading).toHaveCount(0);
  });

  test("no flyer data at all is one calm line, with the Flyers link still there", async ({ page }) => {
    await signUp(page);
    await page.reload();
    await expect(card(page)).toContainText("No flyer deals loaded yet.");
    await expect(card(page).locator(".riso-protein-pick, .riso-protein-chip")).toHaveCount(0);
    await expect(card(page).getByRole("button", { name: "Flyers →" })).toBeVisible();
  });

  test("flyers with no protein on sale say so", async ({ page }) => {
    const userId = await signUp(page);
    await prisma.flyerDeal.create({
      data: { userId, store: "Metro", source: "Metro", category: "produce", item: "Bananas", matchName: "bananas", price: "$0.69/lb", unitPrice: 0.69, unitBasis: "lb", isCurrent: true, createdAt: realNow() },
    });
    await page.reload();
    await expect(card(page)).toContainText("No proteins on sale this week.");
    await expect(card(page).locator(".riso-protein-pick, .riso-protein-chip")).toHaveCount(0);
  });

  test("a failed load says so and Try again loads them", async ({ page }) => {
    await signUp(page).then(seed);
    let fail = true;
    await page.route(DEALS_URL, (route) => (fail ? route.abort() : route.continue()));
    await page.reload();
    await expect(card(page)).toContainText("Couldn't load this week's flyers.");
    await expect(card(page)).not.toContainText("No flyer deals loaded yet.");
    await expect(card(page).locator(".riso-protein-pick, .riso-protein-chip")).toHaveCount(0);
    fail = false;
    await card(page).getByRole("button", { name: "Try again" }).click();
    await expect(pick(page, "Chicken")).toBeVisible();
    await expect(card(page)).not.toContainText("Couldn't load");
  });

  test("in French the same lines", async ({ page }) => {
    await signUp(page);
    await langSwitch(page).getByRole("button", { name: "Français" }).click();
    await expect(card(page)).toContainText("Aucune aubaine de circulaire chargée pour l'instant.");
    await page.route(DEALS_URL, (route) => route.abort());
    await page.reload();
    await expect(card(page)).toContainText("Impossible de charger les circulaires de la semaine.");
    await expect(card(page).getByRole("button", { name: "Réessayer" })).toBeVisible();
  });
});

async function seedAndLoad(page) {
  const userId = await signUp(page);
  await seed(userId);
  await page.reload();
  await expect(pick(page, "Chicken").or(pick(page, "Poulet"))).toBeVisible();
}

// Whether every button, sticker and price in the card fits its box (the French
// words are the long ones), and the page never scrolls sideways.
function fitProblems(page, width = 390) {
  return page.evaluate((width) => {
    const out = [];
    const root = document.querySelector(".riso-home-proteins");
    const rootBox = root.getBoundingClientRect();
    const scroller = root.querySelector(".riso-protein-picks");
    for (const el of root.querySelectorAll("button, .riso-protein-pick-off, .riso-protein-pick-price, .riso-protein-chip-price")) {
      const r = el.getBoundingClientRect();
      if (!r.width) continue;
      const name = el.getAttribute("aria-label") || el.textContent.trim();
      if (el.scrollWidth > el.clientWidth + 1) out.push(`"${name}" cuts its text`);
      // The pictures may run past the card's edge on a phone: they scroll sideways.
      if (scroller && scroller.scrollWidth > scroller.clientWidth && scroller.contains(el)) continue;
      if (r.left < rootBox.left - 1 || r.right > rootBox.right + 1) out.push(`"${name}" sticks out of the card`);
    }
    if (document.documentElement.scrollWidth > width) out.push("the page scrolls sideways");
    return out;
  }, width);
}
