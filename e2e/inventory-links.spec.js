import fs from "node:fs";
import path from "node:path";
import { expect, mondayAfter, test, thisMonday, todayIndex } from "./spec-clock.js";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { openHelp } from "./account-menu.js";
import { itemForm } from "./inventory-form.js";

// The names taught to the matcher and its better rules for names it used to miss
// (lib/inventoryMatch.js, lib/inventoryLinks.js). The « Je l'ai comme… » / "I have it as…"
// link that taught them was taken out (Matt, Dec 21 2026):
//   - the recipe says "rice vinegar" and Inventory has "Rice wine vinegar": the line is
//     blue and the Grocery list leaves it under Already at home;
//   - the recipe card's drawer and the Grocery rows have no "I have it as…", for the admin too;
//   - a name taught before ("tamari" counts as "Soy sauce") still counts, adds nothing to
//     Inventory, and its × (Also counts as, in the Inventory item pop-up) or Remove (in a blue
//     row's drawer) takes it away, with an Undo that teaches it again;
//   - they are for admins only: a tester (an account not in ADMIN_EMAILS) sees none of it, nor
//     the Help about it, and the server answers 403 to teaching or removing a link and an empty
//     list to reading them. The admin account here is made in the database (playwright.config.js
//     lists it), the same way as e2e/admin.spec.js.
// Set SHOTS_DIR to also save the screenshots of the four pieces there.

const prisma = new PrismaClient();
const ADMIN = "e2e-links-admin@example.com";
const PASSWORD = "adminpass123";

// One admin account is shared, so these tests run one after the other, each on a fresh copy of it.
test.describe.configure({ mode: "serial" });
test.afterAll(async () => {
  await prisma.$disconnect();
});

const TITLE = "Crispy Wonton Chicken Salad";
const INGREDIENTS = ["boneless skinless chicken breasts", "wonton wrappers", "rice vinegar", "low sodium soy sauce", "tamari", "sesame oil"];
const INVENTORY = ["Rice wine vinegar", "Soy sauce", "Chicken breast", "Toasted sesame oil"];

// The signed-in account: the admin by default (a new copy of the account each time, so nothing
// of an earlier test is left), or `admin: false` for a tester who signs up like anyone else.
async function setup(page, { lang = "en", admin = true } = {}) {
  const words = lang === "fr" ? { signUp: "S'inscrire", create: "Créer un compte", home: "Accueil" } : { signUp: "Sign up", create: "Create account", home: "Home" };
  await page.goto("/");
  if (admin) {
    await prisma.user.deleteMany({ where: { email: ADMIN } });
    await prisma.user.create({ data: { email: ADMIN, passwordHash: await bcrypt.hash(PASSWORD, 10), locale: lang } });
    await page.fill('input[type="email"]', ADMIN);
    await page.fill('input[type="password"]', PASSWORD);
    await page.locator('input[type="password"]').press("Enter");
  } else {
    await page.getByRole("button", { name: words.signUp }).click();
    await page.fill('input[type="email"]', `links+${Date.now()}-${Math.floor(Math.random() * 1e4)}@example.com`);
    await page.fill('input[type="password"]', "testpass123");
    await page.getByRole("button", { name: words.create }).click();
  }
  await expect(page.locator(".tab.active")).toHaveText(words.home);
  const recipe = await (
    await page.request.post("/api/recipes", {
      data: { title: TITLE, mealSlot: "dinner", baseServings: 2, instructions: ["Fry the wontons.", "Toss it all."], ingredients: INGREDIENTS.map((name) => ({ name })) },
    })
  ).json();
  // Next week, so its meal is always ahead and on the Grocery list.
  await page.request.post("/api/planner", { data: { recipeId: recipe.id, weekStart: mondayAfter(1), dayOfWeek: 0, mealType: "dinner" } });
  for (const name of INVENTORY) await page.request.post("/api/pantry-inventory", { data: { name, location: "pantry" } });
  await page.reload();
  return recipe;
}

