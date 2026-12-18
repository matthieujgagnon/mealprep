import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { freezeRange, freezeTip } from "../lib/foodkeeper.js";
import { loadBaselines } from "../lib/baselines.js";
import { compareToBaseline, quebecMatch } from "../lib/statcan.js";
import { tidyDealTitle } from "../lib/dealTitle.js";
import { AISLES, aisleFor } from "../lib/dealAisle.js";
import { buildHistoryIndex, comparablePrice, findHistory, monthlySeries, usualPrice, weekOf } from "../lib/priceCompare.js";
import { groupWithFixes, matchKeyOf, plateKindOf } from "../lib/productGroups.js";
import { dealLabel } from "../lib/dealNames.js";
import { loadProductFixes, loadSortAnswers } from "../lib/productMatches.js";
import { expandParts, labelWithFix } from "../lib/toSort.js";
import { checkDealPhoto } from "../lib/dealPhoto.js";
import { dealPhotoFor } from "../lib/dealPhotoStore.js";
import { fail } from "../lib/i18n.js";
import { currentWhere, flyerScope, historyWhere, pastWhere, visibleWhere } from "../lib/sharedFlyers.js";

export const dealsRouter = Router();

// How long each step of a request took, sent as a Server-Timing header so
// the browser's network panel shows where the time goes.
function stageTimer() {
  let last = performance.now();
  const parts = [];
  return {
    mark(name) {
      const now = performance.now();
      parts.push(`${name};dur=${(now - last).toFixed(1)}`);
      last = now;
    },
    header: () => parts.join(", "),
  };
}

// The Riso Poster Flyers redesign's price meter compares a deal's price
// against its own 6-month range - 26 weeks, matching the handoff's "last 26
// weeks" spec exactly rather than a calendar-month approximation.
const SIX_MONTHS_MS = 26 * 7 * 24 * 60 * 60 * 1000;

// Six calendar months ending with `now`'s month, oldest first, as
// "YYYY-MM" keys.
export function lastSixMonths(now = new Date()) {
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    months.push(d.toISOString().slice(0, 7));
  }
  return months;
}

