// Plain logic for the Admin page (components/Admin.jsx).

// The Admin pages are the only pages with their own address: Admin, and the
// Feedback inbox and Stats under it. A trailing slash is the same page.
export const ADMIN_PATH = "/admin";
export const FEEDBACK_ADMIN_PATH = "/admin/feedback";
export const STATS_ADMIN_PATH = "/admin/stats";

const trimmed = (pathname) => String(pathname || "").replace(/\/+$/, "");

export function isAdminPath(pathname) {
  return trimmed(pathname) === ADMIN_PATH;
}

export function isFeedbackAdminPath(pathname) {
  return trimmed(pathname) === FEEDBACK_ADMIN_PATH;
}

export function isStatsAdminPath(pathname) {
  return trimmed(pathname) === STATS_ADMIN_PATH;
}

// The tab an address opens: "admin", "feedbackInbox", "stats" or null for any other.
export function adminTabFor(pathname) {
  if (isAdminPath(pathname)) return "admin";
  if (isFeedbackAdminPath(pathname)) return "feedbackInbox";
  if (isStatsAdminPath(pathname)) return "stats";
  return null;
}

export const ADMIN_TABS = ["admin", "feedbackInbox", "stats"];

// The address a tab lives at: "/admin", "/admin/feedback", "/admin/stats" or "/" for the rest.
export function pathForTab(tab) {
  if (tab === "admin") return ADMIN_PATH;
  if (tab === "feedbackInbox") return FEEDBACK_ADMIN_PATH;
  if (tab === "stats") return STATS_ADMIN_PATH;
  return "/";
}

// The Feedback inbox: the pill tone of each kind, and the dictionary key a stored
// page name ("planner") is written under ("app.nav.planner"); null for a page the
// app doesn't know, which the inbox shows as it was stored.
export const KIND_TONES = { wrong: "pink", idea: "yellow", other: "canvas" };
const PAGE_KEYS = {
  home: "app.nav.home",
  collection: "app.nav.recipes",
  planner: "app.nav.planner",
  makeable: "app.nav.makeable",
  grocery: "app.nav.grocery",
  flyers: "app.nav.flyers",
  inventory: "app.nav.inventory",
  help: "app.help",
  admin: "same.admin",
  feedbackInbox: "admin.feedback.title",
  stats: "admin.stats.title",
};
export const pageKey = (page) => PAGE_KEYS[page] || null;

// How a Members date reads: "today", "yesterday", "date" (then shown as a
// date) or "never" (no date). Days are the viewer's own calendar days.
export function dayKind(date, now = new Date()) {
  if (!date) return "never";
  const day = new Date(date);
  if (Number.isNaN(day.getTime())) return "never";
  const startOf = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(day)) / 86_400_000);
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  return "date";
}

// The daily limit typed in AI usage, as a whole number from 0 to `max`, else
// null. The server checks it again.
export function parseAiLimit(text, max = 1000) {
  const trimmed = String(text ?? "").trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const limit = Number(trimmed);
  return limit <= max ? limit : null;
}

// Whether an account has used up its day. With the limit at 0 nobody can
// read, which the page says once instead of marking every account.
export function limitReached(used, limit) {
  return limit > 0 && used >= limit;
}


// The Stats page (components/Stats.jsx). One usage event in plain words: the
// dictionary key for it and the values to fill in. An "api" event (a change
// saved through the API, "POST /api/planner") reads through API_WORDS, the
// most common ones; any other shows the route as it was stored.
const API_WORDS = [
  [/^POST \/api\/recipes$/, "admin.stats.event.recipeSaved"],
  [/^PUT \/api\/recipes\/:id$/, "admin.stats.event.recipeEdited"],
  [/^DELETE \/api\/recipes\/:id$/, "admin.stats.event.recipeDeleted"],
  [/^POST \/api\/planner$/, "admin.stats.event.mealPlanned"],
  [/^POST \/api\/planner\/copy-week$/, "admin.stats.event.weekCopied"],
  [/^DELETE \/api\/planner\/:id$/, "admin.stats.event.mealRemoved"],
  [/^POST \/api\/grocery-extra-items$/, "admin.stats.event.groceryAdded"],
  [/^POST \/api\/grocery-checked/, "admin.stats.event.groceryChecked"],
  [/^POST \/api\/pantry-inventory/, "admin.stats.event.inventoryChanged"],
  [/^PATCH \/api\/pantry-inventory/, "admin.stats.event.inventoryChanged"],
  [/^POST \/api\/receipts\/parse$/, "admin.stats.event.receiptScanned"],
  [/^POST \/api\/flyers/, "admin.stats.event.flyerImported"],
  [/^POST \/api\/feedback$/, "admin.stats.event.feedbackSent"],
];

