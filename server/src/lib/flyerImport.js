// Imports this week's flyers for an account from Flipp: every item from the
// chosen stores' flyers. Each flyer is saved once for every account (see
// lib/sharedFlyers.js): a flyer another account's import already saved is
// only linked, not read again. Each week's prices are kept, and those past
// weeks are the price history. Runs on demand (Flyers -> My stores -> Get this week's flyers now) and on its
// own each week (see runDueImports and startFlyerScheduler below).
import { prisma } from "./prisma.js";
import { fillDealPhotosLater } from "./dealPhotoStore.js";
import { fetchFlippDeals, isValidPostalCode, latestFlyerStart, normalizePostalCode, toMatchName } from "./flipp.js";
import { assertFlippNotPaused, pauseFlipp } from "./flippPause.js";
import { countingFetch, recordFlippRequests } from "./flippLog.js";
import { checkFlippAlerts } from "./flippAlerts.js";
import { refreshBaselinesIfDue } from "./baselines.js";
import { keepProductMatches } from "./productMatches.js";
import { keepProductLinks, linkAllProducts } from "./productLinks.js";
import { findAmountOffSavedAsPrice, findPerLbSavedEach, HISTORY_WINDOW_MS } from "./importReport.js";

export const FLIPP_SOURCE = "Flipp";
// Deals an older version of the app took from Le Rabais (lerabais.com); a
// Flipp import retires any still marked current.
const LEGACY_LE_RABAIS_SOURCE = "Le Rabais";
const DEFAULT_STORES = ["Metro", "IGA", "Maxi", "Super C", "Provigo"];

// A failed import is tried again 6 hours later at the soonest, so a bad
// week asks Flipp a few times a day, not every hour.
const RETRY_AFTER_MS = 6 * 60 * 60 * 1000;

function parseStores(json) {
  try {
    const list = JSON.parse(json);
    return Array.isArray(list) ? list.filter((s) => typeof s === "string" && s.trim()) : [];
  } catch {
    return [];
  }
}

