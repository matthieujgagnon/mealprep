import { expect, realNow, test } from "./spec-clock.js";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

// Open signup and the Stats page. Anyone signs up with no code; the "help improve
// the app" box is off unless ticked, and only a person who ticked it has their
// pages and actions logged (server/src/lib/usage.js). The admin's Stats page
// (/admin/stats) shows that person, their first steps and their timeline.
// playwright.config.js lists e2e-stats-admin@example.com in ADMIN_EMAILS.
const prisma = new PrismaClient();
const ADMIN = "e2e-stats-admin@example.com";
const PASSWORD = "statspass123";

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1280, height: 900 }, locale: "en-CA" });

const uniqueEmail = (prefix) => `${prefix}+${Date.now()}-${Math.floor(Math.random() * 10000)}@example.com`;

async function signUp(page, email, { share }) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up" }).click();
  // No invite code any more.
  await expect(page.locator('input[name="invite"]')).toHaveCount(0);
  const box = page.getByRole("checkbox", { name: /Help improve the app/ });
  await expect(box).not.toBeChecked();
  if (share) await box.check();
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".app-header")).toBeVisible();
}

test.afterAll(async () => {
  await prisma.$disconnect();
});

test("signup needs no code, and only a person who ticked the box is logged", async ({ page, browser }) => {
  await page.clock.setFixedTime(realNow());
  const sharer = uniqueEmail("stats-sharer");
  await signUp(page, sharer, { share: true });
  await page.getByRole("button", { name: "Planner", exact: true }).click();
  await page.getByRole("button", { name: "Grocery", exact: true }).click();
  // Events go in the background; hiding the page sends what is waiting.
  await page.evaluate(() => Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true }));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  const user = await prisma.user.findUnique({ where: { email: sharer } });
  expect(user.shareUsage).toBe(true);
  await expect.poll(async () => prisma.usageEvent.count({ where: { userId: user.id, name: "screen_view" } })).toBeGreaterThan(1);
  expect(await prisma.usageEvent.count({ where: { userId: user.id, name: "signup" } })).toBe(1);

  // Someone who leaves the box unticked: nothing is logged.
  const context = await browser.newContext({ locale: "en-CA" });
  const other = await context.newPage();
  const quiet = uniqueEmail("stats-quiet");
  await signUp(other, quiet, { share: false });
  await other.getByRole("button", { name: "Planner", exact: true }).click();
  await other.waitForTimeout(6000);
  const quietUser = await prisma.user.findUnique({ where: { email: quiet } });
  expect(quietUser.shareUsage).toBe(false);
  expect(await prisma.usageEvent.count({ where: { userId: quietUser.id } })).toBe(0);

  // The account menu switches it on, and says so.
  // It is a switch, off for now, and the menu stays open while it flips.
  await other.locator(".app-header").getByRole("button", { name: "Account" }).click();
  const sharing = other.getByRole("switch", { name: "Sharing usage" });
  await expect(sharing).toHaveAttribute("aria-checked", "false");
  await sharing.click();
  await expect(sharing).toHaveAttribute("aria-checked", "true");
  await expect(other.getByText(/The app now keeps a private log/)).toBeVisible();
  expect((await prisma.user.findUnique({ where: { email: quiet } })).shareUsage).toBe(true);
  await context.close();
});

