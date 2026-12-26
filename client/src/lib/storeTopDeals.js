// Flyers' "5 best discounts per store" (Matt, Dec 26 2026; mockup "Cookbook |
// 5 best discounts", version A): each store's biggest discounts this week.
//   - The discount is against the flyer's printed regular price, else the
//     item's usual price at that store (lib/savings.js referencePrice). Being
//     under Quebec's average is not a discount, so it does not count here.
//   - Food only: no drinks and no household products.
//   - One of each food, so five yogurts can't fill a store's card.
//   - A store with fewer real discounts shows fewer; one with none is left out.
import { dealName, ingredientNames, tilePrice } from "./flyerIngredients.js";
import { referencePrice } from "./savings.js";
import { quebecDay } from "./quebecDay.js";

export const TOP_DEALS = 5;
const NOT_FOOD = new Set(["drinks", "household"]);
const MIN_PCT = 0.05;

// A deal's discount: { pct: 0-1, was, basis: "regular" | "usual" }, or null.
// `was` is in the unit the price is shown in (per lb for meat sold per 100 g).
export function dealDiscount(deal) {
  const ref = referencePrice(deal);
  if (!ref) return null;
  const pct = (ref.price - deal.unitPrice) / ref.price;
  if (!(pct >= MIN_PCT)) return null;
  const shown = deal.unitBasis === "each" ? null : tilePrice(deal);
  const was = shown && deal.unitPrice > 0 ? ref.price * (shown.price / deal.unitPrice) : ref.price;
  return { pct, was, basis: ref.basis };
}

// `ingredients` are the page's cards (buildIngredients, every store). Returns
// [{ store, total, endsOn, deals: [{ g, deal, name, pct, was, basis }] }] in
// `stores` order. `total` is how many flyer items the store has; `endsOn` the
// day its deals end, when the ones shown all end together.
export function storeTopDeals(ingredients, { stores = [], today = quebecDay(), count = TOP_DEALS } = {}) {
  const byStore = new Map(stores.map((store) => [store, { store, total: 0, found: [] }]));
  for (const g of ingredients) {
    for (const deal of g.variants) {
      const row = byStore.get(deal.store);
      if (!row) continue;
      row.total += 1;
      if (NOT_FOOD.has(deal.aisle) || (deal.validUntil && deal.validUntil < today)) continue;
      const discount = dealDiscount(deal);
      if (discount) row.found.push({ g, deal, name: deal.label ? dealName(deal) : ingredientNames(g).name, ...discount });
    }
  }
  return [...byStore.values()]
    .map(({ store, total, found }) => {
      const seen = new Set();
      const deals = [];
      for (const d of found.sort((a, b) => b.pct - a.pct || a.name.localeCompare(b.name))) {
        // Fresh, frozen and canned cards of one food share the part before "#".
        const food = d.g.key.split("#")[0];
        if (seen.has(food)) continue;
        seen.add(food);
        deals.push(d);
        if (deals.length === count) break;
      }
      const ends = new Set(deals.map((d) => d.deal.validUntil || null));
      return { store, total, endsOn: ends.size === 1 ? [...ends][0] : null, deals };
    })
    .filter((row) => row.deals.length > 0);
}