const L = {
  en: { recipes: "Recipes", grocery: "Grocery", inventory: "Inventory", planner: "Planner", haveAs: "I have it as…", alsoCounts: "Also counts as:", gotIt: "Got it" },
  fr: { recipes: "Recettes", grocery: "Épicerie", inventory: "Inventaire", planner: "Planificateur", haveAs: "Je l'ai comme…", alsoCounts: "Compte aussi comme :", gotIt: "Compris" },
};
const tab = (page, name) => page.getByRole("button", { name, exact: true }).first();

async function openCard(page, lang = "en") {
  await tab(page, L[lang].recipes).click();
  await page.locator(".rpc-title", { hasText: TITLE }).first().click();
  const card = page.getByRole("dialog", { name: TITLE });
  await expect(card).toBeVisible();
  return card;
}

const buyRow = (card, name) => card.locator(".riso-rc-buy", { hasText: name });
const haveRow = (card, name) => card.locator(".riso-rc-have", { hasText: name });
const inventoryCount = async (page) => (await (await page.request.get("/api/pantry-inventory")).json()).length;
const links = async (page) => (await (await page.request.get("/api/inventory-links")).json());

async function noSidewaysScroll(page, within) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
  const cramped = await within.evaluate((box, width) =>
    [...box.querySelectorAll("button, h2, p, input")]
      .filter((e) => e.offsetParent && (e.getBoundingClientRect().right > width + 1 || e.getBoundingClientRect().left < -1))
      .map((e) => `${e.className || e.tagName}: ${(e.textContent || "").trim().slice(0, 40)}`),
  page.viewportSize().width);
  expect(cramped).toEqual([]);
}

let shot = 0;
async function save(page, locator, name) {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  await (locator || page).screenshot({ path: path.join(dir, `${name}.png`) });
  shot++;
}