// Attaches what each deal's price is compared with (see lib/priceCompare.js):
//   sixMonthLow / sixMonthHigh - the usual range, in compareBasis
//   comparePrice / compareBasis - this deal's price on the same footing
//                                 (a 454 g pack becomes a per-lb price)
//   rangeSource - "store" (same store, 6 months of flyers), "stores" (same
//                 product, any store) or "quebec" (Statistics Canada's
//                 monthly Quebec average) - the first one that exists
//   history     - one bar per month for the detail chart; for "quebec",
//                 StatCan's last six published months
//   usualPrice  - the middle of this store's past weeks' prices, this week left out:
//                 what "save $X" is measured from when the flyer prints no
//                 regular price (never the 6-month high)
//   pastLow     - this store's lowest price before this week, so "lowest in 6
//                 months" means lower than every earlier week
//   pastWeeks   - how many earlier weeks those two rest on
//   storeWeeks  - this product at this deal's store only, one price per
//                 week (the lowest that week), oldest first, up to 8 weeks,
//                 this week last: the open card's history, which never
//                 mixes in another store or an empty month
//   isNew       - true when none of the three exists yet.
// `fixes` are a person's corrections from the product database.
export function withPriceHistory(deals, history, now = new Date(), baselines = [], fixes = null) {
  const cutoff = now.getTime() - SIX_MONTHS_MS;
  const months = lastSixMonths(now);
  const recent = history.filter(
    (row) => row.unitPrice != null && row.unitBasis && (!row.createdAt || new Date(row.createdAt).getTime() >= cutoff)
  );
  const index = buildHistoryIndex(recent, now, fixes);
  const thisWeek = weekOf(now);

  return deals.map((deal) => {
    const compare = comparablePrice(deal);
    if (!compare) return deal;
    const found = findHistory(deal, index);
    const base = {
      ...deal,
      comparePrice: compare.price,
      compareBasis: compare.basis,
      storeWeeks: storeWeeks(found ? found.entries : [], deal.store, thisWeek, compare.price),
    };

    if (found) {
      const series = monthlySeries(found.entries, months);
      const last = series[series.length - 1];
      last.price = last.price == null ? compare.price : Math.min(last.price, compare.price);
      const prices = [...found.entries.map((e) => e.price), compare.price];
      // What "usual" and "lowest before" mean is this store's own past
      // weeks: another store's pack of the same food (a smaller, pricier
      // one) never makes this one look like a saving.
      const own = found.entries.filter((e) => e.store === deal.store);
      const past = own.filter((e) => e.week !== thisWeek);
      return {
        ...base,
        usualPrice: usualPrice(own, thisWeek),
        pastLow: past.length ? Math.min(...past.map((e) => e.price)) : null,
        pastWeeks: new Set(past.map((e) => e.week)).size,
        isNew: false,
        rangeSource: found.source,
        // How many different weeks of flyer prices the range rests on (this
        // week's included), so a range from 3 weeks says so.
        historyWeeks: new Set([...found.entries.map((e) => e.week), Math.floor(now.getTime() / (7 * 24 * 60 * 60 * 1000))]).size,
        sixMonthLow: Math.min(...prices),
        sixMonthHigh: Math.max(...prices),
        history: series,
      };
    }

    const qc = quebecMatch(deal, compare, baselines);
    const quebec = qc?.match;
    const qcSeries = (quebec?.history || []).slice(-6).map((m) => (qc.factor === 1 || m.price == null ? m : { ...m, price: Math.round(m.price * qc.factor * 100) / 100 }));
    if (qcSeries.length >= 2) {
      const prices = qcSeries.map((m) => m.price);
      return {
        ...base,
        isNew: false,
        rangeSource: "quebec",
        rangeProduct: quebec.product,
        sixMonthLow: Math.min(...prices),
        sixMonthHigh: Math.max(...prices),
        history: qcSeries,
      };
    }

    const series = months.map((month) => ({ month, price: null }));
    series[series.length - 1].price = compare.price;
    return { ...base, isNew: true, history: series };
  });
}

const STORE_WEEKS = 8;
// One price per week at `store` (the lowest), this week's price last:
// [{ week: "2026-11-26", price }]. The week is the day it starts, in UTC.
export function storeWeeks(entries, store, thisWeek, price) {
  const byWeek = new Map();
  for (const e of entries) {
    if (e.store !== store || e.week >= thisWeek) continue;
    byWeek.set(e.week, Math.min(byWeek.get(e.week) ?? Infinity, e.price));
  }
  byWeek.set(thisWeek, price);
  return [...byWeek.entries()]
    .sort((a, b) => a[0] - b[0])
    .slice(-STORE_WEEKS)
    .map(([week, p]) => ({ week: new Date(week * 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10), price: p }));
}

async function attachPriceHistory(userId, scope, deals, baselines, fixes) {
  const eligible = deals.filter((d) => d.unitPrice != null && d.unitBasis);
  if (eligible.length === 0) return deals;

  const cutoff = new Date(Date.now() - SIX_MONTHS_MS);
  const history = await prisma.flyerDeal.findMany({
    where: { ...historyWhere(userId, scope), unitPrice: { not: null }, unitBasis: { not: null }, createdAt: { gte: cutoff } },
    // category: the aisle (and so the product group) falls back on it.
    select: { matchName: true, item: true, store: true, category: true, unitBasis: true, unitPrice: true, createdAt: true },
  });
  return withPriceHistory(deals, history, new Date(), baselines, fixes);
}

