import { expect, test, thisMonday } from "./spec-clock.js";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { accountButton } from "./account-menu.js";

// Family vote, step 1 (components/Family.jsx, server routes/family.js), for the admin only for now:
// add a kid with a diet, put meals on the ballot (a parents' pick, and one the kid adds), vote as
// two people, approve the winner for a day (only the family's choice: the Planner is the parents' own
// "Add to Planner"), and the
// phone's two tabs. With SHOTS=<folder>, it also saves screenshots there.

const prisma = new PrismaClient();
const ADMIN = "e2e-family-admin@example.com";
const SHOTS = process.env.SHOTS || null;

test.describe.configure({ mode: "serial" });
test.afterAll(async () => {
  await prisma.$disconnect();
});

async function shot(page, name) {
  if (!SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

const RECIPES = [
  { title: "Lentil curry", photo: "/examples/soupe-aux-pois.svg", ingredients: ["red lentils", "coconut milk", "onion"] },
  { title: "Shrimp tacos", photo: "/examples/salade-pois-chiches.svg", ingredients: ["shrimp", "tortillas", "cabbage"] },
  { title: "Sheet-pan chicken", photo: "/examples/poulet-sur-plaque.svg", ingredients: ["chicken thighs", "potatoes", "lemon"] },
  { title: "Spaghetti with meat sauce", photo: "/examples/spaghetti-sauce-viande.svg", ingredients: ["spaghetti", "ground beef", "tomatoes"] },
];

test("a family ranks meals and picks a day; a parent adds the winner to the Planner themselves", async ({ page }) => {
  await prisma.user.deleteMany({ where: { email: ADMIN } });
  await page.setViewportSize({ width: 1440, height: 1000 });
  // An admin email can't sign up (lib/admin.js): the account is made here, then logs in.
  await prisma.user.create({ data: { email: ADMIN, name: "Matt Gagnon", passwordHash: await bcrypt.hash("adminpass123", 10), locale: "en" } });
  await page.goto("/");
  await page.fill('input[type="email"]', ADMIN);
  await page.fill('input[type="password"]', "adminpass123");
  await page.locator('input[type="password"]').press("Enter");
  await expect(page.locator(".tab.active")).toBeVisible();
  for (const r of RECIPES) {
    await page.request.post("/api/recipes", {
      data: { title: r.title, photoUrl: r.photo, baseServings: 4, inCookbook: true, ingredients: r.ingredients.map((name) => ({ name })), instructions: ["Cook."] },
    });
  }
  await page.reload();

  await (await accountButton(page, "Family vote")).click();
  await expect(page.getByRole("heading", { name: "Family vote." })).toBeVisible();

  // The family: Matt (parent, made on first open), Sam (parent), Ava (kid, no shellfish).
  await page.getByRole("button", { name: /^Family · 1/ }).click();
  const fam = page.getByRole("dialog", { name: "Your family" });
  await fam.getByLabel("Name").fill("Sam");
  await fam.getByLabel("Role").last().selectOption("parent");
  await fam.getByRole("button", { name: "Add" }).click();
  await expect(fam.locator(".fam-person")).toHaveCount(2);
  await fam.getByLabel("Name").fill("Ava");
  await fam.getByRole("button", { name: "Add" }).click();
  await expect(fam.locator(".fam-person")).toHaveCount(3);
  await fam.locator(".fam-person").nth(2).getByRole("button", { name: "No shellfish" }).click();
  await expect(fam.locator(".fam-person").nth(2).getByRole("button", { name: "No shellfish" })).toHaveAttribute("aria-pressed", "true");
  await shot(page, "f4-family");
  await fam.getByRole("button", { name: "Close" }).click().catch(() => page.keyboard.press("Escape"));
  await expect(fam).toBeHidden();

  // Parents' picks.
  for (const title of ["Lentil curry", "Shrimp tacos", "Sheet-pan chicken"]) {
    await page.getByRole("button", { name: "+ Add a meal" }).click();
    const add = page.getByRole("dialog", { name: "Add a meal to the ballot" });
    await add.getByLabel("Search your recipes").fill(title);
    await add.getByRole("button", { name: title }).click();
    await expect(add).toBeHidden();
  }
  await expect(page.locator(".fam-card")).toHaveCount(3);
  await expect(page.locator(".fam-card").filter({ hasText: "Shrimp tacos" }).locator(".fam-warn")).toContainText("Ava: No shellfish");

  // Ava adds spaghetti, then ranks it first; Matt ranks the curry first.
  await page.locator(".fam-voter").filter({ hasText: "Ava" }).click();
  await expect(page.getByRole("button", { name: "Approve for a day" })).toHaveCount(0); // a kid doesn't approve
  await page.getByRole("button", { name: "+ Add a meal" }).click();
  const add = page.getByRole("dialog", { name: "Add a meal to the ballot" });
  await add.getByRole("button", { name: "Spaghetti with meat sauce" }).click();
  const card = (title) => page.locator(".fam-card").filter({ hasText: title });
  await expect(card("Spaghetti with meat sauce")).toContainText("Added by Ava");
  await card("Spaghetti with meat sauce").getByRole("button", { name: "Rank it" }).click();
  await expect(card("Spaghetti with meat sauce").getByRole("button", { name: "1st" })).toBeVisible();
  await card("Lentil curry").getByRole("button", { name: "Rank it" }).click();
  await shot(page, "f2-kid-voting");

  await page.locator(".fam-voter").filter({ hasText: "Matt" }).click();
  await card("Lentil curry").getByRole("button", { name: "Rank it" }).click();
  await card("Sheet-pan chicken").getByRole("button", { name: "Rank it" }).click();
  await expect(card("Lentil curry")).toContainText("5 pts");
  await expect(page.locator(".fam-card").first()).toContainText("Lentil curry");

  // Ava is away Wednesday; Matt approves the curry for Wednesday: 2 home.
  const wednesday = page.locator(".fam-home tbody tr").filter({ hasText: "Ava" }).locator(".fam-home-cell").nth(2);
  await wednesday.click();
  await expect(wednesday).toHaveAttribute("aria-pressed", "false");
  await card("Lentil curry").getByRole("button", { name: "Approve for a day" }).click();
  await expect(card("Lentil curry").locator(".fam-day").nth(2)).toContainText("2 home");
  await card("Lentil curry").locator(".fam-day").nth(2).click();
  await expect(page.locator(".toast, [role=status]").first()).toContainText("The family picked Lentil curry for Wednesday");
  await expect(page.locator(".fam-menu li").nth(2)).toContainText("Lentil curry");
  await expect(page.locator(".fam-menu li").nth(2)).toContainText("For 2");
  await shot(page, "f1-desktop-parent");

  // The vote stays apart from the Planner: nothing was planned.
  const planned = await page.evaluate(async (w) => (await fetch(`/api/planner?week=${w}`, { credentials: "include" })).json(), thisMonday());
  expect(planned.filter((e) => e.recipe?.title === "Lentil curry")).toHaveLength(0);
  // A parent adds it themselves: "Add to Planner" opens the app's slot picker.
  await card("Lentil curry").getByRole("button", { name: "Add to Planner" }).click();
  await expect(page.locator(".slot-picker, [class*=slot-picker], [role=dialog]").first()).toBeVisible();
  await shot(page, "f3-add-to-planner");
  await page.keyboard.press("Escape");

  // Phone: two tabs.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await (await accountButton(page, "Family vote")).click();
  await expect(page.getByRole("button", { name: "Ballot" })).toBeVisible();
  await shot(page, "f5-phone-ballot");
  await page.getByRole("button", { name: "The week" }).click();
  await expect(page.locator(".fam-home")).toBeVisible();
  await shot(page, "f6-phone-week");
});
