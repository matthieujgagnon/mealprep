import { expect, test } from "./spec-clock.js";

// The Privacy page is open to everyone: the signup form links to it before
// anyone has an account, and it reads in both languages.
test("the Privacy page opens from signup, signed out, in English and French", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up" }).click();
  const link = page.locator(".riso-auth-privacy a");
  await expect(link).toHaveText("Privacy");
  await expect(link).toHaveAttribute("href", "/privacy");

  await page.goto("/privacy");
  await expect(page.getByRole("heading", { level: 1, name: "Privacy" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Who's in charge" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "What the usage log never keeps" })).toBeVisible();
  await expect(page.locator('.riso-privacy-card a[href^="mailto:"]').first()).toBeVisible();

  await page.getByRole("button", { name: "Français", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Confidentialité" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Qui est responsable" })).toBeVisible();

  // Fits a phone: no sideways scroll.
  await page.setViewportSize({ width: 390, height: 844 });
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(390);
});
