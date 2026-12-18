// This week's flyer deals, loaded once and shared by every tab that shows
// sales (Home, Recipes, Recipe card, Makeable, Grocery) - before, each tab
// fetched them on every visit. The Flyers page refreshes it whenever it
// changes deals (an import, an upload), and logging out clears it.
//
// `failed` is true when the last load didn't work (the deals shown, if any,
// are the earlier ones), so a screen can say "couldn't load" rather than
// "no deals" and offer to try again (`refreshDeals`).
import { useEffect, useState } from "react";
import { api } from "../api.js";

const STALE_MS = 2 * 60 * 1000;

// The last deals loaded are kept in this browser, so opening the app or
// reloading the page shows them straight away (the grocery list, Home) while
// the new ones load behind them (Matt, Dec 17 2026: a reload took forever).
// Logging out clears them; a copy older than a week is never shown.
export const SAVED_DEALS_KEY = "mealprep-deals";
const SAVED_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function readSaved() {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVED_DEALS_KEY) || "null");
    if (!saved || !Array.isArray(saved.deals) || !(Date.now() - saved.at < SAVED_MAX_AGE_MS)) return null;
    return saved.deals;
  } catch {
    return null;
  }
}

function writeSaved(deals) {
  try {
    localStorage.setItem(SAVED_DEALS_KEY, JSON.stringify({ at: Date.now(), deals }));
  } catch {
    // Full or turned off: the next visit loads them as before.
    try {
      localStorage.removeItem(SAVED_DEALS_KEY);
    } catch {
      /* nothing to do */
    }
  }
}

const saved = typeof localStorage === "undefined" ? null : readSaved();
// A saved copy counts as loaded, and as old: the first screen that asks loads the new ones.
let state = saved ? { deals: saved, loaded: true, failed: false } : { deals: [], loaded: false, failed: false };
let fetchedAt = 0;
let inflight = null;
const subscribers = new Set();

function set(next) {
  state = next;
  for (const fn of subscribers) fn(state);
}

// What the store holds right now, for code that isn't a component.
export function dealsState() {
  return state;
}

export function loadDeals({ force = false } = {}) {
  if (inflight) return inflight;
  if (state.loaded && !force && Date.now() - fetchedAt < STALE_MS) return Promise.resolve(state);
  inflight = api
    .getRealDeals()
    .then((deals) => {
      fetchedAt = Date.now();
      set({ deals, loaded: true, failed: false });
      writeSaved(deals);
    })
    .catch(() => set({ ...state, loaded: true, failed: true }))
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

// After an import or upload: keep showing what's there, swap in the new
// week when it arrives.
export function refreshDeals() {
  fetchedAt = 0;
  return loadDeals({ force: true });
}

export function clearDeals() {
  fetchedAt = 0;
  try {
    localStorage.removeItem(SAVED_DEALS_KEY);
  } catch {
    /* nothing to do */
  }
  set({ deals: [], loaded: false, failed: false });
}

// { deals, loaded, failed } - re-renders when the shared deals change. A copy older
// than a couple of minutes is shown straight away and refreshed behind it.
export function useDeals() {
  const [current, setCurrent] = useState(state);
  useEffect(() => {
    subscribers.add(setCurrent);
    setCurrent(state);
    loadDeals();
    return () => {
      subscribers.delete(setCurrent);
    };
  }, []);
  return current;
}
