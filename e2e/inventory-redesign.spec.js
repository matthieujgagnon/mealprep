import { expect, specNow, test } from "./spec-clock.js";
import { waitForClicksAfterDrop } from "./after-drop.js";
import { addInventoryItem, arrangeShelves, fillAddForm, itemForm, keptInNames, pickCompact, selectItems, shelfCard } from "./inventory-form.js";
import { quebecDayIn } from "./quebec-day.js";

// Covers the Inventory page (Matt's Compact + Tiles design,
// docs/design/riso-v2-inventory-compact-tiles/): items grouped into shelves, the
// item pop-up opened by clicking an item, the floating action bar's bulk
// actions, shelf editing, resizing and dragging. The two views, the phone and
// Recently removed are in inventory-compact-tiles.spec.js.

function uniqueEmail() {
  return `inv-redesign+${Date.now()}-${Math.floor(Math.random() * 10000)}@example.com`;
}

async function signUp(page, email) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".tab.active")).toBeVisible(); // signed in (the name may be inside the account menu)
}

const addItem = (page, name, shelf) => addInventoryItem(page, name, shelf);

test("items land on the right shelf and clicking one opens the edit panel", async ({ page }) => {
  await signUp(page, uniqueEmail());
  await page.getByRole("button", { name: "Inventory", exact: true }).click();

  await addItem(page, "Shrimp", "fridge");
  await expect(page.locator(".inv-shelf", { hasText: "Fridge" }).getByText("Shrimp")).toBeVisible();

  await page.getByText("Shrimp", { exact: true }).click();
  await expect(itemForm(page)).toBeVisible();
  await expect(itemForm(page).locator(".riso-itemform-name")).toHaveValue("Shrimp");
  await expect(keptInNames(page).first()).toBeVisible();
});

test("a shelf's + adds an item straight to that shelf", async ({ page }) => {
  await signUp(page, uniqueEmail());
  await page.getByRole("button", { name: "Inventory", exact: true }).click();

  await page.getByRole("button", { name: "Add an item to Freezer" }).click();
  await expect(shelfCard(page, "freezer")).toHaveAttribute("aria-pressed", "true");
  await fillAddForm(page, "Frozen peas");
  await itemForm(page).getByRole("button", { name: "Add to inventory" }).click();
  await expect(itemForm(page)).toHaveCount(0);
  await expect(page.locator(".inv-shelf", { hasText: "Freezer" }).getByText("Frozen peas")).toBeVisible();

  // The toolbar's + Add item still starts in the fridge.
  await page.getByRole("button", { name: "+ Add item" }).click();
  await expect(shelfCard(page, "fridge")).toHaveAttribute("aria-pressed", "true");
});

test("the form's amount takes fractions and has quick-pick chips, and nothing saves until Save changes", async ({ page }) => {
  await signUp(page, uniqueEmail());
  await page.getByRole("button", { name: "Inventory", exact: true }).click();
  await addItem(page, "Olive oil", "pantry");
  await page.getByText("Olive oil", { exact: true }).click();
  const form = itemForm(page);
  const qty = form.getByLabel("Quantity", { exact: true });

  await qty.fill("1 1/2");
  await qty.press("Enter");
  await expect(qty).toHaveValue("1 ½");
  await qty.fill("¼");
  await qty.press("Enter");
  await expect(qty).toHaveValue("¼");
  // Nonsense goes back to the last amount.
  await qty.fill("lots");
  await qty.press("Enter");
  await expect(qty).toHaveValue("¼");

  // The quick chips show once there is a measure (cups); they set the amount, and + and − step it.
  await expect(form.getByRole("button", { name: "Set to ½" })).toHaveCount(0);
  await form.getByLabel("Measure").selectOption("cup");
  await form.getByRole("button", { name: "Set to ½" }).click();
  await expect(qty).toHaveValue("½");
  await form.getByRole("button", { name: "More" }).click();
  await expect(qty).toHaveValue("1 ½");
  await form.getByRole("button", { name: "Set to 1" }).click();
  await expect(qty).toHaveValue("1");

  // Nothing has been saved yet: Cancel leaves the item as it was.
  await form.getByRole("button", { name: "Set to ¾" }).click();
  await form.getByRole("button", { name: "Cancel" }).click();
  await expect(itemForm(page)).toHaveCount(0);
  await expect(page.locator(":is(.inv-row, .inv-tile)", { hasText: "Olive oil" }).locator(".inv-qty")).toHaveText("1");

  // Save changes keeps it.
  await page.getByText("Olive oil", { exact: true }).click();
  await itemForm(page).getByLabel("Measure").selectOption("cup");
  await itemForm(page).getByRole("button", { name: "Set to ¾" }).click();
  await itemForm(page).getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator(".riso-toast")).toHaveText("Changes saved");
  await expect(page.locator(":is(.inv-row, .inv-tile)", { hasText: "Olive oil" }).locator(".inv-qty")).toHaveText(/^¾/);
  await page.reload();
  await page.getByRole("button", { name: "Inventory", exact: true }).click();
  await expect(page.locator(":is(.inv-row, .inv-tile)", { hasText: "Olive oil" }).locator(".inv-qty")).toHaveText(/^¾/);
});

