import { prisma } from "./prisma.js";
import { quebecDay } from "./quebecDay.js";
import { aiDay } from "./aiLimit.js";
import { isAdminEmail } from "./admin.js";

// Usage events: how people use the app, so Matt can see what is used, what is
// not, and where people get stuck. Recorded only for accounts that said yes
// (User.shareUsage: at signup, or later in the account menu), in our own
// database (UsageEvent), never sent to an outside service. The privacy notice
// in the app (help text "privacy") says what is kept and why.
//
// Three ways in:
//  - the server, for signup and login (recordUsage);
//  - the server, for every change saved through the API (recordApiActions):
//    "POST /api/planner", "DELETE /api/recipes/:id", ...;
//  - the browser, for what never reaches the server: screens opened, a recipe
//    card opened, the language switched (POST /api/usage, routes/usage.js).

export const KEEP_DAYS = 90; // then deleted (cleanOldUsage)
export const MAX_BATCH = 50; // events in one POST /api/usage
const MAX_DETAIL = 120;
const MAX_PROPS_BYTES = 1000;

// What the browser may send. Anything else is dropped, so the table only ever
// holds names we know how to read.
export const CLIENT_EVENTS = new Set([
  "screen_view", // detail: the screen ("home", "planner", ...)
  "recipe_opened", // detail: where it was opened from
  "language_switched", // detail: "fr" | "en"
  "store_mode_opened",
  "cook_mode_opened",
  "help_opened", // detail: the topic
  "search", // props: { results } (never the words typed)
  "app_opened", // props: { width, standalone } once per load
]);

// The screens and places the browser may name in `detail` (anything else is
// stored as null): the app's tabs and the places a recipe card opens from.
export const CLIENT_DETAILS = new Set([
  "home", "planner", "collection", "makeable", "grocery", "flyers", "inventory", "admin", "help",
  "recipes", "search", "store", "cook", "fr", "en", "phone", "computer",
]);
export function cleanClientDetail(detail) {
  return CLIENT_DETAILS.has(detail) ? detail : null;
}

// Whether each account shares its usage, kept for a minute so recording isn't
// a database read on every request. setShareUsage updates it at once.
const CONSENT_TTL_MS = 60 * 1000;
const consent = new Map(); // userId -> { share, at }

export function rememberConsent(userId, share, now = Date.now()) {
  consent.set(userId, { share: Boolean(share), at: now });
}

export async function sharesUsage(userId, now = Date.now()) {
  const known = consent.get(userId);
  if (known && now - known.at < CONSENT_TTL_MS) return known.share;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { shareUsage: true } });
  const share = Boolean(user?.shareUsage);
  rememberConsent(userId, share, now);
  return share;
}

// A label is cut short, and ids in a path become ":id", so "PATCH
// /api/recipes/clx3k9...?x=1" is stored as "PATCH /api/recipes/:id".
export function cleanDetail(detail) {
  if (detail == null) return null;
  return String(detail).slice(0, MAX_DETAIL) || null;
}

const ID_LIKE = /^(?=.*\d)[A-Za-z0-9_-]{12,}$|^\d+$/;
export function routeLabel(method, url) {
  const path = String(url ?? "").split("?")[0];
  const parts = path.split("/").map((part) => (ID_LIKE.test(part) ? ":id" : part));
  return cleanDetail(`${method} ${parts.join("/")}`);
}

// Small facts only: numbers, yes/no and (from the server's own code only) short
// fixed words, at most 1 KB in all. What the browser sends keeps only numbers
// and yes/no (cleanClientProps), so nothing a person typed can end up here.
export function cleanClientProps(props) {
  if (!props || typeof props !== "object" || Array.isArray(props)) return null;
  const kept = Object.fromEntries(Object.entries(props).filter(([, value]) => typeof value === "number" || typeof value === "boolean"));
  return cleanProps(kept);
}

export function cleanProps(props) {
  if (!props || typeof props !== "object" || Array.isArray(props)) return null;
  const out = {};
  for (const [key, value] of Object.entries(props).slice(0, 20)) {
    if (typeof key !== "string" || key.length > 40) continue;
    if (typeof value === "number" && Number.isFinite(value)) out[key] = value;
    else if (typeof value === "boolean") out[key] = value;
    else if (typeof value === "string" && value.length <= 40) out[key] = value;
  }
  if (Object.keys(out).length === 0) return null;
  return JSON.stringify(out).length <= MAX_PROPS_BYTES ? out : null;
}

