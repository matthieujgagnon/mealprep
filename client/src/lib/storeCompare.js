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
  if (basis === "100g") return { value: price, per: "100g" };
  if (basis === "L") return { value: price, per: "L" };
  if (basis === "100mL") return { value: Math.round(price * 10 * 100) / 100, per: "L" };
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

// ---------------------------------------------------------------------------
// Split the list across stores (design: the "Split Stores" mockup Matt
// approved Dec 1 2026). From the stores you'll go to, the cheapest single
// store next to the cheapest split: each item from whichever chosen store has
// it cheapest, in at most `maxStores` stops, and each extra stop has to save
// at least `minSaving` dollars or it is left out.

export const SPLIT_PREFS_KEY = "mealprep-split-prefs";
export const SPLIT_DEFAULTS = { skip: [], maxStores: 3, minSaving: 5 };

// The split rules kept in this browser: { skip: stores you won't go to,
// maxStores: 1-3, minSaving: dollars }. Stores are skipped rather than chosen,
// so a store with a new flyer is in until you take it out.
export function loadSplitPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(SPLIT_PREFS_KEY) || "null");
    if (!raw || typeof raw !== "object") return { ...SPLIT_DEFAULTS };
    return {
      skip: Array.isArray(raw.skip) ? raw.skip.filter((s) => typeof s === "string") : [],
      maxStores: [1, 2, 3].includes(raw.maxStores) ? raw.maxStores : SPLIT_DEFAULTS.maxStores,
      minSaving: Number.isFinite(raw.minSaving) && raw.minSaving >= 0 ? raw.minSaving : SPLIT_DEFAULTS.minSaving,
    };
  } catch {
    return { ...SPLIT_DEFAULTS };
  }
}

export function saveSplitPrefs(prefs) {
  try {
    localStorage.setItem(SPLIT_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // best-effort
  }
}

const cents = (n) => Math.round(n * 100) / 100;

// Every group of `size` stores from `list`.
function groupsOf(list, size, start = 0, pick = [], out = []) {
  if (pick.length === size) {
    out.push(pick);
    return out;
  }
  for (let i = start; i < list.length; i++) groupsOf(list, size, i + 1, [...pick, list[i]], out);
  return out;
}

// The list bought at these stores, each item where it's cheapest among them.
// Returns { stores: [{ store, rows, total }], total, priced } with only the
// stores that get an item, in the order given.
function planFor(stores, items) {
  const rowsByStore = new Map(stores.map((s) => [s.store, []]));
  let total = 0;
  let priced = 0;
  items.forEach((item, i) => {
    let best = null;
    for (const s of stores) {
      const row = s.rows[i];
      if (row?.cost != null && (!best || row.cost < best.row.cost)) best = { store: s.store, row };
    }
    if (!best) return;
    rowsByStore.get(best.store).push(best.row);
    total += best.row.cost;
    priced += 1;
  });
  const used = stores
    .filter((s) => rowsByStore.get(s.store).length > 0)
    .map((s) => {
      const rows = rowsByStore.get(s.store);
      return { store: s.store, rows, total: cents(rows.reduce((sum, r) => sum + r.cost, 0)) };
    });
  return { stores: used, total: cents(total), priced };
}

// The cheapest single store and the cheapest split, from `compared` (what
// compareStores returned for these items).
//   skip      - stores you won't go to
//   maxStores - most stops in one trip (1 = only the cheapest store)
//   minSaving - what each extra stop has to save
// Returns null when no chosen store prices anything, else
// { chosen: [store names], single: { store, total, priced, others: [{ store,
// total, priced }] }, split: plan or null (null = one store is cheapest, or no
// extra stop saves enough), saving, skipped: { store, saving } or null (the
// next stop that was left out because it saves less than minSaving) }.
// A plan is { stores: [{ store, rows, total }], total, priced }; an item no
// chosen store prices is left out of every total, and every total counts the
// same items, so they compare fairly.
export function splitStores(items, compared, { skip = [], maxStores = 3, minSaving = 5 } = {}) {
  const chosen = compared.stores.filter((s) => !skip.includes(s.store));
  if (chosen.length === 0) return null;
  // Only the items some chosen store prices, and a store that misses one
  // can't be the "all at one store" answer.
  const pricedSomewhere = items.map((_, i) => chosen.some((s) => s.rows[i]?.cost != null));
  const count = pricedSomewhere.filter(Boolean).length;
  if (count === 0) return null;
  const keep = (rows) => rows.filter((_, i) => pricedSomewhere[i]);
  const stores = chosen.map((s) => ({ store: s.store, rows: keep(s.rows) }));
  const list = keep(items);

  const singles = stores.map((s) => planFor([s], list)).map((p, i) => ({ store: stores[i].store, total: p.total, priced: p.priced }));
  singles.sort((a, b) => b.priced - a.priced || a.total - b.total);
  const single = { ...singles[0], others: singles.slice(1) };

  // Each size of group in turn: the cheapest group of that size, taken only
  // when it saves at least minSaving on the one before.
  let current = single.priced === count ? { ...planFor([stores.find((s) => s.store === single.store)], list), size: 1 } : null;
  let skipped = null;
  const limit = Math.min(Math.max(1, maxStores), stores.length);
  for (let size = 2; size <= limit; size++) {
    let best = null;
    for (const group of groupsOf(stores, size)) {
      const plan = planFor(group, list);
      if (plan.priced < count || plan.stores.length < size) continue;
      if (!best || plan.total < best.total) best = plan;
    }
    if (!best) continue;
    if (!current) {
      current = { ...best, size };
      continue;
    }
    const saves = cents(current.total - best.total);
    if (saves < minSaving) {
      const extra = best.stores.find((s) => !current.stores.some((c) => c.store === s.store)) || best.stores[best.stores.length - 1];
      if (saves > 0) skipped = { store: extra.store, saving: saves };
      break;
    }
    current = { ...best, size };
  }
  const split = current && current.stores.length > 1 ? { stores: current.stores, total: current.total, priced: current.priced } : null;
  const saving = split && single.priced === count ? cents(single.total - split.total) : 0;
  return { chosen: chosen.map((s) => s.store), single, split, saving, skipped };
}
