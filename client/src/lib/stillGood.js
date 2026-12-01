// "Still good?" (components/StillGood.jsx): the check-in the app opens with when a food's use-by
// has passed or is close. Setup asks nothing about dates (lib/kitchenStart.js), so most use-by
// dates are the app's guesses: this is where the person says what really happened.
import { daysFromToday, quebecDay } from "./quebecDay.js";

// A food is asked about from this many days before its use-by.
export const SOON_DAYS = 2;
// "Still good" moves the use-by this many days from today.
export const EXTRA_DAYS = 3;
// At most this many foods a day, the most pressing first: a long list is not a quick check.
export const MAX_ASKED = 5;

// The foods to ask about today, soonest use-by first. Never an example (it is not the person's
// food), and never a food without a date.
export function itemsToCheck(items, now = new Date()) {
  return (items || [])
    .filter((item) => !item.isExample && item.expiresAt)
    .map((item) => ({ item, days: daysFromToday(item.expiresAt, now) }))
    .filter(({ days }) => !Number.isNaN(days) && days <= SOON_DAYS)
    .sort((a, b) => a.days - b.days || String(a.item.name).localeCompare(String(b.item.name)))
    .slice(0, MAX_ASKED);
}

// The small line under a food's name: which i18n key (`stillGood.line.<key>`) and its count.
export function checkLine(days) {
  if (days < 0) return { key: "passed", count: -days };
  if (days === 0) return { key: "today", count: 0 };
  return { key: "soon", count: days };
}

// Asked once a Quebec day on each device: the day it last asked is remembered per account.
const storageKey = (userId) => `stillGood.asked.${userId}`;
export function askedToday(userId, now = new Date(), storage = globalThis.localStorage) {
  try {
    return storage.getItem(storageKey(userId)) === quebecDay(now);
  } catch {
    return false;
  }
}
export function rememberAsked(userId, now = new Date(), storage = globalThis.localStorage) {
  try {
    storage.setItem(storageKey(userId), quebecDay(now));
  } catch {
    // No storage (a private window): it asks again on the next open, which is fine.
  }
}
