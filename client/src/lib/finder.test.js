import { afterAll, describe, expect, it, vi } from "vitest";
import { rankRecipesForTray } from "./plannerSuggestions.js";
import { core } from "./similarRecipes.js";
import { foodKey } from "./inventoryMatch.js";
import { makeableNow } from "./homeWeek.js";
import {
  availabilityOf,
  categoryOf,
  expiringItems,
  findRecipes,
  groupIngredients,
  makeableSections,
  isPlannedOn,
  plannedDayOf,
  plannedDaysThisWeek,
  saleFor,
  shelvesWithItems,
  sharedWords,
} from "./finder.js";
import { addDays, quebecDay } from "./quebecDay.js";

// A fixed clock: 11:30 p.m. in Quebec on Oct 14, 2026, already Oct 15 in UTC.
// Days left are Quebec calendar days, so the use-by dates are Quebec days too
// ("2026-10-17"), the way the Inventory form saves them: a date made from the
// machine clock ("now + 3 days") lands on another day near midnight.
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-10-15T03:30:00Z"));
afterAll(() => vi.useRealTimers());

const recipe = (id, title, names, extra = {}) => ({ id, title, ingredients: names.map((name) => ({ name })), ...extra });
const inDays = (n) => addDays(quebecDay(), n);

const recipes = [
  recipe("orzo", "Lemon chicken orzo", ["orzo", "chicken thighs", "spinach", "garlic", "parmesan", "lemon"], { prepTimeMinutes: 10, cookTimeMinutes: 25, mealSlot: "dinner" }),
  recipe("shawarma", "Chicken shawarma bowls", ["chicken", "yogurt", "lemon", "onion", "spinach", "cucumber", "pita"], { cookTimeMinutes: 40, mealSlot: "dinner" }),
  recipe("pancakes", "Buttermilk pancakes", ["flour", "eggs", "buttermilk", "butter"], { cookTimeMinutes: 20, mealSlot: "breakfast" }),
  recipe("salad", "Green salad", ["lettuce", "cucumber"], { cookTimeMinutes: 10, mealSlot: "lunch" }),
];
const inventory = [
  { name: "spinach", location: "fridge", expiresAt: inDays(3) },
  { name: "onion", location: "pantry", expiresAt: inDays(4) },
  { name: "eggs", location: "fridge", expiresAt: inDays(20) },
  { name: "chicken thighs", location: "freezer", expiresAt: inDays(60) },
  { name: "flour", location: "pantry" },
  { name: "paprika", location: "custom-spices" },
  { name: "old milk", location: "fridge", expiresAt: inDays(-2) },
];

const kitchen = { inventory };

function rank() {
  return rankRecipesForTray({ recipes, upcomingEntries: [], kitchen });
}

describe("categoryOf", () => {
  it("puts an ingredient in protein, produce, dairy or pantry", () => {
    expect(categoryOf("chicken thighs")).toBe("protein");
    expect(categoryOf("Eggs")).toBe("protein");
    expect(categoryOf("spinach")).toBe("produce");
    expect(categoryOf("Épinards")).toBe("produce");
    expect(categoryOf("parmesan")).toBe("dairy");
    expect(categoryOf("orzo")).toBe("pantry");
  });
});

describe("groupIngredients", () => {
  it("groups a recipe's ingredients in the order protein, produce, dairy, pantry", () => {
    const groups = groupIngredients(recipes[0]);
    expect(groups.map((g) => g.id)).toEqual(["protein", "produce", "dairy", "pantry"]);
    expect(groups[0].items.map((i) => i.name)).toEqual(["Chicken thighs"]);
    expect(groups[1].items.map((i) => i.name)).toEqual(["Spinach", "Garlic", "Lemon"]);
  });

  it("leaves out an empty group", () => {
    expect(groupIngredients(recipe("x", "Salad", ["lettuce"])).map((g) => g.id)).toEqual(["produce"]);
  });
});

describe("expiringItems", () => {
  it("lists what goes off within a week, soonest first, with the days left", () => {
    const items = expiringItems(inventory);
    expect(items.map((i) => [i.name, i.days])).toEqual([["Spinach", 3], ["Onion", 4]]);
  });

  it("skips what is already past its date", () => {
    expect(expiringItems(inventory).map((i) => i.name)).not.toContain("Old milk");
  });

  it("leaves out leftovers, and lists one food once (« Poulet » and Chicken)", () => {
    const items = expiringItems([
      { name: "Poulet", expiresAt: inDays(2) },
      { name: "Chicken", expiresAt: inDays(3) },
      { name: "Chili (leftovers)", isLeftover: true, expiresAt: inDays(1) },
    ]);
    expect(items.map((i) => i.name)).toEqual(["Poulet"]);
  });
});

