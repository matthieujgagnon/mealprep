import { expect, realNow, test } from "./spec-clock.js";
import { PrismaClient } from "@prisma/client";

// About you (components/AboutYou.jsx, server routes/aboutYou.js): private answers, all optional.
// Opened from the account menu; saved answers come back; allergies only with their tick box; Home
// asks once (a card) for an account a week old, and Skip stops it. With SHOTS=<folder>, it also
// saves screenshots there.

const prisma = new PrismaClient();
const SHOTS = process.env.SHOTS || null;
const PHONE = { width: 390, height: 844 };

test.afterAll(async () => {
  await prisma.$disconnect();
});

async function shot(page, name, opts = {}) {
  if (!SHOTS) return;
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/${name}.png`, ...opts });
}

test("about you: answer privately from the account menu, and Home asks once", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.getByLabel("Name", { exact: false }).first().fill("Matt");
  const email = `about+${Date.now()}-${Math.floor(Math.random() * 1e4)}@example.com`;
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".tab.active")).toBeVisible();

  // A new account: Home doesn't ask yet.
  await expect(page.locator(".ay-ask")).toHaveCount(0);

  // The account menu keeps its look, with one more row.
  await page.locator(".app-header").getByRole("button", { name: "Account" }).click();
  await shot(page, "1-menu-row");
  await page.getByRole("button", { name: "About you", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "About you" });
  await expect(sheet.getByText("Everything here is optional and private.")).toBeVisible();

  await sheet.getByLabel("Month").selectOption({ label: "June" });
  await sheet.getByPlaceholder("Day").fill("24");
  await sheet.getByPlaceholder("City").fill("Montréal");
  await sheet.getByPlaceholder("H2T 2S3").fill("h2t2s3");
  await sheet.getByRole("button", { name: "One more Adults" }).click();
  await sheet.getByRole("button", { name: "One more Adults" }).click();
  await sheet.getByRole("button", { name: "One more Kids" }).click();
  await sheet.getByRole("button", { name: "Everything", exact: true }).click();
  await expect(sheet.getByRole("button", { name: "Shellfish" })).toHaveCount(0);
  await sheet.getByLabel("Yes, keep my allergies to warn me on recipes.").check();
  await sheet.getByRole("button", { name: "Shellfish" }).click();
  await sheet.getByRole("button", { name: "Comfortable" }).click();
  await sheet.getByRole("button", { name: "Maxi" }).click();
  await sheet.getByRole("button", { name: "IGA" }).click();
  await sheet.getByRole("button", { name: "A friend" }).click();
  await sheet.evaluate((el) => {
    for (const n of [el, ...el.querySelectorAll("*")]) if (n.scrollTop) n.scrollTop = 0;
  });
  await shot(page, "2-about-you-top");
  await sheet.getByRole("button", { name: "Save", exact: true }).scrollIntoViewIfNeeded();
  await shot(page, "3-about-you-bottom");
  await sheet.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".riso-toast, [role=status]").filter({ hasText: "Saved. Only you see this." }).first()).toBeVisible();

  const saved = (await (await page.request.get("/api/about-you")).json()).profile;
  expect(saved).toMatchObject({ birthMonth: 6, birthDay: 24, city: "Montréal", postalCode: "H2T 2S3", adults: 2, kids: 1, eats: "everything", allergiesOk: true, allergies: ["shellfish"], cookingLevel: "comfortable", favouriteStores: ["Maxi", "IGA"], heardFrom: "friend" });

  // A postal code it can't read is pointed at, not saved.
  await page.locator(".app-header").getByRole("button", { name: "Account" }).click();
  await page.getByRole("button", { name: "About you", exact: true }).click();
  await expect(sheet.getByPlaceholder("City")).toHaveValue("Montréal");
  await sheet.getByPlaceholder("H2T 2S3").fill("90210");
  await sheet.getByRole("button", { name: "Save", exact: true }).click();
  await expect(sheet.getByText("That doesn't look like a Canadian postal code")).toBeVisible();
  await page.keyboard.press("Escape");

  // A week later, with nothing answered: Home asks once; Skip stops it.
  const me = await prisma.user.findUnique({ where: { email } });
  await prisma.aboutYou.delete({ where: { userId: me.id } });
  await prisma.user.update({ where: { id: me.id }, data: { createdAt: realNow(-8 * 86400000) } });
  await page.goto("/");
  await expect(page.locator(".ay-ask")).toContainText("Tell us a bit about you");
  await shot(page, "4-home-asks-once");
  await page.locator(".ay-ask").getByRole("button", { name: "Skip" }).click();
  await expect(page.locator(".ay-ask")).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".tab.active")).toBeVisible();
  await page.waitForTimeout(800);
  await expect(page.locator(".ay-ask")).toHaveCount(0);

  await prisma.user.delete({ where: { id: me.id } });
});
