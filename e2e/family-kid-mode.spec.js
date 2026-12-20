import { expect, test } from "./spec-clock.js";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { accountButton } from "./account-menu.js";

// Family vote's Kid mode (components/FamilyKidMode.jsx): a parent opens it and hands the phone over;
// a kid picks their face, ranks only the choices (a meal they can't eat is greyed), suggests a meal
// that waits for a parent, and Exit needs a press-and-hold. The parent then sees "Ideas from the kids".
// With SHOTS=<folder>, it also saves screenshots there.

const prisma = new PrismaClient();
const ADMIN = "e2e-kidmode-admin@example.com";
const SHOTS = process.env.SHOTS || null;
const PHONE = { width: 390, height: 844 };

test.describe.configure({ mode: "serial" });
test.afterAll(async () => {
  await prisma.$disconnect();
});

async function shot(page, name) {
  if (!SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

const RECIPES = [
  { title: "Lentil curry", photo: "/examples/soupe-aux-pois.svg", ingredients: ["red lentils", "coconut milk"] },
  { title: "Shrimp tacos", photo: "/examples/salade-pois-chiches.svg", ingredients: ["shrimp", "tortillas"] },
  { title: "Sheet-pan chicken", photo: "/examples/poulet-sur-plaque.svg", ingredients: ["chicken thighs", "potatoes"] },
  { title: "Spaghetti with meat sauce", photo: "/examples/spaghetti-sauce-viande.svg", ingredients: ["spaghetti", "ground beef"] },
  { title: "Pancakes for supper", photo: "/examples/gruau-du-soir.svg", ingredients: ["flour", "eggs", "milk"] },
];

test("kid mode: a kid ranks only the choices, suggests a meal, and a parent adds it", async ({ page }) => {
  await prisma.user.deleteMany({ where: { email: ADMIN } });
  await prisma.user.create({ data: { email: ADMIN, name: "Matt Gagnon", passwordHash: await bcrypt.hash("adminpass123", 10), locale: "en" } });
  await page.setViewportSize(PHONE);
  await page.goto("/");
  await page.fill('input[type="email"]', ADMIN);
  await page.fill('input[type="password"]', "adminpass123");
  await page.locator('input[type="password"]').press("Enter");
  await expect(page.locator(".tab.active")).toBeVisible();
  const ids = {};
  for (const r of RECIPES) {
    const res = await page.request.post("/api/recipes", {
      data: { title: r.title, photoUrl: r.photo, baseServings: 4, inCookbook: true, ingredients: r.ingredients.map((name) => ({ name })), instructions: ["Cook."] },
    });
    ids[r.title] = (await res.json()).id;
  }
  // The family and the ballot, through the API: Ava (kid, no shellfish), three parents' picks.
  const week = (await (await page.request.get("/api/family?week=" + new Date().toISOString().slice(0, 10))).json()).weekStart;
  await page.request.post("/api/family/members", { data: { name: "Ava", role: "kid", diets: [{ tag: "noShellfish", days: [] }] } });
  for (const title of ["Lentil curry", "Shrimp tacos", "Sheet-pan chicken"]) {
    await page.request.post("/api/family/nominations", { data: { weekStart: week, recipeId: ids[title], parentsPick: true } });
  }
  await page.reload();
  await (await accountButton(page, "Family vote")).click();
  await page.getByRole("button", { name: "Kid mode" }).click();

  const kid = page.getByRole("dialog", { name: "Kid mode" });
  await expect(kid.getByRole("heading", { name: "Who's voting?" })).toBeVisible();
  await shot(page, "k1-who");
  await kid.locator(".kid-face").filter({ hasText: "Ava" }).click();

  // Only the choices: no Veto, no points; shrimp is greyed with why.
  await expect(kid.getByText("Not for you: No shellfish")).toBeVisible();
  await expect(kid.locator(".kid-meal").filter({ hasText: "Shrimp tacos" })).toBeDisabled();
  await expect(kid.getByRole("button", { name: /Veto/ })).toHaveCount(0);
  await kid.locator(".kid-meal").filter({ hasText: "Sheet-pan chicken" }).click();
  await expect(kid.locator(".kid-meal").filter({ hasText: "Sheet-pan chicken" }).locator(".kid-rank")).toHaveText("1");
  await kid.locator(".kid-meal").filter({ hasText: "Lentil curry" }).click();
  await shot(page, "k2-vote");

  // Suggest a meal: it waits for a parent.
  await kid.getByRole("tab", { name: "Suggest a meal" }).click();
  await expect(kid.getByText("You can suggest 2 meals this week.")).toBeVisible();
  await kid.locator(".kid-meal").filter({ hasText: "Pancakes for supper" }).click();
  await shot(page, "k3-suggest");
  await kid.getByRole("button", { name: "Ask to add it" }).click();
  await expect(kid.locator(".kid-mine")).toContainText("Waiting for a parent");
  await expect(kid.getByText("You can suggest 1 more meal this week.")).toBeVisible();

  // She can eat 2 of the 3 meals on the ballot, so 2 picks are all she needs: Done, and her face says so.
  await kid.getByRole("tab", { name: "Vote" }).click();
  await kid.getByRole("button", { name: "Done!" }).click();
  await expect(kid.locator(".kid-face").filter({ hasText: "Ava" })).toContainText("Done");
  await expect(kid.locator(".kid-face").filter({ hasText: "Matt" })).toContainText("3 picks left");

  // A quick tap on Exit does nothing; holding it leaves.
  await kid.getByRole("button", { name: /Exit kid mode/ }).click();
  await expect(kid).toBeVisible();
  const exit = kid.getByRole("button", { name: /Exit kid mode/ });
  const box = await exit.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1000);
  await page.mouse.up();
  await expect(kid).toBeHidden();

  // The parent sees the idea and adds it to the ballot.
  const ideas = page.locator(".fam-ideas");
  await expect(ideas).toContainText("Pancakes for supper");
  await expect(ideas).toContainText("From Ava");
  await shot(page, "k4-parent-ideas");
  await ideas.getByRole("button", { name: "Add to ballot" }).click();
  await expect(page.locator(".fam-ideas")).toHaveCount(0);
  await expect(page.locator(".fam-card").filter({ hasText: "Pancakes for supper" })).toContainText("Added by Ava");
});