// Attaches Quebec's average price for the same product (Statistics Canada,
// see lib/statcan.js) and how this deal compares: `baseline` = { product,
// price, month, pct, verdict }. Only for deals priced in the same unit.
export function attachBaselines(deals, baselines) {
  if (baselines.length === 0) return deals;
  return deals.map((deal) => {
    const compare = comparablePrice(deal);
    if (!compare) return deal;
    // Statistics Canada prices per lb / per L; a packaged food's price per
    // 100 g / 100 mL is turned into that to find its average, and the
    // average back into the deal's own unit to show it.
    const qc = quebecMatch(deal, compare, baselines);
    if (!qc) return deal;
    const { match } = qc;
    const inUnit = (price) => (price == null ? price : Math.round(price * qc.factor * 100) / 100);
    const price = inUnit(match.price);
    return {
      ...deal,
      baseline: {
        product: match.product,
        ...(match.productFr ? { productFr: match.productFr } : {}),
        price,
        month: match.month,
        basis: compare.basis,
        // Statistics Canada's last six published months, so every chart has
        // something to compare with from day one.
        history: (match.history || []).slice(-6).map((h) => (qc.factor === 1 ? h : { ...h, price: inUnit(h.price) })),
        ...compareToBaseline(compare.price, price),
      },
    };
  });
}

// Attaches a "Freezes N months." tip (see foodkeeper.js's freezeTip) to
// every deal whose matched FoodKeeper entry has freezer data - meat/fish
// mostly, per the bundled dataset. Independent of price history, so it
// runs over every deal, not just the ones with a usable unitPrice.
function attachFreezeTips(deals) {
  return deals.map((deal) => {
    const name = deal.matchName || deal.item;
    const tip = freezeTip(name);
    return tip ? { ...deal, freezeTip: tip, freezeRange: freezeRange(name) } : deal;
  });
}

// Sample data shown until at least one real flyer has been uploaded via
// POST /api/flyers/upload - structured the way real flyer items look
// (French | English, as Quebec flyers name them), so it
// reads the same as the real thing before any deals exist yet.
const MOCK_DEALS = [
  { id: "d1", store: "Metro", category: "protein", item: "Poitrines de poulet désossées | Boneless chicken breast", price: "$4.99/lb", unitPrice: 4.99, unitBasis: "lb", validUntil: "2026-09-03" },
  { id: "d2", store: "Provigo", category: "protein", item: "Bœuf haché extra-maigre | Ground beef, extra lean", price: "$5.49/lb", unitPrice: 5.49, unitBasis: "lb", validUntil: "2026-09-03" },
  { id: "d3", store: "Super C", category: "produce", item: "Poivrons | Bell peppers", price: "$1.49/lb", unitPrice: 1.49, unitBasis: "lb", validUntil: "2026-09-03" },
  { id: "d4", store: "Maxi", category: "produce", item: "Couronnes de brocoli | Broccoli crowns", price: "$1.99/lb", unitPrice: 1.99, unitBasis: "lb", validUntil: "2026-09-03" },
  { id: "d5", store: "IGA", category: "protein", item: "Filet de saumon de l'Atlantique | Atlantic salmon fillet", price: "$9.99/lb", unitPrice: 9.99, unitBasis: "lb", validUntil: "2026-09-03" },
  { id: "d6", store: "Metro", category: "staple", item: "Pâtes, 900 g | Pasta, 900g", price: "$1.99", unitPrice: 1.99, unitBasis: "each", validUntil: "2026-09-03" },
  { id: "d7", store: "Provigo", category: "produce", item: "Tomates italiennes | Roma tomatoes", price: "$1.29/lb", unitPrice: 1.29, unitBasis: "lb", validUntil: "2026-09-03" },
  { id: "d8", store: "Super C", category: "staple", item: "Riz, sac de 2 kg | Rice, 2kg bag", price: "$3.99", unitPrice: 3.99, unitBasis: "each", validUntil: "2026-09-03" },
];