// The last import's outcome is saved as data ({ ok, stores, count,
// photos, failed } or { ok: false, detail }) so each screen can say it in
// its own language; lastImportMessage stays as the English sentence.
// Rows saved before that hold the sentence itself.
function parseImportInfo(raw) {
  if (!raw || raw[0] !== "{") return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function importSentence(info) {
  if (!info) return null;
  if (!info.ok) return `Flipp: ${String(info.detail || "").replace(/^Flipp: /, "")}.`;
  const note = info.failed ? ` Couldn't read: ${info.failed}` : "";
  return `${info.stores}: ${photoNote(info)}${note}`;
}

export function serializeSettings(row) {
  const info = parseImportInfo(row.lastImportMessage);
  return {
    postalCode: row.postalCode,
    stores: parseStores(row.stores),
    autoImport: row.autoImport,
    lastImportAt: row.lastImportAt,
    lastImportOk: row.lastImportOk,
    lastImportCount: row.lastImportCount,
    lastImportSource: row.lastImportSource,
    lastImportMessage: info ? importSentence(info) : row.lastImportMessage,
    lastImportInfo: info,
    lastSuccessAt: row.lastSuccessAt,
  };
}

// Every account gets auto-import on the first time it opens Flyers.
export async function getOrCreateSettings(userId) {
  return prisma.flyerSettings.upsert({
    where: { userId },
    create: { userId, stores: JSON.stringify(DEFAULT_STORES) },
    update: {},
  });
}

export async function updateSettings(userId, { postalCode, stores, autoImport }) {
  const data = {};
  if (postalCode !== undefined) {
    if (!isValidPostalCode(postalCode)) {
      const err = new Error("That doesn't look like a Canadian postal code (e.g. H2T 2S3).");
      err.status = 400;
      err.code = "postalCode";
      throw err;
    }
    data.postalCode = normalizePostalCode(postalCode);
  }
  if (stores !== undefined) {
    if (!Array.isArray(stores)) {
      const err = new Error("stores must be a list of store names.");
      err.status = 400;
      err.code = "storesList";
      throw err;
    }
    const clean = [...new Set(stores.map((s) => String(s).trim()).filter(Boolean))].slice(0, 20);
    data.stores = JSON.stringify(clean);
  }
  if (autoImport !== undefined) data.autoImport = !!autoImport;
  await getOrCreateSettings(userId);
  return prisma.flyerSettings.update({ where: { userId }, data });
}

// Flyers saved in the last 5 weeks: an import for another account near
// the same stores reuses them instead of reading each item again.
const KNOWN_FLYER_MS = 35 * 24 * 60 * 60 * 1000;
async function savedFlyerIds(db = prisma) {
  const rows = await db.flyerDeal.groupBy({
    by: ["flyerId"],
    where: { shared: true, flyerId: { not: null }, createdAt: { gte: new Date(Date.now() - KNOWN_FLYER_MS) } },
  });
  return new Set(rows.map((r) => r.flyerId));
}

// Saves newly read flyers once, shared by every account. A flyer another
// import saved meanwhile is left as it is.
async function saveSharedDeals(deals) {
  if (deals.length === 0) return;
  await prisma.$transaction(async (tx) => {
    const already = await savedFlyerIds(tx);
    const fresh = deals.filter((d) => !already.has(d.flyerId));
    if (fresh.length) {
      await tx.flyerDeal.createMany({
        data: fresh.map((d) => ({ ...d, userId: null, shared: true, isCurrent: true, source: FLIPP_SOURCE })),
      });
    }
  }, { timeout: 20000 });
  await keepProductMatches(deals);
  await keepProductLinks({ shared: true, flyerId: { in: [...new Set(deals.map((d) => d.flyerId))] } });
}

// The account's own Flipp rows from before flyers were shared: this
// week's are replaced by the shared copy; Le Rabais rows are kept as
// history, no longer current.
async function retireOwnRows(userId) {
  await prisma.$transaction([
    prisma.flyerDeal.deleteMany({ where: { userId, source: FLIPP_SOURCE } }),
    prisma.flyerDeal.updateMany({ where: { userId, isCurrent: true, source: LEGACY_LE_RABAIS_SOURCE }, data: { isCurrent: false } }),
  ]);
}

// Shared rows whose flyer has ended are no longer anyone's current deals.
async function endPastFlyers(now = new Date()) {
  const today = now.toISOString().slice(0, 10);
  await prisma.flyerDeal.updateMany({ where: { shared: true, isCurrent: true, validUntil: { lt: today } }, data: { isCurrent: false } });
}

export async function importFlipp(userId, settings, { fetchImpl = fetch } = {}) {
  const stores = parseStores(settings.stores);
  await assertFlippNotPaused();
  const known = await savedFlyerIds();
  const counted = countingFetch(fetchImpl);
  let result;
  try {
    result = await fetchFlippDeals({ postalCode: settings.postalCode, stores, known, fetchImpl: counted.fetchImpl });
  } catch (err) {
    // Refused on the flyer list itself.
    const status = err.code === "blocked" ? err.vars?.status : null;
    await recordFlippRequests({ kind: "import", postalCode: settings.postalCode, calls: counted.count(), ok: false, status });
    if (err.code === "blocked") {
      await pauseFlipp(status);
      checkFlippAlerts(); // email Matt now, not at the next hourly check
    }
    throw err;
  }
  await recordFlippRequests({
    kind: "import",
    postalCode: settings.postalCode,
    calls: counted.count(),
    details: result.details,
    ok: !result.blocked && result.failed.length === 0,
    status: result.blocked?.status ?? null,
  });
  console.log(`Flipp import for ${settings.postalCode}: ${result.calls} requests (${result.details.looked} item pages, ${result.details.reused} reused, ${result.details.skipped} not needed).`);
  if (result.blocked) {
    await pauseFlipp(result.blocked.status);
    checkFlippAlerts(); // email Matt now, not at the next hourly check
  }
  await saveSharedDeals(result.deals);
  const flyerIds = result.flyers.map((f) => f.id);
  const mine = flyerIds.length
    ? await prisma.flyerDeal.findMany({ where: { shared: true, flyerId: { in: flyerIds } }, select: { store: true, imageUrl: true } })
    : [];
  if (mine.length === 0) {
    const why = result.failed.length
      ? result.failed.join("; ")
      : result.flyers.length
        ? "the flyers had no priced items"
        : `no grocery flyers found near ${settings.postalCode}${stores.length ? ` for ${stores.join(", ")}` : ""}`;
    const err = new Error(`Flipp: ${why}`);
    // What went wrong as a code, so each screen can say it in its language.
    if (result.blocked) Object.assign(err, { code: "blocked", vars: { status: result.blocked.status } });
    else if (result.failures?.length) Object.assign(err, { code: "storesFailed", vars: { failures: result.failures } });
    else if (result.flyers.length) Object.assign(err, { code: "noPriced", vars: {} });
    else if (stores.length) Object.assign(err, { code: "noFlyersFor", vars: { postal: settings.postalCode, stores: stores.join(", ") } });
    else Object.assign(err, { code: "noFlyers", vars: { postal: settings.postalCode } });
    throw err;
  }
  await retireOwnRows(userId);
  await endPastFlyers();
  const repaired = result.deals.length ? await repairPastFlippRows(result.deals.map((d) => ({ ...d, source: FLIPP_SOURCE }))) : 0;
  // This week's photos saved ready to show, last week's deleted (lib/dealPhotoStore.js).
  fillDealPhotosLater();
  return {
    count: mine.length,
    photos: countPhotos(mine),
    stores: [...new Set(mine.map((d) => d.store))],
    flyerIds,
    calls: result.calls,
    failed: result.failed,
    failures: result.failures || [],
    repaired,
  };
}

// Flipp rows matched by the name the import gives them now (the English
// half of "pommes Cortland | apples", French-only names in English), so
// past weeks line up with this week's same products - and this week's
// rows pick up a naming fix without waiting for the next import. Returns
// how many were renamed.
async function renamePastFlippRows() {
  const rows = await prisma.flyerDeal.findMany({
    where: { source: FLIPP_SOURCE, createdAt: { gte: new Date(Date.now() - HISTORY_WINDOW_MS) } },
    select: { id: true, item: true, matchName: true },
  });
  const renames = rows
    .map((r) => ({ id: r.id, matchName: toMatchName(r.item) || r.item.toLowerCase() }))
    .filter((r, i) => r.matchName !== rows[i].matchName);
  for (let i = 0; i < renames.length; i += 200) {
    await prisma.$transaction(renames.slice(i, i + 200).map((r) => prisma.flyerDeal.update({ where: { id: r.id }, data: { matchName: r.matchName } })));
  }
  return renames.length;
}

// Every Flipp row, renamed once at start-up so a deploy that changes how
// names are read applies to what's already stored.
export function renameAllFlippRows() {
  return renamePastFlippRows();
}

// Past weeks' Flipp rows saved before the import read each item's own page
// got per-lb prices as "each" and amounts off as prices. Once a newer
// flyer reads the same product at the same store correctly, those past
// shared rows are corrected to match, so the 6-month history lines up.
// `current` are the newer deals (each with its flyerId).
export async function repairPastFlippRows(current) {
  await renamePastFlippRows();
  const currentIds = [...new Set(current.map((d) => d.flyerId).filter(Boolean))];
  const history = await prisma.flyerDeal.findMany({
    where: {
      shared: true,
      source: FLIPP_SOURCE,
      unitBasis: "each",
      createdAt: { gte: new Date(Date.now() - HISTORY_WINDOW_MS) },
      OR: [{ flyerId: null }, { flyerId: { notIn: currentIds } }],
    },
    select: { id: true, store: true, source: true, item: true, matchName: true, price: true, unitPrice: true, unitBasis: true },
  });
  const perLb = findPerLbSavedEach(current, history);
  const amountsOff = findAmountOffSavedAsPrice(current, history);
  if (perLb.length + amountsOff.length === 0) return 0;
  await prisma.$transaction([
    ...perLb.map((r) =>
      prisma.flyerDeal.update({ where: { id: r.id }, data: { unitBasis: "lb", price: /\/lb$/.test(r.price) ? r.price : `${r.price}/lb` } })
    ),
    ...amountsOff.map((r) =>
      prisma.flyerDeal.update({ where: { id: r.id }, data: { unitPrice: null, unitBasis: null, regularPrice: null, price: `$${r.amount.toFixed(2)} off` } })
    ),
  ]);
  return perLb.length + amountsOff.length;
}

const countPhotos = (deals) => deals.filter((d) => d.imageUrl).length;

// "812 items, 790 with photos" - so a week without photos shows up.
function photoNote({ count, photos }) {
  return `${count} item${count === 1 ? "" : "s"}, ${photos === count ? "all" : photos} with photos.`;
}

async function record(userId, patch) {
  const now = new Date();
  return prisma.flyerSettings.update({
    where: { userId },
    data: { lastImportAt: now, ...(patch.lastImportOk ? { lastSuccessAt: now } : {}), ...patch },
  });
}

// One account's import, and the outcome saved on its settings for the
// Flyers screen.
export async function runImportForUser(userId, { fetchImpl = fetch } = {}) {
  const settings = await getOrCreateSettings(userId);
  try {
    const result = await importFlipp(userId, settings, { fetchImpl });
    const info = {
      ok: true,
      stores: result.stores.join(", "),
      count: result.count,
      photos: result.photos,
      failed: result.failed.join("; "),
      ...(result.failures.length ? { failures: result.failures } : {}),
    };
    return serializeSettings(
      await record(userId, {
        lastImportOk: true,
        flyerIds: JSON.stringify(result.flyerIds),
        lastImportCount: result.count,
        lastImportSource: FLIPP_SOURCE,
        lastImportMessage: JSON.stringify(info),
      })
    );
  } catch (err) {
    return serializeSettings(
      await record(userId, {
        lastImportOk: false,
        lastImportCount: 0,
        lastImportSource: null,
        lastImportMessage: JSON.stringify({
          ok: false,
          detail: err.message.replace(/^Flipp: /, "").slice(0, 400),
          ...(err.code ? { code: err.code, vars: err.vars || {} } : {}),
        }),
      })
    );
  }
}

// The start of the current flyer week (Thursday 8 am in Montreal), from lib/flipp.js.
export { latestFlyerStart };

// Due when auto-import is on, nothing has succeeded since this week's
// flyers came out, and the last attempt wasn't in the past 3 hours.
export function isImportDue(settings, now = new Date()) {
  if (!settings.autoImport) return false;
  const start = latestFlyerStart(now);
  if (settings.lastSuccessAt && new Date(settings.lastSuccessAt) >= start) return false;
  if (settings.lastImportAt && now - new Date(settings.lastImportAt) < RETRY_AFTER_MS) return false;
  return true;
}

let running = null;

// Every account whose import is due, one after another. Overlapping calls
// (the hourly timer and the cron ping at once) share the same run.
export function runDueImports({ now = new Date(), fetchImpl = fetch } = {}) {
  if (running) return running;
  running = (async () => {
    const all = await prisma.flyerSettings.findMany({ where: { autoImport: true } });
    const due = all.filter((s) => isImportDue(s, now));
    const results = [];
    for (const s of due) {
      const out = await runImportForUser(s.userId, { fetchImpl });
      results.push({ userId: s.userId, ok: out.lastImportOk, count: out.lastImportCount });
    }
    return { checked: all.length, ran: results.length, results };
  })().finally(() => {
    running = null;
  });
  return running;
}

// Checks once a minute after start-up, then hourly. On a host that sleeps
// when idle (Render's free tier) this only runs while the app is awake -
// the weekly GitHub Action (.github/workflows/flyer-import.yml) wakes it.
// FLYER_AUTO_IMPORT=off turns it off (the e2e tests do).
export function startFlyerScheduler({ onRenamed, onImported } = {}) {
  if (String(process.env.FLYER_AUTO_IMPORT).toLowerCase() === "off") return;
  renameAllFlippRows()
    .then((n) => {
      if (n > 0) {
        console.log(`Renamed ${n} stored flyer items to the current matching names.`);
        onRenamed?.();
      }
    })
    .catch((err) => console.error("Renaming stored flyer items failed:", err))
    // Then every line of the last 6 months to its product, with the brand
    // list and rules this version has.
    .then(() => linkAllProducts())
    .then((r) => {
      if (r.changed > 0) console.log(`Linked ${r.changed} flyer lines to ${r.products} products.`);
    })
    .catch((err) => console.error("Linking flyer lines to products failed:", err))
    // Then a saved copy of every current deal's photo still missing one.
    .then(() => fillDealPhotosLater());
  const tick = () =>
    Promise.all([
      runDueImports()
        .then((r) => {
          if (r?.ran > 0) onImported?.();
        })
        .catch((err) => {
          console.error("Flyer auto-import failed:", err);
        }),
      refreshBaselinesIfDue(),
    ]).then(() => checkFlippAlerts());
  setTimeout(tick, 60 * 1000).unref?.();
  setInterval(tick, 60 * 60 * 1000).unref?.();
}
