import { saleFor } from "./finder.js";
import { recipeLines } from "./inventoryMatch.js";
import { isMealRecipe } from "./mealSlots.js";
import { dealKind, dealSavings } from "./flyerIngredients.js";
import { itemSaving } from "./savings.js";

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
//   recipes  [{ recipe, sales: [{ name, deal }], stores, toBuy, total, planned, saves }]
//            only meals (breakfast, lunch or supper, not prepared) that have at
//            least one sale on something still to buy; most sale lines first,
//            then the fewest other things to buy, then the title.
//            saves: about how much its sale lines save against their regular
//            price (dealSaves), 0 when none of them has one.
//   deals    [{ deal, recipeIds, saves }] each deal some recipe uses, best to cook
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
      saves: sumSaves(sales.map((s) => s.deal)),
    });
    for (const s of sales) {
      if (!byDeal.has(s.deal.id)) byDeal.set(s.deal.id, { deal: s.deal, recipeIds: [], saves: dealSaves(s.deal) });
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

// About how much buying one of this deal saves, in dollars: the savings
// total's own count (lib/savings.js itemSaving: against the flyer's regular
// price, else the item's usual price; one pack, or 1 lb for a price per lb).
// 0 when the deal has nothing real to save against.
export function dealSaves(deal) {
  return itemSaving(deal)?.saved ?? 0;
}

// The same, for several deals, each deal once.
function sumSaves(deals) {
  const seen = new Set();
  let total = 0;
  for (const d of deals) {
    if (seen.has(d.id)) continue;
    seen.add(d.id);
    total += dealSaves(d);
  }
  return Math.round(total * 100) / 100;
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
// sale lines are different deals, and about how much those deals save
// (a deal two planned meals share counts once).
export function weekFromDeals(rows) {
  const planned = rows.filter((r) => r.planned);
  const deals = planned.flatMap((r) => r.sales.map((s) => s.deal));
  const ids = new Set(deals.map((d) => d.id));
  const stores = [...new Set(planned.flatMap((r) => r.stores))];
  return { planned, saleCount: ids.size, stores, saves: sumSaves(deals) };
}