test("the admin's Stats page shows people, first steps and a timeline", async ({ page }) => {
  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  await prisma.user.upsert({ where: { email: ADMIN }, update: { passwordHash }, create: { email: ADMIN, passwordHash, locale: "en" } });
  const tester = uniqueEmail("stats-tester");
  const user = await prisma.user.create({ data: { email: tester, name: "Stats Tester", passwordHash: "x", shareUsage: true, lastActiveAt: realNow() } });
  await prisma.usageEvent.createMany({
    data: [
      { userId: user.id, name: "signup", createdAt: realNow(-20 * 60_000) },
      { userId: user.id, name: "screen_view", detail: "planner", createdAt: realNow(-19 * 60_000) },
      { userId: user.id, name: "recipe_import_failed", detail: "fetch", createdAt: realNow(-10 * 60_000) },
      { userId: user.id, name: "recipe_imported", createdAt: realNow(-9 * 60_000) },
      // Quick page-hopping, folded into one group, then where they stopped.
      ...["home", "collection", "grocery", "flyers"].map((detail, i) => ({ userId: user.id, name: "screen_view", detail, createdAt: realNow(-8 * 60_000 + i * 1000) })),
      { userId: user.id, name: "screen_view", detail: "inventory", createdAt: realNow(-7 * 60_000) },
      // Steps the app takes on its own are hidden.
      { userId: user.id, name: "app_opened", createdAt: realNow(-20 * 60_000) },
      { userId: user.id, name: "api", detail: "POST /api/deals/aisles", props: { status: 200 }, createdAt: realNow(-8 * 60_000 + 1500) },
    ],
  });

  await page.goto("/admin/stats");
  await page.fill('input[type="email"]', ADMIN);
  await page.fill('input[type="password"]', PASSWORD);
  await page.locator('input[type="password"]').press("Enter");
  await expect(page.locator(".riso-stats-tiles")).toBeVisible();
  // What to work on: at least one plain-language insight, each with what it means and what to try.
  const insights = page.locator(".riso-stats-insight");
  await expect(insights.first()).toBeVisible();
  await expect(insights.first()).toContainText("What it means");
  await expect(insights.first()).toContainText("Try this");
  // The guide opens.
  await page.getByText("How to read your Stats").click();
  await expect(page.locator(".riso-guide-card")).toHaveCount(6);
  await expect(page.getByText("Find the big drop")).toBeVisible();
  await expect(page.locator(".riso-stats-funnel li")).toHaveCount(5);
  const row = page.locator(".riso-stats-table tbody tr", { hasText: tester });
  await expect(row).toBeVisible();
  // Admins are left out unless switched on.
  await expect(page.locator(".riso-stats-table tbody tr", { hasText: ADMIN })).toHaveCount(0);
  await page.getByRole("switch", { name: "Include admins" }).click();
  await expect(page.locator(".riso-stats-table tbody tr", { hasText: ADMIN })).toBeVisible();

  await row.getByRole("button", { name: /Show Stats Tester's journey/ }).click();
  const timeline = page.locator(".riso-stats-timeline");
  await expect(timeline.locator(".riso-journey-stop").first()).toContainText("Signed up");
  await expect(timeline.locator(".riso-journey-stop").nth(1)).toContainText("Planner");
  await expect(timeline).toContainText("Recipe import failed: the site couldn't be reached");
  await expect(timeline).toContainText("Signed up");
  await expect(timeline).toContainText("Stats Tester's journey");
  // The 9-minute wait before the failed import is a long pause, the import a first win, and the last step where they stopped.
  await expect(timeline.locator(".riso-journey-path > li.pause")).toHaveCount(1);
  await expect(timeline).toContainText("Paused 9 minutes");
  await expect(timeline.locator(".riso-journey-wins li.done")).toContainText("Imported a first recipe");
  await expect(timeline.locator(".riso-journey-wins li.done")).toHaveCount(1);
  await expect(timeline.locator(".riso-journey-group")).toContainText("Looked around: 3 pages");
  await expect(timeline).toContainText("Hidden: 2 steps the app took on its own");
  await expect(timeline).not.toContainText("/api/");
  await expect(timeline.locator(".riso-journey-stop.stop")).toContainText("Inventory");
  await expect(timeline).toContainText("Stopped here");
  await expect(timeline.locator(".riso-journey-reading")).toContainText("Paused 9 minutes");
  await timeline.screenshot({ path: "test-results/stats-journey.png" });
  await page.screenshot({ path: "test-results/stats-page.png", fullPage: true });

  await prisma.user.delete({ where: { id: user.id } });
});
