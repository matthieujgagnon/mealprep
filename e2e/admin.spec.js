import { expect, realNow, test } from "./spec-clock.js";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { accountButton } from "./account-menu.js";

// The Admin page. playwright.config.js lists e2e-admin@example.com and
// e2e-unclaimed@example.com in ADMIN_EMAILS. Signup refuses a listed email,
// so the admin account is made straight in the database (like an account that
// existed before its email was listed); e2e-unclaimed never gets an account.
const prisma = new PrismaClient();
const ADMIN = "e2e-admin@example.com";
const UNCLAIMED = "e2e-unclaimed@example.com";
const PASSWORD = "adminpass123";

test.describe.configure({ mode: "serial" });

function uniqueEmail(prefix) {
  return `${prefix}+${Date.now()}-${Math.floor(Math.random() * 10000)}@example.com`;
}

async function adminAccount(locale) {
  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  await prisma.user.upsert({
    where: { email: ADMIN },
    update: { passwordHash, locale },
    create: { email: ADMIN, passwordHash, locale },
  });
}

async function logIn(page, email, password) {
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.locator('input[type="password"]').press("Enter");
  await expect(page.locator(".app-header")).toBeVisible();
}

async function signUp(page, email) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: "Create account" }).click();
}

test.afterAll(async () => {
  await prisma.$disconnect();
});