test("the item name in the form can be renamed, and saves with Save changes", async ({ page }) => {
  await signUp(page, uniqueEmail());
  await page.getByRole("button", { name: "Inventory", exact: true }).click();

  await addItem(page, "Shrimp", "fridge");
  await page.getByText("Shrimp", { exact: true }).click();
  const nameInput = itemForm(page).locator(".riso-itemform-name");
  await expect(nameInput).toHaveValue("Shrimp");

  await nameInput.fill("Shrimp, peeled");
  await itemForm(page).getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator(".inv-shelf", { hasText: "Fridge" }).getByText("Shrimp, peeled")).toBeVisible();

  // Persists after a reload, confirming it actually saved server-side.
  await page.reload();
  await page.getByRole("button", { name: "Inventory", exact: true }).click();
  await expect(page.locator(".inv-shelf", { hasText: "Fridge" }).getByText("Shrimp, peeled")).toBeVisible();
});

test("selecting items shows the floating action bar, and Used up removes them", async ({ page }) => {
  await signUp(page, uniqueEmail());
  await page.getByRole("button", { name: "Inventory", exact: true }).click();

  await addItem(page, "Rice", "pantry");
  await expect(page.getByText("Rice", { exact: true })).toBeVisible();

  await expect(page.locator(".inv-action-bar")).toHaveCount(0);
  await selectItems(page);
  await page.locator(".inv-check").first().click();
  await expect(page.locator(".inv-action-bar")).toBeVisible();
  await expect(page.locator(".inv-action-count")).toHaveText("1 selected");

  await page.getByRole("button", { name: "Used up" }).click();
  await expect(page.locator(".inv-action-bar")).toHaveCount(0);
  await expect(page.locator(":is(.inv-row, .inv-tile)")).toHaveCount(0);
});

test("custom sections can be added, used, and removed (hidden: their items show on the shelf picked, nothing is written to them)", async ({ page }) => {
  await signUp(page, uniqueEmail());
  await page.getByRole("button", { name: "Inventory", exact: true }).click();

  // A shelf is added from "+ Add section", which Arrange shows on the row above the shelves, even
  // with zero items; it asks for the name first, so nothing is made by accident.
  await arrangeShelves(page);
  await expect(page.locator(".inv-toolbar").getByRole("button", { name: "+ Add section" })).toBeVisible();
  await page.getByRole("button", { name: "+ Add section" }).click();
  await page.getByLabel("Shelf name").press("Escape");
  await expect(page.locator(".inv-shelf")).toHaveCount(5); // Fridge, Freezer, Pantry, Leftovers, Prepared meals
  await page.getByRole("button", { name: "+ Add section" }).click();
  await page.getByLabel("Shelf name").fill("Garage Freezer");
  await page.keyboard.press("Enter");
  await expect(page.locator(".inv-shelf", { hasText: "Garage Freezer" })).toBeVisible();
  await expect(page.locator(".inv-shelf", { hasText: "Garage Freezer" }).locator(".inv-shelf-empty")).toHaveText("Drop items here");

  // The new section shows up as a location option on the add form itself.
  // Custom location ids are server-generated, not a fixed slug - select by
  // visible label instead of guessing the id.
  await addItem(page, "Elk", "Garage Freezer");

  await expect(page.locator(".inv-shelf", { hasText: "Garage Freezer" }).getByText("Elk")).toBeVisible();
  // It is on that shelf AND still says where it is kept (the shelf is its own field).
  const stock = async () => (await (await page.request.get("/api/pantry-inventory")).json()).find((i) => i.name === "Elk");
  const placed = await stock();
  expect(["fridge", "freezer", "pantry"]).toContain(placed.location);
  expect(placed.shelf).toBeTruthy();
  expect(placed.shelfLifeDays).toBe(placed.locations[placed.location]?.defaultDays ?? null);

  await page.getByRole("button", { name: 'Edit the "Garage Freezer" section' }).click();
  await page.getByRole("button", { name: "Delete shelf" }).click();
  // Delete shelf asks where its items go (its own shelf starts on Pantry) and hides the shelf.
  await page.getByRole("dialog").getByRole("button", { name: "Delete shelf" }).click();
  await expect(page.locator(".inv-shelf", { hasText: "Garage Freezer" })).toHaveCount(0);
  // Nothing is written onto the item: where it is kept is not lost, and it shows on the shelf it moved to.
  const back = await stock();
  expect(back).toMatchObject({ location: placed.location, shelf: placed.shelf });
  await expect(page.locator('.inv-shelf[data-section-id="pantry"]').getByText("Elk")).toBeVisible();
});

