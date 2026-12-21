import { expect, realNow, specNow, test, todayAt, todayIndex } from "./spec-clock.js";
import { quebecDayIn } from "./quebec-day.js";
import { skipTour } from "./tour.js";

// "What goes where" (client/src/components/BinNight.jsx): what the app opens with the evening before
// a pickup day. Runs on the second server, like e2e/still-good.spec.js (the main one turns the
// check-in off).

test.use({ viewport: { width: 390, height: 844 } });

const TOMORROW = (todayIndex() + 1) % 7;

// A new account that started empty, with these Inventory items ([name, days until use-by]) and
// these pickup days.
async function signUpWith(page, foods, pickup) {
  await page.goto("/");
  await page.getByRole("button", { name: /^(Sign up|Créer un compte|S'inscrire)$/ }).click();
  await page.fill('input[type="email"]', `bins+${realNow().getTime()}-${Math.floor(Math.random() * 100000)}@example.com`);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: /^(Create account|Créer le compte|Créer un compte)$/ }).click();
  await skipTour(page);
  await page.getByRole("button", { name: "Start empty" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  for (const [name, days] of foods) {
    await page.request.post("/api/pantry-inventory", { data: { name, location: "fridge", expiresAt: quebecDayIn(days, specNow()) } });
  }
  if (pickup) await page.request.patch("/api/auth/me", { data: { pickup } });
}

const json = async (page, path) => (await page.request.get(path)).json();
const sheet = (page) => page.getByRole("dialog");
const card = (page, name) => sheet(page).locator(".sg-card", { hasText: name });

test("the evening before pickup: after Still good?, each food says where it and its packaging go, a bin can be corrected, and a ticked food leaves Inventory", async ({ page }) => {
  await signUpWith(page, [["Chicken", -2], ["Yogurt", -1], ["Milk", -1], ["Rice", 30]], { garbage: TOMORROW, compost: TOMORROW });
  await page.clock.setFixedTime(todayAt(18));
  await page.reload();

  // "Still good?" comes first: the chicken is tossed there, the rest is left for later.
  await expect(sheet(page).getByRole("heading", { name: "Still good?" })).toBeVisible();
  await card(page, "Chicken").getByRole("button", { name: "Tossed" }).click();
  await sheet(page).getByRole("button", { name: "Done for now" }).click();

  await expect(sheet(page).getByRole("heading", { name: "What goes where." })).toBeVisible();
  await expect(sheet(page)).toContainText("Tomorrow · Compost, Garbage");
  await expect(sheet(page).locator(".sg-card")).toHaveCount(3);
  await expect(card(page, "Yogurt")).toContainText("Date passed yesterday");
  await expect(card(page, "Yogurt").locator(".bn-pill")).toHaveText(["YogurtCompost", "Tub, rinsedRecycling"]);
  await expect(card(page, "Milk").locator(".bn-pill")).toHaveText(["MilkSink", "Carton, rinsedRecycling"]);
  await expect(card(page, "Chicken")).toContainText("Tossed this week");
  await expect(card(page, "Chicken").locator(".bn-pill")).toHaveText(["ChickenCompost", "Tray and wrapRecycling"]);
  await expect(card(page, "Rice")).toHaveCount(0);
  // A tossed food is already off the Inventory: nothing to tick. The sink is not a bin to correct.
  await expect(card(page, "Chicken").getByRole("button", { name: "Chicken is out" })).toHaveCount(0);
  await expect(card(page, "Milk").getByRole("button", { name: /Sink/ })).toHaveCount(0);

  // In this town, meat does not go in the compost.
  await card(page, "Chicken").getByRole("button", { name: /Chicken.*Compost/ }).click();
  await card(page, "Chicken").getByRole("group", { name: "In my town, Chicken goes in:" }).getByRole("button", { name: "Garbage" }).click();
  await expect(page.getByText("Saved for your town.")).toBeVisible();
  await expect(card(page, "Chicken").locator(".bn-pill").first()).toHaveText("ChickenGarbage");
  expect((await json(page, "/api/auth/me")).binFixes).toEqual({ "food:meat": "garbage" });

  // Nothing has left the Inventory yet.
  expect(await json(page, "/api/pantry-inventory")).toHaveLength(3);
  await card(page, "Yogurt").getByRole("button", { name: "Yogurt is out" }).click();
  await expect(card(page, "Yogurt")).toContainText("It's out. Off your Inventory.");
  await sheet(page).getByRole("button", { name: "Done, 1 is out" }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.getByText("Done. Your Inventory is up to date.")).toBeVisible();
  expect((await json(page, "/api/pantry-inventory")).map((i) => i.name).sort()).toEqual(["Milk", "Rice"]);
  expect((await json(page, "/api/pantry-inventory/removed")).map((r) => [r.item.name, r.how]).sort()).toEqual([["Chicken", "wasted"], ["Yogurt", "wasted"]]);

  // Once a day.
  await page.reload();
  await expect(page.locator(".tab.active, .riso-home").first()).toBeVisible();
  await expect(sheet(page)).toHaveCount(0);
});

test("the correction is kept: the next food of that kind goes where the town says, in French too", async ({ page }) => {
  await signUpWith(page, [["Saumon", -1], ["Riz", 40]], { garbage: TOMORROW });
  await page.request.patch("/api/auth/me", { data: { locale: "fr", binFixes: { "food:meat": "garbage" } } });
  await page.clock.setFixedTime(todayAt(18));
  await page.reload();
  await expect(sheet(page).getByRole("heading", { name: "Encore bon?" })).toBeVisible();
  await sheet(page).getByRole("button", { name: "Plus tard" }).click();
  await expect(sheet(page).getByRole("heading", { name: "Qu'est-ce qui va où?" })).toBeVisible();
  await expect(sheet(page)).toContainText("Demain · Ordures");
  await expect(card(page, "Saumon").locator(".bn-pill")).toHaveText(["SaumonOrdures", "Barquette et pelliculeRécupération"]);
  await sheet(page).getByRole("button", { name: "Pas ce soir" }).click();
  await expect(sheet(page)).toHaveCount(0);
  expect(await json(page, "/api/pantry-inventory")).toHaveLength(2);
});

test("not shown at noon, on another evening, or with the reminder off", async ({ page }) => {
  await signUpWith(page, [["Yogurt", -1]], { garbage: TOMORROW });
  await page.clock.setFixedTime(todayAt(12));
  await page.reload();
  await sheet(page).getByRole("button", { name: "Ask me later" }).click();
  await expect(sheet(page)).toHaveCount(0);

  await page.request.patch("/api/auth/me", { data: { pickup: { garbage: (TOMORROW + 2) % 7 } } });
  await page.evaluate(() => localStorage.clear());
  await page.clock.setFixedTime(todayAt(18));
  await page.reload();
  await sheet(page).getByRole("button", { name: "Ask me later" }).click();
  await expect(sheet(page)).toHaveCount(0);

  await page.request.patch("/api/auth/me", { data: { pickup: { garbage: TOMORROW, remind: false } } });
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await sheet(page).getByRole("button", { name: "Ask me later" }).click();
  await expect(sheet(page)).toHaveCount(0);
});

test("the server refuses a correction that is not a kind and a bin", async ({ page }) => {
  await signUpWith(page, []);
  expect((await page.request.patch("/api/auth/me", { data: { binFixes: { "food:meat": "sink" } } })).status()).toBe(400);
  expect((await page.request.patch("/api/auth/me", { data: { binFixes: ["garbage"] } })).status()).toBe(400);
  expect((await json(page, "/api/auth/me")).binFixes).toEqual({});
});