describe("shelvesWithItems", () => {
  const sections = [
    { id: "fridge", label: "Fridge", custom: false },
    { id: "freezer", label: "Freezer", custom: false },
    { id: "pantry", label: "Pantry", custom: false },
    { id: "custom-spices", label: "Spice rack", custom: true },
    { id: "custom-empty", label: "Garage", custom: true },
  ];

  it("follows the user's own shelves and names, skipping empty ones", () => {
    const shelves = shelvesWithItems(inventory, sections);
    expect(shelves.map((s) => s.label)).toEqual(["Fridge", "Freezer", "Pantry", "Spice rack"]);
    expect(shelves[3].items.map((i) => i.name)).toEqual(["Paprika"]);
  });

  it("gives the built-in shelves their own colours and a custom shelf another", () => {
    const shelves = shelvesWithItems(inventory, sections);
    expect(shelves.map((s) => s.tone)).toEqual(["fridge", "freezer", "pantry", "spice"]);
  });

  it("leaves out food that has gone off", () => {
    const fridge = shelvesWithItems(inventory, sections)[0];
    expect(fridge.items.map((i) => i.name)).toEqual(["Spinach", "Eggs"]);
  });

  it("leaves out leftovers: they are planned from the Planner, not cooked with", () => {
    const withLeftover = [...inventory, { name: "Chili (leftovers)", location: "fridge", isLeftover: true, expiresAt: inDays(2) }];
    expect(shelvesWithItems(withLeftover, sections)[0].items.map((i) => i.name)).toEqual(["Spinach", "Eggs"]);
  });

  it("a deleted shelf has no drawer: its items are in the drawer of the shelf they moved to", () => {
    const gone = sections.map((s) => (s.id === "freezer" ? { ...s, hidden: true, movedTo: "fridge" } : s));
    const before = shelvesWithItems(inventory, sections);
    const after = shelvesWithItems(inventory, gone);
    expect(after.map((s) => s.label)).toEqual(["Fridge", "Pantry", "Spice rack"]);
    const frozen = before.find((s) => s.id === "freezer").items.map((i) => i.name);
    expect(frozen.length).toBeGreaterThan(0);
    expect(after[0].items.map((i) => i.name)).toEqual([...before[0].items.map((i) => i.name), ...frozen]);
    // Nothing is lost or counted twice.
    const count = (shelves) => shelves.reduce((n, s) => n + s.items.length, 0);
    expect(count(after)).toBe(count(before));
  });
});

describe("availabilityOf", () => {
  it("is ready with nothing to buy, few with one or two, shop beyond that", () => {
    expect(availabilityOf({ totalCount: 4, missingCount: 0 })).toBe("ready");
    expect(availabilityOf({ totalCount: 4, missingCount: 2 })).toBe("few");
    expect(availabilityOf({ totalCount: 4, missingCount: 3 })).toBe("shop");
    expect(availabilityOf({ totalCount: 0, missingCount: 0 })).toBe("shop");
  });
});