test.describe("on a computer, in English", () => {
  test.use({ viewport: { width: 1280, height: 1000 } });

  test("the recipe's rice vinegar is the Rice wine vinegar in Inventory: blue on the card, and at home on Grocery", async ({ page }) => {
    await setup(page);
    const card = await openCard(page);
    // The rules, not a link: all four are in Inventory, and the card says nothing about a link.
    await expect(card.locator(".riso-rc-have-head")).toContainText("In your Inventory · 4");
    for (const name of ["Rice vinegar", "Low sodium soy sauce", "Boneless skinless chicken breasts", "Sesame oil"]) await expect(haveRow(card, name)).toHaveCount(1);
    await expect(buyRow(card, "Rice vinegar")).toHaveCount(0);
    await expect(card.locator(".riso-rc-buy")).toHaveText([/Wonton wrappers/, /Tamari/]);
    await haveRow(card, "Rice vinegar").locator(".riso-rc-have-line").click();
    await expect(haveRow(card, "Rice vinegar").locator(".riso-rc-because")).toHaveCount(0);
    await page.keyboard.press("Escape");

    await tab(page, L.en.grocery).click();
    await page.getByRole("button", { name: L.en.gotIt }).click();
    await expect(page.locator(".riso-row-name")).toHaveText(["Tamari", "Wonton wrapper"]);
    const strip = page.locator(".riso-grocery-athome");
    // On a computer the blue Already at home card is open to begin with.
    await expect(strip.locator(".riso-removed-name")).toContainText(["Boneless skinless chicken breast", "Low sodium soy sauce", "Rice vinegar", "Sesame oil"]);
  });

  test("« I have it as… » is gone for the admin too: not in the recipe card's drawer, not on a Grocery row", async ({ page }) => {
    await setup(page);
    const card = await openCard(page);
    await buyRow(card, "Tamari").locator(".riso-rc-buy-main").click();
    const drawer = buyRow(card, "Tamari").locator(".riso-rc-drawer");
    await expect(drawer.getByRole("button", { name: "I have it", exact: true })).toBeVisible();
    await expect(drawer.getByRole("button", { name: L.en.haveAs })).toHaveCount(0);
    await expect(card).not.toContainText(L.en.haveAs);
    await save(page, card, "desktop-en-1-recipe-card");
    await page.keyboard.press("Escape");

    await tab(page, L.en.grocery).click();
    await page.getByRole("button", { name: L.en.gotIt }).click();
    await expect(page.locator(".riso-row-name")).toHaveText(["Tamari", "Wonton wrapper"]);
    await expect(page.getByRole("button", { name: /I have it as/ })).toHaveCount(0);
    await expect(page.locator(".riso-grocery")).not.toContainText(L.en.haveAs);
    await save(page, null, "desktop-en-2-grocery");
  });

  test("a name taught before still counts, adds nothing to Inventory, and × in the item pop-up removes it with Undo", async ({ page }) => {
    await setup(page);
    const before = await inventoryCount(page);
    expect((await page.request.post("/api/inventory-links", { data: { recipeName: "Tamari", itemName: "Soy sauce" } })).ok()).toBe(true);
    await page.reload();
    const card = await openCard(page);
    await expect(buyRow(card, "Tamari")).toHaveCount(0);
    await expect(card.locator(".riso-rc-have-head")).toContainText("In your Inventory · 5");
    await haveRow(card, "Tamari").locator(".riso-rc-have-line").click();
    await expect(haveRow(card, "Tamari").locator(".riso-rc-because")).toContainText("Counts because you said Soy sauce counts as Tamari.");
    expect(await inventoryCount(page)).toBe(before);
    await page.keyboard.press("Escape");

    await tab(page, L.en.inventory).click();
    await page.getByText("Soy sauce", { exact: true }).first().click();
    const form = page.getByRole("dialog").filter({ hasText: L.en.alsoCounts });
    await expect(form.locator(".riso-itemform-also .riso-linkchip")).toHaveText(["Tamari×"]);
    await form.getByRole("button", { name: "Stop counting Soy sauce as Tamari" }).click();
    await expect(page.locator(".riso-toast")).toContainText("Soy sauce no longer counts as Tamari");
    await expect(form.locator(".riso-itemform-also")).toHaveCount(0);
    await expect.poll(async () => (await links(page)).length).toBe(0);
    // Undo teaches it again.
    await page.locator(".riso-toast").getByRole("button", { name: "Undo" }).click();
    await expect.poll(async () => (await links(page)).length).toBe(1);
    await page.keyboard.press("Escape");
    const again = await openCard(page);
    await expect(haveRow(again, "Tamari")).toHaveCount(1);
  });

  test("Remove in a blue row's drawer takes a taught name away, and Undo puts it back", async ({ page }) => {
    await setup(page);
    await page.request.post("/api/inventory-links", { data: { recipeName: "Tamari", itemName: "Soy sauce" } });
    await page.reload();
    const card = await openCard(page);
    await haveRow(card, "Tamari").locator(".riso-rc-have-line").click();
    await haveRow(card, "Tamari").getByRole("button", { name: "Remove", exact: true }).click();
    await expect(page.locator(".riso-toast")).toContainText("Soy sauce no longer counts as Tamari");
    await expect(buyRow(card, "Tamari")).toHaveCount(1);
    await expect.poll(async () => (await links(page)).length).toBe(0);
    await page.locator(".riso-toast").getByRole("button", { name: "Undo" }).click();
    await expect(haveRow(card, "Tamari")).toHaveCount(1);
    await expect.poll(async () => (await links(page)).length).toBe(1);
  });
});

test.describe("the admin's Help", () => {
  test.use({ viewport: { width: 1280, height: 1000 } });

  test("no longer names « I have it as… », and still explains the taught names", async ({ page }) => {
    await setup(page);
    await openHelp(page);
    const help = page.locator(".riso-help");
    await expect(help).not.toContainText(L.en.haveAs);
    await expect(help.locator("#help-recipeCard")).toContainText("Remove takes the link away");
    await expect(help.locator("#help-inventory")).toContainText("Also counts as lists the recipe names you taught it");
    await expect(help.locator(".riso-help-copy-body", { hasText: "I have it as…" })).toHaveCount(0);
  });
});