// Building the week's deals with their 6-month history is the slow part
// of the app (one query over every price of the last 26 weeks, then
// matching each deal against them), and the Flyers, Grocery, Home and
// Recipes tabs all ask for it. So it's built once and kept until
// something changes: a cheap query over the deal rows (how many, current or
// not, and the newest) plus the Quebec averages decides whether the kept
// copy is still right. An import, upload, clear or anything else that adds
// or retires rows changes that signature, so it's never stale.
//
// Accounts share it (Matt, Dec 17 2026): what an account sees depends only on
// the flyers and stores it follows, so every account following the same ones
// reads one build ("scope:..." below). Only an account with flyers it
// uploaded itself has its own ("own:<id>").
const dealsCache = new Map(); // cache key -> { sig, full, lite }
const MAX_CACHED_USERS = 50;
// GET /compare-prices, kept per account like the deals under the same
// signature: about 16,000 past rows read and sorted on every Grocery visit otherwise.
const comparePricesCache = new Map(); // cache key -> { sig, body }

// { key, sig }: which copy an account reads, and what that copy must match.
async function dealsSignature(userId, scope) {
  const [groups, shared, base, fixes] = await Promise.all([
    prisma.flyerDeal.groupBy({ by: ["isCurrent"], where: { userId }, _count: { _all: true }, _max: { createdAt: true } }),
    // Shared flyers from this account's stores: another account's import
    // adds this week's deals or history here too.
    scope.stores.length
      ? prisma.flyerDeal.aggregate({ where: { shared: true, store: { in: scope.stores } }, _count: { _all: true }, _max: { createdAt: true } })
      : null,
    prisma.priceBaseline.aggregate({ _count: { _all: true }, _max: { updatedAt: true } }),
    // A fix in the product database changes which prices compare.
    prisma.productMatch.aggregate({ where: { source: { not: "rule" } }, _count: { _all: true }, _max: { updatedAt: true } }),
  ]);
  const deals = groups
    .map((g) => `${g.isCurrent}:${g._count._all}:${g._max.createdAt?.getTime() ?? 0}`)
    .sort()
    .join("|");
  // The date matters too: "ends in 2 days" and the 6 months shift daily.
  const fixSig = `${fixes._count._all}:${fixes._max.updatedAt?.getTime() ?? 0}`;
  const sharedSig = shared ? `${scope.flyerIds.join(",")}:${shared._count._all}:${shared._max.createdAt?.getTime() ?? 0}` : "";
  const sig = `${deals}#${sharedSig}#${base._count._all}:${base._max.updatedAt?.getTime() ?? 0}#${fixSig}#${new Date().toISOString().slice(0, 10)}`;
  const key = groups.length ? `own:${userId}` : `scope:${[...scope.flyerIds].sort().join(",")}|${[...scope.stores].sort().join(",")}`;
  return { key, sig };
}

// The other tabs only need each deal's price and how it compares, not the
// 6 monthly bars - about a third of the full answer.
const LITE_OMIT = new Set(["history", "userId", "createdAt", "isCurrent"]);
const liteDeal = (deal) => {
  const lite = Object.fromEntries(Object.entries(deal).filter(([k]) => !LITE_OMIT.has(k)));
  if (lite.baseline?.history) lite.baseline = { ...lite.baseline, history: undefined };
  return lite;
};