describe("findRecipes", () => {
  it("searches title, tag and ingredient, and counts the three availability choices", () => {
    const { ranked } = rank();
    const { tiles, counts } = findRecipes(ranked, { query: "chicken", avail: "all" });
    expect(tiles.map((x) => x.recipe.id).sort()).toEqual(["orzo", "shawarma"]);
    expect(counts.all).toBe(2);
  });

  it("filters by availability and keeps the other counts", () => {
    const { ranked } = rank();
    const all = findRecipes(ranked, { avail: "all" });
    const few = findRecipes(ranked, { avail: "few" });
    expect(few.tiles.length).toBe(all.counts.few);
    expect(few.counts).toEqual(all.counts);
  });

  it("Ready follows the Makeable now rule: meals only, until pantry and sides are included", () => {
    const side = (id, slot) => ({ recipe: { id, mealSlot: slot, ingredients: [] }, stats: { totalCount: 2, missingCount: 0, matchedCount: 2 }, cores: [] });
    const ranked = [side("soup", "dinner"), side("untyped", null), side("rice", "side"), side("cake", "dessert")];
    const ready = (filters) => findRecipes(ranked, { avail: "ready", ...filters });
    expect(ready({}).tiles.map((x) => x.recipe.id).sort()).toEqual(["soup", "untyped"]);
    expect(ready({}).counts.ready).toBe(2);
    expect(ready({ includeSides: true }).counts.ready).toBe(4);
    // Narrowing to Dessert yourself is asking for them.
    expect(ready({ meal: "dessert" }).tiles.map((x) => x.recipe.id)).toEqual(["cake"]);
  });

  it("a recipe with several meal types is under each of them and counted once in the totals", () => {
    const tile = (id, slots, extra = {}) => ({ recipe: { id, mealSlots: slots, ingredients: [], ...extra }, stats: { totalCount: 2, missingCount: 1, matchedCount: 1 }, cores: [] });
    const ranked = [tile("chow", ["lunch", "dinner"]), tile("soup", ["dinner"]), tile("toast", ["breakfast"])];
    const ids = (meal) => findRecipes(ranked, { avail: "all", meal }).tiles.map((x) => x.recipe.id).sort();
    expect(ids("lunch")).toEqual(["chow"]);
    expect(ids("dinner")).toEqual(["chow", "soup"]);
    expect(ids("meals")).toEqual(["chow", "soup", "toast"]); // Meals: breakfast, lunch and supper
    expect(findRecipes(ranked, { avail: "all" }).counts.all).toBe(3); // three recipes, not four placements
    expect(findRecipes(ranked, { avail: "all", meal: "meals" }).counts.all).toBe(3);
  });

  it("a prepared recipe is left out of Ready by default, found under Prepared, and back with the toggle", () => {
    const ready = { totalCount: 1, missingCount: 0, matchedCount: 1 };
    const tile = (id, slots, isPrepared = false) => ({ recipe: { id, mealSlots: slots, isPrepared, ingredients: [] }, stats: ready, cores: [] });
    const ranked = [tile("croissants", ["breakfast"], true), tile("oats", ["breakfast"]), tile("lasagna", ["dinner"], true)];
    const readyIds = (filters) => findRecipes(ranked, { avail: "ready", ...filters }).tiles.map((x) => x.recipe.id).sort();
    expect(readyIds({})).toEqual(["oats"]);
    expect(findRecipes(ranked, { avail: "ready" }).counts.ready).toBe(1);
    expect(readyIds({ includeSides: true })).toEqual(["croissants", "lasagna", "oats"]);
    // Meals and Breakfast stay what they say; Prepared is its own choice, and asking for it is explicit.
    expect(readyIds({ meal: "meals" })).toEqual(["oats"]);
    expect(readyIds({ meal: "prepared" })).toEqual(["croissants", "lasagna"]);
    expect(findRecipes(ranked, { avail: "all", meal: "breakfast" }).tiles.map((x) => x.recipe.id).sort()).toEqual(["croissants", "oats"]);
    // Makeable page: the rule applies to every result.
    expect(findRecipes(ranked, { avail: "all", makeable: true }).tiles.map((x) => x.recipe.id)).toEqual(["oats"]);
  });

  it("Expiring soon keeps the recipes that use food going off", () => {
    const { ranked } = rank();
    const { tiles } = findRecipes(ranked, { avail: "all", expiring: true });
    expect(tiles.map((x) => x.recipe.id).sort()).toEqual(["orzo", "shawarma"]);
  });

  it("Quick keeps half an hour or less, and Meal keeps one meal type", () => {
    const { ranked } = rank();
    const quick = findRecipes(ranked, { avail: "all", quick: true });
    expect(quick.tiles.map((x) => x.recipe.id).sort()).toEqual(["pancakes", "salad"]);
    const breakfast = findRecipes(ranked, { avail: "all", meal: "breakfast" });
    expect(breakfast.tiles.map((x) => x.recipe.id)).toEqual(["pancakes"]);
  });

  it("Protein keeps the recipes that use it", () => {
    const { ranked } = rank();
    const { tiles } = findRecipes(ranked, { avail: "all", protein: "chicken" });
    expect(tiles.map((x) => x.recipe.id).sort()).toEqual(["orzo", "shawarma"]);
  });

  it("Cook with shows recipes using the picked ingredients, most first", () => {
    const { ranked } = rank();
    const picks = ["Spinach", "Lemon", "Cucumber"].map((name) => ({ key: foodKey(name), name }));
    const { tiles } = findRecipes(ranked, { avail: "all", picks });
    expect(tiles.map((x) => x.recipe.id)).toEqual(["shawarma", "orzo", "salad"]);
    expect(tiles[0].picked).toHaveLength(3);
  });

  it("Cook with also finds a spice such as paprika by the name written in the recipe", () => {
    const withPaprika = [...recipes, recipe("paprika", "Smoky chicken", ["chicken", "smoked paprika"])];
    const { ranked } = rankRecipesForTray({ recipes: withPaprika, upcomingEntries: [], kitchen });
    const shelves = shelvesWithItems(inventory, [{ id: "custom-spices", label: "Spice rack", custom: true }]);
    const pick = shelves[0].items[0];
    expect(pick.key).toBe(foodKey("paprika"));
    const { tiles } = findRecipes(ranked, { avail: "all", picks: [pick] });
    expect(tiles.map((x) => x.recipe.id)).toEqual(["paprika"]);
    expect(tiles[0].picked).toEqual([pick.key]);
  });

  it("Cook with reads French Inventory names: « Poulet » finds the chicken recipes", () => {
    const { ranked } = rank();
    const { tiles } = findRecipes(ranked, { avail: "all", picks: [{ key: foodKey("Poulet"), name: "Poulet" }] });
    expect(tiles.map((x) => x.recipe.id).sort()).toEqual(["orzo", "shawarma"]);
  });

  it("Main meal shows the recipes sharing its ingredients, most shared first, without itself", () => {
    const { ranked } = rank();
    const base = new Set(groupIngredients(recipes[0]).flatMap((g) => g.items.map((i) => i.core)));
    const { tiles } = findRecipes(ranked, { avail: "all", base, baseId: "orzo" });
    expect(tiles.map((x) => x.recipe.id)).toEqual(["shawarma"]);
    expect(tiles[0].shared.sort()).toEqual([core("chicken"), core("lemon"), core("spinach")].sort());
  });

  it("switching an ingredient off the Main meal widens or narrows the search", () => {
    const { ranked } = rank();
    const only = new Set([core("garlic")]);
    const { tiles } = findRecipes(ranked, { avail: "all", base: only, baseId: "orzo" });
    expect(tiles).toEqual([]);
  });
});