test.describe("on a phone, in French", () => {
  test.use({ locale: "fr-CA", viewport: { width: 390, height: 844 } });

  test("the recipe card's drawer and the Grocery row have no « Je l'ai comme… », and fit at 390px", async ({ page }) => {
    await setup(page, { lang: "fr" });
    const card = await openCard(page, "fr");
    await buyRow(card, "Tamari").locator(".riso-rc-buy-main").click();
    const drawer = buyRow(card, "Tamari").locator(".riso-rc-drawer");
    await expect(drawer.getByRole("button", { name: "J'en ai", exact: true })).toBeVisible();
    await expect(drawer.getByRole("button", { name: L.fr.haveAs })).toHaveCount(0);
    await noSidewaysScroll(page, drawer);
    await save(page, null, "phone-fr-1-recipe-card");
    await page.keyboard.press("Escape");

    await tab(page, L.fr.grocery).click();
    await page.getByRole("button", { name: L.fr.gotIt }).click();
    await expect(page.getByRole("button", { name: /je l.ai comme/i })).toHaveCount(0);
    await noSidewaysScroll(page, page.locator(".riso-grocery"));
    await save(page, null, "phone-fr-2-grocery");
  });
});

test.describe("on the narrowest screen that has the planned-meal card's chips, in French", () => {
  // Under 768px the Planner uses the phone's inline card; from 768px the card beside the slot.
  test.use({ locale: "fr-CA", viewport: { width: 768, height: 1000 } });

  test("the To-buy pills fit with no sideways scroll, and have no ≈ button", async ({ page }) => {
    const recipe = await setup(page, { lang: "fr" });
    const day = todayIndex();
    await page.request.post("/api/planner", { data: { recipeId: recipe.id, weekStart: thisMonday(), dayOfWeek: day, mealType: "dinner" } });
    await page.reload();
    await tab(page, L.fr.planner).click();
    await page.locator(".riso-planner-cell").nth(2 * 7 + day).locator(".riso-planner-card").click();
    const planned = page.getByRole("dialog", { name: TITLE });
    // The ingredient pills are folded under the card's one line: unfold them.
    await planned.locator(".riso-plannedcard-summary").click();
    await expect(planned.locator(".ing-marks-buy-pill")).toHaveCount(2);
    await expect(planned.locator(".ing-marks-haveas")).toHaveCount(0);
    await noSidewaysScroll(page, planned);
    await save(page, planned, "narrow-fr-2-pills");
  });
});

// The taught names are for admins only. A tester is any account that is not
// in ADMIN_EMAILS: signed up like anyone else.
const TAMARI_LINK = { id: "link-1", recipeName: "tamari", itemName: "soy sauce", recipeLabel: "Tamari", itemLabel: "Soy sauce" };

// Even if the server did hand a tester a link, the app offers nothing about it. (The matcher
// reads whatever links it is given, so Tamari is blue here; only the entry points are gone.)
async function serverHandsOverALink(page) {
  await page.route("**/api/inventory-links", (route) => (route.request().method() === "GET" ? route.fulfill({ json: [TAMARI_LINK] }) : route.continue()));
}

