import { expect, realNow, test } from "./spec-clock.js";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import sharp from "sharp";
import os from "node:os";
import path from "node:path";
import { accountButton } from "./account-menu.js";

// Profile photos (components/ProfilePhotoSheet.jsx, server routes/profilePhoto.js): the account
// menu's Add a photo, fitting it in the circle, Save; the photo then shows in the header, on a
// friend's Friends page and on your own row of the family vote. A stranger can't load it, and
// Remove photo brings the letter back. With SHOTS=<folder>, it also saves screenshots there.

const prisma = new PrismaClient();
const ADMIN = "e2e-photo-admin@example.com";
const SHOTS = process.env.SHOTS || null;
const PHONE = { width: 390, height: 844 };

test.describe.configure({ mode: "serial" });
test.afterAll(async () => {
  await prisma.$disconnect();
});

async function shot(page, name) {
  if (!SHOTS) return;
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

// A sample "photo": a drawn person on a background, bigger than the circle and not square.
async function samplePhoto() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900">
    <rect width="1200" height="900" fill="#9ec5ff"/><rect y="640" width="1200" height="260" fill="#7fae6a"/>
    <path d="M380 900c20-190 120-280 220-280s200 90 220 280z" fill="#ff48b0"/>
    <circle cx="600" cy="420" r="150" fill="#e8b48f"/>
    <path d="M450 400c0-110 70-170 150-170s150 60 150 170c-30-50-80-80-150-80s-120 30-150 80z" fill="#3a2a20"/>
    <circle cx="550" cy="440" r="13" fill="#16181f"/><circle cx="650" cy="440" r="13" fill="#16181f"/>
    <path d="M555 505c25 22 65 22 90 0" stroke="#16181f" stroke-width="10" fill="none" stroke-linecap="round"/></svg>`;
  const file = path.join(os.tmpdir(), `profile-sample-${Date.now()}.jpg`);
  await sharp(Buffer.from(svg)).jpeg().toFile(file);
  return file;
}

async function signUp(page, name) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.getByLabel("Name", { exact: false }).first().fill(name);
  await page.fill('input[type="email"]', `photo+${name.toLowerCase()}-${Date.now()}-${Math.floor(Math.random() * 1e4)}@example.com`);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".tab.active")).toBeVisible();
  return (await (await page.request.get("/api/auth/me")).json()).id;
}

test("add a profile photo, see it where friends and family see you, and remove it", async ({ browser }) => {
  await prisma.user.deleteMany({ where: { email: ADMIN } });
  const matt = await prisma.user.create({ data: { email: ADMIN, name: "Matt Gagnon", passwordHash: await bcrypt.hash("adminpass123", 10), locale: "en" } });

  const mattCtx = await browser.newContext({ viewport: PHONE, isMobile: true, hasTouch: true });
  const page = await mattCtx.newPage();
  await page.goto("/");
  await page.fill('input[type="email"]', ADMIN);
  await page.fill('input[type="password"]', "adminpass123");
  await page.locator('input[type="password"]').press("Enter");
  await expect(page.locator(".tab.active")).toBeVisible();

  // The account menu: a big circle with the letter, and Add a photo.
  await page.locator(".app-header").getByRole("button", { name: "Account" }).click();
  const add = page.getByRole("button", { name: "Add a photo", exact: true }).last();
  await expect(add).toBeVisible();
  await expect(page.locator(".account-menu-photo-hint")).toHaveText("Your friends and family see it instead of your letter.");
  await shot(page, "1-menu-add-a-photo");
  await add.click();

  // The sheet: Take a photo / Choose a photo; a chosen photo goes in the circle with Zoom.
  const sheet = page.getByRole("dialog", { name: "Your photo" });
  await expect(sheet.getByRole("button", { name: "Take a photo" })).toBeVisible();
  await expect(sheet).toContainText("Shown to your friends, your groups and your family vote.");
  await shot(page, "2-sheet");
  await sheet.locator('input[type="file"]:not([capture])').setInputFiles(await samplePhoto());
  const crop = sheet.getByRole("img", { name: /Your photo in the circle/ });
  await expect(crop.locator("img")).toBeVisible();
  await sheet.getByLabel("Zoom").fill("1.6");
  await crop.focus();
  await page.keyboard.press("ArrowUp");
  await shot(page, "3-fit-in-circle");
  await sheet.getByRole("button", { name: "Save photo" }).click();
  await expect(page.locator(".riso-toast, [role=status]").filter({ hasText: "Photo saved." }).first()).toBeVisible();

  // The header now shows the photo, and the menu says Change photo.
  await expect(page.locator(".app-header-avatar-btn img.face-photo")).toBeVisible();
  const me = await (await page.request.get("/api/auth/me")).json();
  expect(me.photoUrl).toMatch(new RegExp(`^/api/profile-photo/${matt.id}\\?v=\\d+$`));
  await page.locator(".app-header").getByRole("button", { name: "Account" }).click();
  await expect(page.getByRole("button", { name: "Change photo", exact: true }).last()).toBeVisible();
  await shot(page, "4-menu-with-photo");
  await page.keyboard.press("Escape");

  // Your own row of the family vote wears it.
  await page.goto("/");
  await (await accountButton(page, "Family vote")).click();
  await expect(page.locator(".fam-dot img.face-photo").first()).toBeVisible();
  await shot(page, "5-family-vote");

  // A friend sees it on their Friends page, and on the recipe Matt sent; a stranger can't load it.
  const samCtx = await browser.newContext({ viewport: PHONE, isMobile: true, hasTouch: true });
  const sam = await samCtx.newPage();
  const samId = await signUp(sam, "Sam");
  await prisma.friendship.create({ data: samId < matt.id ? { userAId: samId, userBId: matt.id } : { userAId: matt.id, userBId: samId } });
  const source = await prisma.recipe.create({ data: { userId: matt.id, title: "Tourtière", instructions: "[]", inCookbook: true, photoUrl: "/examples/poulet-sur-plaque.svg" } });
  await prisma.recipe.create({
    data: { userId: samId, title: "Tourtière", instructions: "[]", photoUrl: "/examples/poulet-sur-plaque.svg", sharedById: matt.id, sharedByName: "Matt", sharedSourceId: source.id, sharedAt: realNow(), sharedSeen: false },
  });
  await sam.goto("/");
  await (await accountButton(sam, "Friends")).click();
  await expect(sam.locator(".fp-face img.face-photo").first()).toBeVisible();
  await expect(sam.locator(".fp-from-face img.face-photo")).toBeVisible();
  await shot(sam, "6-friend-sees-it");
  expect((await sam.request.get(me.photoUrl)).status()).toBe(200);

  const strangerCtx = await browser.newContext();
  const stranger = await strangerCtx.newPage();
  await signUp(stranger, "Stranger");
  expect((await stranger.request.get(me.photoUrl)).status()).toBe(404);

  // Remove photo: the letter comes back, and the photo is gone for everyone.
  await page.locator(".app-header").getByRole("button", { name: "Account" }).click();
  await page.getByRole("button", { name: "Change photo", exact: true }).last().click();
  await expect(sheet.getByRole("button", { name: "Remove photo" })).toBeVisible();
  await sheet.getByRole("button", { name: "Remove photo" }).click();
  await expect(page.locator(".riso-toast, [role=status]").filter({ hasText: "Photo removed." }).first()).toBeVisible();
  await expect(page.locator(".app-header-avatar-btn img")).toHaveCount(0);
  await expect(page.locator(".app-header-avatar-btn")).toHaveText("M");
  expect((await sam.request.get(me.photoUrl)).status()).toBe(404);

  await prisma.user.deleteMany({ where: { id: { in: [samId, matt.id] } } });
  await Promise.all([mattCtx.close(), samCtx.close(), strangerCtx.close()]);
});
