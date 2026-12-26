// The savings total: what the app saved you, in dollars. One count, read by
// every place that shows it (Done shopping's "You saved", Flyers' strip and
// its every-trip sheet, Home's grocery card, the grocery list's own lines).
//
//   itemSaving(deal, parts) - what buying one sale item saves, in dollars
//   tripItems(...)          - what a Done shopping trip saved, item by item
//   savingsSummary(trips)   - this month's total, the last trip, each month
//   useSavings()            - the trips kept on the server (GET /api/savings)
//
// Only real savings count, against the flyer's printed regular price, else
// the item's usual price (the middle of its past weeks at that store, never
// its highest week). Being under Quebec's average makes a deal worth a look
// (dealSavings) but isn't money you saved, so it adds nothing here.
import { useEffect, useState } from "react";
import { api } from "../api.js";
import { dealSavings } from "./flyerIngredients.js";
import { itemCost } from "./storeCompare.js";

const cents = (n) => Math.round(n * 100) / 100;

// "$3.00 off" / "3,00 $ de rabais" -> 3
function amountOff(price) {
  const m = String(price || "").match(/(\d+(?:[.,]\d{1,2})?)/);
  return m ? Number(m[1].replace(",", ".")) : null;
}

// The price the sale is measured against, per the deal's own unit
// (unitBasis), with which one it is. null when there is none we trust.
export function referencePrice(deal) {
  if (deal.unitPrice == null) return null;
  if (deal.regularPrice > deal.unitPrice) return { price: deal.regularPrice, basis: "regular" };
  // usualPrice is per compareBasis (per lb, per L) like comparePrice: bring
  // it back to the deal's own unit with the same ratio.
  const cur = deal.comparePrice ?? deal.unitPrice;
  if (deal.rangeSource !== "quebec" && deal.usualPrice > cur && cur > 0) {
    return { price: deal.unitPrice * (deal.usualPrice / cur), basis: "usual" };
  }
  return null;
}

// What buying this sale item saves: { paid, usual, saved, basis } in dollars
// (rounded to the cent), or null when it isn't really on sale.
//   deal  - the flyer deal (GET /api/deals)
//   parts - how much is bought, [{ quantity, unit }] like a grocery row's
//           needParts / parts: a price per lb or per L counts that amount
//           (1 lb or 1 L when the list gives no weight); a pack price, one pack
//   paid  - what you pay (null for an amount-off deal with no price)
//   usual - what it would have cost at the reference price (paid + saved)
//   basis - "regular" (the flyer's printed price), "usual" (its usual
//           price) or "off" (the flyer gives only the amount off)
export function itemSaving(deal, parts) {
  if (!deal || !dealSavings(deal)) return null;
  if (deal.unitPrice == null) {
    const off = / off$|rabais/.test(deal.price || "") ? amountOff(deal.price) : null;
    return off > 0 ? { paid: null, usual: null, saved: cents(off), basis: "off" } : null;
  }
  const ref = referencePrice(deal);
  const cost = itemCost(deal, parts);
  if (!ref || !cost) return null;
  const usual = cents((ref.price / deal.unitPrice) * cost.cost);
  const saved = cents(usual - cost.cost);
  return saved > 0 ? { paid: cost.cost, usual, saved, basis: ref.basis } : null;
}

// What a Done shopping trip saved: one entry per sale item bought at its
// sale's store. `items` are the grocery rows that left the list as bought;
// dealOf(item) is the row's deal and storeOf(item, deal) the store it was
// filed under. An item bought somewhere else didn't get that price.
// [{ name, store, saved, paid, basis }]
export function tripItems(items, dealOf, storeOf) {
  const out = [];
  for (const item of items) {
    const deal = dealOf(item);
    if (!deal || storeOf(item, deal) !== deal.store) continue;
    const s = itemSaving(deal, item.needParts ?? item.parts);
    if (s) out.push({ name: item.label ?? item.name, store: deal.store, saved: s.saved, paid: s.paid, basis: s.basis });
  }
  return out;
}

const monthKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;

// The trips summed up, in your own time zone: { month: this month's total,
// monthTrips: this month's trips (newest first), lastTrip, months: the last
// `count` months [{ key: "2026-12", date, total }] oldest first }.
export function savingsSummary(trips, now = new Date(), count = 4) {
  const sorted = [...(trips || [])].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const thisMonth = monthKey(now);
  const totals = new Map();
  for (const trip of sorted) {
    const key = monthKey(new Date(trip.createdAt));
    totals.set(key, cents((totals.get(key) || 0) + trip.total));
  }
  const months = [];
  for (let i = count - 1; i >= 0; i--) {
    const date = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push({ key: monthKey(date), date, total: totals.get(monthKey(date)) || 0 });
  }
  const monthTrips = sorted.filter((trip) => monthKey(new Date(trip.createdAt)) === thisMonth);
  return { month: totals.get(thisMonth) || 0, monthTrips, lastTrip: sorted[0] || null, months };
}

// The trips, loaded once and shared by every page that shows them; a trip
// recorded on one page shows on the others at once.
let cache = null;
let loading = null;
const listeners = new Set();
const publish = (trips) => {
  cache = trips;
  for (const fn of listeners) fn(trips);
};

function load() {
  if (!loading) {
    loading = api
      .listSavingsTrips()
      .then((trips) => publish(trips))
      .catch(() => publish(cache || []))
      .finally(() => {
        loading = null;
      });
  }
  return loading;
}

// { trips, loaded }
export function useSavings() {
  const [trips, setTrips] = useState(cache);
  useEffect(() => {
    listeners.add(setTrips);
    load();
    return () => listeners.delete(setTrips);
  }, []);
  return { trips: trips || [], loaded: trips != null };
}

// Saves a trip's savings (from tripItems). Resolves with the trip kept, or
// null when nothing on it saved anything.
export async function recordTrip(items) {
  if (!items.length) return null;
  const trip = await api.recordSavingsTrip(items);
  if (trip) publish([trip, ...(cache || [])]);
  return trip;
}

// For tests: forget the loaded trips.
export function resetSavingsCache() {
  cache = null;
  loading = null;
}

// The month's biggest single savings, for Flyers' scoreboard: the `count`
// items that saved the most across this month's trips, biggest first.
// [{ name, store, saved, day }] (day = the trip's createdAt).
export function biggestWins(monthTrips, count = 4) {
  const items = [];
  for (const trip of monthTrips || []) {
    for (const item of trip.items || []) items.push({ name: item.name, store: item.store, saved: item.saved, day: trip.createdAt });
  }
  return items.sort((a, b) => b.saved - a.saved).slice(0, count);
}

// The first moment of this month in your own time zone (what Home's monthly
// report asks the server to count from).
export const monthStart = (now = new Date()) => new Date(now.getFullYear(), now.getMonth(), 1);
