import { expect, test } from "./spec-clock.js";
import { accountButton, langSwitch } from "./account-menu.js";

// What a friend's recipe tells you (components/Alerts.jsx, lib/alerts.js, public/sw.js, server
// lib/alerts.js): the dot until it is opened, the offer of alerts, the alert itself and its tap.
// No real push service is reached: the browser's subscription is a stand-in, the server sends nothing
// (PUSH_ALERTS=off), and the alert is handed to the real service worker by the browser's own tools.
// With SHOTS=<folder>, it also saves screenshots of each screen there.

// The small "headless shell" the other specs run in never shows notifications; the full browser does.
test.use({ channel: "chromium" });

const SHOTS = process.env.SHOTS || null;
const PHONE = { width: 390, height: 844 };
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1";

async function shot(page, name) {
  if (!SHOTS) return;
  await page.waitForTimeout(600); // the sheet's slide-in and the photos settle
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

async function signUp(page, name) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.getByLabel("Name", { exact: false }).first().fill(name);
  await page.fill('input[type="email"]', `alerts+${name.toLowerCase()}-${Date.now()}-${Math.floor(Math.random() * 1e4)}@example.com`);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".tab.active")).toBeVisible();
}

// Two friends; `send(title)` sends one more recipe and gives back the friend's copy.
async function friends(browser, options = {}) {
  const a = await (await browser.newContext({ viewport: PHONE })).newPage();
  const context = await browser.newContext({ viewport: PHONE, isMobile: true, hasTouch: true, ...options });
  const b = await context.newPage();
  await signUp(a, "Marie");
  await signUp(b, "Sam");
  const { path } = await (await a.request.post("/api/share/links", { data: { recipeId: null } })).json();
  const saved = await b.request.post(`/api/share/${path.split("/").pop()}/save`);
  expect(saved.ok()).toBe(true);
  const [sam] = (await (await a.request.get("/api/friends")).json());
  async function send(title) {
    const recipe = await (await a.request.post("/api/recipes", {
      data: { title, baseServings: 4, prepTimeMinutes: 10, cookTimeMinutes: 25, inCookbook: true, ingredients: [{ name: "orzo" }, { name: "lemon" }], instructions: ["Cook."] },
    })).json();
    const res = await a.request.post(`/api/friends/${sam.id}/send`, { data: { recipeId: recipe.id } });
    expect(res.status()).toBe(201);
    return (await (await b.request.get("/api/recipes")).json()).find((r) => r.title === title);
  }
  return { a, b, context, send };
}

