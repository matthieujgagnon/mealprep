import { expect, realNow, specNow, test } from "./spec-clock.js";
import { arrangeShelves, itemForm, pickCompact, selectItems } from "./inventory-form.js";
import { quebecDayIn } from "./quebec-day.js";

// Matt's Inventory design (docs/design/riso-v2-inventory-compact-tiles/): the
// title row with the Compact / Tiles choice (remembered on this device, per
// account), the days-left rule in both views, Recently removed with Put back,
// and the page on a phone (16px sides, full-width shelves, Compact one column,
// Tiles three across, press-and-hold drag for items and shelves).

async function signUp(page, { french = false } = {}) {
  await page.goto("/");
  await page.getByRole("button", { name: french ? "S'inscrire" : "Sign up" }).click();
  await page.fill('input[type="email"]', `inv-ct+${Date.now()}-${Math.floor(Math.random() * 1e4)}@example.com`);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: french ? "Créer un compte" : "Create account" }).click();
  await expect(page.locator(".tab.active")).toBeVisible();
}

const add = (page, data) => page.request.post("/api/pantry-inventory", { data: { location: "fridge", ...data } });
const stock = async (page) => (await page.request.get("/api/pantry-inventory")).json();

async function openInventory(page, label = "Inventory") {
  await page.reload();
  await page.getByRole("button", { name: label, exact: true }).click();
  await expect(page.locator(".inv-shelf").first()).toBeVisible();
}