describe("the Makeable page", () => {
  const tile = (id, slot, total, missing) => ({
    recipe: { id, mealSlot: slot, ingredients: [] },
    stats: { totalCount: total, missingCount: missing, matchedCount: total - missing },
    cores: [],
  });
  const ranked = [tile("soup", "dinner", 3, 0), tile("rice", "side", 2, 0), tile("cake", "dessert", 2, 1), tile("tacos", "dinner", 4, 2), tile("stew", null, 5, 4), tile("empty", "dinner", 0, 0)];
  const find = (filters = {}) => findRecipes(ranked, { makeable: true, ...filters });

  it("leaves sides, desserts and recipes with no ingredients out of every result until pantry and sides are included", () => {
    expect(find().tiles.map((x) => x.recipe.id)).toEqual(["soup", "tacos", "stew"]);
    expect(find().counts).toEqual({ all: 3, ready: 1, few: 1 });
    expect(find({ includeSides: true }).tiles.map((x) => x.recipe.id)).toEqual(["soup", "rice", "cake", "tacos", "stew"]);
  });

  it("agrees with Home's Makeable now on the same Inventory", () => {
    const { ranked: realRanked } = rank();
    const { tiles, counts } = findRecipes(realRanked, { makeable: true });
    const home = makeableNow(recipes, kitchen, false);
    expect(counts.ready).toBe(home.ready.length);
    // Home never lists a recipe where nothing is on hand; the page does (a two
    // ingredient recipe with neither is "one or two short"). Everything else matches.
    expect(tiles.filter((x) => availabilityOf(x.stats) === "few" && x.stats.matchedCount > 0).length).toBe(home.nearly.length);
  });

  it("plannedDaysThisWeek keeps this week's meals only, soonest day, without leftovers", () => {
    const entry = (id, weekStart, dayOfWeek, extra = {}) => ({ recipe: { id }, weekStart, dayOfWeek, ...extra });
    const days = plannedDaysThisWeek(
      [entry("a", "2026-10-05", 4), entry("a", "2026-10-05", 2), entry("b", "2026-10-12", 1), entry("c", "2026-10-05", 3, { isLeftover: true })],
      "2026-10-05"
    );
    expect([...days]).toEqual([["a", 2]]);
  });

  it("makeableSections puts planned recipes only in the week, most missing first, then ready, few and shop", () => {
    const { tiles } = find();
    const sections = makeableSections(tiles, new Map([["soup", 1], ["tacos", 2]]));
    expect(sections.map((x) => [x.id, x.tiles.map((t) => t.recipe.id)])).toEqual([
      ["week", ["tacos", "soup"]],
      ["shop", ["stew"]],
    ]);
    expect(makeableSections(tiles, new Map()).map((x) => x.id)).toEqual(["ready", "few", "shop"]);
  });
});

