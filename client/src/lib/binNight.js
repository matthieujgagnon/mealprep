// "What goes where" (components/BinNight.jsx): when the app opens with it, and for which foods.
// The evening before a pickup day (the account's Pickup days, components/PickupDays.jsx), it shows
// the foods to put out: those tossed since it was last shown, and those whose date has passed.
import { addDays, daysFromToday, quebecDay } from "./quebecDay.js";

// From this hour (Quebec time) on the day before a pickup.
export const EVENING_HOUR = 17;
// At most this many foods: it is a quick look before taking the bins out.
export const MAX_SHOWN = 6;

const hourFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", hour: "2-digit", hourCycle: "h23" });
const quebecHour = (now) => Number(hourFormat.formatToParts(now).find((p) => p.type === "hour").value);
// 0 = Monday ... 6 = Sunday, like the pickup days.
const weekday = (dayKey) => (new Date(`${dayKey}T00:00:00Z`).getUTCDay() + 6) % 7;

// The bins that go out tomorrow, when it is the evening and the reminder is on; [] otherwise.
export function binsTomorrow(pickup, now = new Date()) {
  if (!pickup || !pickup.remind || quebecHour(now) < EVENING_HOUR) return [];
  const tomorrow = weekday(addDays(quebecDay(now), 1));
  return ["compost", "recycling", "garbage"].filter((bin) => pickup[bin] === tomorrow);
}

// The foods to show: past their date and still in Inventory (longest past first), then the ones
// tossed (Recently removed, how "wasted") since `since`, newest first. Never an example.
//   [{ item, days, tossed }]: `days` is negative for a date passed, null for a tossed food
export function binNightRows(items, removed, { now = new Date(), since = null } = {}) {
  const passed = (items || [])
    .filter((item) => !item.isExample && item.expiresAt)
    .map((item) => ({ item, days: daysFromToday(item.expiresAt, now), tossed: false }))
    .filter(({ days }) => !Number.isNaN(days) && days < 0)
    .sort((a, b) => a.days - b.days || String(a.item.name).localeCompare(String(b.item.name)));
  const sinceTime = since ? new Date(since).getTime() : NaN;
  const tossed = (removed || [])
    .filter((entry) => entry.how === "wasted" && entry.item && (Number.isNaN(sinceTime) || new Date(entry.removedAt).getTime() > sinceTime))
    .map((entry) => ({ item: { ...entry.item, id: entry.item.id ?? entry.itemId }, days: null, tossed: true }));
  return [...passed, ...tossed].slice(0, MAX_SHOWN);
}

// Shown once a Quebec day on each device: the moment it was last shown is remembered per account,
// which is also where "tossed since" counts from.
const storageKey = (userId) => `binNight.shown.${userId}`;
export function lastShown(userId, storage = globalThis.localStorage) {
  try {
    const at = storage.getItem(storageKey(userId));
    return at && !Number.isNaN(new Date(at).getTime()) ? at : null;
  } catch {
    return null;
  }
}
export function shownToday(userId, now = new Date(), storage = globalThis.localStorage) {
  const at = lastShown(userId, storage);
  return Boolean(at) && quebecDay(new Date(at)) === quebecDay(now);
}
export function rememberShown(userId, now = new Date(), storage = globalThis.localStorage) {
  try {
    storage.setItem(storageKey(userId), now.toISOString());
  } catch {
    // No storage (a private window): it shows again on the next open, which is fine.
  }
}
