// The meal maker (« Composer un repas », components/MealMaker.jsx): a plate made of one
// protein, one starch and vegetables, picked from rows of tiles. This file says which tiles each
// row has and in what order, and what the plate is called. The plate is saved by
// POST /api/recipes/plate (server lib/plates.js) as a recipe with `isPlate`.
//
// THE ROWS. Each row is, in this order (Matt, Dec 1 2026):
//   1. what is in Inventory (the one matcher, `ingredientHave`): « J'en ai » / HAVE IT
//   2. this week's deals of that kind (the Flyers' Protein / Starch / Veg groups, `buildIngredients`
//      and its `kind`), the biggest saving first: the green -25 %
//   3. the usual foods below, in their order
// A food is one tile: a usual food on sale or in Inventory moves up, it is not shown twice.
//
// THE USUAL FOODS. Each name is the English spelling the ingredient names table knows
// (lib/ingredientDisplay.txt), so the tile shows it in the language of the screen through
// `ingredientName` and it is never translated by hand; mealMaker.test.js fails for a name the
// table does not know. The plate keeps this English name, as Fill my kitchen does (the matcher
// and the grocery list read it best).

import { buildIngredients, ingredientNames } from "./flyerIngredients.js";
import { foodKey, ingredientHave } from "./inventoryMatch.js";
import { ingredientName } from "./ingredientDisplay.js";
import { capitalize } from "./ingredientNames.js";
import { getLang, locale } from "../i18n/index.js";

export const PLATE_KINDS = ["protein", "starch", "veg"];

export const USUAL_FOODS = {
  protein: [
    "chicken breasts", "chicken thighs", "ground beef", "salmon", "shrimp", "pork chops",
    "sausages", "tofu", "eggs", "canned tuna", "ham", "chickpeas", "lentils",
  ],
  starch: [
    "rice", "pasta", "potatoes", "bread", "tortillas", "couscous", "quinoa", "sweet potatoes", "noodles",
  ],
  veg: [
    "broccoli", "carrots", "green beans", "bell peppers", "spinach", "zucchini", "mushrooms", "frozen peas",
    "frozen corn", "cauliflower", "asparagus", "lettuce", "tomatoes", "cucumber", "brussels sprouts",
  ],
};

// How many of this week's deals a row shows (the biggest savings).
export const MAX_DEALS = 8;

// A recipe the meal maker made: planned like any recipe, but not a recipe to find on the
// Recipes page, in Makeable or among the suggestions.
export const isPlate = (recipe) => !!recipe?.isPlate;

// The tiles of one row: [{ key, name, label, have, saving }], `name` the food the plate keeps,
// `label` what the tile says, `saving` the deal's { pct, why } or null.
//   kind     "protein" | "starch" | "veg"
//   deals    the shared deals (lib/dealsStore.js)
//   kitchen  { inventory } as every page passes it to the matcher
export function makerTiles(kind, { deals = [], kitchen = null, lang = getLang() } = {}) {
  const tiles = [];
  const byKey = new Map();
  const add = (tile) => {
    const known = byKey.get(tile.key);
    if (known) {
      if (tile.saving && !known.saving) known.saving = tile.saving;
      return;
    }
    byKey.set(tile.key, tile);
    tiles.push(tile);
  };

  const onSale = buildIngredients(deals)
    .filter((g) => g.kind === kind && g.onSale)
    .sort((a, b) => (b.saving?.pct ?? 0) - (a.saving?.pct ?? 0))
    .slice(0, MAX_DEALS);
  // A usual food on sale keeps its usual name (the table knows it); a deal the list hasn't got
  // goes in under its own name.
  const usual = (USUAL_FOODS[kind] || []).map((name) => ({ key: foodKey(name), name, label: capitalize(ingredientName(name, lang)), saving: null }));
  const usualByKey = new Map(usual.map((u) => [u.key, u]));
  for (const g of onSale) {
    const key = foodKey(g.key);
    const same = usualByKey.get(key);
    add(same ? { ...same, saving: g.saving } : { key, name: g.key, label: capitalize(ingredientNames(g, lang).name), saving: g.saving });
  }
  for (const u of usual) add({ ...u });

  for (const tile of tiles) tile.have = ingredientHave(tile.name, kitchen) === "have";
  const rank = (tile) => (tile.have ? 0 : tile.saving ? 1 : 2);
  // Array sort is stable: within a rank, deals stay biggest saving first and usuals in their order.
  return tiles.sort((a, b) => rank(a) - rank(b));
}

// The tile's sale mark: "-25 %" in French, "-25%" in English, or the flyer's own words ("$3.00 off").
export function saleMark(saving, lang = getLang()) {
  if (!saving) return null;
  if (saving.pct == null) return saving.why;
  const pct = Math.round(saving.pct * 100);
  return lang === "fr" ? `-${pct} %` : `-${pct}%`;
}

// What the plate is called: "Chicken thighs, rice and broccoli" / « Hauts de cuisse de poulet,
// riz et brocoli ». Protein, starch, then the vegetables, each in the language shown.
export function plateTitle(parts, lang = getLang()) {
  const order = (p) => PLATE_KINDS.indexOf(p.kind);
  const names = [...parts].sort((a, b) => order(a) - order(b)).map((p, i) => {
    const shown = ingredientName(p.name, lang);
    return i === 0 ? capitalize(shown) : shown.toLowerCase();
  });
  return new Intl.ListFormat(locale(lang), { style: "long", type: "conjunction" }).format(names);
}

// Ready to save: one protein, one starch and at least one vegetable.
export function plateReady(picks) {
  return !!picks.protein && !!picks.starch && picks.veg.length > 0;
}

// The picks as the server takes them: [{ name, kind }].
export function plateParts(picks) {
  return [
    ...(picks.protein ? [{ name: picks.protein.name, kind: "protein" }] : []),
    ...(picks.starch ? [{ name: picks.starch.name, kind: "starch" }] : []),
    ...picks.veg.map((v) => ({ name: v.name, kind: "veg" })),
  ];
}