test.describe("on a computer", () => {
  test.use({ viewport: { width: 1280, height: 1000 } });

  test("the title row, and Compact / Tiles remembered after a reload for this account", async ({ page }) => {
    await signUp(page);
    await add(page, { name: "Eggs", quantity: 8, expiresAt: quebecDayIn(10, specNow()) });
    await openInventory(page);

    // Title row: Scan receipt, Paste a link and + Add item. The view choice, Select and Arrange are on the row above
    // the shelves, and + Add section only shows in Arrange.
    await expect(page.locator(".riso-inv-header-actions > *")).toHaveText(["Scan receipt", "Paste a link", "+ Add item"]);
    await expect(page.locator(".inv-toolbar > button")).toHaveText(["Select", "Arrange"]);
    await expect(page.getByRole("button", { name: "+ Add section" })).toHaveCount(0);
    // No pinned shelf menu any more.
    await expect(page.getByRole("tab")).toHaveCount(0);
    // Tiles to begin with, and nothing is saved until a view is picked.
    await expect(page.getByRole("button", { name: "Tiles" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".inv-tile")).toHaveCount(1);
    await expect(page.locator(".inv-row")).toHaveCount(0);
    const me = await (await page.request.get("/api/auth/me")).json();
    const saved = () => page.evaluate((id) => localStorage.getItem(`mealprep-inventory-view:${id}`), me.id);
    expect(await saved()).toBeNull();

    // A picked view is kept after a reload, in this browser, for this account only:
    // someone who chose Compact keeps Compact.
    await page.getByRole("button", { name: "Compact" }).click();
    await expect(page.locator(".inv-row")).toHaveCount(1);
    await expect(page.locator(".inv-tile")).toHaveCount(0);
    await openInventory(page);
    await expect(page.getByRole("button", { name: "Compact" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".inv-row")).toHaveCount(1);
    expect(await saved()).toBe("compact");

    await page.getByRole("button", { name: "Tiles" }).click();
    await openInventory(page);
    await expect(page.getByRole("button", { name: "Tiles" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".inv-tile")).toHaveCount(1);
    expect(await saved()).toBe("tiles");

    // Clicking a tile opens the pop-up; Escape closes it.
    await page.locator(".inv-tile", { hasText: "Eggs" }).click();
    await expect(itemForm(page)).toBeVisible();
    await expect(page.locator(".inv-tile", { hasText: "Eggs" })).toHaveClass(/active/);
  });

  test("on the use-by day an item says today in both views; Expired only from the next day", async ({ page }) => {
    await signUp(page);
    await add(page, { name: "Milk", quantity: 1, unit: "l", expiresAt: quebecDayIn(0, specNow()) });
    await add(page, { name: "Cream", quantity: 1, unit: "cup", expiresAt: quebecDayIn(-1, specNow()) });
    await openInventory(page);
    await pickCompact(page);

    // "To use soon" counts the use-by day; expired is its own count.
    await expect(page.locator(".riso-inv-summary")).toHaveText("2 items1 to use soon1 expired");
    const milk = page.locator(".inv-row", { hasText: "Milk" });
    await expect(milk).toHaveAttribute("aria-label", "Milk, expires today");
    await expect(milk).not.toHaveClass(/expired/);
    await expect(milk.locator(".inv-fresh.pink")).toHaveText("Eat today");
    const cream = page.locator(".inv-row", { hasText: "Cream" });
    await expect(cream).toHaveClass(/expired/);
    await expect(cream.locator(".inv-fresh.pink")).toHaveText("Expired");

    await page.getByRole("button", { name: "Tiles" }).click();
    await expect(page.locator(".inv-tile", { hasText: "Milk" }).locator(".inv-fresh.pink")).toHaveText("Eat today");
    await expect(page.locator(".inv-tile", { hasText: "Cream" }).locator(".inv-fresh.pink")).toHaveText("Expired");
    // Eat first, on top, has the one still to eat (not the expired one: Still good? asks about that).
    await expect(page.locator(".inv-eatfirst-name")).toHaveText(["Milk"]);
    // Expired first, then today.
    await expect(page.locator(".inv-tile-name")).toHaveText(["Cream", "Milk"]);
  });

  test("Recently removed: used up, tossed, deleted and cooked items, Put back as they were, and they count nowhere", async ({ page }) => {
    // The server stamps the removals with the real day, and "today" is that day on the browser's clock: a browser
    // frozen by E2E_NOW on another day would read them as days ago.
    await page.clock.setFixedTime(realNow());
    await signUp(page);
    const kale = await (await add(page, { name: "Kale", quantity: 1, unit: "bunch", expiresAt: quebecDayIn(1, realNow()) })).json();
    await add(page, { name: "Bread", location: "freezer", quantity: 0.5, unit: "loaf", expiresAt: quebecDayIn(40, realNow()) });
    await add(page, { name: "Mlik", quantity: 1 });
    const rice = await (await add(page, { name: "Rice", location: "pantry", quantity: 1, unit: "kg", expiresAt: quebecDayIn(300, realNow()) })).json();
    await openInventory(page);
    await expect(page.locator(".riso-inv-removed")).toHaveCount(0); // nothing removed yet: no strip

    // Used up from the bulk bar (Select shows the boxes).
    await selectItems(page);
    await page.locator(":is(.inv-row, .inv-tile)", { hasText: "Kale" }).locator(".inv-check").click();
    // Each removal is waited for at the server before the next one: the strip lists them by the time the server
    // saved them, and the page shows a removal before it is saved.
    const removed = (name) => expect.poll(async () => (await stock(page)).map((i) => i.name)).not.toContain(name);
    await page.locator(".inv-action-bar").getByRole("button", { name: "Used up" }).click();
    await removed("Kale");
    // Tossed and Remove from the item's pop-up.
    await page.locator(":is(.inv-row, .inv-tile)", { hasText: "Bread" }).click();
    await itemForm(page).getByRole("button", { name: "Tossed" }).click();
    await expect(itemForm(page)).toHaveCount(0);
    await removed("Bread");
    await page.locator(":is(.inv-row, .inv-tile)", { hasText: "Mlik" }).click();
    await itemForm(page).getByRole("button", { name: /^Remove/ }).click();
    await expect(itemForm(page)).toHaveCount(0);
    await removed("Mlik");
    // "I cooked this" taking the rice out to zero.
    await page.request.post("/api/pantry-inventory/take-out", { data: { takes: [{ id: rice.id, amount: "all" }] } });
    await openInventory(page);

    await expect(page.locator(":is(.inv-row, .inv-tile)")).toHaveCount(0);
    await expect(page.locator(".riso-inv-summary")).toHaveText("0 items0 to use soon");
    // Quiet and collapsed until opened.
    const strip = page.locator(".riso-inv-removed");
    await expect(strip.getByRole("button", { name: /Recently removed/ })).toHaveAttribute("aria-expanded", "false");
    await expect(strip.locator(".riso-removed-row")).toHaveCount(0);
    await expect(strip.locator(".riso-removed-count")).toHaveText("4");
    await strip.getByRole("button", { name: /Recently removed/ }).click();
    await expect(strip.locator(".riso-removed-name")).toHaveText(["Rice", "Mlik", "Bread", "Kale"]);
    await expect(strip.locator(".riso-removed-meta")).toHaveText(["Cooked · today", "Deleted · today", "Tossed · today", "Used up · today"]);
    await page.locator(".riso-inv-removed").screenshot({ path: test.info().outputPath("recently-removed-desktop-en.png") });

    // Removed items count nowhere: not in Inventory, and not on Home's Use it up.
    expect((await stock(page)).map((i) => i.name)).toEqual([]);
    await page.getByRole("button", { name: "Home", exact: true }).click();
    await expect(page.locator(".riso-useup-row", { hasText: "Kale" })).toHaveCount(0);

    // Put back: same row, same shelf, amount and use-by date; it leaves the list.
    await page.getByRole("button", { name: "Inventory", exact: true }).click();
    await strip.getByRole("button", { name: /Recently removed/ }).click();
    await strip.getByRole("button", { name: "Put Kale back in your Inventory" }).click();
    await expect(page.locator(".riso-toast")).toContainText("Kale is back in your Inventory");
    await expect(page.locator('.inv-shelf[data-section-id="fridge"] :is(.inv-row, .inv-tile)', { hasText: "Kale" })).toBeVisible();
    await expect(strip.locator(".riso-removed-name")).toHaveText(["Rice", "Mlik", "Bread"]);
    const back = (await stock(page)).find((i) => i.name === "Kale");
    expect(back).toMatchObject({ id: kale.id, location: "fridge", quantity: 1, unit: "bunch", expiresAt: kale.expiresAt });
    await page.getByRole("button", { name: "Home", exact: true }).click();
    await expect(page.locator(".riso-useup-row", { hasText: "Kale" })).toHaveCount(1);
  });
});

test.describe("on a phone, in French", () => {
  test.use({ viewport: { width: 390, height: 844 }, locale: "fr-CA", hasTouch: true, isMobile: true });

  async function seed(page) {
    for (let i = 0; i < 4; i++) await add(page, { name: `Lait ${i}`, quantity: 1, unit: "l", expiresAt: quebecDayIn(i + 2, specNow()) });
    await add(page, { name: "Pois", location: "freezer", quantity: 500, unit: "g", expiresAt: quebecDayIn(90, specNow()) });
    await add(page, { name: "Riz", location: "pantry", quantity: 2, unit: "kg" });
  }

  test("16px sides, every shelf full width, Compact one column, Tiles three across, nothing wider than the screen", async ({ page }) => {
    await signUp(page, { french: true });
    await seed(page);
    await openInventory(page, "Inventaire");
    await pickCompact(page);

    const noScroll = () => page.evaluate(() => document.documentElement.scrollWidth);
    expect(await noScroll()).toBeLessThanOrEqual(390);
    // The buttons wrap and stay inside the screen.
    for (const box of await page.locator(".riso-inv-header-actions > *").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()))) {
      expect(box.left).toBeGreaterThanOrEqual(16 - 1);
      expect(box.right).toBeLessThanOrEqual(390 - 16 + 1);
    }
    const shelves = await page.locator(".inv-shelf").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
    for (const s of shelves) {
      expect(Math.round(s.left)).toBe(16);
      expect(Math.round(s.right)).toBe(390 - 16);
    }
    // Compact: one column.
    const rowLefts = await page.locator('.inv-shelf[data-section-id="fridge"] .inv-row').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));
    expect(new Set(rowLefts).size).toBe(1);
    await page.screenshot({ path: test.info().outputPath("inventory-compact-phone-fr.png"), fullPage: true });

    // Tiles: exactly three across.
    await page.getByRole("button", { name: "Tuiles" }).click();
    const tileLefts = await page.locator('.inv-shelf[data-section-id="fridge"] .inv-tile').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));
    expect(new Set(tileLefts).size).toBe(3);
    expect(await noScroll()).toBeLessThanOrEqual(390);
    await page.screenshot({ path: test.info().outputPath("inventory-tiles-phone-fr.png"), fullPage: true });
  });

  // A real held-then-moved touch (CDP), as a finger does: past the app's 200 ms hold.
  async function holdAndDrag(page, client, from, to, steps = 12) {
    await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
    await page.waitForTimeout(300);
    for (let i = 1; i <= steps; i++) {
      await client.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }],
      });
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    }
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(300);
  }
  const middle = (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

  test("press and hold carries an item to another shelf, and a shelf by its grip; a tap still opens the item", async ({ page, context }) => {
    await signUp(page, { french: true });
    await add(page, { name: "Crevettes", quantity: 1, unit: "lb", expiresAt: quebecDayIn(1, specNow()) });
    await add(page, { name: "Pois", location: "freezer", quantity: 500, unit: "g", expiresAt: quebecDayIn(90, specNow()) });
    await openInventory(page, "Inventaire");
    // On a phone the shelves are tabs; Organiser shows them all, to drag between and to move.
    await arrangeShelves(page);
    const client = await context.newCDPSession(page);

    // An item: Fridge -> Freezer.
    const row = page.locator(":is(.inv-row, .inv-tile)", { hasText: "Crevettes" });
    const freezer = page.locator('.inv-shelf[data-section-id="freezer"]');
    // A tile is tall, so bring the Freezer to the middle of the screen first: a finger
    // can only drop on what is on screen.
    await freezer.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await holdAndDrag(page, client, middle(await row.boundingBox()), middle(await freezer.boundingBox()));
    await expect(freezer.locator(":is(.inv-row, .inv-tile)", { hasText: "Crevettes" })).toBeVisible();
    await expect.poll(async () => (await stock(page)).find((i) => i.name === "Crevettes").location).toBe("freezer");
    await expect(itemForm(page)).toHaveCount(0); // the drag never opened the item

    // A shelf: hold the Freezer's grip, then move it above the Fridge.
    const order = () => page.locator(".inv-shelf").evaluateAll((els) => els.map((e) => e.dataset.sectionId));
    await expect.poll(order).toEqual(["fridge", "freezer", "pantry", "leftovers", "prepared"]);
    const grip = page.getByRole("button", { name: 'Déplacer la section « Congélateur »' });
    const fridge = await page.locator('.inv-shelf[data-section-id="fridge"]').boundingBox();
    await holdAndDrag(page, client, middle(await grip.boundingBox()), { x: fridge.x + fridge.width / 2, y: fridge.y + 12 });
    await expect.poll(order).toEqual(["freezer", "fridge", "pantry", "leftovers", "prepared"]);

    // A quick tap still opens the item's pop-up.
    await page.locator(":is(.inv-row, .inv-tile)", { hasText: "Pois" }).tap();
    await expect(itemForm(page)).toBeVisible();
  });

  // A picture that will not load turns into the placeholder, which replaces the <img>
  // the finger is on. A touch whose element has left the page is lost: the browser
  // used to take it for a page scroll and the drag died, whenever the picture failed
  // while the finger was down (right after the page opened, or after scrolling a
  // lazy picture into view). The photo no longer takes the touch, so the item does.
  // The picture's request is held until the test lets it fail, so it fails exactly
  // when the finger is down: during the hold, or while the item is carried.
  for (const failing of ["during the hold", "while the item is carried"]) {
    test(`a press-and-hold drag survives the item's picture failing ${failing}`, async ({ page, context }) => {
      let failPictures;
      const gate = new Promise((resolve) => (failPictures = resolve));
      await page.route(/themealdb\.com/, async (route) => {
        await gate;
        await route.abort();
      });
      await signUp(page, { french: true });
      await add(page, { name: "Crevettes", quantity: 1, unit: "lb", expiresAt: quebecDayIn(1, specNow()) });
      await add(page, { name: "Pois", location: "freezer", quantity: 500, unit: "g", expiresAt: quebecDayIn(90, specNow()) });
      await openInventory(page, "Inventaire");
      await arrangeShelves(page);
      const client = await context.newCDPSession(page);

      const row = page.locator(":is(.inv-row, .inv-tile)", { hasText: "Crevettes" });
      await expect(row.locator("img.inv-card-photo")).toBeVisible(); // the picture, not yet the placeholder
      const freezer = page.locator('.inv-shelf[data-section-id="freezer"]');
      await freezer.evaluate((el) => el.scrollIntoView({ block: "center" }));
      const from = middle(await row.boundingBox());
      const to = middle(await freezer.boundingBox());
      const frame = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const pictureFails = async () => {
        failPictures();
        await expect(row.locator("img.inv-card-photo")).toHaveCount(0); // now the placeholder: the <img> is gone
      };

      await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
      await page.waitForTimeout(100);
      if (failing === "during the hold") await pictureFails();
      await page.waitForTimeout(250); // past the app's 200 ms hold
      const steps = 12;
      for (let i = 1; i <= steps; i++) {
        await client.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }],
        });
        await frame();
        if (i === 4 && failing !== "during the hold") await pictureFails();
      }
      await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });

      await expect(freezer.locator(":is(.inv-row, .inv-tile)", { hasText: "Crevettes" })).toBeVisible();
      await expect.poll(async () => (await stock(page)).find((i) => i.name === "Crevettes").location).toBe("freezer");
      await expect(itemForm(page)).toHaveCount(0); // the drag never opened the item
    });
  }
});