async function buildDeals(userId, scope, timer) {
  const found = await prisma.flyerDeal.findMany({
    where: currentWhere(userId, scope),
    orderBy: { createdAt: "desc" },
  });
  timer.mark("query");
  const fixes = await loadProductFixes();
  const sorted = await loadSortAnswers();
  // Stored as printed; shown tidy. The product group is read from the name
  // as printed, the same way the product database keeps it. Matt's answers
  // in To sort (lib/toSort.js) go on top: his reading of the name, brand,
  // size and form, and a choice tile split into its products.
  const rows = found.flatMap((row) => {
    const answer = sorted.get(matchKeyOf(row));
    const label = labelWithFix(dealLabel(row), answer?.label);
    const withSize = answer?.label?.size ? { ...row, sizeText: answer.label.size } : row;
    return expandParts({ ...withSize, label }, answer?.parts).map((d) => {
      const aisle = aisleFor(d);
      const productGroup = d.partOf ? groupWithFixes({ ...d, aisle }, new Map()) : groupWithFixes({ ...d, aisle }, fixes);
      return { ...d, item: tidyDealTitle(d.item), aisle, productGroup, plateKind: plateKindOf(productGroup) };
    });
  });
  timer.mark("tidy");

  if (rows.length === 0) {
    const mock = {
      region: "Montreal, QC (H1W)",
      stores: ["Metro", "Provigo", "Maxi", "Super C", "IGA"],
      weekOf: "2026-08-27",
      deals: MOCK_DEALS.map((d) => {
        const aisle = aisleFor(d);
        const productGroup = groupWithFixes({ ...d, aisle }, new Map());
        return { ...d, label: dealLabel(d), aisle, productGroup, plateKind: plateKindOf(productGroup) };
      }),
      aisles: AISLES,
      isMockData: true,
    };
    return { full: JSON.stringify(mock), lite: JSON.stringify(mock) };
  }

  const stores = [...new Set(rows.map((r) => r.store))];
  const baselines = await loadBaselines();
  timer.mark("baselines");
  const withHistory = await attachPriceHistory(userId, scope, rows, baselines, fixes);
  timer.mark("history");
  const withTips = attachFreezeTips(withHistory);
  timer.mark("freeze");
  const deals = attachBaselines(withTips, baselines);
  timer.mark("quebec");
  const body = { region: "Montreal, QC (H1W)", stores, weekOf: null, aisles: AISLES, isMockData: false };
  return {
    full: JSON.stringify({ ...body, deals }),
    lite: JSON.stringify({ ...body, deals: deals.map(liteDeal) }),
    byId: new Map(deals.map((d) => [d.id, d])),
  };
}

// A built answer as kept: the two strings sent, and the deals by id, read
// from the full answer only when something asks (a detail view, the import check).
function keptDeals(sig, full, lite, byId = null) {
  let ids = byId;
  return {
    sig,
    full,
    lite,
    get byId() {
      if (!ids) {
        const body = JSON.parse(full);
        ids = body.isMockData ? null : new Map(body.deals.map((d) => [d.id, d]));
      }
      return ids;
    },
  };
}

function remember(key, built) {
  dealsCache.delete(key);
  dealsCache.set(key, built);
  if (dealsCache.size > MAX_CACHED_USERS) dealsCache.delete(dealsCache.keys().next().value);
}

// One build at a time for a copy: Home, Grocery and Flyers opening together,
// or two accounts following the same stores, wait for the same one.
const building = new Map(); // cache key -> { sig, promise }

// The kept copy, else the copy saved in the database (DealsCache, so a
// restart or a sleep of the server doesn't build them again), else a build,
// saved for next time. Each only while the signature still matches.
async function getDeals(userId, timer) {
  const scope = await flyerScope(userId);
  const { key, sig } = await dealsSignature(userId, scope);
  timer.mark("check");
  const kept = dealsCache.get(key);
  if (kept && kept.sig === sig) {
    timer.mark("cached");
    return kept;
  }
  const running = building.get(key);
  if (running && running.sig === sig) return running.promise;
  const promise = (async () => {
    const saved = await prisma.dealsCache.findUnique({ where: { key } }).catch(() => null);
    if (saved && saved.sig === sig) {
      timer.mark("saved");
      const built = keptDeals(sig, saved.full, saved.lite);
      remember(key, built);
      return built;
    }
    const fresh = await buildDeals(userId, scope, timer);
    const built = keptDeals(sig, fresh.full, fresh.lite, fresh.byId ?? null);
    remember(key, built);
    await prisma.dealsCache
      .upsert({ where: { key }, create: { key, sig, full: fresh.full, lite: fresh.lite }, update: { sig, full: fresh.full, lite: fresh.lite } })
      .catch((err) => console.error("Couldn't save the week's deals:", err.message));
    return built;
  })().finally(() => {
    if (building.get(key)?.promise === promise) building.delete(key);
  });
  building.set(key, { sig, promise });
  return promise;
}

