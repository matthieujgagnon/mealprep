import { expect, test } from "./spec-clock.js";
import { accountButton } from "./account-menu.js";

// Sharing a recipe with a friend (components/ShareSheet.jsx, SharePage.jsx, server routes/share.js):
// the link is the friend request. Saving it gives the friend their own copy in Recipes' From friends
// (New until opened) and makes the two friends; then the share sheet can send straight to them.
// With SHOTS=<folder>, it also saves screenshots of each screen there.

const SHOTS = process.env.SHOTS || null;
const PHONE = { width: 390, height: 844 };

async function shot(page, name, { full = false } = {}) {
  if (!SHOTS) return;
  await page.waitForTimeout(500); // the bottom sheet's slide-in and the toast settle
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: full });
}

async function signUp(page, name) {
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.getByLabel("Name", { exact: false }).first().fill(name);
  await page.fill('input[type="email"]', `share+${name.toLowerCase()}-${Date.now()}-${Math.floor(Math.random() * 1e4)}@example.com`);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: "Create account" }).click();
}

async function openRecipe(page, title) {
  await page.getByRole("button", { name: "Recipes", exact: true }).first().click();
  await page.getByRole("button", { name: new RegExp(title) }).first().click();
  await expect(page.locator(".riso-rc-title, [role=dialog]").first()).toBeVisible();
}

test("a share link gives a friend their own copy, and makes them friends", async ({ browser }) => {
  const sender = await browser.newContext({ viewport: PHONE, isMobile: true, hasTouch: true });
  const friend = await browser.newContext({ viewport: PHONE, isMobile: true, hasTouch: true });
  const a = await sender.newPage();
  const b = await friend.newPage();

  // The sender signs up and has a recipe.
  await a.goto("/");
  await signUp(a, "Marie");
  await expect(a.locator(".tab.active")).toBeVisible();
  await a.request.post("/api/recipes", {
    data: {
      title: "Lemon chicken orzo",
      baseServings: 4,
      prepTimeMinutes: 10,
      cookTimeMinutes: 25,
      inCookbook: true,
      ingredients: [{ name: "chicken thighs" }, { name: "orzo" }, { name: "lemon" }, { name: "spinach" }, { name: "parmesan" }, { name: "garlic" }],
      instructions: ["Brown the chicken.", "Add the orzo and stock.", "Finish with lemon and spinach."],
    },
  });
  await a.reload();
  await openRecipe(a, "Lemon chicken orzo");

  // The Share button beside ⋯: no friends yet, so only the link.
  await shot(a, "0-recipe-card-share-button");
  await a.locator(".riso-rc-share").first().click();
  const sheet = a.getByRole("dialog", { name: "Share this recipe" });
  await expect(sheet).toContainText("No friends here yet");
  await shot(a, "1-share-sheet-first-time");
  const link = await a.evaluate(async () => {
    const res = await fetch("/api/share/links", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ recipeId: null }) });
    return res.json();
  });
  // The real link is the recipe's: made from the sheet's Copy link.
  await sender.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
  await sheet.getByRole("button", { name: "Copy link" }).click();
  await expect(sheet.getByRole("button", { name: "Copied ✓" })).toBeVisible();
  const recipeLink = await a.evaluate(() => navigator.clipboard.readText().catch(() => null));
  const path = recipeLink ? new URL(recipeLink).pathname : null;
  expect(path).toMatch(/^\/share\/[A-Za-z0-9_-]+$/);
  expect(link.path).toMatch(/^\/share\//);

  // The friend opens it, signed out: the recipe, and Sign up to save it.
  await b.goto(path);
  await expect(b.locator(".share-page")).toContainText("MARIE SHARED A RECIPE");
  await expect(b.locator(".share-page-title")).toHaveText("Lemon chicken orzo");
  await expect(b.locator(".share-page-ings")).toContainText("chicken thighs, orzo, lemon, spinach, and 2 more");
  await shot(b, "2-link-page-signed-out", { full: true });
  await b.getByRole("button", { name: "Sign up to save it" }).click();
  await expect(b.locator(".share-auth-note")).toContainText("Marie's recipe goes straight into it");
  await shot(b, "3-link-page-sign-up");
  await b.getByLabel("Name", { exact: false }).first().fill("Sam");
  await b.fill('input[type="email"]', `share+sam-${Date.now()}@example.com`);
  await b.fill('input[type="password"]', "testpass123");
  await b.getByRole("button", { name: "Create account" }).click();

  // Straight into Recipes' From friends, with the copy marked New and who sent it.
  await expect(b.locator(".riso-toast, [role=status]").filter({ hasText: "Marie's recipe is in From friends" }).first()).toBeVisible();
  const tab = b.getByRole("button", { name: /From friends/ });
  await expect(tab).toHaveAttribute("aria-current", "true");
  const card = b.locator(".rv2-friend-card");
  await expect(card).toHaveCount(1);
  await expect(card).toContainText("From Marie");
  await expect(card).toContainText("New");
  if (SHOTS) await expect(b.locator(".riso-toast, [role=status]").filter({ hasText: "Marie's recipe" })).toHaveCount(0, { timeout: 10000 });
  await b.locator(".rv2-tabrow").scrollIntoViewIfNeeded();
  await b.evaluate(() => window.scrollBy(0, document.querySelector(".rv2-tabrow").getBoundingClientRect().top - 120));
  await shot(b, "4-from-friends-tab");
  if (SHOTS) {
    await b.setViewportSize({ width: 1280, height: 860 });
    await b.locator(".rv2-tabrow").scrollIntoViewIfNeeded();
    await b.evaluate(() => window.scrollBy(0, document.querySelector(".rv2-tabrow").getBoundingClientRect().top - 140));
    await shot(b, "4b-from-friends-tab-desktop");
    await b.setViewportSize(PHONE);
  }

  // Opening it takes New off.
  await card.getByRole("button", { name: /Lemon chicken orzo/ }).click();
  await b.keyboard.press("Escape");
  await expect(card).not.toContainText("New");

  // + Cookbook moves it to the Cookbook; the From friends tab stays, empty, with Invite a friend.
  await card.getByRole("button", { name: "+ Cookbook" }).click();
  await expect(b.locator(".rv2-friends-empty")).toBeVisible();
  await expect(b.getByRole("button", { name: /^Cookbook/ })).toContainText("1");

  // Back at the sender: Sam is a friend now, and Send sends straight to them.
  await a.reload();
  await openRecipe(a, "Lemon chicken orzo");
  await a.getByRole("button", { name: /more actions/i }).first().click();
  await a.getByRole("menuitem", { name: "Share with a friend" }).click();
  const sheet2 = a.getByRole("dialog", { name: "Share this recipe" });
  await expect(sheet2.locator(".share-friend")).toContainText("Sam");
  // Sam already has this one.
  await expect(sheet2.getByRole("button", { name: "Sent ✓" })).toBeDisabled();
  await shot(a, "5-share-sheet-with-friend");

  // Friends, from the account menu, is the Friends page: Sam, and on his screen Remove asks once.
  await a.keyboard.press("Escape");
  await a.keyboard.press("Escape");
  await (await accountButton(a, "Friends")).click();
  const friends = a.locator(".fp-page");
  await expect(friends.getByRole("button", { name: "Open Sam" })).toBeVisible();
  await shot(a, "6-friends");
  await friends.getByRole("button", { name: "Open Sam" }).click();
  await friends.getByRole("button", { name: "Remove Sam as a friend" }).click();
  await expect(friends.getByRole("button", { name: "Yes, remove" })).toBeVisible();

  await sender.close();
  await friend.close();
});

