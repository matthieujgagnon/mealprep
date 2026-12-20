import { expect, test, thisMonday, todayIndex } from "./spec-clock.js";
import { accountButton } from "./account-menu.js";

// Friend groups (components/ShareSheet.jsx GroupsSection, GroupShelf.jsx, CookedView.jsx LikedCard,
// server routes/groups.js): make a group and invite a friend, who says yes; a recipe shared to the
// group waits on its shelf; a member takes it with Plan it, cooks it, and the finished view asks
// "Did you like it?", then once "Let friends see when you cook their recipes?". Marie's Friends page
// (components/FriendsPage.jsx) then shows that Sam cooked it. With SHOTS=<folder>, it also saves
// screenshots there.

const SHOTS = process.env.SHOTS || null;
const PHONE = { width: 390, height: 844 };

async function shot(page, name) {
  if (!SHOTS) return;
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

async function signUp(page, name) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.getByLabel("Name", { exact: false }).first().fill(name);
  await page.fill('input[type="email"]', `group+${name.toLowerCase()}-${Math.random().toString(36).slice(2)}@example.com`);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".tab.active")).toBeVisible();
}

async function post(page, url, body) {
  return page.evaluate(
    async ([u, b]) => (await fetch(u, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) })).json(),
    [url, body]
  );
}

// The Friends page, from the account menu.
async function openFriends(page) {
  await (await accountButton(page, "Friends")).click();
  const friendsPage = page.locator(".fp-page");
  await expect(friendsPage.getByRole("heading", { name: "Your friends." })).toBeVisible();
  return friendsPage;
}