// Tests: drop the copies this server process keeps, as a restart does.
export function forgetKeptDeals() {
  dealsCache.clear();
  comparePricesCache.clear();
}

// For a change the signature can't see (an edit to existing rows, a rename).
export function forgetAllDeals() {
  dealsCache.clear();
  comparePricesCache.clear();
  prisma.dealsCache.deleteMany({}).catch(() => {});
  warmDealsSoon();
}

// Builds (or loads) the week's deals for every account that has opened
// Flyers, one after the other, so the first visit after a start-up, an import
// or a new day doesn't wait for them. Never fails; a second call while one
// runs waits for it.
let warming = null;
export function warmDeals() {
  if (warming) return warming;
  warming = (async () => {
    const accounts = await prisma.flyerSettings.findMany({ select: { userId: true } }).catch(() => []);
    for (const { userId } of accounts) {
      await getDeals(userId, stageTimer()).catch((err) => console.error("Couldn't prepare the week's deals:", err.message));
    }
  })().finally(() => {
    warming = null;
  });
  return warming;
}

let warmTimer = null;
function warmDealsSoon(ms = 5000) {
  if (process.env.DEALS_WARM === "off") return;
  clearTimeout(warmTimer);
  warmTimer = setTimeout(() => warmDeals(), ms);
  warmTimer.unref?.();
}

// This week's deals as GET /api/deals builds them (for the import check).
export async function currentDeals(userId) {
  const built = await getDeals(userId, stageTimer());
  return built.byId ? [...built.byId.values()] : [];
}

// GET /api/deals - this week's flyer specials across nearby stores. Serves
// real deals extracted from uploaded flyers once any exist, falling back to
// sample data before the first upload. isCurrent: true only - a re-upload
// supersedes rather than deletes its previous deals (see isCurrent's
// comment on the FlyerDeal model), so this must filter them out to keep
// showing just what's actually on sale right now; the superseded rows stay
// in the table as price history for later features.
// ?lite=1 leaves out each deal's monthly history (see liteDeal).
dealsRouter.get("/", async (req, res) => {
  const timer = stageTimer();
  const built = await getDeals(req.userId, timer);
  res.set("Server-Timing", timer.header());
  res.type("json").send(req.query.lite ? built.lite : built.full);
});