// A push address like Chrome's, so the page's own steps run: only the push service is missing.
function fakePush() {
  let sub = null;
  const letters = (n) => btoa(String.fromCharCode(...new Uint8Array(n).fill(4))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  PushManager.prototype.getSubscription = async () => sub;
  PushManager.prototype.subscribe = async () => {
    const endpoint = `https://fcm.googleapis.com/fcm/send/e2e-${Math.random()}`;
    sub = { endpoint, toJSON: () => ({ endpoint, keys: { p256dh: letters(65), auth: letters(16) } }), unsubscribe: async () => ((sub = null), true) };
    return sub;
  };
}

const recipesTab = (page) => page.locator("nav.tabs").getByRole("button", { name: "Recipes", exact: true });
const friendsTab = (page) => page.locator(".rv2-tab", { hasText: "From friends" });

test("a dot shows until the recipe is opened, then alerts are offered, turned on and off", async ({ browser }) => {
  const { b, context, send } = await friends(browser, { permissions: ["notifications"] });
  await b.addInitScript(fakePush);
  await expect(recipesTab(b).locator(".new-dot")).toHaveCount(0);
  await send("Lemon chicken orzo");
  await b.reload();
  await expect(recipesTab(b).locator(".new-dot")).toBeVisible();
  await expect(recipesTab(b)).toHaveAccessibleDescription("New recipe from a friend");
  await shot(b, "1-dot-on-recipes");

  if (SHOTS) {
    await b.setViewportSize({ width: 1280, height: 800 });
    await recipesTab(b).click();
    await shot(b, "7-computer");
    await b.setViewportSize(PHONE);
  }

  await recipesTab(b).click();
  await expect(friendsTab(b).locator(".new-dot")).toBeVisible();
  await friendsTab(b).click();
  await expect(b.locator(".al-ask")).toHaveCount(0); // nothing is offered before a recipe was opened
  await shot(b, "2-from-friends");

  await b.getByRole("button", { name: /Lemon chicken orzo/ }).first().click();
  await expect(b.locator(".riso-rc-title").first()).toBeVisible();
  await expect(b.locator(".new-dot")).toHaveCount(0);
  await b.keyboard.press("Escape");
  const ask = b.getByRole("region", { name: "Know right away next time?" });
  await expect(ask).toBeVisible();
  await shot(b, "3-ask");

  await ask.getByRole("button", { name: "Turn on alerts" }).click();
  await expect(b.getByText("Alerts are on.")).toBeVisible();
  await expect(ask).toHaveCount(0);

  const menuRow = await accountButton(b, "Notifications");
  await shot(b, "5-account-menu");
  await menuRow.click();
  const toggle = b.getByRole("switch", { name: "Alert on this phone" });
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await shot(b, "6-notifications");
  if (SHOTS) {
    await langSwitch(b).getByRole("button", { name: "Français" }).click();
    await shot(b, "fr-notifications");
    await langSwitch(b).getByRole("button", { name: "English" }).click();
  }
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect(b.getByText("Alerts are off on this device.")).toBeVisible();
  await context.close();
});

test("the alert shows with the app closed or open, and a tap opens the recipe", async ({ browser }) => {
  const { b, context, send } = await friends(browser, { permissions: ["notifications"] });
  await b.evaluate(() => navigator.serviceWorker.register("/sw.js").then(() => navigator.serviceWorker.ready).then(() => null));
  const cdp = await context.newCDPSession(b);
  const registration = new Promise((resolve) => cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => registrations[0] && resolve(registrations[0].registrationId)));
  await cdp.send("ServiceWorker.enable");
  const copy = await send("Mushroom risotto");
  await expect(recipesTab(b).locator(".new-dot")).toHaveCount(0); // the open page does not know yet
  const data = JSON.stringify({ title: "Marie sent you a recipe", body: "Mushroom risotto · 35 min", recipeId: copy.id, url: `/?recipe=${copy.id}`, lang: "en" });
  await cdp.send("ServiceWorker.deliverPushMessage", { origin: new URL(b.url()).origin, registrationId: await registration, data });
  await expect(recipesTab(b).locator(".new-dot")).toBeVisible(); // the alert brought the recipe in
  const shown = () => b.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => [n.title, n.body]));
  await expect.poll(shown).toEqual([["Marie sent you a recipe", "Mushroom risotto · 35 min"]]);

  // Tapped while the app is open: the recipe, over From friends.
  const [worker] = context.serviceWorkers();
  await worker.evaluate(async () => {
    const [notification] = await self.registration.getNotifications();
    self.dispatchEvent(new NotificationEvent("notificationclick", { notification }));
  });
  await expect(b.locator(".riso-rc-title").first()).toHaveText("Mushroom risotto");
  await expect(friendsTab(b)).toHaveAttribute("aria-current", "true");

  // Tapped while it is closed: the app opens at the alert's address, once.
  await b.goto(`/?recipe=${copy.id}`);
  await expect(b.locator(".riso-rc-title").first()).toHaveText("Mushroom risotto");
  expect(new URL(b.url()).search).toBe("");
  await b.reload();
  await expect(b.locator(".tab.active")).toBeVisible();
  await expect(b.locator(".riso-rc-title")).toHaveCount(0);
  await context.close();
});

test("on an iPhone, the offer explains the Home Screen first", async ({ browser }) => {
  const { b, context, send } = await friends(browser, { userAgent: IPHONE });
  const copy = await send("Lemon chicken orzo");
  await b.goto(`/?recipe=${copy.id}`);
  await expect(b.locator(".riso-rc-title").first()).toHaveText("Lemon chicken orzo");
  await b.keyboard.press("Escape");
  await b.getByRole("button", { name: "Turn on alerts" }).click();
  const sheet = b.getByRole("dialog", { name: "Put the app on your iPhone first" });
  await expect(sheet.getByRole("listitem")).toHaveCount(3);
  await shot(b, "4-iphone-steps");
  if (SHOTS) {
    await b.request.patch("/api/auth/me", { data: { locale: "fr" } });
    const fr = await context.newPage();
    await fr.goto("/");
    await fr.locator("nav.tabs").getByRole("button", { name: "Recettes" }).click();
    await fr.locator(".rv2-tab").last().click();
    await shot(fr, "fr-ask");
    await fr.getByRole("button", { name: "Activer les alertes" }).click();
    await shot(fr, "fr-iphone-steps");
    await fr.close();
    await b.request.patch("/api/auth/me", { data: { locale: "en" } });
  }
  await sheet.getByRole("button", { name: "Not now" }).click();
  await expect(b.locator(".al-ask")).toHaveCount(0);
  await b.reload();
  await recipesTab(b).click();
  await expect(friendsTab(b)).toBeVisible();
  await expect(b.locator(".al-ask")).toHaveCount(0); // for good
  await context.close();
});