test("sections can be renamed, dragged to move and resized by their corner to locked sizes, and the layout is saved", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await signUp(page, uniqueEmail());
  await page.getByRole("button", { name: "Inventory", exact: true }).click();
  await arrangeShelves(page);
  const order = () => page.locator(".inv-shelf").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
  await expect.poll(order).toEqual(["Fridge section", "Freezer section", "Pantry section", "Leftovers section", "Prepared meals section"]);
  // No arrow or size buttons any more.
  await expect(page.getByRole("button", { name: /Move section earlier|Width 1\/3/ })).toHaveCount(0);

  // Rename a built-in section.
  await page.getByRole("button", { name: 'Edit the "Fridge" section' }).click();
  await page.getByLabel("Section name").fill("Kitchen fridge");
  await page.getByRole("button", { name: 'Done editing the "Fridge" section' }).click();
  // (A shelf being edited shows its name in an input, so find it by its label.)
  const fridge = page.getByRole("region", { name: "Kitchen fridge section" });
  await expect(fridge).toBeVisible();

  // Every shelf starts full width and as tall as its food. Its corner resizes it, and it locks
  // (Matt, Dec 18 2026): the width to a Third, Half, Two-thirds or Full, the height to whole rows.
  for (const food of ["Butter", "Jam", "Yogurt"]) await addItem(page, food, "Kitchen fridge");
  await pickCompact(page); // rows of two at Half width: three foods make two rows
  const gridWidth = (await page.locator(".inv-shelves").boundingBox()).width;
  const width = async () => (await fridge.boundingBox()).width;
  await expect.poll(width).toBeGreaterThan(gridWidth - 3);
  const handle = page.getByRole("button", { name: 'Resize the "Kitchen fridge" section' });
  const hb = await handle.boundingBox();
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  // A bit past half the row: it shows the size it will lock to, and locks to Half.
  await page.mouse.move(hb.x - gridWidth / 2 + 60, hb.y + 10, { steps: 10 });
  await expect(fridge.locator(".inv-shelf-size")).toHaveText(/^Half · /);
  await page.mouse.up();
  await expect.poll(width).toBeLessThan(gridWidth / 2 + 3);
  await expect.poll(width).toBeGreaterThan(gridWidth / 2 - 20);
  await expect(fridge).not.toHaveClass(/fixed-height/);
  // The size shows at once and is saved behind it: wait for the server before the next drag.
  const savedFridge = async () => (await (await page.request.get("/api/inventory-layout")).json()).find((r) => r.sectionId === "fridge");
  await expect.poll(async () => (await savedFridge())?.size).toBe("c12:6");

  // Up, to fewer rows than its food: a fixed height of whole rows, the rest scrolls inside.
  const top = (await fridge.boundingBox()).y;
  const hb2 = await handle.boundingBox();
  await page.mouse.move(hb2.x + hb2.width / 2, hb2.y + hb2.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb2.x, top + 40, { steps: 10 });
  await expect(fridge.locator(".inv-shelf-size")).toContainText("1 row");
  await page.mouse.up();
  await expect.poll(async () => (await savedFridge())?.height).toBeGreaterThan(0); // one short row is saved too
  await expect(fridge).toHaveClass(/fixed-height/);
  await expect.poll(async () => (await fridge.boundingBox()).height).toBeLessThan(140); // one row, not all of them
  // Double-click: as tall as its food again.
  await handle.dblclick();
  await expect(fridge).not.toHaveClass(/fixed-height/);

  // Drag Pantry by its grip onto the left half of the fridge: it goes first.
  const grip = page.getByRole("button", { name: 'Move the "Pantry" section' });
  const gb = await grip.boundingBox();
  const fb = await fridge.boundingBox();
  await page.mouse.move(gb.x + gb.width / 2, gb.y + gb.height / 2);
  await page.mouse.down();
  await page.mouse.move(fb.x + 20, fb.y + fb.height / 2, { steps: 12 });
  await page.mouse.up();
  await waitForClicksAfterDrop(page); // the "+ Add section" click further down must not land in the library's 50 ms after a drop
  await expect.poll(order).toEqual(["Pantry section", "Kitchen fridge section", "Freezer section", "Leftovers section", "Prepared meals section"]);

  // The grip also moves with the arrow keys.
  await page.getByRole("button", { name: 'Move the "Freezer" section' }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect.poll(order).toEqual(["Pantry section", "Freezer section", "Kitchen fridge section", "Leftovers section", "Prepared meals section"]);

  // A new shelf is added after the others.
  await page.getByRole("button", { name: "+ Add section" }).click();
  await page.getByLabel("Shelf name").fill("Garage freezer");
  await page.keyboard.press("Enter");
  await expect(page.locator(".inv-shelf", { hasText: "Garage freezer" })).toBeVisible();

  // Everything survives a reload, and the new names show in the add form. (It all shows at once and
  // is saved behind it: wait until the server has the new shelf and the last change to the layout, the
  // arrow-key move. The layout saves go one after another, so the earlier ones are in by then.)
  await expect
    .poll(async () => {
      const shelves = await (await page.request.get("/api/pantry-locations")).json();
      const rows = await (await page.request.get("/api/inventory-layout")).json();
      return {
        shelf: shelves.some((l) => l.name === "Garage freezer"),
        order: rows.map((r) => r.sectionId),
        fridge: rows.find((r) => r.sectionId === "fridge")?.label,
      };
    })
    .toEqual({ shelf: true, order: ["pantry", "freezer", "fridge", "leftovers", "prepared"], fridge: "Kitchen fridge" });
  const fridgeWidth = (await fridge.boundingBox()).width;
  await page.reload();
  await page.getByRole("button", { name: "Inventory", exact: true }).click();
  await expect
    .poll(order)
    // Out of Arrange, Prepared meals and Leftovers show as one Meals shelf, where Prepared meals is.
    .toEqual(["Pantry section", "Freezer section", "Kitchen fridge section", "Meals section", "Garage freezer section"]);
  await expect.poll(async () => Math.round((await fridge.boundingBox()).width)).toBe(Math.round(fridgeWidth));
  await page.getByRole("button", { name: "+ Add item" }).click();
  // "Stored in" is only where it is kept; every shelf (and the renamed ones) is in the separate Shelf choice.
  await expect(itemForm(page).locator(".riso-itemform-loc-name")).toHaveText(["Pantry", "Freezer", "Kitchen fridge"]);
  await expect(itemForm(page).locator(".riso-itemform-shelf-select option")).toHaveText(["Pantry", "Freezer", "Kitchen fridge", "Prepared meals", "Garage freezer"]);
});