// Records one event if the account shares its usage. Never throws and never
// holds up the request it came from.
export async function recordUsage(userId, name, { detail = null, props = null } = {}) {
  try {
    if (!userId || !(await sharesUsage(userId))) return false;
    await prisma.usageEvent.create({
      data: { userId, name, detail: cleanDetail(detail), props: cleanProps(props) ?? undefined },
    });
    return true;
  } catch (err) {
    console.error("Couldn't record a usage event:", err.message);
    return false;
  }
}

// Express middleware for /api: once a change (POST, PUT, PATCH, DELETE) has
// been answered for a logged-in account, records it as an "api" event with its
// route and status. Reads (GET) aren't recorded: the app makes many of them on
// its own. Auth, the usage route itself, cron and admin are left out.
const SKIP = /^\/api\/(auth|usage|cron|admin|health)(\/|$)/;
// Changes the app makes on its own, not the person: the daily tidy-up of
// leftovers and prepared meals when the app opens, and the grocery list's
// aisle lookup (a POST that saves nothing). The Stats journey hides the ones
// stored before (isAppStep in client/src/lib/admin.js).
export const APP_ROUTES = new Set(["POST /api/deals/aisles", "POST /api/pantry-inventory/leftovers/settle", "POST /api/pantry-inventory/prepared-recipes/settle"]);
export function recordApiActions(req, res, next) {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return next();
  const url = req.originalUrl;
  if (SKIP.test(url) || APP_ROUTES.has(routeLabel(req.method, url))) return next();
  res.on("finish", () => {
    if (!req.userId) return;
    recordUsage(req.userId, "api", { detail: routeLabel(req.method, url), props: { status: res.statusCode } });
  });
  next();
}

// Deletes events older than KEEP_DAYS. Run at start and once a day (index.js).
export async function cleanOldUsage(now = new Date()) {
  const before = new Date(now.getTime() - KEEP_DAYS * 24 * 60 * 60 * 1000);
  const { count } = await prisma.usageEvent.deleteMany({ where: { createdAt: { lt: before } } });
  return count;
}