test.describe("a tester, on a computer, in English", () => {
  test.use({ viewport: { width: 1280, height: 1000 } });

  test("sees none of it: the recipe card, the Planner chip, the Grocery row and the item pop-up", async ({ page }) => {
    await serverHandsOverALink(page);
    await setup(page, { admin: false });

    // Recipe card: "I have it" stays, "I have it as…" is gone, and a blue row doesn't say "Counts because you said…".
    const card = await openCard(page);
    await expect(buyRow(card, "Wonton wrappers")).toHaveCount(1);
    await expect(haveRow(card, "Tamari")).toHaveCount(1);
    await buyRow(card, "Wonton wrappers").locator(".riso-rc-buy-main").click();
    const drawer = buyRow(card, "Wonton wrappers").locator(".riso-rc-drawer");
    await expect(drawer.getByRole("button", { name: "I have it", exact: true })).toBeVisible();
    await expect(drawer.getByRole("button", { name: L.en.haveAs })).toHaveCount(0);
    await haveRow(card, "Tamari").locator(".riso-rc-have-line").click();
    await expect(haveRow(card, "Tamari").locator(".riso-rc-drawer")).toBeVisible();
    await expect(haveRow(card, "Tamari").locator(".riso-rc-because")).toHaveCount(0);
    await expect(card).not.toContainText("Counts because you said");
    await page.keyboard.press("Escape");

    // Grocery: the row for what is still to buy has no link.
    await tab(page, L.en.grocery).click();
    await page.getByRole("button", { name: L.en.gotIt }).click();
    await expect(page.locator(".riso-row-name")).toHaveText(["Wonton wrapper"]);
    await expect(page.locator(".riso-row-haveas")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /I have it as/ })).toHaveCount(0);

    // Planner: the planned meal's To-buy chip has no ≈ button.
    const recipeId = (await (await page.request.get("/api/recipes")).json())[0].id;
    const day = todayIndex();
    await page.request.post("/api/planner", { data: { recipeId, weekStart: thisMonday(), dayOfWeek: day, mealType: "dinner" } });
    await page.reload();
    await tab(page, L.en.planner).click();
    await page.locator(".riso-planner-cell").nth(2 * 7 + day).locator(".riso-planner-card").click();
    const planned = page.getByRole("dialog", { name: TITLE });
    // The ingredient pills are folded under the card's one line: unfold them.
    await planned.locator(".riso-plannedcard-summary").click();
    await expect(planned.locator(".ing-marks-buy", { hasText: "Wonton wrappers" })).toHaveCount(1);
    await expect(planned.locator(".ing-marks-haveas")).toHaveCount(0);
    await page.keyboard.press("Escape");

    // Inventory: the item pop-up of the item the link points to has no "Also counts as".
    await tab(page, L.en.inventory).click();
    await page.getByText("Soy sauce", { exact: true }).first().click();
    const form = itemForm(page);
    await expect(form.getByLabel("Item name")).toHaveValue("Soy sauce");
    await expect(form.locator(".riso-itemform-also")).toHaveCount(0);
    await expect(form).not.toContainText(L.en.alsoCounts);
  });

  test("gets 403 when it teaches or removes a link, and an empty list when it reads them", async ({ page }) => {
    await setup(page, { admin: false });
    expect((await page.request.post("/api/inventory-links", { data: { recipeName: "Tamari", itemName: "Soy sauce" } })).status()).toBe(403);
    expect((await page.request.delete("/api/inventory-links/anything")).status()).toBe(403);
    expect(await links(page)).toEqual([]);
    // Nothing came of it: the card still lists Tamari to buy and offers no "I have it as…".
    const card = await openCard(page);
    await expect(buyRow(card, "Tamari")).toHaveCount(1);
    await buyRow(card, "Tamari").locator(".riso-rc-buy-main").click();
    await expect(buyRow(card, "Tamari").locator(".riso-rc-drawer").getByRole("button", { name: L.en.haveAs })).toHaveCount(0);
  });

  test("Help doesn't mention « I have it as… », but still explains I have it", async ({ page }) => {
    await setup(page, { admin: false });
    await openHelp(page);
    const help = page.locator(".riso-help");
    await expect(help.locator("#help-recipeCard")).toContainText("Saying you have it");
    await expect(help.locator("#help-recipeCard")).toContainText("nothing is added until you confirm");
    await expect(help.locator("#help-inventory")).toContainText("I have it on a recipe card");
    await expect(help).not.toContainText(/I have it as|Also counts as|Remove takes the link away/);
    await expect(help.locator(".riso-help-copy-body", { hasText: "I have it as…" })).toHaveCount(0);
    await expect(help.locator(".ing-marks-haveas, .riso-row-haveas")).toHaveCount(0);
  });
});

test.describe("a tester, in French", () => {
  test.use({ locale: "fr-CA", viewport: { width: 1280, height: 1000 } });

  test("Help doesn't mention « Je l'ai comme… », but still explains « J'en ai »", async ({ page }) => {
    await setup(page, { lang: "fr", admin: false });
    await openHelp(page, "Aide");
    const help = page.locator(".riso-help");
    await expect(help.locator("#help-recipeCard")).toContainText("rien n'est ajouté avant que vous confirmiez");
    await expect(help.locator("#help-inventory")).toContainText("« J'en ai » sur la fiche d'une recette");
    await expect(help).not.toContainText(/Je l'ai comme|Compte aussi comme/);
    await expect(help.locator(".riso-help-copy-body", { hasText: /Je l'ai comme/ })).toHaveCount(0);
  });
});