test("dragging a card from one shelf to another moves it", async ({ page }) => {
  // Pantry sits in its own full-width row below Fridge/Freezer in the Riso
  // layout (see the design handoff), which pushes it below the fold at the
  // default 1280x720 viewport - a raw page.mouse sequence (needed for
  // dnd-kit's PointerSensor, see below) doesn't auto-scroll like .click()
  // does, so both shelves need to already be on screen.
  await page.setViewportSize({ width: 1280, height: 1000 });
  await signUp(page, uniqueEmail());
  await page.getByRole("button", { name: "Inventory", exact: true }).click();

  await addItem(page, "Shrimp", "fridge");
  await expect(page.locator(".inv-shelf", { hasText: "Fridge" }).getByText("Shrimp")).toBeVisible();

  const card = page.locator(":is(.inv-row, .inv-tile)", { hasText: "Shrimp" });
  const targetShelf = page.locator(".inv-shelf", { hasText: "Pantry" });
  const cardBox = await card.boundingBox();
  const targetBox = await targetShelf.boundingBox();

  // Manual pointer sequence rather than Playwright's dragTo() - dnd-kit's
  // PointerSensor needs real move events past its activation delay/
  // tolerance (see App.jsx's sensors config), not a single native
  // dragstart/dragend pair.
  await page.mouse.move(cardBox.x + cardBox.width / 2, cardBox.y + cardBox.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(250);
  await page.mouse.move(cardBox.x + cardBox.width / 2 + 20, cardBox.y + cardBox.height / 2, { steps: 5 });
  await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, { steps: 10 });
  await page.waitForTimeout(100);
  // What follows the pointer is the item itself (a tile, the first view), not the old name chip.
  await expect(page.locator(".inv-drag-preview .inv-tile")).toContainText("Shrimp");
  await expect(page.locator(".drag-preview-chip")).toHaveCount(0);
  await page.mouse.up();

  await expect(page.locator(".inv-shelf", { hasText: "Pantry" }).getByText("Shrimp")).toBeVisible();
  await expect(page.locator(".inv-shelf", { hasText: "Fridge" }).getByText("Shrimp")).toHaveCount(0);
});