// Admin's Stats page (GET /api/admin/stats). Two kinds of numbers:
//  - counts of what each account has in the app (recipes, planned and cooked
//    meals, grocery items, AI uses): read from the tables the app already
//    keeps, for every account; examples (isExample) and the placeholder cards
//    never count;
//  - what people did (pages opened, active days, import failures): from
//    UsageEvent, so only for accounts that share their usage.
// Admin accounts (ADMIN_EMAILS) are left out unless includeAdmins.
export async function statsSummary({ includeAdmins = false, now = new Date() } = {}) {
  const allUsers = await prisma.user.findMany({
    select: { id: true, email: true, name: true, createdAt: true, lastActiveAt: true, shareUsage: true },
    orderBy: { createdAt: "asc" },
  });
  const users = includeAdmins ? allUsers : allUsers.filter((user) => !isAdminEmail(user.email));
  const ids = users.map((user) => user.id);
  const inIds = { userId: { in: ids } };
  const day = 24 * 60 * 60 * 1000;
  const since14 = new Date(now.getTime() - 14 * day);
  const since7 = new Date(now.getTime() - 7 * day);
  const today = quebecDay(now);

  const count = (rows) => new Map(rows.map((row) => [row.userId, row._count._all]));
  const [saved, imported, planned, cooked, groceryAdded, groceryChecked, aiAll, aiToday, failures, recentEvents, pages] = await Promise.all([
    prisma.recipe.groupBy({ by: ["userId"], where: { ...inIds, isExample: false, isPlaceholder: false }, _count: { _all: true } }),
    prisma.recipe.groupBy({ by: ["userId"], where: { ...inIds, isExample: false, isPlaceholder: false, sourceUrl: { not: null } }, _count: { _all: true } }),
    prisma.plannerEntry.groupBy({ by: ["userId"], where: { ...inIds, isExample: false }, _count: { _all: true } }),
    prisma.plannerEntry.groupBy({ by: ["userId"], where: { ...inIds, isExample: false, cookedAt: { not: null } }, _count: { _all: true } }),
    prisma.groceryExtraItem.groupBy({ by: ["userId"], where: inIds, _count: { _all: true } }),
    prisma.groceryCheckedItem.groupBy({ by: ["userId"], where: inIds, _count: { _all: true } }),
    prisma.aiUsage.groupBy({ by: ["userId"], where: inIds, _sum: { count: true } }),
    prisma.aiUsage.aggregate({ where: { ...inIds, day: aiDay(now) }, _sum: { count: true } }),
    prisma.usageEvent.groupBy({ by: ["userId"], where: { ...inIds, name: "recipe_import_failed" }, _count: { _all: true } }),
    prisma.usageEvent.findMany({ where: { ...inIds, createdAt: { gte: since14 } }, select: { userId: true, createdAt: true } }),
    prisma.usageEvent.groupBy({
      by: ["detail"],
      where: { ...inIds, name: "screen_view", createdAt: { gte: since7 } },
      _count: { _all: true },
    }),
  ]);
  const sharerIds = users.filter((user) => user.shareUsage).map((user) => user.id);
  const [firstPlans, importsOk, importsFailed, recent30] = await Promise.all([
    prisma.usageEvent.groupBy({ by: ["userId"], where: { userId: { in: sharerIds }, name: "api", detail: "POST /api/planner" }, _min: { createdAt: true } }),
    prisma.usageEvent.count({ where: { userId: { in: sharerIds }, name: "recipe_imported" } }),
    prisma.usageEvent.count({ where: { userId: { in: sharerIds }, name: "recipe_import_failed" } }),
    prisma.usageEvent.findMany({ where: { userId: { in: sharerIds }, createdAt: { gte: new Date(now.getTime() - 30 * day) } }, select: { createdAt: true } }),
  ]);
  const savedBy = count(saved);
  const importedBy = count(imported);
  const plannedBy = count(planned);
  const cookedBy = count(cooked);
  const groceryBy = count(groceryAdded);
  const checkedBy = count(groceryChecked);
  const failedBy = count(failures);
  const aiBy = new Map(aiAll.map((row) => [row.userId, row._sum.count ?? 0]));

  // The Quebec days, of the last 14, on which each account did something.
  const activeDays = new Map();
  for (const event of recentEvents) {
    if (!activeDays.has(event.userId)) activeDays.set(event.userId, new Set());
    activeDays.get(event.userId).add(quebecDay(event.createdAt));
  }
  const last14 = Array.from({ length: 14 }, (_, i) => quebecDay(new Date(now.getTime() - (13 - i) * day)));

  const people = users.map((user) => {
    const days = activeDays.get(user.id) ?? new Set();
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      admin: isAdminEmail(user.email),
      sharesUsage: user.shareUsage,
      signedUpAt: user.createdAt,
      lastActiveAt: user.lastActiveAt,
      activeDays: user.shareUsage ? last14.map((d) => days.has(d)) : null,
      recipesSaved: savedBy.get(user.id) ?? 0,
      recipesImported: importedBy.get(user.id) ?? 0,
      importFailures: user.shareUsage ? failedBy.get(user.id) ?? 0 : null,
      mealsPlanned: plannedBy.get(user.id) ?? 0,
      mealsCooked: cookedBy.get(user.id) ?? 0,
      groceryItems: groceryBy.get(user.id) ?? 0,
      aiUses: aiBy.get(user.id) ?? 0,
      usedGrocery: (groceryBy.get(user.id) ?? 0) + (checkedBy.get(user.id) ?? 0) > 0,
    };
  });

  const total = people.length;
  const signedUpAt = new Map(users.map((user) => [user.id, new Date(user.createdAt).getTime()]));
  const firstPlanHours = firstPlans
    .filter((row) => row._min.createdAt && signedUpAt.has(row.userId))
    .map((row) => (new Date(row._min.createdAt).getTime() - signedUpAt.get(row.userId)) / 3_600_000);
  const weekdays = [0, 0, 0, 0, 0, 0, 0]; // Monday first, Quebec days
  for (const event of recent30) weekdays[(quebecWeekday(event.createdAt) + 6) % 7] += 1;
  const step = (key, test) => {
    const n = people.filter(test).length;
    return { key, count: n, percent: total ? Math.round((n / total) * 100) : 0 };
  };
  const summary = {
    includeAdmins,
    totals: {
      users: total,
      sharing: people.filter((p) => p.sharesUsage).length,
      active7: people.filter((p) => p.lastActiveAt && new Date(p.lastActiveAt) >= since7).length,
      activeToday: people.filter((p) => p.lastActiveAt && quebecDay(p.lastActiveAt) === today).length,
      aiToday: aiToday._sum.count ?? 0,
    },
    funnel: [
      step("signedUp", () => true),
      step("imported", (p) => p.recipesImported > 0),
      step("planned", (p) => p.mealsPlanned > 0),
      step("cooked", (p) => p.mealsCooked > 0),
      step("grocery", (p) => p.usedGrocery),
    ],
    pages: pages
      .filter((row) => row.detail)
      .map((row) => ({ page: row.detail, count: row._count._all }))
      .sort((a, b) => b.count - a.count),
    people,
  };
  summary.insights = insightSignals({
    totals: summary.totals,
    funnel: summary.funnel,
    pages: summary.pages,
    sharers: people.filter((p) => p.sharesUsage),
    importsOk,
    importsFailed,
    firstPlanHours,
    weekdays,
    now,
  });
  return summary;
}