describe("a recipe hidden from Makeable (« Masquer de Faisable »)", () => {
  const tile = (id, slot, total, missing, extra = {}) => ({
    recipe: { id, title: id, mealSlot: slot, ingredients: [], ...extra },
    stats: { totalCount: total, missingCount: missing, matchedCount: total - missing },
    cores: [],
  });
  // Avocado toast has everything and is hidden; soup is ready, tacos are two short, the cake is a dessert.
  const ranked = [
    tile("toast", "breakfast", 2, 0, { hiddenFromMakeable: true }),
    tile("soup", "dinner", 3, 0),
    tile("tacos", "dinner", 4, 2),
    tile("cake", "dessert", 2, 0, { hiddenFromMakeable: true }),
  ];
  const ids = (result) => result.tiles.map((x) => x.recipe.id);
  const find = (filters = {}) => findRecipes(ranked, { makeable: true, ...filters });
  const week = (...entries) => new Map(entries);

  it("is out of the Makeable page and of every one of its counts", () => {
    expect(ids(find())).toEqual(["soup", "tacos"]);
    expect(find().counts).toEqual({ all: 2, ready: 1, few: 1 });
    expect(ids(find({ avail: "ready" }))).toEqual(["soup"]);
  });

  it("stays out when pantry and sides are included, and when the Meal menu is narrowed to its kind", () => {
    expect(ids(find({ includeSides: true }))).toEqual(["soup", "tacos"]);
    expect(find({ includeSides: true }).counts.ready).toBe(1);
    expect(ids(find({ meal: "dessert" }))).toEqual([]); // the hidden cake does not come back under Dessert
    expect(ids(find({ meal: "breakfast" }))).toEqual([]);
  });

  it("stays in Meals of the week when it is planned this week, and is still out of Ready now and the counts", () => {
    const planned = week(["toast", 1]);
    const result = find({ plannedThisWeek: planned });
    expect(ids(result)).toEqual(["toast", "soup", "tacos"]);
    expect(makeableSections(result.tiles, planned).map((s) => [s.id, s.tiles.map((x) => x.recipe.id)])).toEqual([
      ["week", ["toast"]],
      ["ready", ["soup"]],
      ["few", ["tacos"]],
    ]);
    expect(result.counts).toEqual({ all: 3, ready: 1, few: 1 }); // "All" counts the cards there; Ready now and One or two short do not
    expect(ids(find({ plannedThisWeek: planned, avail: "ready" }))).toEqual(["soup"]);
    expect(ids(find({ plannedThisWeek: planned, avail: "few" }))).toEqual(["tacos"]);
  });

  it("a planned hidden recipe that is not a meal still follows the kind rule, like any planned recipe", () => {
    expect(ids(find({ plannedThisWeek: week(["cake", 2]) }))).toEqual(["soup", "tacos"]);
  });

  it("is still in the Planner's search, which is not Makeable, and under its meal type", () => {
    const planner = findRecipes(ranked, {});
    expect(ids(planner)).toEqual(["toast", "soup", "tacos", "cake"]);
    expect(ids(findRecipes(ranked, { query: "toast" }))).toEqual(["toast"]);
    expect(ids(findRecipes(ranked, { meal: "breakfast" }))).toEqual(["toast"]);
    expect(planner.counts.all).toBe(4);
  });

  it("leaves the Planner's Ready now chip and its count, with or without pantry and sides", () => {
    expect(ids(findRecipes(ranked, { avail: "ready" }))).toEqual(["soup"]);
    expect(findRecipes(ranked, {}).counts.ready).toBe(1);
    expect(ids(findRecipes(ranked, { avail: "ready", includeSides: true }))).toEqual(["soup"]);
    expect(findRecipes(ranked, { includeSides: true }).counts.ready).toBe(1);
    expect(ids(findRecipes(ranked, { avail: "ready", meal: "dessert" }))).toEqual([]); // narrowed to Dessert: the hidden cake is still not suggested
  });

  it("an unhidden recipe comes back everywhere at once", () => {
    const back = ranked.map((x) => (x.recipe.id === "toast" ? { ...x, recipe: { ...x.recipe, hiddenFromMakeable: false } } : x));
    expect(ids(findRecipes(back, { makeable: true }))).toEqual(["toast", "soup", "tacos"]);
    expect(findRecipes(back, { makeable: true }).counts).toEqual({ all: 3, ready: 2, few: 1 });
  });
});

