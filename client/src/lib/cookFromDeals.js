import { saleFor } from "./finder.js";
import { recipeLines } from "./inventoryMatch.js";
import { isMealRecipe } from "./mealSlots.js";
import { dealKind, dealSavings } from "./flyerIngredients.js";

// Flyers' "Cook from the deals" (Matt, Dec 16 2026: he shops once a week and
// cooks the same week, so the flyers choose the meals, not the other way round;
// mockup "Cookbook | For My Kitchen"). Nothing here matches on its own: a
// recipe's line is on sale when `saleFor` says so (the green % on Makeable and
// the recipe card), and a line is to buy when the one Inventory matcher
// (`recipeLines`) says so, so every page agrees on both.

// Which deals are worth building a meal around: proteins first, then
// vegetables, then starches and fruit; a sale on anything else last.
const KIND_WEIGHT = { protein: 3, veg: 2, starch: 1, fruit: 1, other: 0 };

// The recipes to cook this week and the deals behind them.
//   recipes   the recipes shown in the app (no plates, no placeholders)
//   deals     this week's running flyer deals
//   kitchen   the Inventory matcher's kitchen
//   plannedIds  ids of the recipes planned from today on
// Returns
//   recipes  [{ recipe, sales: [{ name, deal }], stores, toBuy, total, planned }]
//            only meals (breakfast, lunch or supper, not prepared) that have at
//            least one sale on something still to buy; most sale lines first,
//            then the fewest other things to buy, then the title.
//   deals    [{ deal, recipeIds }] each deal some recipe uses, best to cook
//            with first: its kind, how many recipes use it, its saving.
export function cookFromDeals(recipes = [], deals = [], kitchen, { plannedIds = new Set() } = {}) {
  const rows = [];
  const byDeal = new Map();
  for (const recipe of recipes) {
    if (!recipe || recipe.isPlaceholder || recipe.isPlate || !isMealRecipe(recipe)) continue;
    const lines = recipeLines(recipe, kitchen);
    const toBuy = lines.filter((l) => !l.had);
    const sales = [];
    for (const line of toBuy) {
      const sale = saleForLine(line, deals);
      if (sale) sales.push({ name: line.name, deal: sale.deal });
    }
    if (sales.length === 0) continue;
    rows.push({
      recipe,
      sales,
      stores: [...new Set(sales.map((s) => s.deal.store).filter(Boolean))],
      toBuy: toBuy.length,
      total: lines.length,
      planned: plannedIds.has(recipe.id),
    });
    for (const s of sales) {
      if (!byDeal.has(s.deal.id)) byDeal.set(s.deal.id, { deal: s.deal, recipeIds: [] });
      const entry = byDeal.get(s.deal.id);
      if (!entry.recipeIds.includes(recipe.id)) entry.recipeIds.push(recipe.id);
    }
  }
  rows.sort(
    (a, b) =>
      b.sales.length - a.sales.length ||
      a.toBuy - a.sales.length - (b.toBuy - b.sales.length) ||
      String(a.recipe.title || "").localeCompare(String(b.recipe.title || ""))
  );
  const pct = (d) => dealSavings(d)?.pct ?? 0;
  const dealRows = [...byDeal.values()].sort(
    (a, b) =>
      (KIND_WEIGHT[dealKind(b.deal)] ?? 0) - (KIND_WEIGHT[dealKind(a.deal)] ?? 0) ||
      b.recipeIds.length - a.recipeIds.length ||
      pct(b.deal) - pct(a.deal)
  );
  return { recipes: rows, deals: dealRows };
}

// A line can be written several ways in one recipe ("salsa", "chunky salsa"):
// the first ingredient of the line that is on sale.
function saleForLine(line, deals) {
  for (const ing of line.ingredients || []) {
    const sale = saleFor(ing?.name || "", deals);
    if (sale) return sale;
  }
  return saleFor(line.name, deals);
}

// The recipes that use one deal ("Cook it 6 ways"), in the same order.
export function recipesUsingDeal(rows, dealId) {
  if (dealId == null) return rows;
  return rows.filter((r) => r.sales.some((s) => s.deal.id === dealId));
}

// The "Your week" bar: the planned recipes among these, and how many of their
// sale lines are different deals.
export function weekFromDeals(rows) {
  const planned = rows.filter((r) => r.planned);
  const ids = new Set(planned.flatMap((r) => r.sales.map((s) => s.deal.id)));
  const stores = [...new Set(planned.flatMap((r) => r.stores))];
  return { planned, saleCount: ids.size, stores };
}
