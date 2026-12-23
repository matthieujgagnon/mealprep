import { core, findSaleDeal } from "./similarRecipes.js";
import { daysUntil } from "./pantryInventory.js";
import { capitalize } from "./groceryList.js";
import { ingredientSearchTerms } from "./ingredientDisplay.js";
import { keyOf } from "./ingredientTable.js";
import { expiringSoon, foodKey, recipeUsesItem } from "./inventoryMatch.js";
import { isMealItem } from "./mealItem.js";
import { onShelf, shelfSetOf } from "./shelves.js";
import { dealSavings } from "./flyerIngredients.js";
import { PROTEINS, recipeUsesProtein } from "./proteins.js";
import { hasSlot, inMealGroup, isHiddenFromMakeable, isMakeableKind, isPreparedRecipe, makeableRuleOn, recipeTotalMinutes } from "./mealSlots.js";
import { matchesSearch } from "./recipeSearch.js";

// The logic behind the shared recipe finder (components/Finder.jsx): the
// Planner's bottom panel (computer and phone) and the Makeable page. Plain
// functions so they can be tested without a browser. The ranking itself stays
// in lib/plannerSuggestions.js (rankRecipesForTray) and what is on hand in
// lib/inventoryMatch.js (recipeHave); this file filters, groups and words what
// they give.

// "Expiring soon" looks a week ahead, like the Planner's own ranking.
export const EXPIRING_DAYS = 7;
// "Quick" is half an hour or less, prep and cook together.
export const QUICK_MINUTES = 30;
// At most this many shared ingredients are named on a card ("shares chicken,
// lemon and spinach"); more than that is a count ("shares 4 ingredients").
export const NAME_SHARED_UP_TO = 3;

export const AVAILABILITY = ["all", "ready", "few"];

// ---- Ingredient groups (Main meal) -----------------------------------------

export const CATEGORY_ORDER = ["protein", "produce", "dairy", "pantry"];

// Whole words, English and French, accents folded away. Anything that is none
// of the three lists is a pantry ingredient (pasta, rice, flour, spices, oil).
const DAIRY = /\b(milk|lait|cream|creme|butter|beurre|cheese|fromage|cheddar|mozzarella|parmesan|parmigiano|feta|ricotta|brie|gouda|yogh?urt|yogourt|babeurre|buttermilk|kefir|cottage|mascarpone)\b/;
const PROTEIN_EXTRA = /\b(eggs?|oeufs?|tofu|tempeh|lentils?|lentilles?|chickpeas?|pois chiches?|beans?|haricots?|edamame|sausages?|saucisses?|bacon|ham|jambon|meatballs?|boulettes|veal|veau)\b/;
const PRODUCE = /\b(onions?|oignons?|garlic|ail|tomato(es)?|tomates?|potato(es)?|patates?|pommes de terre|carrots?|carottes?|celery|celeri|spinach|epinards?|lettuce|laitue|kale|chou|cabbage|broccoli|brocoli|cauliflower|chou-fleur|peppers?|poivrons?|cucumbers?|concombres?|zucchini|courgettes?|squash|courges?|mushrooms?|champignons?|corn|mais|lemons?|citrons?|limes?|oranges?|apples?|pommes?|bananas?|bananes?|avocados?|avocats?|ginger|gingembre|herbs?|herbes?|cilantro|coriandre|parsley|persil|basil|basilic|thyme|thym|rosemary|romarin|mint|menthe|dill|aneth|scallions?|shallots?|echalotes?|leeks?|poireaux?|asparagus|asperges?|eggplants?|aubergines?|beets?|betteraves?|peas|pois|berries|fraises?|bleuets?|framboises?|mango|mangue|pineapple|ananas|grapes?|raisins|jalapenos?|chil[ei]s?|piments?|radish|radis|arugula|roquette|sprouts|fennel|fenouil)\b/;

