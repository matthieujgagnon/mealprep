import { expect, realNow, test } from "./spec-clock.js";
import { accountButton } from "./account-menu.js";

// Pickup days (client/src/components/PickupDays.jsx): the account's compost, recycling and garbage
// days, from the account menu.

test.use({ viewport: { width: 390, height: 844 } });

async function signUp(page) {
  await page.goto("/");
  await page.getByRole("button", { name: /^(Sign up|Créer un compte|S'inscrire)$/ }).click();
  await page.fill('input[type="email"]', `pickup+${realNow().getTime()}-${Math.floor(Math.random() * 100000)}@example.com`);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: /^(Create account|Créer le compte|Créer un compte)$/ }).click();
  await expect(page.locator(".tab.active, .riso-home").first()).toBeVisible();
}

const me = async (page) => (await (await page.request.get("/api/auth/me")).json()).pickup;
const sheet = (page) => page.getByRole("dialog");
const bin = (page, name) => sheet(page).getByRole("region", { name });

test("pick a day for each bin, clear one, switch the reminder off; nothing is saved until Save", async ({ page }) => {
  await signUp(page);
  expect(await me(page)).toEqual({ compost: null, recycling: null, garbage: null, remind: true });

  await (await accountButton(page, "Pickup days")).click();
  await expect(sheet(page).getByRole("heading", { name: "When is pickup?" })).toBeVisible();
  await expect(bin(page, "Garbage")).toContainText("Not set");
  await bin(page, "Garbage").getByRole("button", { name: "Thursday" }).click();
  await expect(bin(page, "Garbage")).toContainText("Thursday");
  await bin(page, "Compost").getByRole("button", { name: "Tuesday" }).click();
  await bin(page, "Recycling").getByRole("button", { name: "Tuesday" }).click();
  await bin(page, "Recycling").getByRole("button", { name: "Tuesday" }).click(); // cleared again
  await sheet(page).getByRole("switch", { name: /Remind me the evening before/ }).click();
  expect(await me(page)).toEqual({ compost: null, recycling: null, garbage: null, remind: true });

  await sheet(page).getByRole("button", { name: "Save" }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.getByText("Pickup days saved.")).toBeVisible();
  expect(await me(page)).toEqual({ compost: 1, recycling: null, garbage: 3, remind: false });

  // It opens on what was saved, after a reload too.
  await page.reload();
  await (await accountButton(page, "Pickup days")).click();
  await expect(bin(page, "Garbage").getByRole("button", { name: "Thursday" })).toHaveAttribute("aria-pressed", "true");
  await expect(sheet(page).getByRole("switch")).toHaveAttribute("aria-checked", "false");
});

test("Cancel saves nothing; in French the days are French", async ({ page }) => {
  await signUp(page);
  await page.request.patch("/api/auth/me", { data: { locale: "fr" } });
  await page.reload();
  await (await accountButton(page, "Jours de collecte")).click();
  await expect(sheet(page).getByRole("heading", { name: "C'est quand, la collecte?" })).toBeVisible();
  await bin(page, "Ordures").getByRole("button", { name: "jeudi" }).click();
  await expect(bin(page, "Ordures")).toContainText(/jeudi/i);
  await sheet(page).getByRole("button", { name: "Annuler" }).click();
  await expect(sheet(page)).toHaveCount(0);
  expect((await me(page)).garbage).toBeNull();
});

test("the server refuses a day that is not one", async ({ page }) => {
  await signUp(page);
  expect((await page.request.patch("/api/auth/me", { data: { pickup: { garbage: 9 } } })).status()).toBe(400);
  expect((await page.request.patch("/api/auth/me", { data: { pickup: { remind: "yes" } } })).status()).toBe(400);
  expect((await me(page)).garbage).toBeNull();
});
