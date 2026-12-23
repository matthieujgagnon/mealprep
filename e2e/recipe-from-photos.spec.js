import { expect, test } from "./spec-clock.js";

// Recipes from photos: Recipes' one Import button, Your photos, Check your recipe, Save to Imported
// with Undo, and the two ways it can fail. The reading itself is stood in for here; the server's
// side is server/src/routes/recipeFromPhotos.db.test.js.

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const photo = (name) => ({ name, mimeType: "image/png", buffer: PNG });
const READ = {
  title: "Lentil soup with lemon",
  baseServings: 6,
  prepTimeMinutes: null,
  cookTimeMinutes: 40,
  ingredients: [
    { name: "Red lentils", quantity: 1.5, unit: "cup", notes: null, group: null, unsure: false, position: 0 },
    { name: "Ground cumin", quantity: 1, unit: "tsp", notes: null, group: null, unsure: true, position: 1 },
  ],
  instructions: ["Cook the lentils.", "Serve."],
};

async function openRecipes(page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.fill('input[type="email"]', `photos+${Date.now()}-${Math.floor(Math.random() * 1e4)}@example.com`);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".tab.active")).toHaveText("Home");
  await page.getByRole("button", { name: "Recipes", exact: true }).click();
}
const answer = (page, status, json) => page.route("**/api/recipes/from-photos", (route) => route.fulfill({ status, json }));
async function choose(page, button, files) {
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), button.click()]);
  await chooser.setFiles(files);
}
const importButton = (page) => page.getByRole("button", { name: "Import", exact: true });
const saved = async (page) => (await (await page.request.get("/api/recipes")).json()).filter((r) => r.title === "Lentil soup");

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("two pages are read, checked, fixed and saved to Imported, and Undo takes it back", async ({ page }) => {
    await openRecipes(page);
    await answer(page, 200, { recipe: READ });
    await importButton(page).click();
    const sheet = page.getByRole("dialog", { name: "Import a recipe" });
    await expect(sheet.locator(".rimp-opt b")).toHaveText(["Take a photo", "Choose pictures", "Paste a link", "Open a saved page"]);
    await choose(page, sheet.getByRole("button", { name: /Choose pictures/ }), [photo("a.png")]);
    await choose(page, page.getByRole("button", { name: "Add a page" }), [photo("b.png")]);
    await expect(page.locator(".rimp-page")).toHaveCount(2);
    await page.getByRole("button", { name: "Read this recipe" }).click();

    await expect(page.getByText("One line needs a look.")).toBeVisible();
    await expect(page.getByText("The page doesn't give a prep time.")).toBeVisible();
    await expect(page.getByLabel("Prep", { exact: true })).toHaveValue("");
    expect(await saved(page)).toHaveLength(0); // nothing exists before Save

    // A name is needed; an unreadable amount is confirmed; a line is fixed.
    await page.getByLabel("Name", { exact: true }).fill("");
    await page.getByRole("button", { name: "Save to Imported" }).click();
    await expect(page.getByText("Give your recipe a name.")).toBeVisible();
    await page.getByLabel("Name", { exact: true }).fill("Lentil soup");
    await page.getByRole("button", { name: "Yes, it's right" }).click();
    await expect(page.getByText("needs a look")).toHaveCount(0);
    await page.getByRole("button", { name: /Red lentils/ }).click();
    await page.getByLabel("Amount").fill("2 1/4");
    await page.getByRole("button", { name: "Done" }).click();
    await expect(page.getByRole("button", { name: /2 1\/4 cups/ })).toBeVisible();
    await page.getByRole("button", { name: "Save to Imported" }).click();

    await expect(page.getByText("Saved in Imported")).toBeVisible();
    const [recipe] = await saved(page);
    expect(recipe).toMatchObject({ inImported: true, inCookbook: false, baseServings: 6, prepTimeMinutes: null, cookTimeMinutes: 40 });
    expect(recipe.ingredients[0]).toMatchObject({ name: "Red lentils", quantity: 2.25, unit: "cup" });
    expect(await (await page.request.get("/api/pantry-inventory")).json()).toHaveLength(0); // nothing goes to Inventory
    await page.getByRole("button", { name: "Undo" }).click();
    await expect.poll(async () => (await saved(page)).length).toBe(0);
  });

  test("closing after a reading asks first", async ({ page }) => {
    await openRecipes(page);
    await answer(page, 200, { recipe: READ });
    await importButton(page).click();
    await choose(page, page.getByRole("button", { name: /Take a photo/ }), [photo("a.png")]);
    await page.getByRole("button", { name: "Read this recipe" }).click();
    const check = page.getByRole("dialog", { name: "Check your recipe" });
    await check.getByRole("button", { name: "Close" }).click();
    await page.getByRole("button", { name: "Keep going" }).click();
    await expect(check).toBeVisible();
    await check.getByRole("button", { name: "Close" }).click();
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    await expect(check).toHaveCount(0);
  });

  test("a page that can't be read, then the day's limit, each offer another way", async ({ page }) => {
    await openRecipes(page);
    await answer(page, 422, { error: "x", code: "recipePhotos.unreadable" });
    await importButton(page).click();
    await choose(page, page.getByRole("button", { name: /Choose pictures/ }), [photo("a.png")]);
    await page.getByRole("button", { name: "Read this recipe" }).click();
    await expect(page.getByRole("heading", { name: "We couldn't read a recipe" })).toBeVisible();

    await answer(page, 429, { error: "x", code: "aiLimit", limit: 10 });
    await page.getByRole("button", { name: "Try another photo" }).click();
    await choose(page, page.getByRole("button", { name: "Add a photo" }), [photo("b.png")]);
    await page.getByRole("button", { name: "Read this recipe" }).click();
    await expect(page.getByText("You've used your 10 readings.")).toBeVisible();
    await page.getByRole("button", { name: "Paste a link" }).click();
    await expect(page.getByPlaceholder("Paste the recipe's link here")).toBeFocused();
  });
});