export function eventWords(event) {
  const { name, detail } = event;
  if (name === "api") {
    const failed = Number(event.props?.status) >= 400;
    const found = API_WORDS.find(([re]) => re.test(detail || ""));
    if (found) return { key: found[1], vars: {}, failed };
    return { key: "admin.stats.event.api", vars: { route: detail || "?" }, failed };
  }
  if (name === "screen_view") {
    const page = pageKey(detail);
    return { key: "admin.stats.event.screen", vars: { page: page ? { key: page } : detail || "?" } };
  }
  if (name === "recipe_import_failed") return { key: "admin.stats.event.importFailed", vars: { reason: { key: `admin.stats.reason.${detail === "noData" || detail === "fetch" ? detail : "other"}` } }, failed: true };
  const known = {
    signup: "admin.stats.event.signup",
    login: "admin.stats.event.login",
    recipe_imported: "admin.stats.event.imported",
    meal_cooked: "admin.stats.event.mealCooked",
    recipe_opened: "admin.stats.event.recipeOpened",
    language_switched: "admin.stats.event.language",
    store_mode_opened: "admin.stats.event.storeMode",
    cook_mode_opened: "admin.stats.event.cookMode",
    app_opened: "admin.stats.event.appOpened",
  };
  return { key: known[name] || "admin.stats.event.other", vars: { name } };
}

// The Stats table's sort: by a column, highest first (names and emails A to Z),
// with "never" (null) last.
export function sortPeople(people, column, descending = true) {
  const text = column === "name" || column === "email";
  return [...people].sort((a, b) => {
    const x = a[column];
    const y = b[column];
    if (x == null && y == null) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    let order;
    if (text) order = String(x).localeCompare(String(y));
    else if (Array.isArray(x)) order = x.filter(Boolean).length - y.filter(Boolean).length;
    else order = new Date(x).getTime() - new Date(y).getTime() || Number(x) - Number(y);
    if (Number.isNaN(order)) order = Number(x) - Number(y);
    return text ? (descending ? order : -order) : descending ? -order : order;
  });
}

// A person's journey on the Stats page: their events (any order) split into
// visits, a new visit after 30 minutes without anything. Each step has the
// time since the step before it in the same visit, a pause (3 minutes or more
// before it: maybe stuck, reading or away) and, the first time it happens, the
// "first win" it is (first recipe imported or saved, first planned meal,
// first cooked meal, first use of the grocery list). Visits come newest first,
// their steps in order; the last step of all is where they stopped.
export const VISIT_GAP_MS = 30 * 60 * 1000;
export const PAUSE_MS = 3 * 60 * 1000;
export const FIRST_WINS = ["imported", "recipeSaved", "planned", "cooked", "grocery"];

export function firstWinOf(event) {
  if (event.name === "recipe_imported") return "imported";
  if (event.name === "meal_cooked") return "cooked";
  if (event.name !== "api" || Number(event.props?.status) >= 400) return null;
  const route = event.detail || "";
  if (route === "POST /api/recipes") return "recipeSaved";
  if (route === "POST /api/planner") return "planned";
  if (route.startsWith("POST /api/grocery-extra-items") || route.startsWith("POST /api/grocery-checked")) return "grocery";
  return null;
}

export function journey(events, signedUpAt = null) {
  const steps = [...(events || [])]
    .map((event) => ({ event, at: new Date(event.createdAt).getTime() }))
    .filter((step) => Number.isFinite(step.at))
    .sort((a, b) => a.at - b.at);
  const visits = [];
  const wins = [];
  const seenWins = new Set();
  let previous = null;
  for (const step of steps) {
    const gap = previous ? step.at - previous.at : Infinity;
    if (gap > VISIT_GAP_MS) visits.push({ start: step.at, end: step.at, steps: [] });
    const visit = visits[visits.length - 1];
    const win = firstWinOf(step.event);
    const firstWin = win && !seenWins.has(win) ? win : null;
    if (firstWin) {
      seenWins.add(firstWin);
      wins.push({ key: firstWin, at: step.at, afterSignup: signedUpAt ? step.at - new Date(signedUpAt).getTime() : null });
    }
    visit.steps.push({ ...step, gap: visit.steps.length ? gap : null, pause: visit.steps.length > 0 && gap >= PAUSE_MS, firstWin });
    visit.end = step.at;
    previous = step;
  }
  const last = steps[steps.length - 1] || null;
  if (visits.length) {
    const lastVisit = visits[visits.length - 1];
    const lastStep = lastVisit.steps[lastVisit.steps.length - 1];
    lastVisit.steps[lastVisit.steps.length - 1] = { ...lastStep, stopped: true };
  }
  return {
    visits: visits.map((visit) => ({ ...visit, duration: visit.end - visit.start })).reverse(),
    wins,
    missing: FIRST_WINS.filter((key) => !seenWins.has(key)),
    stoppedAt: last ? last.at : null,
    pauses: steps.length ? visits.reduce((n, visit) => n + visit.steps.filter((step) => step.pause).length, 0) : 0,
  };
}

// A length of time as { unit, count } for the words: "sec", "min", "hour" or "day".
export function spanParts(ms) {
  const sec = Math.max(0, Math.round(ms / 1000));
  if (sec < 60) return { unit: "sec", count: sec };
  const min = Math.round(sec / 60);
  if (min < 60) return { unit: "min", count: min };
  const hour = Math.round(min / 60);
  if (hour < 48) return { unit: "hour", count: hour };
  return { unit: "day", count: Math.round(hour / 24) };
}
