import { expect, realNow, test } from "./spec-clock.js";

// Home greets by the nickname, or else the first name (« Bonjour, Alex. », lib/greetName.js). Signup
// asks for the full name and an optional nickname; an account with no name is asked on Home, in the
// name's place (components/Home.jsx, AskName, PATCH /api/auth/me { name, nickname }).

function uniqueEmail(prefix) {
  return `${prefix}+${realNow().getTime()}-${Math.floor(Math.random() * 100000)}@example.com`;
}

async function signUp(page, { name, nickname } = {}) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up" }).click();
  if (name) await page.getByLabel("Full name").fill(name);
  if (nickname) await page.getByLabel("Nickname (optional)").fill(nickname);
  await page.fill('input[type="email"]', uniqueEmail("home-name"));
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".home-page")).toBeVisible();
}

const title = (page) => page.locator(".riso-home-greeting-title");
const ask = (page) => page.locator(".riso-home-ask-name");
const me = async (page) => (await page.request.get("/api/auth/me")).json();

test("the full name is kept; Home greets by the first name, and asks nothing", async ({ page }) => {
  await signUp(page, { name: "Alexandre Tremblay" });
  await expect(title(page)).toContainText("Alexandre.");
  await expect(title(page)).not.toContainText("Tremblay");
  await expect(ask(page)).toHaveCount(0);
  expect(await me(page)).toMatchObject({ name: "Alexandre Tremblay", nickname: null });
});

test("a nickname is the greeting and the round button's initial", async ({ page }) => {
  await signUp(page, { name: "Alexandre Tremblay", nickname: "Max" });
  await expect(title(page)).toContainText("Max.");
  await expect(page.locator(".app-header-avatar-btn")).toContainText("M");
});

test("no name: Home never shows the email, asks for it, then greets on every load", async ({ page }) => {
  await signUp(page);
  await expect(title(page)).toHaveText(/^Good (morning|afternoon|evening)\.$/);
  const save = ask(page).getByRole("button", { name: "Save" });
  await expect(save).toBeDisabled();
  await ask(page).getByLabel("Full name").fill("  Sam   Roy ");
  await save.click();
  await expect(title(page)).toContainText("Sam.");
  await expect(ask(page)).toHaveCount(0);
  expect(await me(page)).toMatchObject({ name: "Sam Roy", nickname: null });
  await page.reload();
  await expect(title(page)).toContainText("Sam.");
});

test("the server refuses a bad name or nickname, and an empty nickname clears it", async ({ page }) => {
  await signUp(page, { name: "Lee Park", nickname: "Lee-Lee" });
  for (const data of [{ name: "   " }, { name: "x".repeat(81) }, { name: 42 }, { nickname: "x".repeat(41) }]) {
    expect((await page.request.patch("/api/auth/me", { data })).status()).toBe(400);
  }
  expect(await me(page)).toMatchObject({ name: "Lee Park", nickname: "Lee-Lee" });
  expect((await page.request.patch("/api/auth/me", { data: { nickname: "" } })).status()).toBe(200);
  expect((await me(page)).nickname).toBeNull();
});