test.describe("on a computer", () => {
  test.use({ viewport: { width: 1280, height: 860 } });

  test("pictures are dropped or pasted on Import, and the photo sits beside the recipe", async ({ page }) => {
    await openRecipes(page);
    await answer(page, 200, { recipe: READ });
    const send = (type, target) =>
      page.evaluate(
        ([kind, sel, b64]) => {
          const data = new DataTransfer();
          data.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], "shot.png", { type: "image/png" }));
          const event = kind === "paste" ? new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }) : new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true });
          document.querySelector(sel).dispatchEvent(event);
        },
        [type, target, PNG.toString("base64")]
      );
    await importButton(page).click();
    await send("drop", ".rimp-dropzone");
    await expect(page.locator(".rimp-page")).toHaveCount(1);
    await send("paste", "body");
    await expect(page.locator(".rimp-page")).toHaveCount(2);
    await page.getByRole("button", { name: "Read this recipe" }).click();
    await expect(page.locator(".rimp-viewer").getByRole("button", { name: "Page 2" })).toBeVisible();
    await page.getByRole("button", { name: "Zoom in" }).click();
    await expect(page.getByRole("button", { name: "Zoom out" })).toBeVisible();
  });

  test("a saved page still imports, from inside Import", async ({ page }) => {
    await openRecipes(page);
    await importButton(page).click();
    const json = JSON.stringify({ "@context": "https://schema.org", "@type": "Recipe", name: "Saved page stew", recipeIngredient: ["2 cups rice"], recipeInstructions: ["Cook."] });
    await choose(page, page.getByRole("button", { name: /Open a saved page/ }), [{ name: "stew.json", mimeType: "application/json", buffer: Buffer.from(json) }]);
    await expect(page.locator(".rpc-title", { hasText: "Saved page stew" })).toBeVisible();
  });
});