test("a group shares a recipe on its shelf; a member plans it, cooks it and keeps it", async ({ browser }) => {
  const one = await browser.newContext({ viewport: PHONE, isMobile: true, hasTouch: true });
  const two = await browser.newContext({ viewport: PHONE, isMobile: true, hasTouch: true });
  const a = await one.newPage();
  const b = await two.newPage();
  await signUp(a, "Marie");
  await signUp(b, "Sam");

  // Marie and Sam are friends (Sam saved Marie's invite link), and Marie has a recipe.
  const invite = await post(a, "/api/share/links", {});
  await post(b, `/api/share/${invite.token}/save`, {});
  await a.request.post("/api/recipes", {
    data: { title: "Tourtière", baseServings: 6, prepTimeMinutes: 30, cookTimeMinutes: 60, inCookbook: true, ingredients: [{ name: "ground pork" }, { name: "potatoes" }], instructions: ["Bake the pie."] },
  });

  // Marie makes "The cousins" and invites Sam.
  await a.reload();
  let friends = await openFriends(a);
  await friends.getByRole("button", { name: "+ New group" }).click();
  await friends.getByLabel("Group name").fill("The cousins");
  await friends.getByRole("radio", { name: "Green" }).click();
  await friends.locator(".group-pick", { hasText: "Sam" }).click();
  await shot(a, "g1-new-group");
  await friends.getByRole("button", { name: "Make the group" }).click();
  const row = friends.locator(".group-row", { hasText: "The cousins" });
  await expect(row).toContainText("Marie · 1 invited");
  await shot(a, "g2-your-groups");
  await a.keyboard.press("Escape");

  // Sam sees the invite and joins.
  await b.reload();
  friends = await openFriends(b);
  const card = friends.locator(".group-invite-card");
  await expect(card).toContainText("Marie invited you to The cousins");
  await shot(b, "g3-invite");
  await card.getByRole("button", { name: "Join" }).click();
  await expect(friends.locator(".group-row", { hasText: "The cousins" })).toContainText("Marie, Sam");
  await b.keyboard.press("Escape");

  // Marie shares the recipe to the group: groups come first in the share sheet.
  await a.getByRole("button", { name: "Recipes", exact: true }).first().click();
  await a.getByRole("button", { name: /Tourtière/ }).first().click();
  await a.getByRole("button", { name: /more actions/i }).first().click();
  await a.getByRole("menuitem", { name: "Share with a friend" }).click();
  const sheet = a.getByRole("dialog", { name: "Share this recipe" });
  const groupRow = sheet.locator(".share-friend", { hasText: "The cousins" });
  await groupRow.getByRole("button", { name: "Share" }).click();
  await expect(groupRow.getByRole("button", { name: "On the shelf ✓" })).toBeDisabled();
  await shot(a, "g4-share-to-group");

  // Sam: Recipes, From friends, The cousins: the shelf. Nothing is in his account yet.
  await b.getByRole("button", { name: "Recipes", exact: true }).first().click();
  await b.getByRole("button", { name: /From friends/ }).click();
  await b.getByRole("button", { name: "The cousins" }).click();
  const shelfCard = b.locator(".group-shelf-card", { hasText: "Tourtière" });
  await expect(shelfCard).toContainText("From Marie");
  expect((await (await b.request.get("/api/recipes")).json()).filter((r) => !r.isPlaceholder)).toHaveLength(0);
  await b.locator(".group-chips").scrollIntoViewIfNeeded();
  await shot(b, "g5-shelf");

  // Plan it: his own copy, kept off the Recipes page, and the slot picker opens.
  await shelfCard.getByRole("button", { name: "Plan it" }).click();
  await expect(b.locator(".riso-picker-backdrop, .riso-picker").first()).toBeVisible();
  await b.keyboard.press("Escape");
  const mine = (await (await b.request.get("/api/recipes")).json()).filter((r) => !r.isPlaceholder);
  expect(mine).toMatchObject([{ title: "Tourtière", onShelf: true, inCookbook: false }]);
  // He puts it on tonight's supper, so "I cooked this" marks that meal.
  await b.request.post("/api/planner", { data: { recipeId: mine[0].id, weekStart: thisMonday(), dayOfWeek: todayIndex(), mealType: "dinner" } });
  await b.reload();
  await b.getByRole("button", { name: "Recipes", exact: true }).first().click();
  await b.locator(".rv2-tabs").getByRole("button", { name: /^From friends/ }).click();
  await b.getByRole("button", { name: "The cousins" }).click();
  await expect(b.getByRole("button", { name: /^Cookbook/ })).toContainText("0");

  // He cooks it: the finished view asks "Did you like it?"; Yes keeps it in his Cookbook.
  await shelfCard.getByRole("button", { name: /Tourtière/ }).click();
  await b.getByRole("button", { name: "Start cooking" }).click();
  await b.getByRole("button", { name: "I cooked this" }).click();
  const liked = b.locator(".ck-liked", { hasText: "Did you like it?" });
  await expect(liked).toContainText("Tourtière was shared in The cousins");
  await liked.scrollIntoViewIfNeeded();
  await shot(b, "g6-did-you-like-it");
  await liked.getByRole("button", { name: "Yes, add to my Cookbook" }).click();
  await expect(liked).toContainText("In your Cookbook now.");
  await expect
    .poll(async () => (await (await b.request.get("/api/recipes")).json()).filter((r) => !r.isPlaceholder).map((r) => [r.onShelf, r.inCookbook]))
    .toEqual([[false, true]]);

  // Then, once: may friends see when he cooks their recipes? Yes.
  const ask = b.locator(".ck-ask-cooking");
  await expect(ask).toContainText("Marie would see that you cooked Tourtière");
  await ask.scrollIntoViewIfNeeded();
  await shot(b, "f4-ask-once");
  await ask.getByRole("button", { name: "Yes, let them see" }).click();
  await expect(ask).toContainText("Friends will see when you cook their recipes.");
  // Not now (his Inventory stays as it was): the meal is marked cooked.
  await b.getByRole("button", { name: "No leftovers" }).click();
  await b.getByRole("button", { name: "Not now" }).click();
  await expect.poll(async () => (await (await b.request.get(`/api/planner?week=${thisMonday()}`)).json()).some((e) => e.cookedAt)).toBe(true);

  // Marie's Friends page: Sam cooked her Tourtière, and he kept it.
  await a.keyboard.press("Escape");
  await a.reload();
  friends = await openFriends(a);
  const lately = friends.locator(".fp-list").first();
  await expect(lately).toContainText("Sam cooked your Tourtière");
  await expect(lately).toContainText("Kept it in their Cookbook");
  await expect(friends.locator(".fp-tile", { hasText: "Tourtière" })).toContainText("Cooked 1×");
  await shot(a, "f1-friends-page");
  if (SHOTS) await a.screenshot({ path: `${SHOTS}/f1b-friends-page-whole.png`, fullPage: true });
  await friends.getByRole("button", { name: "Open Sam" }).click();
  await expect(friends.getByRole("heading", { name: "Sam", exact: true })).toBeVisible();
  await expect(friends).toContainText("Your recipes Sam cooked");
  await expect(friends.locator(".fp-list").first()).toContainText("Tourtière");
  await shot(a, "f2-friend");
  await friends.getByRole("button", { name: "The cousins" }).click();
  await expect(friends.getByRole("heading", { name: "The cousins", exact: true })).toBeVisible();
  await expect(friends.locator(".group-shelf-card", { hasText: "Tourtière" })).toContainText("Sam cooked it");
  await shot(a, "f3-group");

  await one.close();
  await two.close();
});