test("From friends is always a tab: empty, it says how to start and Invite a friend opens Friends", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto("/");
  await signUp(page, "Lea");
  await expect(page.locator(".tab.active")).toBeVisible();
  await page.getByRole("button", { name: "Recipes", exact: true }).first().click();
  const tab = page.locator(".rv2-tabs").getByRole("button", { name: /^From friends/ });
  await expect(tab).toBeVisible();
  await tab.click();
  await expect(page.locator(".rv2-friends-empty")).toContainText("Recipes your friends send you land here");
  await page.locator(".rv2-friends-empty").scrollIntoViewIfNeeded();
  await shot(page, "7-friends-tab-empty");
  await page.locator(".rv2-friends-empty").getByRole("button", { name: "Invite a friend" }).click();
  await expect(page.locator(".fp-page").getByRole("heading", { name: "Your friends." })).toBeVisible();
  await shot(page, "8-friends-page-from-tab");
});

test("the account menu's From friends tab switch hides the empty tab, and keeps the choice", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto("/");
  await signUp(page, "Noah");
  await expect(page.locator(".tab.active")).toBeVisible();
  await page.getByRole("button", { name: "Recipes", exact: true }).first().click();
  const tab = page.locator(".rv2-tabs").getByRole("button", { name: /^From friends/ });
  await expect(tab).toBeVisible();
  await page.locator(".app-header").getByRole("button", { name: /^(Account|Compte)$/ }).click();
  const toggle = page.getByRole("switch", { name: "From friends tab" });
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await shot(page, "9-account-menu-switch");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await page.keyboard.press("Escape");
  await expect(tab).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: "Recipes", exact: true }).first().click();
  await expect(page.locator(".rv2-tabs").getByRole("button", { name: /^Imported/ })).toBeVisible();
  await expect(tab).toHaveCount(0);
});