describe("Home's Makeable now with a hidden recipe", () => {
  const recipe = (id, title, names, extra = {}) => ({ id, title, mealSlots: ["breakfast"], ingredients: names.map((name) => ({ name })), ...extra });
  const list = [
    recipe("toast", "Avocado toast", ["bread", "avocado"], { hiddenFromMakeable: true }),
    recipe("omelette", "Omelette", ["eggs", "butter"]),
    recipe("crepes", "Crepes", ["flour", "eggs", "milk", "butter"]),
  ];
  const stocked = { inventory: ["bread", "avocado", "eggs", "butter", "flour"].map((name) => ({ name, location: "pantry" })) };

  it("leaves it out of ready and nearly, with or without pantry and sides, but keeps it in `results` for tonight's card", () => {
    for (const includeSides of [false, true]) {
      const home = makeableNow(list, stocked, includeSides);
      expect(home.ready.map((m) => m.recipe.id)).toEqual(["omelette"]);
      expect(home.nearly.map((m) => m.recipe.id)).toEqual(["crepes"]);
      expect(home.results.map((m) => m.recipe.id)).toContain("toast");
    }
  });

  it("brings it back when it is no longer hidden", () => {
    const shown = list.map((r) => ({ ...r, hiddenFromMakeable: false }));
    expect(makeableNow(shown, stocked, false).ready.map((m) => m.recipe.id)).toEqual(["toast", "omelette"]);
  });
});

describe("plannedDayOf", () => {
  const entry = (recipeId, weekStart, dayOfWeek, extra = {}) => ({ recipe: { id: recipeId }, weekStart, dayOfWeek, ...extra });

  it("is the soonest day the recipe is planned, ignoring leftovers", () => {
    const entries = [entry("a", "2026-10-12", 1), entry("a", "2026-10-05", 4), entry("a", "2026-10-05", 2, { isLeftover: true })];
    expect(plannedDayOf("a", entries)).toBe(4);
  });

  it("is null when it is not planned", () => {
    expect(plannedDayOf("b", [entry("a", "2026-10-05", 1)])).toBeNull();
  });
});

describe("isPlannedOn", () => {
  const entry = (recipeId, weekStart, dayOfWeek, extra = {}) => ({ recipe: { id: recipeId }, weekStart, dayOfWeek, ...extra });

  it("is true only for that recipe on that day of that week", () => {
    const entries = [entry("a", "2026-10-05", 2), entry("b", "2026-10-05", 2, { isLeftover: true })];
    expect(isPlannedOn("a", entries, "2026-10-05", 2)).toBe(true);
    expect(isPlannedOn("a", entries, "2026-10-05", 3)).toBe(false);
    expect(isPlannedOn("a", entries, "2026-10-12", 2)).toBe(false);
    expect(isPlannedOn("b", entries, "2026-10-05", 2)).toBe(false);
  });
});

describe("sharedWords", () => {
  it("names up to three shared ingredients, and counts more", () => {
    const nameOf = (c) => c.toUpperCase();
    expect(sharedWords(["a", "b"], nameOf)).toEqual({ names: ["A", "B"], count: 2 });
    expect(sharedWords(["a", "b", "c", "d"], nameOf)).toEqual({ names: [], count: 4 });
    expect(sharedWords([], nameOf)).toEqual({ names: [], count: 0 });
  });
});

describe("saleFor", () => {
  it("is null when the flyers have nothing on sale for it, whatever else is in them", () => {
    expect(saleFor("lemon", [])).toBeNull();
    expect(saleFor("lemon", [{ item: "bananas", price: "$1.00", store: "Metro", unitPrice: 1, unitBasis: "each" }])).toBeNull();
  });

  it("reads the store, price and saving from a real deal", () => {
    const deal = {
      id: 1,
      item: "Lemons",
      matchName: "lemon",
      store: "Maxi",
      price: "$0.50",
      unitPrice: 0.5,
      unitBasis: "each",
      regularPrice: 0.9,
    };
    const sale = saleFor("lemon", [deal]);
    expect(sale.store).toBe("Maxi");
    expect(sale.price).toBe("$0.50");
    expect(Math.round(sale.percent)).toBe(44);
  });
});