test.describe("on a computer, in English", () => {
  test.use({ viewport: { width: 1280, height: 900 }, locale: "en-CA" });

  test("an admin finds Admin in the avatar menu: Members, Stats and AI usage", async ({ page }) => {
    await adminAccount("en");
    // The server stamps the sign-up day, and "Today" is that day on the browser's clock: a browser frozen by E2E_NOW
    // on another day would read it as a date.
    await page.clock.setFixedTime(realNow());
    const member = uniqueEmail("admin-members");
    await prisma.user.create({ data: { email: member, passwordHash: "x" } });

    // Opening the address while logged out logs in first, then shows the page.
    await page.goto("/admin");
    await logIn(page, ADMIN, PASSWORD);
    await expect(page.getByRole("heading", { name: "Behind the counter." })).toBeVisible();
    await page.goto("/");

    // The admin box's Tools tile is the Admin page.
    await (await accountButton(page, "Tools")).click();
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole("heading", { name: "Behind the counter." })).toBeVisible();

    // Members: email, signup date and last active, and a Reset link button
    // (e2e/admin-reset-link.spec.js goes through it).
    const table = page.locator(".riso-admin-members .riso-admin-table");
    await expect(table.locator("thead th")).toHaveText(["Email", "Signed up", "Last active", "Account actions"]);
    const me = table.locator("tbody tr", { hasText: ADMIN });
    await expect(me.getByText("You", { exact: true })).toBeVisible();
    await expect(me.locator("td").nth(1)).toHaveText("Today");
    await expect(table.locator("tbody tr", { hasText: member }).locator("td")).toHaveText([/\d{4}|Today/, "Not yet", "⋯"]);

    // The Stats card opens the Stats page (e2e/stats.spec.js goes through it), and AI usage is a working section.
    const stats = page.locator(".riso-admin-card", { has: page.getByRole("heading", { name: "Stats" }) });
    await expect(stats.getByRole("button", { name: "Open Stats" })).toBeVisible();
    const usage = page.locator(".riso-admin-card", { has: page.getByRole("heading", { name: "AI usage" }) });
    await expect(usage.getByLabel("Readings per account per day")).toBeVisible();
    await expect(usage.locator("tbody tr", { hasText: ADMIN })).toBeVisible();

    // Back goes back to where the menu was opened, at /.
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator(".riso-admin")).toHaveCount(0);
  });

  test("the Database tile opens the shared lists, one at a time, and the whole menu fits a laptop window", async ({ page }) => {
    await adminAccount("en");
    await page.setViewportSize({ width: 1440, height: 800 });
    await page.goto("/");
    await logIn(page, ADMIN, PASSWORD);

    const tile = await accountButton(page, "Database");
    const menu = page.locator(".app-header-avatar-menu");
    await expect(menu.getByRole("button", { name: "Log out" })).toBeInViewport({ ratio: 1 });
    expect(await menu.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
    // In a very short window it scrolls inside instead of running off the screen.
    await page.setViewportSize({ width: 1440, height: 500 });
    const box = await menu.boundingBox();
    expect(box.y + box.height).toBeLessThanOrEqual(500);
    await menu.getByRole("button", { name: "Log out" }).scrollIntoViewIfNeeded();
    await expect(menu.getByRole("button", { name: "Log out" })).toBeInViewport({ ratio: 1 });
    await page.setViewportSize({ width: 1440, height: 800 });

    await tile.click();
    await expect(page).toHaveURL(/\/admin\/database$/);
    await expect(page.getByRole("heading", { name: "The app's database." })).toBeVisible();
    const boxes = page.getByRole("group", { name: "Pick a list" });
    const names = page.getByRole("heading", { name: "Ingredient names" });
    const sort = page.getByRole("heading", { name: "Flyers to sort" });
    const flipp = page.getByRole("heading", { name: "Flipp requests" });
    await expect(names).toBeVisible();
    await expect(sort).toBeHidden();
    await expect(flipp).toBeHidden();
    await boxes.getByRole("button", { name: /Flyers to sort/ }).click();
    await expect(sort).toBeVisible();
    await expect(names).toBeHidden();
    await boxes.getByRole("button", { name: /Flipp requests/ }).click();
    await expect(flipp).toBeVisible();
    await expect(boxes.getByRole("button", { name: /Flipp requests/ })).toHaveAttribute("aria-pressed", "true");

    // The tools moved: Admin has only Members, Stats and AI usage.
    await page.goto("/admin");
    await expect(page.locator(".riso-admin-card h2")).toHaveText(["Members", "Stats", "AI usage"]);
  });

  test("a member sees no Admin link, gets Not allowed at /admin, and the server refuses them", async ({ page, playwright }) => {
    await signUp(page, uniqueEmail("admin-member"));
    await expect(page.locator(".tab.active")).toBeVisible();
    await expect(await accountButton(page, "Help")).toBeVisible();
    await expect(page.getByRole("button", { name: "Admin", exact: true })).toHaveCount(0);

    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "Not allowed." })).toBeVisible();
    await expect(page.locator(".riso-admin-table")).toHaveCount(0);

    await page.goto("/admin/database");
    await expect(page.getByRole("heading", { name: "Not allowed." })).toBeVisible();
    await expect(page.locator(".riso-admin-db")).toHaveCount(0);

    // The server checks for itself: 403 for a member on any /admin route...
    expect((await page.request.get("/api/admin/members")).status()).toBe(403);
    expect((await page.request.get("/api/admin/anything")).status()).toBe(403);
    expect((await page.request.get("/api/admin/stats")).status()).toBe(403);
    expect((await page.request.get("/api/admin/stats/any-id/timeline")).status()).toBe(403);
    expect((await page.request.get("/api/admin/ai-usage")).status()).toBe(403);
    expect((await page.request.post("/api/admin/members/any-id/reset-link")).status()).toBe(403);
    expect((await page.request.put("/api/admin/ai-limit", { data: { limit: 9999 } })).status()).toBe(403);
    // ...and 401 for someone not logged in.
    const anonymous = await playwright.request.newContext({ baseURL: "http://localhost:4000" });
    expect((await anonymous.get("/api/admin/members")).status()).toBe(401);
    await anonymous.dispose();

    await page.getByRole("button", { name: "Back to Home" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator(".tab.active")).toHaveText("Home");
  });

  test("nobody can sign up with a listed email that has no account", async ({ page }) => {
    await signUp(page, UNCLAIMED);
    await expect(page.getByText("An account with that email already exists.")).toBeVisible();
    expect(await prisma.user.findUnique({ where: { email: UNCLAIMED } })).toBeNull();
  });
});

test.describe("on a phone, in French", () => {
  test.use({ viewport: { width: 390, height: 844 }, locale: "fr-CA" });

  test("the admin opens Admin from the avatar menu and the page fits", async ({ page }) => {
    await adminAccount("fr");
    await page.goto("/");
    await logIn(page, ADMIN, PASSWORD);

    await (await accountButton(page, "Outils")).click();
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole("heading", { name: "Derrière le comptoir." })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Membres" })).toBeVisible();
    await expect(page.locator(".riso-admin-members .riso-admin-table tbody tr", { hasText: ADMIN }).getByText("Vous", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Statistiques" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Utilisation de l'IA" })).toBeVisible();
    await expect(page.getByText("Bientôt")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
