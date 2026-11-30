// "Compare stores" on the grocery list: the same list priced at every store,
// side by side. Each item at each store gets the best price the app knows,
// from the strongest source first:
//
//   "sale" - this week's flyer at that store (GET /api/deals)
//   "last" - the last flyer price seen at that store, from an earlier week
//            (GET /api/deals/compare-prices lastSeen)
//   "est"  - Statistics Canada's Quebec average for that kind of product
//            (compare-prices quebec), when the store has never had it
//
// Items are matched to products with the one deal matcher (findDealsFor),
// the same one the grocery rows and recipe cards use.
//
// What an item costs, so the totals add up the way a shopper pays:
//   a pack price ("each") - one pack
//   a price per lb or per L - the amount the list needs when it's a weight
//     or a volume (500 g of chicken at $4.49/lb is $4.95), else 1 lb or 1 L
import { convertToUnit } from "./units.js";
import { findDealsFor } from "./similarRecipes.js";

const G_PER_LB = 453.59237;

// How much of the item the list needs in lb or L, or null when the list gives
// no weight or volume.
export function neededAmount(parts, basis) {
  const to = basis === "lb" ? "lb" : basis === "L" ? "l" : null;
  if (!to || !Array.isArray(parts)) return null;
  let total = 0;
  for (const p of parts) {
    const amount = convertToUnit(p.quantity, p.unit, to);
    if (amount == null) return null;
    total += amount;
  }
  return total > 0 ? total : null;
}

// What one product costs for this item: { cost, amount, basis } where amount
// is the lb or L counted (null for a pack).
export function itemCost(product, parts) {
  const basis = product.unitBasis;
  if (product.unitPrice == null || !basis) return null;
  if (basis === "each") return { cost: product.unitPrice, amount: null, basis };
  const needed = neededAmount(parts, basis);
  const amount = needed ?? 1;
  return { cost: Math.round(product.unitPrice * amount * 100) / 100, amount, basis, assumed: needed == null };
}

// The shelf-tag unit price under a price: per 100 g for weight, per L for
// volume, per item otherwise. { value, per: "100g" | "L" | "each" } or null.
export function unitPriceOf(product) {
  const price = product.comparePrice ?? product.unitPrice;
  const basis = product.compareBasis || product.unitBasis;
  if (price == null || !basis) return null;
  if (basis === "lb") return { value: Math.round((price / G_PER_LB) * 100 * 100) / 100, per: "100g" };
  if (basis === "L") return { value: price, per: "L" };
  return { value: price, per: "each" };
}

// Quebec averages shaped like deals, so the same matcher reads them.
const quebecAsDeals = (quebec) =>
  (quebec || []).map((q) => ({ id: `qc:${q.product}`, item: q.item, matchName: q.item, unitPrice: q.price, unitBasis: q.unitBasis, quebec: q }));

// The stores to compare: the ones with flyers this week, in the order given;
// else every store seen in earlier weeks.
export function compareStoresList(deals, lastSeen) {
  const now = [...new Set((deals || []).map((d) => d.store).filter(Boolean))];
  return now.length ? now : [...new Set((lastSeen || []).map((d) => d.store).filter(Boolean))];
}

// The list priced at each store.
//   items    - grocery items { key, name, parts }
//   deals    - this week's deals; lastSeen, quebec - from compare-prices
// Returns { stores: [{ store, rows, total, priced }], lows: Map key -> cost,
// best: the store name with the lowest total among those pricing the most
// items (null when nothing is priced) }, stores cheapest first.
export function compareStores(items, { deals = [], lastSeen = [], quebec = [], stores } = {}) {
  const names = stores || compareStoresList(deals, lastSeen);
  const qc = quebecAsDeals(quebec);
  const qcByName = new Map();
  const bestQc = (name) => {
    if (!qcByName.has(name)) qcByName.set(name, findDealsFor(name, qc)[0] || null);
    return qcByName.get(name);
  };
  const byStore = (list, store) => list.filter((d) => d.store === store);

  const result = names.map((store) => {
    const now = byStore(deals, store);
    const before = byStore(lastSeen, store);
    let total = 0;
    let priced = 0;
    const rows = items.map((item) => {
      const pick = (product, kind) => {
        const cost = product && itemCost(product, item.parts);
        return cost ? { key: item.key, name: item.name, product, kind, ...cost, unit: unitPriceOf(product) } : null;
      };
      const row =
        pick(findDealsFor(item.name, now)[0], "sale") ||
        pick(findDealsFor(item.name, before)[0], "last") ||
        pick(bestQc(item.name), "est") || { key: item.key, name: item.name, product: null, kind: null, cost: null };
      if (row.cost != null) {
        total += row.cost;
        priced += 1;
      }
      return row;
    });
    return { store, rows, total: Math.round(total * 100) / 100, priced };
  });

  const lows = new Map();
  for (const item of items) {
    const costs = result.map((s) => s.rows.find((r) => r.key === item.key)?.cost).filter((c) => c != null);
    if (costs.length > 1) lows.set(item.key, Math.min(...costs));
  }
  const most = Math.max(0, ...result.map((s) => s.priced));
  const full = result.filter((s) => s.priced === most && most > 0);
  const best = full.length ? full.reduce((a, b) => (b.total < a.total ? b : a)).store : null;
  result.sort((a, b) => b.priced - a.priced || a.total - b.total);
  return { stores: result, lows, best };
}
