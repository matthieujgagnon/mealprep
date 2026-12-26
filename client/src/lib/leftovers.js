import { t } from "../i18n/index.js";
import { addDays, quebecDay, expiryDay } from "./quebecDay.js";
import { isMealItem, isPreparedMeal, isPreparedNoteTitle } from "./mealItem.js";
import { storageOf } from "./shelves.js";
import { formatFractionQuantity, unitLabel } from "./units.js";

// Leftovers are one thing everywhere: a LEFTOVER item in Inventory (portions of
// a cooked meal, on the Leftovers shelf, in the fridge or the freezer) that the
// Planner can place. These are the keep times the finished view, the Planner's
// "past fridge life" warning, "Move to fridge to thaw" and Inventory's own form
// all use, so they always agree.

// USDA FoodKeeper guidance for cooked leftovers: 3 to 4 days in the fridge (a
// recipe can say its own, `fridgeLifeDays`), 2 to 3 months in the freezer.
export const FRIDGE_DAYS = 4;
export const FREEZER_DAYS = 75;

export function leftoverKeepDays(recipe, place) {
  if (place === "freezer") return FREEZER_DAYS;
  return recipe?.fridgeLifeDays || FRIDGE_DAYS;
}

// The use-by day of leftovers put in `place` at `from`: a Quebec calendar day
// ("2026-10-16", lib/quebecDay.js), the same one whatever the hour it is put away.
export function leftoverExpiry(recipe, place, from = new Date()) {
  return addDays(quebecDay(from), leftoverKeepDays(recipe, place));
}

// The Inventory item the Leftovers card adds: what its preview shows is what is
// saved. `name` is the recipe's title (the LEFTOVER tag says what it is).
export function leftoverItem(recipe, portions, place, now = new Date()) {
  return {
    name: recipe.title,
    quantity: portions,
    unit: "portion",
    location: place,
    category: "Deli & Prepared Foods",
    isLeftover: true,
    recipeId: recipe.id || null,
    purchasedAt: now.toISOString(),
    expiresAt: leftoverExpiry(recipe, place, now),
  };
}

// "Move to fridge to thaw": the freezer leftovers go to the fridge, and their
// days left start over with the fridge keep time.
export function thawPatch(recipe, now = new Date()) {
  return { location: "fridge", purchasedAt: now.toISOString(), expiresAt: leftoverExpiry(recipe, "fridge", now) };
}

// "2026-10-07" for a planned meal (its week's Monday plus its day).
export function entryDate(entry) {
  const [y, m, d] = entry.weekStart.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + entry.dayOfWeek)).toISOString().slice(0, 10);
}

// The leftover meals already planned for a recipe from today on that no Inventory
// leftovers feed yet ("Place leftovers", Option-drag, the round button): once the
// recipe is cooked and its leftovers added, they eat from those leftovers.
export function linkableCopies(recipeId, entries, todayKey) {
  const seen = new Set();
  return entries.filter((e) => {
    if (seen.has(e.id)) return false;
    seen.add(e.id);
    return e.isLeftover && !e.leftoverItemId && !e.cookedAt && (e.recipe?.id || e.recipeId) === recipeId && entryDate(e) >= todayKey;
  });
}

// Whether a planned leftover is past its keep time: one that eats from Inventory
// leftovers is late when its day comes after their use-by date; one that doesn't
// yet, when it is more days after the meal it is from than the recipe keeps in
// the fridge (`cookedDay`, that meal's day in the same week).
export function leftoverIsStale(entry, { item, cookedDay } = {}) {
  if (!entry.isLeftover) return false;
  if (item?.expiresAt) return entryDate(entry) > expiryDay(item.expiresAt);
  if (cookedDay == null) return false;
  return entry.dayOfWeek - cookedDay > leftoverKeepDays(entry.recipe, "fridge");
}

// How a meal is named on the Planner and in its search: « Restes · Chili · 2 portions »
// for leftovers (their name is the recipe's title unless it was changed), « Plat
// préparé · Lasagne · 2 boîtes » for a prepared meal (in the unit it was typed in).
export function mealTitle(item) {
  if (isPreparedMeal(item)) {
    const amount = item.quantity == null ? "" : [formatFractionQuantity(item.quantity), unitLabel(item.unit, item.quantity)].filter(Boolean).join(" ");
    return amount ? t("finder.preparedTitleAmount", { title: item.name, amount }) : t("finder.preparedTitle", { title: item.name });
  }
  return t("finder.leftoverTitle", { title: item.name, count: item.quantity ?? 1 });
}

// The meals the Planner search offers, soonest use-by first: each Inventory meal
// (a leftover or a prepared meal, lib/mealItem.js) with some left, whose name (or
// recipe's name) has the words typed.
export function plannableMeals(items, recipes, query = "") {
  const words = String(query).trim().toLowerCase().split(/\s+/).filter(Boolean);
  return items
    .filter((i) => isMealItem(i) && (i.quantity == null || i.quantity > 0))
    .map((item) => ({ item, recipe: recipes.find((r) => r.id === item.recipeId) || null }))
    .filter(({ item, recipe }) => {
      const text = `${item.name} ${recipe?.title || ""}`.toLowerCase();
      return words.every((w) => text.includes(w));
    })
    .sort((a, b) => (expiryDay(a.item.expiresAt) || "9").localeCompare(expiryDay(b.item.expiresAt) || "9"));
}

// The planned meals that eat a prepared meal, not leftovers: the card says « plat
// préparé » (the Inventory item it is linked to says so; when the last box has gone,
// its note's own name does).
export function preparedEntryIds(entries, items = []) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const ids = new Set();
  for (const entry of entries) {
    if (!entry.isLeftover) continue;
    const item = entry.leftoverItemId ? byId.get(entry.leftoverItemId) : null;
    if (item ? isPreparedMeal(item) : entry.recipe?.isPlaceholder && isPreparedNoteTitle(entry.recipe.title)) ids.add(entry.id);
  }
  return ids;
}

// "How many did you eat?" on a planned leftover's card: { eat: { left, place } } while it can be
// answered (it eats from Inventory leftovers with some left, and its day is `todayKey` or before),
// { eaten: { portions, left, place } } once it was, or its day passed (one portion), null otherwise.
export function mealEating(entry, items, todayKey) {
  if (!entry?.isLeftover || !entry.leftoverItemId) return null;
  const item = items.find((i) => i.id === entry.leftoverItemId) || null;
  const left = item?.quantity ?? 0;
  const place = item ? storageOf(item) : "fridge";
  if (entry.cookedAt) return { eaten: { portions: entry.servings || 1, left, place } };
  if (!item || !(left > 0) || entryDate(entry) > todayKey) return null;
  return { eat: { left, place } };
}