function fold(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

// protein, produce, dairy or pantry, for one ingredient name.
export function categoryOf(name) {
  const text = fold(name);
  if (PROTEINS.some((p) => p.terms.some((term) => text.includes(fold(term)))) || PROTEIN_EXTRA.test(text)) return "protein";
  if (DAIRY.test(text)) return "dairy";
  if (PRODUCE.test(text)) return "produce";
  return "pantry";
}

// A recipe's ingredients as written, once per core (the ones recipes are not
// compared on are left out, see similarRecipes.js), in the order the recipe lists them.
export function recipeIngredientNames(recipe) {
  const seen = new Set();
  const out = [];
  for (const ing of recipe.ingredients || []) {
    const c = core(ing.name);
    if (!c || seen.has(c)) continue;
    seen.add(c);
    out.push({ core: c, name: capitalize(String(ing.name).trim()) });
  }
  return out;
}

// [{ id: "protein", items: [{ core, name }] }, ...] in the order protein,
// produce, dairy, pantry; an empty group is left out.
export function groupIngredients(recipe) {
  const groups = new Map(CATEGORY_ORDER.map((id) => [id, []]));
  for (const item of recipeIngredientNames(recipe)) groups.get(categoryOf(item.name)).push(item);
  return CATEGORY_ORDER.map((id) => ({ id, items: groups.get(id) })).filter((g) => g.items.length > 0);
}

// ---- Cook with: expiring items and shelves ----------------------------------

// What an Inventory item is called when picking it in Cook with: one key per
// food (lib/inventoryMatch.js foodKey), so « Poulet » and "Chicken" are one pick.
function itemKey(item) {
  return foodKey(item.name);
}

// Items going off within `within` days (not already gone, not leftovers),
// soonest first, one per food: [{ key, name, days, item }].
export function expiringItems(pantryInventory, within = EXPIRING_DAYS) {
  const seen = new Set();
  return expiringSoon(pantryInventory, within)
    .filter((item) => {
      const key = itemKey(item);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((item) => ({ key: itemKey(item), name: capitalize(String(item.name).trim()), days: daysUntil(item.expiresAt), item }));
}

// The colour of a shelf's name pill. The three built-in shelves have their own;
// the user's own shelves take the others in turn, in the order they sit on the
// Inventory page.
const CUSTOM_TONES = ["spice", "baking"];
export function shelfTone(sectionId, customIndex) {
  if (sectionId === "fridge" || sectionId === "freezer" || sectionId === "pantry") return sectionId;
  return CUSTOM_TONES[customIndex % CUSTOM_TONES.length];
}

// The user's own Inventory shelves, in the order and under the names they gave
// them (Fridge, Freezer, Pantry and any custom shelf), each with the items on
// it: [{ id, label, tone, items: [{ key, name, item }] }]. `sections` is what
// orderedSections() in Inventory.jsx gives: [{ id, label, custom, hidden, movedTo }], in the
// saved order. A shelf with nothing on it is left out, and so is anything
// already past its use-by date. Meals are left out too (leftovers and prepared
// meals): they are planned from the Planner's search, not something to cook with.
// A deleted shelf (hidden) has no drawer: its items are in the drawer of the shelf they moved to.
export function shelvesWithItems(pantryInventory, sections) {
  const shelfIds = shelfSetOf(sections);
  const usable = pantryInventory.filter((item) => !isMealItem(item) && (!item.expiresAt || daysUntil(item.expiresAt) >= 0));
  let custom = 0;
  return sections
    .filter((section) => !section.hidden)
    .map((section) => {
      const tone = shelfTone(section.id, section.custom ? custom : 0);
      if (section.custom) custom += 1;
      const seen = new Set();
      const items = usable
        .filter((item) => onShelf(item, section.id, shelfIds))
        .filter((item) => {
          const key = itemKey(item);
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .map((item) => ({ key: itemKey(item), name: capitalize(String(item.name).trim()), item }));
      return { id: section.id, label: section.label, tone, items };
    })
    .filter((shelf) => shelf.items.length > 0);
}

// A filter on the name of an Inventory item, for the picker's own search ("Cook with"). It finds
// either language through the ingredient names table (« banane » finds "Bananas"), and accents,
// capitals and hyphens do not matter.
export function matchesIngredientSearch(name, query) {
  const variants = ingredientSearchTerms(query);
  if (variants.length === 0) return true;
  const text = keyOf(name);
  return variants.some((variant) => text.includes(variant));
}

// ---- Results ----------------------------------------------------------------

// The day a recipe is planned on (0 = Monday), the soonest, or null. Leftovers
// don't count: they are the same meal eaten again.
export function plannedDayOf(recipeId, entries) {
  const days = entries
    .filter((e) => e.recipe?.id === recipeId && !e.isLeftover)
    .map((e) => [e.weekStart || "", e.dayOfWeek])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]));
  return days.length ? days[0][1] : null;
}

// Whether this recipe is planned today: `weekStart` and `dayOfWeek` are today's.
export function isPlannedOn(recipeId, entries, weekStart, dayOfWeek) {
  return entries.some((e) => e.recipe?.id === recipeId && !e.isLeftover && e.weekStart === weekStart && e.dayOfWeek === dayOfWeek);
}

// The recipes planned this week, for the Makeable page's "Meals of the week":
// a Map of recipe id -> the soonest day (0 = Monday). `entries` is every
// placement from today on (App's upcomingEntries, each with its weekStart);
// leftovers and notes don't count, they are the same meal eaten again.
export function plannedDaysThisWeek(entries, weekStart) {
  const days = new Map();
  for (const e of entries || []) {
    if (!e.recipe || e.isLeftover || e.weekStart !== weekStart) continue;
    const day = days.get(e.recipe.id);
    if (day === undefined || e.dayOfWeek < day) days.set(e.recipe.id, e.dayOfWeek);
  }
  return days;
}

// The Makeable page's four sections, empty ones left out: planned this week
// ("week", most missing first), then ready, few and shop. A recipe planned this
// week is only in "week". Tiles keep the order they came in.
export const SECTION_IDS = ["week", "ready", "few", "shop"];
export function makeableSections(tiles, plannedDays) {
  const buckets = { week: [], ready: [], few: [], shop: [] };
  for (const tile of tiles) buckets[plannedDays.has(tile.recipe.id) ? "week" : availabilityOf(tile.stats)].push(tile);
  buckets.week.sort((a, b) => b.stats.missingCount - a.stats.missingCount);
  return SECTION_IDS.map((id) => ({ id, tiles: buckets[id] })).filter((section) => section.tiles.length > 0);
}

// What a recipe is next to the kitchen, from rankRecipesForTray's entry: nothing
// to buy, one or two to buy, or more.
export function availabilityOf(stats) {
  if (stats.totalCount > 0 && stats.missingCount === 0) return "ready";
  if (stats.totalCount > 0 && stats.missingCount <= 2) return "few";
  return "shop";
}

// The keys of the Cook with picks ([{ key, name }]) a recipe uses, by the shared
// matching (lib/inventoryMatch.js recipeUsesItem).
function pickedBy(x, picks) {
  return picks.filter((pick) => recipeUsesItem(x.recipe, pick.name)).map((pick) => pick.key);
}

// Narrows the ranked recipes by everything the finder can filter on and sorts
// them. `filters`: query, meal ("all", "meals", "prepared" or a recipe slot id: a recipe is in it
// when it is one of its meal types), protein (a
// protein id or ""), quick, expiring, picks (the Cook with picks: [{ key, name }]),
// base (the Main meal's cores still switched on, or null), baseId,
// includeSides (the Makeable now rule, see isMakeableMeal: "ready" leaves out
// sides, desserts and pantry prep unless it is on), makeable (the Makeable
// page: the rule applies to every result, not just "ready", and a recipe with
// no ingredients is left out, as on Home).
// A recipe hidden from Makeable (« Masquer de Faisable », isHiddenFromMakeable) is never "ready",
// whatever includeSides or the Meal menu says, and is not counted in Ready now or One or two
// short on the page. On the page it is only kept when it is in `plannedThisWeek` (a Map or Set
// of recipe ids, the Makeable page's plannedDays): hiding stops Makeable from suggesting a
// recipe, but a meal that is planned is still the week, so it stays in Meals of the week. The
// Planner's search is not Makeable: a hidden recipe is found there like any other.
// "Expiring soon" keeps the recipes that use something going off within a week
// (the ranked entry's `usesExpiring`).
// Returns { tiles, counts }: counts is how many the three availability choices
// would show with every other filter kept. Each tile is the ranked entry plus
// `shared` (cores shared with the Main meal) and `picked` (keys of the Cook
// with picks it uses).
export function findRecipes(ranked, filters) {
  const { query = "", meal = "all", protein = "", quick = false, expiring = false, picks = [], base = null, baseId = null, includeSides = false, makeable = false, plannedThisWeek = null } = filters;
  const ruleOn = makeableRuleOn(includeSides, meal);
  const hidden = (x) => isHiddenFromMakeable(x.recipe);
  const kindOk = (x) => !ruleOn || isMakeableKind(x.recipe);
  // Makeable's own suggestions: not hidden, and (while the rule is on) a meal.
  const isReady = (x) => availabilityOf(x.stats) === "ready" && !hidden(x) && kindOk(x);
  // One or two short only follows the hiding on the Makeable page; the Planner's chip never used the meal rule.
  const isFew = (x) => availabilityOf(x.stats) === "few" && !(makeable && hidden(x));
  const kind = PROTEINS.find((p) => p.id === protein) || null;
  const searching = query.trim() !== "";

  const beforeAvailability = ranked
    .filter((x) => x.recipe.id !== baseId)
    .filter((x) => !makeable || (kindOk(x) && (!hidden(x) || !!plannedThisWeek?.has(x.recipe.id)) && x.stats.totalCount > 0))
    .filter((x) => !searching || matchesSearch(x.recipe, query))
    .filter((x) => meal === "all" || (meal === "meals" ? inMealGroup(x.recipe, "meals") : meal === "prepared" ? isPreparedRecipe(x.recipe) : hasSlot(x.recipe, meal)))
    .filter((x) => !kind || recipeUsesProtein(x.recipe, kind))
    .filter((x) => !quick || (recipeTotalMinutes(x.recipe) > 0 && recipeTotalMinutes(x.recipe) <= QUICK_MINUTES))
    .filter((x) => !expiring || x.usesExpiring)
    .map((x) => ({
      ...x,
      picked: pickedBy(x, picks),
      shared: base ? x.cores.filter((c) => base.has(c)) : [],
    }))
    .filter((x) => picks.length === 0 || x.picked.length > 0)
    .filter((x) => !base || x.shared.length > 0);

  const counts = { all: beforeAvailability.length, ready: 0, few: 0 };
  for (const x of beforeAvailability) {
    if (isReady(x)) counts.ready += 1;
    if (isFew(x)) counts.few += 1;
  }

  const wanted = (x) => (filters.avail === "ready" ? isReady(x) : filters.avail === "few" ? isFew(x) : true);
  const tiles = beforeAvailability.filter(wanted);

  // Main meal puts the most shared first (the one similar rule, bySimilarity);
  // Cook with the most picks used; otherwise the ranking (expiring food used,
  // little to buy) already says what to show first.
  if (base) tiles.sort(bySimilarity);
  else if (picks.length > 0) tiles.sort((a, b) => b.picked.length - a.picked.length || b.score - a.score);
  return { tiles, counts };
}

// ---- Similar recipes --------------------------------------------------------

// The one rule for "recipes that use the same ingredients": the recipe card's
// Similar view and its footer, and the Planner's Main meal. Most ingredients
// shared first, then the fewest missing from your Inventory, then the quickest
// (a recipe with no time goes after the timed ones), then the ranking.
export function bySimilarity(a, b) {
  const minutes = (x) => recipeTotalMinutes(x.recipe) || Infinity;
  return (
    b.shared.length - a.shared.length ||
    a.stats.missingCount - b.stats.missingCount ||
    (minutes(a) === minutes(b) ? 0 : minutes(a) < minutes(b) ? -1 : 1) ||
    b.score - a.score
  );
}

// The recipes that share `recipe`'s ingredients, by bySimilarity: the ranked
// entries (rankRecipesForTray) whose cores meet the recipe's, minus the
// ingredients left out (cores), each with `shared` (the cores it shares).
// Every other filter is off, so the same recipes show from any page.
export function similarTo(recipe, ranked, leftOut = []) {
  const off = new Set(leftOut);
  const base = new Set(recipeIngredientNames(recipe).map((i) => i.core).filter((c) => !off.has(c)));
  if (base.size === 0) return [];
  return findRecipes(ranked, { base, baseId: recipe.id }).tiles;
}

// The real flyer deal for an ingredient, as the green pill's parts, or null
// when nothing is really on sale (same matching as Home, Recipes and Makeable:
// findSaleDeal, then dealSavings for the percentage).
export function saleFor(name, deals) {
  const deal = findSaleDeal(name, deals || []);
  if (!deal) return null;
  const saving = dealSavings(deal);
  return { deal, percent: saving?.pct != null ? saving.pct * 100 : null, store: deal.store, price: deal.price };
}

// The names a card says it shares: "chicken, lemon and spinach" is built by the
// caller with formatList; this only picks the words or says it is a count.
export function sharedWords(cores, nameOf) {
  if (cores.length === 0) return { names: [], count: 0 };
  return cores.length <= NAME_SHARED_UP_TO
    ? { names: cores.map(nameOf), count: cores.length }
    : { names: [], count: cores.length };
}