// The last flyer price seen for each product at each store, for the grocery
// list's "Compare stores" view: when a store doesn't have an item on sale
// this week, its most recent earlier flyer price stands in (marked as such).
// Only rows that aren't current (this week's are in GET /api/deals), one per
// store and product name, newest first, from the last 26 weeks.
export function latestPerStore(rows) {
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    const key = `${row.store}|${(row.matchName || row.item || "").toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const compare = comparablePrice(row);
    out.push({
      id: row.id,
      store: row.store,
      item: tidyDealTitle(row.item),
      matchName: row.matchName,
      price: row.price,
      unitPrice: row.unitPrice,
      unitBasis: row.unitBasis,
      ...(compare ? { comparePrice: compare.price, compareBasis: compare.basis } : {}),
      imageUrl: row.imageUrl || null,
      seenOn: new Date(row.createdAt).toISOString().slice(0, 10),
    });
  }
  return out;
}

// GET /api/deals/compare-prices - { lastSeen, quebec } for "Compare stores":
// lastSeen as above; quebec is Statistics Canada's Quebec average for each
// kind of product (lib/statcan.js), the estimate when a store has never had
// the item in a flyer.
dealsRouter.get("/compare-prices", async (req, res) => {
  const scope = await flyerScope(req.userId);
  const { key, sig } = await dealsSignature(req.userId, scope);
  const kept = comparePricesCache.get(key);
  if (kept && kept.sig === sig) return res.type("json").send(kept.body);
  const cutoff = new Date(Date.now() - SIX_MONTHS_MS);
  const [rows, baselines] = await Promise.all([
    prisma.flyerDeal.findMany({
      where: { ...pastWhere(req.userId, scope), unitPrice: { not: null }, unitBasis: { not: null }, createdAt: { gte: cutoff } },
      orderBy: { createdAt: "desc" },
      select: { id: true, store: true, item: true, matchName: true, price: true, unitPrice: true, unitBasis: true, imageUrl: true, createdAt: true },
    }),
    loadBaselines(),
  ]);
  const body = JSON.stringify({
    lastSeen: latestPerStore(rows),
    quebec: baselines.map((b) => ({ product: b.product, productFr: b.productFr || null, item: b.item, unitBasis: b.unitBasis, price: b.price, month: b.month })),
  });
  comparePricesCache.delete(key);
  comparePricesCache.set(key, { sig, body });
  if (comparePricesCache.size > MAX_CACHED_USERS) comparePricesCache.delete(comparePricesCache.keys().next().value);
  res.type("json").send(body);
});

// GET /api/deals/:id - one current deal with its full history, for a
// detail view opened from a tab that loaded the lite list.
dealsRouter.get("/:id([^/]+)", async (req, res, next) => {
  if (req.params.id === "aisles") return next();
  const built = await getDeals(req.userId, stageTimer());
  const deal = built.byId?.get(req.params.id);
  if (!deal) return res.status(404).json(fail(req, "notFound.deal"));
  res.json(deal);
});

// POST /api/deals/aisles { names: [...] } - the grocery aisle each name
// belongs in (the same aisles the Flyers page groups by), for the grocery
// list's aisle view and the line under each item.
dealsRouter.post("/aisles", (req, res) => {
  const names = Array.isArray(req.body?.names) ? req.body.names.filter((n) => typeof n === "string").slice(0, 500) : [];
  res.json({ aisles: AISLES, byName: Object.fromEntries(names.map((n) => [n, aisleFor({ item: n })])) });
});

// A product split out of a choice tile ("~n", lib/toSort.js expandParts)
// has its tile's photo.
const tileId = (id) => String(id).replace(/~\d+$/, "");

// GET /api/deals/:id/photo - the deal's product photo: the copy the server
// saved (lib/dealPhotoStore.js), or fetched from the flyer site and saved
// (lib/dealPhoto.js). 404 when there's none or it can't be
// fetched; the page then shows a food emoji instead.
dealsRouter.get("/:id/photo", async (req, res) => {
  const deal = await prisma.flyerDeal.findFirst({
    where: visibleWhere(req.userId, tileId(req.params.id)),
    select: { imageUrl: true },
  });
  const photo = deal?.imageUrl ? await dealPhotoFor(deal.imageUrl) : null;
  if (!photo) return res.status(404).end();
  res.set("Content-Type", photo.type);
  res.set("Cache-Control", "private, max-age=604800");
  res.send(photo.body);
});

// GET /api/deals/:id/photo-check - why a deal's photo isn't showing: each
// address tried and what it answered. Shown in the deal's detail view.
dealsRouter.get("/:id/photo-check", async (req, res) => {
  const deal = await prisma.flyerDeal.findFirst({
    where: visibleWhere(req.userId, tileId(req.params.id)),
    select: { imageUrl: true },
  });
  if (!deal) return res.status(404).json(fail(req, "notFound.deal"));
  if (!deal.imageUrl) return res.json({ url: null, ok: false, tries: [] });
  res.json(await checkDealPhoto(deal.imageUrl));
});