// 0 = Sunday ... 6 = Saturday, on the Quebec calendar.
function quebecWeekday(instant) {
  const [y, m, d] = quebecDay(instant).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

const median = (values) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

// The main pages a person can open from the header.
export const MAIN_PAGES = ["home", "planner", "collection", "makeable", "grocery", "flyers", "inventory"];

// What the Stats page's "What to work on" card says, worked out from the
// numbers: a list of { key, level, vars }, most important first. level 3 =
// fix first, 2 = worth a look, 1 = an idea or a note. The words (what it means,
// what to try) are in the app's language files, admin.stats.insight.<key>.
// Kept pure so it can be tested on made-up numbers.
export function insightSignals({ totals, funnel, pages, sharers, importsOk, importsFailed, firstPlanHours, weekdays, now = new Date() }) {
  const out = [];
  const users = totals.users;
  if (users === 0) return [{ key: "noUsers", level: 1, vars: {} }];

  // The biggest drop in the first steps: where most new people stop.
  let worst = null;
  for (let i = 1; i < funnel.length; i++) {
    const before = funnel[i - 1].count;
    const lost = before - funnel[i].count;
    if (before >= 2 && lost / before >= 0.3 && (!worst || lost / before > worst.rate)) {
      worst = { rate: lost / before, step: funnel[i].key, from: funnel[i - 1].key, lost, before };
    }
  }
  if (worst) {
    out.push({ key: `stop${worst.step[0].toUpperCase()}${worst.step.slice(1)}`, level: 3, vars: { lost: worst.lost, before: worst.before, percent: Math.round(worst.rate * 100) } });
  }

  const tries = importsOk + importsFailed;
  if (importsFailed >= 2 && importsFailed / tries >= 0.25) {
    out.push({ key: "importFails", level: 3, vars: { failed: importsFailed, tries, percent: Math.round((importsFailed / tries) * 100) } });
  }

  const hours = median(firstPlanHours);
  if (hours != null && firstPlanHours.length >= 2 && hours > 24) {
    out.push({ key: "slowFirstPlan", level: 2, vars: { days: Math.max(1, Math.round(hours / 24)) } });
  }

  // People who signed up over a week ago: did they come back this week?
  const weekAgo = now.getTime() - 7 * 24 * 3_600_000;
  const settled = sharers.filter((p) => new Date(p.signedUpAt).getTime() < weekAgo);
  const back = settled.filter((p) => p.lastActiveAt && new Date(p.lastActiveAt).getTime() >= weekAgo);
  if (settled.length >= 2 && back.length / settled.length < 0.5) {
    out.push({ key: "notComingBack", level: 3, vars: { back: back.length, of: settled.length } });
  }

  const views = pages.reduce((sum, row) => sum + row.count, 0);
  if (views >= 20) {
    const seen = new Set(pages.map((row) => row.page));
    const unused = MAIN_PAGES.filter((page) => !seen.has(page));
    if (unused.length) out.push({ key: "unusedPages", level: 2, vars: { pages: unused } });
  }

  const busy = weekdays.reduce((sum, n) => sum + n, 0);
  if (busy >= 20) {
    const top = weekdays.indexOf(Math.max(...weekdays));
    out.push({ key: "busyDay", level: 1, vars: { day: top, percent: Math.round((weekdays[top] / busy) * 100) } });
  }

  if (users >= 2 && totals.sharing / users < 0.5) {
    out.push({ key: "fewSharing", level: 1, vars: { sharing: totals.sharing, users } });
  }
  if (users < 5) out.push({ key: "fewPeople", level: 1, vars: { users } });
  if (!out.some((insight) => insight.level >= 2)) out.unshift({ key: "allGood", level: 1, vars: {} });

  return out.sort((a, b) => b.level - a.level);
}

// One account's last events (300 at most, newest first), for the Stats page's
// journey view, which splits them into visits (client lib/admin.js journey).
export async function personTimeline(userId, limit = 300) {
  const events = await prisma.usageEvent.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: { id: true, name: true, detail: true, props: true, createdAt: true },
  });
  return events;
}
