import { expect, test } from "./spec-clock.js";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

// Law 25 in Admin → Members: a member's ⋯ menu downloads everything the app
// keeps about them (a .zip) and deletes their account after a check where the
// admin types their email. playwright.config.js lists e2e-reset-admin in
// ADMIN_EMAILS; the accounts are made straight in the database.
const prisma = new PrismaClient();
const ADMIN = "e2e-reset-admin@example.com";
const PASSWORD = "adminpass123";

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1280, height: 900 }, locale: "en-CA" });

test.afterAll(async () => {
  await prisma.$disconnect();
});

test("an admin downloads a member's info, then deletes their account for good", async ({ page }) => {
  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  await prisma.user.upsert({ where: { email: ADMIN }, update: { passwordHash, locale: "en" }, create: { email: ADMIN, passwordHash, locale: "en" } });
  const member = `law25+${Date.now()}-${Math.floor(Math.random() * 10000)}@example.com`;
  const user = await prisma.user.create({ data: { email: member, passwordHash, locale: "fr" } });
  await prisma.recipe.create({ data: { userId: user.id, title: "Pâté chinois", instructions: "Bake." } });

  await page.goto("/admin");
  await page.fill('input[type="email"]', ADMIN);
  await page.fill('input[type="password"]', PASSWORD);
  await page.locator('input[type="password"]').press("Enter");
  await expect(page.locator(".app-header")).toBeVisible();

  // The admin's own row can't be deleted.
  const own = page.locator(".riso-admin-members .riso-admin-table tbody tr", { hasText: ADMIN });
  await own.getByRole("button", { name: `Actions for ${ADMIN}` }).click();
  await expect(page.getByRole("menuitem", { name: "Download their info" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Delete account…" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.locator(".riso-rc-menu-catcher").click();

  const row = page.locator(".riso-admin-members .riso-admin-table tbody tr", { hasText: member });
  await row.getByRole("button", { name: `Actions for ${member}` }).click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "Download their info" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^cookbook-law25-.*\.zip$/);

  await row.getByRole("button", { name: `Actions for ${member}` }).click();
  await page.getByRole("menuitem", { name: "Delete account…" }).click();
  const dialog = page.getByRole("dialog", { name: `Delete ${member} forever?` });
  await expect(dialog).toContainText("1 recipe");
  const go = dialog.getByRole("button", { name: "Delete forever" });
  await expect(go).toBeDisabled();
  await dialog.getByLabel("Type their email to confirm").fill("someone@else.com");
  await expect(go).toBeDisabled();
  await dialog.getByLabel("Type their email to confirm").fill(member.toUpperCase());
  await go.click();

  await expect(dialog).toContainText("Account deleted");
  await expect(dialog).toContainText("Reply to them");
  expect(await prisma.user.count({ where: { email: member } })).toBe(0);
  expect(await prisma.recipe.count({ where: { userId: user.id } })).toBe(0);
  await dialog.getByRole("button", { name: "Close" }).last().click();
  await expect(row).toHaveCount(0);
});