test("Compact rows and Tiles: photo, name and amount; how fresh in words; Eat first", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up" }).click();
  const email = `inv-cards+${Date.now()}@example.com`;
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".tab.active")).toBeVisible(); // signed in (the name may be inside the account menu)
  const add = (data) => page.request.post("/api/pantry-inventory", { data });
  // Use-by days n Quebec days from today, as the Inventory form saves them.
  await add({ name: "Bbq sauce", location: "fridge", quantity: 0.25, unit: "cup", expiresAt: quebecDayIn(-3, specNow()) });
  await add({ name: "Cilantro", location: "fridge", quantity: 1, unit: "bunch", expiresAt: quebecDayIn(2, specNow()) });
  await add({ name: "Greek yogurt", location: "fridge", quantity: 500, unit: "g", expiresAt: quebecDayIn(6, specNow()) });
  await add({ name: "Eggs", location: "fridge", quantity: 8, expiresAt: quebecDayIn(14, specNow()) });
  await add({ name: "Basmati rice", location: "pantry", quantity: 2, unit: "kg", expiresAt: quebecDayIn(600, specNow()) });
  await add({ name: "Xylo widget", location: "pantry", category: "Other", expiresAt: null });
  // Only an uploaded photo or a web link is kept as a photo.
  const bad = await add({ name: "Odd", imageUrl: "javascript:alert(1)" });
  expect(bad.status()).toBe(400);
  // TheMealDB's stock photos, served locally; Cilantro's fails to load.
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await page.route("https://www.themealdb.com/**", (route) =>
    route.request().url().includes("Cilantro") ? route.abort() : route.fulfill({ contentType: "image/png", body: png })
  );
  await page.route("https://example.com/**", (route) => route.fulfill({ contentType: "image/png", body: png }));
  await page.reload();
  await page.getByRole("button", { name: "Inventory", exact: true }).click();

  await pickCompact(page);
  await expect(page.locator(".riso-inv-summary")).toHaveText("6 items1 to use soon1 expired"); // three parts, the dots between them are drawn by CSS
  const card = (name) => page.locator(".inv-row").filter({ hasText: name });
  // Expired (the day after the use-by day): pink-tinted row and the pink Expired label.
  await expect(card("Bbq sauce")).toHaveClass(/expired/);
  await expect(card("Bbq sauce").locator(".inv-fresh.pink")).toHaveText("Expired");
  await expect(card("Bbq sauce").locator(".inv-qty")).toHaveText("¼ cup");
  // How fresh, in words, only for the next 2 weeks: pink within 3 days, yellow within a week, a faint blue Next week.
  await expect(card("Cilantro").locator(".inv-fresh.pink")).toHaveText("2 days");
  await expect(card("Greek yogurt").locator(".inv-fresh.yellow")).toHaveText("6 days");
  await expect(card("Eggs").locator(".inv-fresh.blue")).toHaveText("Next week");
  await expect(card("Basmati rice").locator(".inv-fresh")).toHaveCount(0); // keeps for more than 2 weeks
  // No date, no label. The old life strip is gone.
  await expect(card("Xylo widget").locator(".inv-fresh")).toHaveCount(0);
  await expect(page.locator(".inv-row-strip")).toHaveCount(0);
  // Eat first, on top: the one to use in the next 3 days.
  await expect(page.locator(".inv-eatfirst-name")).toHaveText(["Cilantro"]);
  // Soonest first, expired at the top, no date last.
  await expect(page.locator('.inv-shelf[data-section-id="fridge"] .inv-row-name')).toHaveText(["Bbq sauce", "Cilantro", "Greek yogurt", "Eggs"]);
  await expect(page.locator('.inv-shelf[data-section-id="pantry"] .inv-row-name')).toHaveText(["Basmati rice", "Xylo widget"]);
  // No photo of its own: TheMealDB's stock photo of the ingredient; if that
  // won't load, a food emoji; with no match, the first letter.
  await expect(card("Basmati rice").locator("img.inv-card-photo.generic")).toHaveAttribute(
    "src",
    "https://www.themealdb.com/images/ingredients/Basmati%20Rice-Small.png"
  );
  await expect(card("Cilantro").locator(".inv-card-photo.placeholder")).toHaveText("🌿");
  await expect(card("Xylo widget").locator(".inv-card-photo.letter")).toHaveText("X");
  await expect(page.locator(".inv-row").getByText("USDA")).toHaveCount(0);
  // Every row is the design's 48px.
  const heights = await page.locator(".inv-row").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
  expect(new Set(heights).size).toBe(1);
  expect(heights[0]).toBe(48);

  // Tiles: the white photo well and the same freshness words under the amount.
  await page.getByRole("button", { name: "Tiles" }).click();
  const tile = (name) => page.locator(".inv-tile").filter({ hasText: name });
  await expect(tile("Bbq sauce").locator(".inv-fresh.pink")).toHaveText("Expired");
  await expect(tile("Basmati rice").locator(".inv-fresh")).toHaveCount(0);
  await expect(tile("Xylo widget").locator(".inv-fresh")).toHaveCount(0);
  await expect(tile("Eggs").locator(".inv-fresh")).toHaveText("Next week");
  expect(await tile("Basmati rice").locator(".inv-tile-well").evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(255, 255, 255)");
  await expect(tile("Basmati rice").locator("img.inv-card-photo")).toHaveCSS("object-fit", "contain");
  // No boxes until Select; then the box only selects, and the rest of the tile opens the pop-up.
  await expect(page.locator(".inv-check")).toHaveCount(0);
  await selectItems(page);
  await tile("Eggs").locator(".inv-check").click();
  await expect(page.locator(".inv-action-count")).toHaveText("1 selected");
  await expect(itemForm(page)).toHaveCount(0);
  await tile("Eggs").locator(".inv-check").click();
  await page.getByRole("button", { name: "Done selecting" }).click();
  await page.getByRole("button", { name: "Compact" }).click();

  // The picture opens its own editor: a big preview, Upload / Link / Stock / None, and Save picture
  // saves it right away (Matt, Dec 2026). Back changes nothing.
  await card("Eggs").click();
  const form = itemForm(page);
  const head = form.locator(".riso-itemedit-photo");
  const editor = page.locator(".riso-photoeditor");
  const big = editor.locator(".riso-photoeditor-preview");
  await head.click();
  await expect(editor.locator(".riso-photoeditor-badge")).toHaveText("Now: stock photo");
  await expect(editor.getByRole("button", { name: "Save picture" })).toBeDisabled();
  await editor.getByRole("button", { name: "Upload", exact: true }).click();
  await editor.getByLabel("Item photo").setInputFiles({
    name: "eggs.png",
    mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"),
  });
  await expect(big.locator("img")).toHaveAttribute("src", /\/api\/recipe-images\//);
  await expect(editor.locator(".riso-photoeditor-badge")).toHaveText("New");
  await editor.getByRole("button", { name: "Save picture" }).click();
  await expect(page.locator(".riso-toast")).toHaveText("Picture saved");
  await expect(editor).toHaveCount(0);
  await expect(head.locator("img.inv-card-photo")).toHaveAttribute("src", /\/api\/recipe-images\//);
  // Saved already: Cancel on the item keeps the picture.
  await form.getByRole("button", { name: "Cancel" }).click();
  await expect(card("Eggs").locator("img.inv-card-photo")).toHaveAttribute("src", /\/api\/recipe-images\//);

  // Back changes nothing; Stock brings back the stock photo; None leaves the emoji.
  await card("Eggs").click();
  await head.click();
  await editor.getByRole("button", { name: "Stock", exact: true }).click();
  await editor.getByRole("button", { name: "Back" }).click();
  await expect(head.locator("img.inv-card-photo")).toHaveAttribute("src", /\/api\/recipe-images\//);
  await head.click();
  await editor.getByRole("button", { name: "Stock", exact: true }).click();
  await expect(big.locator("img.inv-card-photo.generic")).toHaveAttribute("src", /ingredients\/Egg-Small\.png$/);
  await editor.getByRole("button", { name: "Save picture" }).click();
  await expect(head.locator("img.inv-card-photo.generic")).toHaveCount(1);
  await head.click();
  await editor.getByRole("button", { name: "None", exact: true }).click();
  await expect(big.locator(".inv-card-photo.placeholder")).toHaveText("🥚");
  await editor.getByRole("button", { name: "Save picture" }).click();
  await expect(head.locator(".inv-card-photo.placeholder")).toHaveText("🥚");

  // Or a link to any picture: the preview fills in as it is pasted. The app copies it when the site
  // hands it over, and keeps the link when it doesn't.
  await page.route("https://example.com/eggs.png", (route) =>
    route.fulfill({ contentType: "image/png", body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64") })
  );
  await head.click();
  await editor.getByRole("button", { name: "Link", exact: true }).click();
  await editor.getByLabel("Photo link").fill("https://example.com/eggs.png");
  await expect(big.locator("img")).toHaveAttribute("src", "https://example.com/eggs.png");
  await expect(editor.getByRole("status")).toHaveText("✓ Picture found. Check it above.");
  await editor.getByRole("button", { name: "Save picture" }).click();
  await expect(editor).toHaveCount(0);
  await form.getByRole("button", { name: "Cancel" }).click();
  await expect(card("Eggs").locator("img.inv-card-photo")).toHaveAttribute("src", /example\.com\/eggs\.png|\/api\/recipe-images\//);
});

test("in Compact the amount can be changed right on the row, without opening the item", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up" }).click();
  const email = `inv-qty+${Date.now()}@example.com`;
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', "testpass123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".tab.active")).toBeVisible(); // signed in (the name may be inside the account menu)
  const add = (data) => page.request.post("/api/pantry-inventory", { data: { location: "fridge", ...data } });
  await add({ name: "Greek yogurt", quantity: 500, unit: "g" });
  await add({ name: "Cilantro", quantity: 1, unit: "bunch" });
  await add({ name: "Mystery jam" });
  await add({ name: "Aged cheddar", quantity: 1 });
  await page.reload();
  await page.getByRole("button", { name: "Inventory", exact: true }).click();
  await pickCompact(page);
  const card = (name) => page.locator(".inv-row").filter({ hasText: name });
  const saved = async (name) =>
    (await (await page.request.get("/api/pantry-inventory")).json()).find((i) => i.name === name).quantity;

  // + steps by 50 g; Enter saves.
  await card("Greek yogurt").getByRole("button", { name: /Change the amount of Greek yogurt/ }).click();
  await card("Greek yogurt").getByRole("button", { name: "More Greek yogurt" }).click();
  await expect(card("Greek yogurt").getByLabel("Amount of Greek yogurt")).toHaveValue("550");
  await card("Greek yogurt").getByLabel("Amount of Greek yogurt").press("Enter");
  await expect(card("Greek yogurt").locator(".inv-qty")).toHaveText("550 g");
  await expect(itemForm(page)).toHaveCount(0);
  await expect.poll(() => saved("Greek yogurt")).toBe(550);

  // Typing a fraction and tapping away saves too.
  await card("Cilantro").locator(".inv-qty").click();
  await card("Cilantro").getByLabel("Amount of Cilantro").fill("1/2");
  await page.locator(".riso-inv-title").click();
  await expect(card("Cilantro").locator(".inv-qty")).toHaveText("½ bunch");
  await expect.poll(() => saved("Cilantro")).toBe(0.5);

  // Escape puts it back.
  await card("Cilantro").locator(".inv-qty").click();
  await card("Cilantro").getByLabel("Amount of Cilantro").fill("9");
  await card("Cilantro").getByLabel("Amount of Cilantro").press("Escape");
  await expect(card("Cilantro").locator(".inv-qty")).toHaveText("½ bunch");

  // An item with no amount yet can get one, and a measure with it.
  await card("Mystery jam").getByRole("button", { name: "Change the amount of Mystery jam" }).click();
  await card("Mystery jam").getByLabel("Amount of Mystery jam").fill("2");
  await card("Mystery jam").getByLabel("Measure of Mystery jam").selectOption("jar");
  await card("Mystery jam").getByLabel("Amount of Mystery jam").press("Enter");
  await expect(card("Mystery jam").locator(".inv-qty")).toHaveText("2 jars");
  await expect(itemForm(page)).toHaveCount(0);
  const jam = (await (await page.request.get("/api/pantry-inventory")).json()).find((i) => i.name === "Mystery jam");
  expect([jam.quantity, jam.unit]).toEqual([2, "jar"]);

  // Changing only the measure: 550 g of yogurt is really 550 ml.
  await card("Greek yogurt").locator(".inv-qty").click();
  await card("Greek yogurt").getByLabel("Measure of Greek yogurt").selectOption("ml");
  await page.locator(".riso-inv-title").click();
  await expect(card("Greek yogurt").locator(".inv-qty")).toHaveText("550 ml");
  await expect.poll(() => saved("Greek yogurt")).toBe(550);

  // The item form has the measure too, next to the amount, and saves it with Save changes.
  await card("Cilantro").click();
  await itemForm(page).getByLabel("Measure").selectOption("cup");
  await itemForm(page).getByRole("button", { name: "Save changes" }).click();
  await expect(itemForm(page)).toHaveCount(0);
  await expect(card("Cilantro").locator(".inv-qty")).toHaveText("½ cup");
  const cilantro = (await (await page.request.get("/api/pantry-inventory")).json()).find((i) => i.name === "Cilantro");
  expect(cilantro.unit).toBe("cup");

  // A block of cheese.
  await page.keyboard.press("Escape");
  await card("Aged cheddar").locator(".inv-qty").click();
  await card("Aged cheddar").getByLabel("Measure of Aged cheddar").selectOption("block");
  await card("Aged cheddar").getByLabel("Amount of Aged cheddar").fill("2");
  await card("Aged cheddar").getByLabel("Amount of Aged cheddar").press("Enter");
  await expect(card("Aged cheddar").locator(".inv-qty")).toHaveText("2 blocks");
});

test("a Spices shelf shows small chips, and Prepared meals + Leftovers show as one Meals shelf until Arrange", async ({ page }) => {
  await signUp(page, uniqueEmail());
  const spices = await (await page.request.post("/api/pantry-locations", { data: { name: "Spices" } })).json();
  for (const name of ["Paprika", "Cumin"]) {
    await page.request.post("/api/pantry-inventory", { data: { name, location: "pantry", shelf: spices.id } });
  }
  await page.request.post("/api/pantry-inventory", { data: { name: "Frozen pizza", location: "freezer", isPreparedMeal: true } });
  await page.request.post("/api/pantry-inventory", { data: { name: "Chili", quantity: 2, unit: "portion", location: "fridge", isLeftover: true } });
  await page.reload();
  await page.getByRole("button", { name: "Inventory", exact: true }).click();

  // Spices: a chip each (A to Z), no photo tile and no date; a tap opens the item.
  const rack = page.locator(`.inv-shelf[data-section-id="${spices.id}"]`);
  await expect(rack.locator(".inv-spice")).toHaveText(["Cumin", "Paprika"]);
  await expect(rack.locator(".inv-tile, .inv-row, .inv-fresh")).toHaveCount(0);
  await rack.getByRole("button", { name: "Cumin" }).click();
  await expect(itemForm(page).locator(".riso-itemform-name")).toHaveValue("Cumin");
  await page.keyboard.press("Escape");
  await expect(itemForm(page)).toHaveCount(0);

  // One Meals shelf holds both; Arrange shows the two shelves apart, to rename, move or delete either.
  const meals = page.getByRole("region", { name: "Meals section" });
  await expect(meals).toContainText("Frozen pizza");
  await expect(meals).toContainText("Chili");
  await expect(page.getByRole("region", { name: "Leftovers section" })).toHaveCount(0);
  await arrangeShelves(page);
  await expect(page.getByRole("region", { name: "Leftovers section" })).toContainText("Chili");
  await expect(page.getByRole("region", { name: "Prepared meals section" })).toContainText("Frozen pizza");
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("every shelf is on one long page, and the shelf menu sticks under the header, jumps and lights the shelf in view", async ({ page }) => {
    await signUp(page, uniqueEmail());
    const spices = await (await page.request.post("/api/pantry-locations", { data: { name: "Spices" } })).json();
    await page.request.post("/api/pantry-inventory", { data: { name: "Cumin", location: "pantry", shelf: spices.id } });
    await page.request.post("/api/pantry-inventory", { data: { name: "Milk", location: "fridge" } });
    await page.reload();
    await page.getByRole("button", { name: "Inventory", exact: true }).click();

    // All the shelves at once: no shelf is hidden behind a tab.
    await expect(page.locator(".inv-shelf")).toHaveCount(5); // Fridge, Freezer, Pantry, Meals, Spices
    const menu = page.getByRole("navigation", { name: "Shelves" });
    await expect(menu.getByRole("button")).toHaveText([/^Fridge/, /^Freezer/, /^Pantry/, /^Meals/, /^Spices/]);
    await expect(menu.getByRole("button", { name: /^Fridge/ })).toHaveAttribute("aria-current", "true");

    // A tap scrolls to the shelf, the menu stays stuck under the header, and that entry is lit.
    await menu.getByRole("button", { name: /^Spices/ }).click();
    await expect(menu.getByRole("button", { name: /^Spices/ })).toHaveAttribute("aria-current", "true");
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
    const header = await page.locator(".app-header").boundingBox();
    await expect.poll(async () => Math.round((await menu.boundingBox()).y)).toBe(Math.round(header.y + header.height));
    await expect(page.locator(`.inv-shelf[data-section-id="${spices.id}"]`)).toBeInViewport();
  });
});
